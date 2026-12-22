import React, { useState, useMemo, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  Pressable,
  StyleSheet,
  RefreshControl,
  TextInput,
  ActivityIndicator,
  Platform,
  Modal,
  Keyboard,
  useWindowDimensions,
} from 'react-native';
import { Colors } from '../../theme/colors';
import { AppIcon } from '../../components/icons/AppIcon';
import { Card } from '../../components/common/Card';
import { TopNavBar } from '../../components/common/TopNavBar';
import { CalendarPickerModal } from '../../components/common/CalendarPickerModal';
import { BillImageViewerModal } from '../../components/bills/BillImageViewerModal';
import { BillAttachmentPicker } from '../../components/bills/BillAttachmentPicker';
import { saveDocToIndexedDB, uploadDocToServer } from '../../storage/docStorage';
import { Snapshot, Row } from '../../types';
import { money, sanitizeAmountInput, sortByName } from '../../finance';
import { today } from '../../forms';
import { useLanguage } from '../../i18n';
import { showToast } from '../../context/ToastContext';

export interface ExpenseBillPageProps {
  data: Snapshot;
  busy: boolean;
  error: string;
  onBack: () => void;
  onSave: (values: Record<string, string>) => void;
  onRefresh?: () => void;
  refreshing?: boolean;
  onOpenProfile?: () => void;
  siteId?: string;
  bill?: Row;
}

const EXPENSE_CATEGORIES = [
  'Fuel & Diesel',
  'Tea & Refreshment',
  'Machine Rent',
  'Transport & Freight',
  'Tools & Hardware',
  'Repairs & Maintenance',
  'Food & Ration',
  'Electricity & Water',
  'Other Site Expense',
];

const EXPENSE_CATEGORY_ICONS: Record<string, string> = {
  'Fuel & Diesel': 'flame-outline',
  'Tea & Refreshment': 'cafe-outline',
  'Machine Rent': 'cog-outline',
  'Transport & Freight': 'car-outline',
  'Tools & Hardware': 'hammer-outline',
  'Repairs & Maintenance': 'construct-outline',
  'Food & Ration': 'restaurant-outline',
  'Electricity & Water': 'flash-outline',
  'Other Site Expense': 'receipt-outline',
};

const getCategoryIcon = (category: string): string =>
  EXPENSE_CATEGORY_ICONS[category] || 'pricetag-outline';

const PAYMENT_MODES = [
  { key: 'CASH', label: 'Cash', icon: 'cash' },
  { key: 'UPI', label: 'UPI', icon: 'card' },
  { key: 'RECORD', label: 'Due / Credit', icon: 'document-text' },
  { key: 'BANK', label: 'Bank', icon: 'business' },
  { key: 'CHEQUE', label: 'Cheque', icon: 'receipt' },
];

export function ExpenseBillPage({
  data,
  busy,
  error,
  onBack,
  onSave,
  onRefresh,
  refreshing = false,
  onOpenProfile,
  siteId: initialSiteId,
}: ExpenseBillPageProps) {
  const { lang } = useLanguage();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();

  // Floating Dropdown State
  type ExpenseDropdownKind = 'SITE' | 'CATEGORY' | 'MODE';
  const [openDropdown, setOpenDropdown] = useState<ExpenseDropdownKind | null>(null);
  const [dropdownAnchor, setDropdownAnchor] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const siteTriggerRef = useRef<View | null>(null);
  const categoryTriggerRef = useRef<View | null>(null);
  const modeTriggerRef = useRef<View | null>(null);

  const openMenu = (kind: ExpenseDropdownKind, ref: React.RefObject<View | null>) => {
    Keyboard.dismiss();
    if (openDropdown === kind) {
      setOpenDropdown(null);
      return;
    }
    const node = ref.current;
    if (node && typeof node.measureInWindow === 'function') {
      node.measureInWindow((x, y, width, height) => {
        if (width > 0) {
          setDropdownAnchor({ x, y, width, height });
        } else {
          setDropdownAnchor({
            x: 16,
            y: Math.round(windowHeight * 0.28),
            width: Math.min(windowWidth - 32, 600),
            height: 44,
          });
        }
        setOpenDropdown(kind);
      });
    } else {
      setDropdownAnchor({
        x: 16,
        y: Math.round(windowHeight * 0.28),
        width: Math.min(windowWidth - 32, 600),
        height: 44,
      });
      setOpenDropdown(kind);
    }
  };

  const menuPositionStyle = useMemo(() => {
    if (!dropdownAnchor) return {};
    const maxMenuH = 240;
    const minW = openDropdown === 'CATEGORY' ? 220 : openDropdown === 'MODE' ? 180 : dropdownAnchor.width;
    const menuWidth = Math.min(windowWidth - 16, Math.max(dropdownAnchor.width, minW));
    const spaceBelow = windowHeight - (dropdownAnchor.y + dropdownAnchor.height);
    const openUpward = spaceBelow < maxMenuH + 16 && dropdownAnchor.y > spaceBelow;
    const preferredLeft =
      dropdownAnchor.x + menuWidth <= windowWidth - 8
        ? dropdownAnchor.x
        : dropdownAnchor.x + dropdownAnchor.width - menuWidth;
    const left = Math.max(8, Math.min(preferredLeft, windowWidth - menuWidth - 8));
    if (openUpward) {
      return {
        position: 'absolute' as const,
        bottom: Math.max(12, windowHeight - dropdownAnchor.y + 4),
        left,
        width: menuWidth,
        maxHeight: Math.min(maxMenuH, Math.max(120, dropdownAnchor.y - 16)),
      };
    }
    return {
      position: 'absolute' as const,
      top: dropdownAnchor.y + dropdownAnchor.height + 6,
      left,
      width: menuWidth,
      maxHeight: Math.min(maxMenuH, Math.max(120, spaceBelow - 16)),
    };
  }, [dropdownAnchor, openDropdown, windowWidth, windowHeight]);

  // Form State
  const [formSiteId, setFormSiteId] = useState<string>(
    initialSiteId || (data.sites[0]?.id ? String(data.sites[0].id) : '')
  );
  const [formDate, setFormDate] = useState(today());
  const [formCategory, setFormCategory] = useState(EXPENSE_CATEGORIES[0]);
  const [formParty, setFormParty] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formAmount, setFormAmount] = useState('');
  const [formMode, setFormMode] = useState('CASH');
  const [formRef, setFormRef] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formPhotoUrl, setFormPhotoUrl] = useState('');
  const [formPhotoName, setFormPhotoName] = useState('');
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [localError, setLocalError] = useState('');

  // Image Viewer State
  const [viewingImage, setViewingImage] = useState<{ url: string; title: string } | null>(null);

  const selectedSite = useMemo(
    () => data.sites.find((s) => s.id === formSiteId),
    [data.sites, formSiteId]
  );

  const handleSaveExpense = async () => {
    setLocalError('');
    if (!formSiteId) {
      showToast('Please select a work site', 'e');
      return;
    }
    if (!formAmount || Number(formAmount) <= 0) {
      showToast('Please enter a valid expense amount', 'e');
      return;
    }

    let finalDocId = '';
    if (formPhotoUrl) {
      const genId = 'doc_' + Date.now();
      try {
        await saveDocToIndexedDB(
          genId,
          formPhotoName || 'expense.jpg',
          formPhotoUrl,
          'image/jpeg'
        );
        uploadDocToServer(
          genId,
          formPhotoName || 'expense.jpg',
          formPhotoUrl,
          'image/jpeg'
        ).catch(() => { });
        finalDocId = genId;
      } catch (e) {
        // Continue if local storage fails
      }
    }

    const descParts = [formCategory];
    if (formDescription.trim()) descParts.push(formDescription.trim());
    if (formNotes.trim()) descParts.push(formNotes.trim());

    onSave({
      site_id: formSiteId,
      date: formDate,
      party: formParty.trim() || formCategory || 'Site Expense',
      description: descParts.join(' • '),
      amount: formAmount,
      mode: formMode,
      reference: formRef.trim() || finalDocId || '',
      due_date: '',
    });

    // Reset Form
    setFormParty('');
    setFormDescription('');
    setFormAmount('');
    setFormRef('');
    setFormNotes('');
    setFormPhotoUrl('');
    setFormPhotoName('');
  };

  return (
    <View style={styles.pageWrapper}>
      {/* 1. TOP NAVIGATION BAR */}
      <TopNavBar
        title="Site Expense Register"
        icon="receipt"
        userInitials={data.user?.name}
        organizationName={data.organization?.name}
        onOpenProfile={onOpenProfile}
        onRefresh={onRefresh}
        refreshing={refreshing}
        onBack={onBack}
      />

      <ScrollView
        style={styles.root}
        contentContainerStyle={styles.scroll}
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={Colors.primary}
            />
          ) : undefined
        }
      >
        <View style={styles.container}>
          {/* 2. DIRECT INLINE EXPENSE FORM CARD */}
          <Card style={styles.inlineFormCard}>
            <View style={styles.formCardHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View style={styles.formHeaderIcon}>
                  <AppIcon name="receipt" size={20} color="#7C3AED" />
                </View>
                <View>
                  <Text style={styles.formTitle}>Site Expense Entry</Text>
                  <Text style={styles.formSubtitle}>
                    Record fuel, transport, rentals & site expenses
                  </Text>
                </View>
              </View>
            </View>

            {localError || error ? (
              <View style={styles.formErrorBox}>
                <AppIcon name="alert-circle" size={16} color="#DC2626" />
                <Text style={styles.formErrorText}>{localError || error}</Text>
              </View>
            ) : null}

            {/* Form Body */}
            <View style={styles.formBody}>
              {/* Site Selector */}
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Work Site <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
                <View ref={siteTriggerRef} collapsable={false}>
                  <Pressable
                    onPress={() => openMenu('SITE', siteTriggerRef)}
                    style={[
                      styles.siteBoxContainer,
                      openDropdown === 'SITE' && styles.siteBoxContainerActive,
                    ]}
                  >
                    <AppIcon name="business-outline" size={17} color="#0284C7" />
                    <Text style={styles.siteBoxText} numberOfLines={1}>
                      {selectedSite ? selectedSite.name : 'Select Work Site'}
                    </Text>
                    <AppIcon
                      name={openDropdown === 'SITE' ? 'chevron-up' : 'chevron-down'}
                      size={15}
                      color="#64748B"
                    />
                  </Pressable>
                </View>
              </View>

              {/* Category & Date Row (50% / 50%) */}
              <View style={styles.twoColRow}>
                <View style={[styles.inputGroup, { flex: 1, minWidth: 0, width: '50%', maxWidth: '50%' }]}>
                  <Text style={styles.inputLabel}>Expense Category <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
                  <View ref={categoryTriggerRef} collapsable={false}>
                    <Pressable
                      onPress={() => openMenu('CATEGORY', categoryTriggerRef)}
                      style={[
                        styles.siteBoxContainer,
                        openDropdown === 'CATEGORY' && styles.siteBoxContainerActive,
                      ]}
                    >
                      <AppIcon name={getCategoryIcon(formCategory)} size={17} color="#7C3AED" />
                      <Text style={styles.siteBoxText} numberOfLines={1}>
                        {formCategory}
                      </Text>
                      <AppIcon
                        name={openDropdown === 'CATEGORY' ? 'chevron-up' : 'chevron-down'}
                        size={15}
                        color="#64748B"
                      />
                    </Pressable>
                  </View>
                </View>

                <View style={[styles.inputGroup, { flex: 1, minWidth: 0, width: '50%', maxWidth: '50%' }]}>
                  <Text style={styles.inputLabel}>Expense Date <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
                  <Pressable
                    onPress={() => setIsCalendarOpen(true)}
                    style={styles.datePickerBtn}
                  >
                    <Text style={styles.datePickerBtnText}>{formDate}</Text>
                    <AppIcon name="calendar" size={16} color="#2563EB" />
                  </Pressable>
                </View>
              </View>

              {/* Paid To & Description Row (50% / 50%) */}
              <View style={styles.twoColRow}>
                <View style={[styles.inputGroup, { flex: 1, minWidth: 0, width: '50%', maxWidth: '50%' }]}>
                  <Text style={styles.inputLabel}>Paid To / Vendor</Text>
                  <TextInput
                    value={formParty}
                    onChangeText={setFormParty}
                    placeholder="e.g. Fuel Station, Ramesh Driver"
                    placeholderTextColor="#94A3B8"
                    style={styles.textInput}
                  />
                </View>

                <View style={[styles.inputGroup, { flex: 1, minWidth: 0, width: '50%', maxWidth: '50%' }]}>
                  <Text style={styles.inputLabel}>Expense Details</Text>
                  <TextInput
                    value={formDescription}
                    onChangeText={setFormDescription}
                    placeholder="e.g. 20L Generator Diesel"
                    placeholderTextColor="#94A3B8"
                    style={styles.textInput}
                  />
                </View>
              </View>

              {/* Amount & Payment Mode Row (50% / 50%) */}
              <View style={styles.twoColRow}>
                {/* 1. Paid Amount Card */}
                <View style={[styles.inputGroup, { flex: 1, minWidth: 0, width: '50%', maxWidth: '50%' }]}>
                  <Text style={styles.inputLabel}>Expense Amount (₹) <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
                  <View style={styles.amountBoxContainer}>
                    <Text style={[styles.amountCurrencyPrefix, { color: '#7C3AED' }]}>₹</Text>
                    <TextInput
                      value={formAmount}
                      onChangeText={(val) => setFormAmount(sanitizeAmountInput(val))}
                      placeholder="1800"
                      keyboardType="numeric"
                      placeholderTextColor="#94A3B8"
                      style={[styles.amountInput, { color: '#7C3AED' }]}
                    />
                  </View>
                </View>

                {/* 2. Payment Mode Dropdown Card */}
                <View style={[styles.inputGroup, { flex: 1, minWidth: 0, width: '50%', maxWidth: '50%' }]}>
                  <Text style={styles.inputLabel}>Payment Mode <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
                  <View ref={modeTriggerRef} collapsable={false}>
                    <Pressable
                      onPress={() => openMenu('MODE', modeTriggerRef)}
                      style={[
                        styles.siteBoxContainer,
                        openDropdown === 'MODE' && styles.siteBoxContainerActive,
                      ]}
                    >
                      <AppIcon
                        name={
                          formMode === 'CASH'
                            ? 'cash-outline'
                            : formMode === 'UPI'
                              ? 'card-outline'
                              : formMode === 'RECORD'
                                ? 'document-text-outline'
                                : formMode === 'BANK'
                                  ? 'business-outline'
                                  : 'receipt-outline'
                        }
                        size={17}
                        color="#7C3AED"
                      />
                      <Text style={styles.siteBoxText} numberOfLines={1}>
                        {PAYMENT_MODES.find((m) => m.key === formMode)?.label || formMode}
                      </Text>
                      <AppIcon
                        name={openDropdown === 'MODE' ? 'chevron-up' : 'chevron-down'}
                        size={15}
                        color="#64748B"
                      />
                    </Pressable>
                  </View>
                </View>
              </View>

              {/* Bill # / Voucher # & Notes Row (50% / 50%) */}
              <View style={styles.twoColRow}>
                <View style={[styles.inputGroup, { flex: 1, minWidth: 0, width: '50%', maxWidth: '50%' }]}>
                  <Text style={styles.inputLabel}>Bill # / Voucher #</Text>
                  <TextInput
                    value={formRef}
                    onChangeText={setFormRef}
                    placeholder="e.g. BILL-8821"
                    placeholderTextColor="#94A3B8"
                    style={styles.textInput}
                  />
                </View>

                <View style={[styles.inputGroup, { flex: 1, minWidth: 0, width: '50%', maxWidth: '50%' }]}>
                  <Text style={styles.inputLabel}>Notes / Remarks</Text>
                  <TextInput
                    value={formNotes}
                    onChangeText={setFormNotes}
                    placeholder="e.g. For foundation casting"
                    placeholderTextColor="#94A3B8"
                    style={styles.textInput}
                  />
                </View>
              </View>

              {/* Bill / Receipt Photo Attachment */}
              <View style={styles.inputGroup}>
                <BillAttachmentPicker
                  photoUrl={formPhotoUrl}
                  photoName={formPhotoName}
                  onPhotoSelected={(url, name) => {
                    setFormPhotoUrl(url);
                    setFormPhotoName(name);
                  }}
                  onPhotoRemoved={() => {
                    setFormPhotoUrl('');
                    setFormPhotoName('');
                  }}
                />
              </View>

              {/* Action Buttons */}
              <View style={styles.formActionRow}>
                <Pressable
                  onPress={() => {
                    setFormParty('');
                    setFormDescription('');
                    setFormAmount('');
                    setFormRef('');
                    setFormNotes('');
                    setFormPhotoUrl('');
                    setFormPhotoName('');
                    setLocalError('');
                  }}
                  style={styles.formCancelBtn}
                >
                  <Text style={styles.formCancelBtnText}>Clear</Text>
                </Pressable>

                <Pressable
                  onPress={handleSaveExpense}
                  disabled={busy}
                  style={[styles.formSaveBtn, busy && { opacity: 0.6 }]}
                >
                  {busy ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <>
                      <AppIcon name="checkmark" size={16} color="#FFFFFF" />
                      <Text style={styles.formSaveBtnText}>Save Expense</Text>
                    </>
                  )}
                </Pressable>
              </View>
            </View>
          </Card>
        </View>
      </ScrollView>

      {/* Floating Dropdown Overlay Modal */}
      <Modal
        transparent
        visible={openDropdown !== null}
        animationType="none"
        onRequestClose={() => setOpenDropdown(null)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setOpenDropdown(null)}
          />
          <View style={[styles.floatingDropdownCard, menuPositionStyle]}>
            {openDropdown === 'SITE' && (
              data.sites.length === 0 ? (
                <Text style={styles.dropdownEmptyText}>
                  No sites available. Create a site first.
                </Text>
              ) : (
                <ScrollView
                  style={styles.dropdownScroll}
                  nestedScrollEnabled
                  keyboardShouldPersistTaps="handled"
                >
                  {sortByName(data.sites).map((s, idx) => {
                    const selected = s.id === formSiteId;
                    const subtitle = s.address || s.location;
                    return (
                      <Pressable
                        key={s.id}
                        onPress={() => {
                          setFormSiteId(String(s.id));
                          setOpenDropdown(null);
                        }}
                        style={[
                          styles.dropdownItem,
                          idx < data.sites.length - 1 && styles.dropdownItemBorder,
                          selected && styles.dropdownItemSelected,
                        ]}
                      >
                        <View style={styles.dropdownItemLeft}>
                          <AppIcon
                            name="business-outline"
                            size={17}
                            color={selected ? '#1D4ED8' : '#64748B'}
                          />
                          <View style={{ flex: 1 }}>
                            <Text
                              style={[
                                styles.dropdownItemText,
                                selected && styles.dropdownItemTextSelected,
                              ]}
                              numberOfLines={1}
                            >
                              {s.name}
                            </Text>
                            {subtitle ? (
                              <Text style={styles.dropdownItemSub} numberOfLines={1}>
                                {subtitle}
                              </Text>
                            ) : null}
                          </View>
                        </View>
                        {selected && <AppIcon name="checkmark" size={17} color="#1D4ED8" />}
                      </Pressable>
                    );
                  })}
                </ScrollView>
              )
            )}

            {openDropdown === 'CATEGORY' && (
              <ScrollView
                style={styles.dropdownScroll}
                nestedScrollEnabled
                keyboardShouldPersistTaps="handled"
              >
                {EXPENSE_CATEGORIES.map((cat, idx) => {
                  const selected = cat === formCategory;
                  return (
                    <Pressable
                      key={cat}
                      onPress={() => {
                        setFormCategory(cat);
                        setOpenDropdown(null);
                      }}
                      style={[
                        styles.dropdownItem,
                        idx < EXPENSE_CATEGORIES.length - 1 && styles.dropdownItemBorder,
                        selected && styles.dropdownItemSelected,
                      ]}
                    >
                      <View style={styles.dropdownItemLeft}>
                        <AppIcon
                          name={getCategoryIcon(cat)}
                          size={17}
                          color={selected ? '#1D4ED8' : '#64748B'}
                        />
                        <Text
                          style={[
                            styles.dropdownItemText,
                            selected && styles.dropdownItemTextSelected,
                            { flex: 1 },
                          ]}
                          numberOfLines={1}
                        >
                          {cat}
                        </Text>
                      </View>
                      {selected && <AppIcon name="checkmark" size={17} color="#1D4ED8" />}
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}

            {openDropdown === 'MODE' && (
              <ScrollView
                style={styles.dropdownScroll}
                nestedScrollEnabled
                keyboardShouldPersistTaps="handled"
              >
                {PAYMENT_MODES.map((m, idx) => {
                  const selected = m.key === formMode;
                  return (
                    <Pressable
                      key={m.key}
                      onPress={() => {
                        setFormMode(m.key);
                        setOpenDropdown(null);
                      }}
                      style={[
                        styles.dropdownItem,
                        idx < PAYMENT_MODES.length - 1 && styles.dropdownItemBorder,
                        selected && styles.dropdownItemSelected,
                      ]}
                    >
                      <View style={styles.dropdownItemLeft}>
                        <AppIcon
                          name={`${m.icon}-outline`}
                          size={17}
                          color={selected ? '#1D4ED8' : '#64748B'}
                        />
                        <Text
                          style={[
                            styles.dropdownItemText,
                            selected && styles.dropdownItemTextSelected,
                          ]}
                        >
                          {m.label}
                        </Text>
                      </View>
                      {selected && <AppIcon name="checkmark" size={17} color="#1D4ED8" />}
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {/* Date Picker Modal */}
      {isCalendarOpen && (
        <CalendarPickerModal
          visible={isCalendarOpen}
          title="Select Expense Date"
          selectedDate={formDate}
          onSelect={(d) => {
            if (d) setFormDate(d);
            setIsCalendarOpen(false);
          }}
          onClose={() => setIsCalendarOpen(false)}
        />
      )}

      {/* Image Viewer Modal */}
      {viewingImage && (
        <BillImageViewerModal
          visible={!!viewingImage}
          imageUrl={viewingImage.url}
          title={viewingImage.title}
          onClose={() => setViewingImage(null)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  pageWrapper: { flex: 1, backgroundColor: '#F8FAFC' },
  root: { flex: 1 },
  scroll: { paddingBottom: 50 },
  container: { padding: 16, gap: 14, maxWidth: 960, width: '100%', alignSelf: 'center' },

  siteBoxContainer: {
    height: 44,
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 11,
    position: 'relative',
    width: '100%',
    overflow: 'hidden',
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  siteBoxContainerActive: {
    borderColor: '#2563EB',
    backgroundColor: '#FFFFFF',
  },
  siteBoxText: {
    flex: 1,
    flexShrink: 1,
    minWidth: 0,
    fontSize: 13.5,
    fontWeight: '600',
    color: '#0F172A',
    marginHorizontal: 8,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.14)',
  },
  floatingDropdownCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.15,
    shadowRadius: 18,
    elevation: 10,
  },
  dropdownScroll: {
    maxHeight: 236,
  },
  dropdownEmptyText: {
    padding: 14,
    fontSize: 13,
    color: '#64748B',
    textAlign: 'center',
  },
  dropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  dropdownItemBorder: {
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  dropdownItemSelected: {
    backgroundColor: '#EFF6FF',
  },
  dropdownItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  dropdownItemText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
  },
  dropdownItemTextSelected: {
    color: '#1D4ED8',
  },
  dropdownItemSub: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },

  inlineFormCard: {
    padding: 16,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: '#DDD6FE',
    gap: 14,
  },
  formCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  formHeaderIcon: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: '#F3E8FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  formTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0F172A',
  },
  formSubtitle: {
    fontSize: 11,
    color: '#64748B',
  },
  formErrorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FEF2F2',
    padding: 8,
    borderRadius: 8,
  },
  formErrorText: {
    fontSize: 12,
    color: '#DC2626',
    fontWeight: '600',
  },
  formBody: {
    gap: 12,
  },
  inputGroup: {
    gap: 4,
  },
  inputLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#334155',
  },
  textInput: {
    height: 42,
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 10,
    fontSize: 13,
    color: '#0F172A',
    width: '100%',
  },
  twoColRow: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
  },
  datePickerBtn: {
    height: 42,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 10,
    width: '100%',
  },
  datePickerBtnText: {
    fontSize: 13,
    color: '#0F172A',
    fontWeight: '600',
  },
  amountBoxContainer: {
    height: 42,
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    gap: 6,
    width: '100%',
  },
  amountCurrencyPrefix: {
    fontSize: 18,
    fontWeight: '800',
    color: '#7C3AED',
  },
  amountInput: {
    flex: 1,
    height: 40,
    fontSize: 18,
    fontWeight: '800',
    color: '#7C3AED',
    padding: 0,
  },
  formActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    marginTop: 8,
    width: '100%',
  },
  formCancelBtn: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  formCancelBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#475569',
  },
  formSaveBtn: {
    flex: 1,
    height: 46,
    flexDirection: 'row',
    gap: 6,
    borderRadius: 12,
    backgroundColor: '#2563EB',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#2563EB',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.22,
    shadowRadius: 6,
    elevation: 3,
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  formSaveBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },

  // Recent Expenses Card
  recentBillsCard: {
    padding: 16,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 12,
  },
  recentHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  recentHeaderIcon: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recentTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0F172A',
  },
  recentSubtitle: {
    fontSize: 11,
    color: '#64748B',
  },
  badgePill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  badgePillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  emptyStateBox: {
    paddingVertical: 28,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  emptyStateTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#475569',
  },
  emptyStateSubtitle: {
    fontSize: 11,
    color: '#94A3B8',
  },
  billsList: {
    gap: 10,
  },
  billItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 12,
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 10,
  },
  billItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  billItemIcon: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  billItemDesc: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
  },
  billItemMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  billItemParty: {
    fontSize: 11,
    color: '#64748B',
    fontWeight: '500',
  },
  billItemDate: {
    fontSize: 11,
    color: '#94A3B8',
  },
  billItemRight: {
    alignItems: 'flex-end',
    gap: 4,
  },
  billItemAmount: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0F172A',
  },
  billModeBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  billModeBadgeDue: {
    backgroundColor: '#FEF3C7',
  },
  billModeBadgePaid: {
    backgroundColor: '#DCFCE7',
  },
  billModeBadgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  billModeTextDue: {
    color: '#B45309',
  },
  billModeTextPaid: {
    color: '#15803D',
  },
});
