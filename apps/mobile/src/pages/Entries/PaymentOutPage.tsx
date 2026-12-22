import React, { useState, useMemo, useEffect, useRef } from 'react';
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
  useWindowDimensions,
} from 'react-native';
import { Picker } from '@react-native-picker/picker';
import { Colors } from '../../theme/colors';
import { AppIcon } from '../../components/icons/AppIcon';
import { Card } from '../../components/common/Card';
import { TopNavBar } from '../../components/common/TopNavBar';
import { CalendarPickerModal } from '../../components/common/CalendarPickerModal';
import { DropdownSearchInput } from '../../components/common/DropdownSearchInput';
import { Snapshot } from '../../types';
import { money, sanitizeAmountInput, sortByName } from '../../finance';
import { today } from '../../forms';
import { useLanguage } from '../../i18n';
import { showToast } from '../../context/ToastContext';

export interface PaymentOutPageProps {
  data: Snapshot;
  busy: boolean;
  error: string;
  onBack: () => void;
  onSave: (
    kind: 'WAGE_PAYMENT' | 'MATERIAL' | 'EXPENSE',
    values: Record<string, string>,
    workerId?: string
  ) => void;
  onRefresh?: () => void;
  refreshing?: boolean;
  onOpenProfile?: () => void;
  siteId?: string;
}

const PAYMENT_OPTIONS = [
  { key: 'UPI', label: 'UPI' },
  { key: 'BANK', label: 'Bank' },
  { key: 'CASH', label: 'Cash' },
  { key: 'CHEQUE', label: 'Cheque' },
  { key: 'ONLINE', label: 'Online' },
];

export function PaymentOutPage({
  data,
  busy,
  error,
  onBack,
  onSave,
  onRefresh,
  refreshing = false,
  onOpenProfile,
  siteId: initialSiteId,
}: PaymentOutPageProps) {
  const { t, lang } = useLanguage();

  // Form State
  const [formKind, setFormKind] = useState<'WAGE_PAYMENT' | 'MATERIAL' | 'EXPENSE'>('WAGE_PAYMENT');
  const [formSiteId, setFormSiteId] = useState<string>(
    initialSiteId || (data.sites[0]?.id ? String(data.sites[0].id) : '')
  );
  const [formWorkerId, setFormWorkerId] = useState<string>(
    data.workers[0]?.id ? String(data.workers[0].id) : ''
  );
  const [formParty, setFormParty] = useState('');
  const [formAmount, setFormAmount] = useState('');
  const [formDate, setFormDate] = useState(today());
  const [formMode, setFormMode] = useState('UPI');
  const [formRef, setFormRef] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const [workerMenuOpen, setWorkerMenuOpen] = useState(false);
  const [workerSearch, setWorkerSearch] = useState('');
  const [workerMenuAnchor, setWorkerMenuAnchor] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const workerTriggerRef = useRef<View | null>(null);

  useEffect(() => {
    if (!workerMenuOpen) {
      setWorkerSearch('');
    }
  }, [workerMenuOpen]);

  const filteredWorkers = useMemo(() => {
    const q = workerSearch.trim().toLowerCase();
    const sorted = sortByName(data.workers);
    if (!q) return sorted;
    return sorted.filter(
      (w) =>
        (w.name || '').toLowerCase().includes(q) ||
        (w.skill || '').toLowerCase().includes(q)
    );
  }, [data.workers, workerSearch]);

  const openWorkerMenu = () => {
    if (workerMenuOpen) {
      setWorkerMenuOpen(false);
      return;
    }
    const node = workerTriggerRef.current;
    if (node && typeof node.measureInWindow === 'function') {
      node.measureInWindow((x, y, width, height) => {
        if (width > 0) {
          setWorkerMenuAnchor({ x, y, width, height });
        } else {
          setWorkerMenuAnchor({
            x: 16,
            y: 160,
            width: Math.min(windowWidth - 32, 320),
            height: 42,
          });
        }
        setWorkerMenuOpen(true);
      });
    } else {
      setWorkerMenuAnchor({
        x: 16,
        y: 160,
        width: Math.min(windowWidth - 32, 320),
        height: 42,
      });
      setWorkerMenuOpen(true);
    }
  };

  const workerMenuPositionStyle = useMemo(() => {
    if (!workerMenuAnchor) return {};
    const maxMenuH = 280;
    const menuWidth = Math.min(windowWidth - 16, Math.max(workerMenuAnchor.width, 220));
    const spaceBelow = windowHeight - (workerMenuAnchor.y + workerMenuAnchor.height);
    const openUpward = spaceBelow < maxMenuH + 16 && workerMenuAnchor.y > spaceBelow;
    const preferredLeft =
      workerMenuAnchor.x + menuWidth <= windowWidth - 8
        ? workerMenuAnchor.x
        : workerMenuAnchor.x + workerMenuAnchor.width - menuWidth;
    const left = Math.max(8, Math.min(preferredLeft, windowWidth - menuWidth - 8));
    if (openUpward) {
      return {
        position: 'absolute' as const,
        bottom: Math.max(12, windowHeight - workerMenuAnchor.y + 4),
        left,
        width: menuWidth,
        maxHeight: Math.min(maxMenuH, Math.max(120, workerMenuAnchor.y - 16)),
      };
    }
    return {
      position: 'absolute' as const,
      top: workerMenuAnchor.y + workerMenuAnchor.height + 4,
      left,
      width: menuWidth,
      maxHeight: Math.min(maxMenuH, Math.max(120, spaceBelow - 16)),
    };
  }, [workerMenuAnchor, windowWidth, windowHeight]);

  const [isFormCalendarOpen, setIsFormCalendarOpen] = useState(false);
  const [localError, setLocalError] = useState('');

  const selectedSite = useMemo(
    () => data.sites.find((s) => s.id === formSiteId),
    [data.sites, formSiteId]
  );

  const selectedWorker = useMemo(
    () => data.workers.find((w) => w.id === formWorkerId),
    [data.workers, formWorkerId]
  );

  const handleSavePayment = () => {
    setLocalError('');
    if (!formSiteId) {
      showToast(lang === 'hi' ? 'कृपया साइट चुनें' : 'Please select a work site', 'e');
      return;
    }
    if (formKind === 'WAGE_PAYMENT' && !formWorkerId) {
      showToast(lang === 'hi' ? 'कृपया मजदूर (Labour) चुनें' : 'Please select a worker', 'e');
      return;
    }
    if (!formAmount || Number(formAmount) <= 0) {
      showToast(lang === 'hi' ? 'कृपया सही राशि भरें' : 'Please enter a valid amount', 'e');
      return;
    }

    const defaultDesc =
      formKind === 'WAGE_PAYMENT'
        ? 'Labour Wage Payment'
        : formKind === 'MATERIAL'
          ? 'Material Purchase'
          : 'Site Expense';
    const cleanDescription = formNotes.trim() || defaultDesc;

    const workerObj = data.workers.find((w) => w.id === formWorkerId);
    const partyName =
      formKind === 'WAGE_PAYMENT'
        ? workerObj?.name || 'Worker Wage'
        : formParty.trim() || (formKind === 'MATERIAL' ? 'Material Supplier' : 'Site Expense');

    onSave(
      formKind,
      {
        site_id: formSiteId,
        ...(formKind === 'WAGE_PAYMENT' ? { worker_id: formWorkerId } : {}),
        date: formDate,
        party: partyName,
        amount: formAmount.trim(),
        mode: formMode,
        reference: formRef.trim(),
        description: cleanDescription,
        unit: 'job',
        quantity: '1',
      },
      formKind === 'WAGE_PAYMENT' ? formWorkerId : undefined
    );

    // Reset Form
    setFormParty('');
    setFormAmount('');
    setFormRef('');
    setFormNotes('');
  };

  return (
    <View style={styles.pageWrapper}>
      {/* 1. TOP NAVIGATION BAR */}
      <TopNavBar
        title={lang === 'hi' ? 'पेमेंट रजिस्टर (पैसा दिया)' : 'Payment Out Register'}
        icon="arrow-up-circle"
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
          {/* Direct Payment Out Form Card */}
          <Card style={styles.inlineFormCard}>
            <View style={styles.formCardHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View style={styles.formHeaderIcon}>
                  <AppIcon name="arrow-up" size={18} color="#2563EB" />
                </View>
                <View>
                  <Text style={styles.formTitle}>
                    {lang === 'hi' ? 'नया भुगतान दर्ज करें (पैसा दिया)' : 'Record Payment Out'}
                  </Text>
                  <Text style={styles.formSubtitle}>
                    {lang === 'hi'
                      ? 'मजदूर भुगतान, मटेरियल बिल या साइट खर्च'
                      : 'Labour wage, material bill, or site expense'}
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

            {/* Form Fields */}
            <View style={styles.formBody}>
              {/* Payment Kind Tabs */}
              <View style={styles.kindSelectorRow}>
                <Pressable
                  onPress={() => setFormKind('WAGE_PAYMENT')}
                  style={[
                    styles.kindTab,
                    formKind === 'WAGE_PAYMENT' && styles.kindTabActive,
                  ]}
                >
                  <AppIcon
                    name="cash-outline"
                    size={14}
                    color={formKind === 'WAGE_PAYMENT' ? '#FFFFFF' : '#475569'}
                  />
                  <Text
                    style={[
                      styles.kindTabText,
                      formKind === 'WAGE_PAYMENT' && styles.kindTabTextActive,
                    ]}
                  >
                    {lang === 'hi' ? 'लेबर मजदूरी' : 'Labour Wage'}
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => setFormKind('MATERIAL')}
                  style={[
                    styles.kindTab,
                    formKind === 'MATERIAL' && styles.kindTabActive,
                  ]}
                >
                  <AppIcon
                    name="cube-outline"
                    size={14}
                    color={formKind === 'MATERIAL' ? '#FFFFFF' : '#475569'}
                  />
                  <Text
                    style={[
                      styles.kindTabText,
                      formKind === 'MATERIAL' && styles.kindTabTextActive,
                    ]}
                  >
                    {lang === 'hi' ? 'मटेरियल सप्लायर' : 'Material Bill'}
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => setFormKind('EXPENSE')}
                  style={[
                    styles.kindTab,
                    formKind === 'EXPENSE' && styles.kindTabActive,
                  ]}
                >
                  <AppIcon
                    name="receipt-outline"
                    size={14}
                    color={formKind === 'EXPENSE' ? '#FFFFFF' : '#475569'}
                  />
                  <Text
                    style={[
                      styles.kindTabText,
                      formKind === 'EXPENSE' && styles.kindTabTextActive,
                    ]}
                  >
                    {lang === 'hi' ? 'अन्य खर्च' : 'Site Expense'}
                  </Text>
                </Pressable>
              </View>

              {/* Site Selector (No cut lines) */}
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>
                  {lang === 'hi' ? 'कार्य स्थल (Work Site)' : 'Work Site'} <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text>
                </Text>
                <View style={styles.siteBoxContainer}>
                  <AppIcon name="business" size={16} color="#0284C7" />
                  <Text style={styles.siteBoxText} numberOfLines={1}>
                    {selectedSite
                      ? `🏢 ${selectedSite.name}`
                      : (lang === 'hi' ? 'साइट चुनें' : 'Select Work Site')}
                  </Text>
                  <AppIcon name="chevron-down" size={14} color="#64748B" />
                  <Picker
                    mode="dropdown"
                    selectedValue={formSiteId}
                    onValueChange={(val) => setFormSiteId(String(val))}
                    style={styles.pickerOverlay}
                    dropdownIconColor="transparent"
                  >
                    {sortByName(data.sites).map((s) => (
                      <Picker.Item
                        key={s.id}
                        label={`🏢 ${s.name}`}
                        value={s.id}
                      />
                    ))}
                  </Picker>
                </View>
              </View>

              {/* Worker / Party & Date Row */}
              <View style={styles.twoColRow}>
                {formKind === 'WAGE_PAYMENT' ? (
                  <View style={[styles.inputGroup, { flex: 1, minWidth: 0, width: '50%', maxWidth: '50%' }]}>
                    <Text style={styles.inputLabel}>
                      {lang === 'hi' ? 'मजदूर (Worker)' : 'Worker / Labour'} <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text>
                    </Text>
                    <Pressable
                      ref={workerTriggerRef}
                      onPress={openWorkerMenu}
                      style={[
                        styles.siteBoxContainer,
                        workerMenuOpen && { borderColor: '#2563EB', backgroundColor: '#FFFFFF' },
                        Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : null,
                      ]}
                    >
                      <AppIcon name="person" size={15} color="#16A34A" />
                      <Text style={styles.siteBoxText} numberOfLines={1}>
                        {selectedWorker
                          ? selectedWorker.name
                          : (lang === 'hi' ? 'मजदूर चुनें' : 'Select Worker')}
                      </Text>
                      <AppIcon
                        name={workerMenuOpen ? 'chevron-up' : 'chevron-down'}
                        size={13}
                        color="#64748B"
                      />
                    </Pressable>
                  </View>
                ) : (
                  <View style={[styles.inputGroup, { flex: 1, minWidth: 0, width: '50%', maxWidth: '50%' }]}>
                    <Text style={styles.inputLabel}>
                      {formKind === 'MATERIAL'
                        ? (lang === 'hi' ? 'सप्लायर / वेंडर' : 'Supplier Name')
                        : (lang === 'hi' ? 'खर्च का विवरण (Paid To)' : 'Paid To')}
                    </Text>
                    <TextInput
                      value={formParty}
                      onChangeText={setFormParty}
                      placeholder={
                        formKind === 'MATERIAL'
                          ? 'e.g. Sharma Cement'
                          : 'e.g. Tractor Diesel'
                      }
                      placeholderTextColor="#94A3B8"
                      style={styles.textInput}
                    />
                  </View>
                )}

                <View style={[styles.inputGroup, { flex: 1, minWidth: 0, width: '50%', maxWidth: '50%' }]}>
                  <Text style={styles.inputLabel}>
                    {lang === 'hi' ? 'भुगतान तारीख' : 'Payment Date'} <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text>
                  </Text>
                  <Pressable
                    onPress={() => setIsFormCalendarOpen(true)}
                    style={styles.datePickerBtn}
                  >
                    <Text style={styles.datePickerBtnText}>{formDate}</Text>
                    <AppIcon name="calendar" size={16} color="#2563EB" />
                  </Pressable>
                </View>
              </View>

              {/* Amount & Payment Mode Row (2 Cards Side by Side) */}
              <View style={styles.twoColRow}>
                {/* 1. Paid Amount Card */}
                <View style={[styles.inputGroup, { flex: 1, minWidth: 0, width: '50%', maxWidth: '50%' }]}>
                  <Text style={styles.inputLabel}>
                    {lang === 'hi' ? 'भुगतान राशि (₹)' : 'Paid Amount (₹)'} <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text>
                  </Text>
                  <View style={styles.amountBoxContainer}>
                    <Text style={styles.amountCurrencyPrefix}>₹</Text>
                    <TextInput
                      value={formAmount}
                      onChangeText={(val) => setFormAmount(sanitizeAmountInput(val))}
                      placeholder="5000"
                      keyboardType="numeric"
                      placeholderTextColor="#94A3B8"
                      style={styles.amountInput}
                    />
                  </View>
                </View>

                {/* 2. Payment Mode Dropdown Card (Vertical Scroll / Downward List) */}
                <View style={[styles.inputGroup, { flex: 1, minWidth: 0, width: '50%', maxWidth: '50%' }]}>
                  <Text style={styles.inputLabel}>
                    {lang === 'hi' ? 'भुगतान मोड' : 'Payment Mode'} <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text>
                  </Text>
                  <View style={styles.siteBoxContainer}>
                    <AppIcon
                      name={
                        formMode === 'CASH'
                          ? 'cash'
                          : formMode === 'BANK'
                            ? 'business'
                            : formMode === 'CHEQUE'
                              ? 'document-text'
                              : formMode === 'ONLINE'
                                ? 'globe'
                                : 'card'
                      }
                      size={16}
                      color="#2563EB"
                    />
                    <Text style={styles.siteBoxText} numberOfLines={1}>
                      {PAYMENT_OPTIONS.find((p) => p.key === formMode)?.label || formMode}
                    </Text>
                    <AppIcon name="chevron-down" size={14} color="#64748B" />
                    <Picker
                      mode="dropdown"
                      selectedValue={formMode}
                      onValueChange={(val) => setFormMode(String(val))}
                      style={styles.pickerOverlay}
                      dropdownIconColor="transparent"
                    >
                      {PAYMENT_OPTIONS.map((m) => (
                        <Picker.Item key={m.key} label={m.label} value={m.key} />
                      ))}
                    </Picker>
                  </View>
                </View>
              </View>

              {/* Reference & Notes */}
              <View style={styles.twoColRow}>
                <View style={[styles.inputGroup, { flex: 1, minWidth: 0, width: '50%', maxWidth: '50%' }]}>
                  <Text style={styles.inputLabel}>
                    {lang === 'hi' ? 'रेफरेंस / बिल नं' : 'Reference / Bill #'}
                  </Text>
                  <TextInput
                    value={formRef}
                    onChangeText={setFormRef}
                    placeholder="e.g. UTR-982312"
                    placeholderTextColor="#94A3B8"
                    style={styles.textInput}
                  />
                </View>
                <View style={[styles.inputGroup, { flex: 1, minWidth: 0, width: '50%', maxWidth: '50%' }]}>
                  <Text style={styles.inputLabel}>
                    {lang === 'hi' ? 'नोट्स / विवरण' : 'Notes / Remarks'}
                  </Text>
                  <TextInput
                    value={formNotes}
                    onChangeText={setFormNotes}
                    placeholder="e.g. Weekly wage advance"
                    placeholderTextColor="#94A3B8"
                    style={styles.textInput}
                  />
                </View>
              </View>

              {/* Action Buttons */}
              <View style={styles.formActionRow}>
                <Pressable
                  onPress={() => {
                    setFormParty('');
                    setFormAmount('');
                    setFormRef('');
                    setFormNotes('');
                    setLocalError('');
                  }}
                  style={styles.formCancelBtn}
                >
                  <Text style={styles.formCancelBtnText}>
                    {lang === 'hi' ? 'साफ़ करें' : 'Clear'}
                  </Text>
                </Pressable>

                <Pressable
                  onPress={handleSavePayment}
                  disabled={busy}
                  style={[styles.formSaveBtn, busy && { opacity: 0.6 }]}
                >
                  {busy ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <>
                      <AppIcon name="checkmark" size={16} color="#FFFFFF" />
                      <Text style={styles.formSaveBtnText}>
                        {lang === 'hi' ? 'भुगतान सेव करें' : 'Save Payment'}
                      </Text>
                    </>
                  )}
                </Pressable>
              </View>
            </View>
          </Card>
        </View>
      </ScrollView>

      {/* Form Date Picker Modal */}
      {isFormCalendarOpen && (
        <CalendarPickerModal
          visible={isFormCalendarOpen}
          title="Select Payment Date"
          selectedDate={formDate}
          onSelect={(d) => {
            if (d) setFormDate(d);
            setIsFormCalendarOpen(false);
          }}
          onClose={() => setIsFormCalendarOpen(false)}
        />
      )}

      {/* Anchored Searchable Worker Dropdown Modal */}
      <Modal
        transparent
        visible={workerMenuOpen}
        animationType="none"
        onRequestClose={() => setWorkerMenuOpen(false)}
      >
        <View style={styles.workerModalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setWorkerMenuOpen(false)}
          />
          <View style={[styles.workerDropdownCard, workerMenuPositionStyle]}>
            {data.workers.length === 0 ? (
              <Text style={styles.workerDropdownEmptyText}>
                {lang === 'hi' ? 'कोई मजदूर उपलब्ध नहीं है।' : 'No workers available.'}
              </Text>
            ) : (
              <>
                <DropdownSearchInput
                  value={workerSearch}
                  onChangeText={setWorkerSearch}
                  placeholder={lang === 'hi' ? 'मजदूर खोजें...' : 'Search worker...'}
                />
                {filteredWorkers.length === 0 ? (
                  <Text style={styles.workerDropdownEmptyText}>
                    {lang === 'hi' ? 'कोई मजदूर नहीं मिला।' : 'No matching worker found.'}
                  </Text>
                ) : (
                  <ScrollView
                    style={styles.workerDropdownScroll}
                    nestedScrollEnabled
                    keyboardShouldPersistTaps="handled"
                  >
                    {filteredWorkers.map((w) => {
                      const selected = w.id === formWorkerId;
                      return (
                        <Pressable
                          key={w.id}
                          onPress={() => {
                            setFormWorkerId(String(w.id));
                            setWorkerMenuOpen(false);
                          }}
                          style={[
                            styles.workerDropdownItem,
                            selected && styles.workerDropdownItemSelected,
                          ]}
                        >
                          <View style={styles.workerDropdownItemLeft}>
                            <AppIcon
                              name="person-outline"
                              size={15}
                              color={selected ? '#15803D' : '#64748B'}
                            />
                            <View style={{ flex: 1 }}>
                              <Text
                                style={[
                                  styles.workerDropdownItemText,
                                  selected && styles.workerDropdownItemTextSelected,
                                ]}
                                numberOfLines={1}
                              >
                                {w.name}
                              </Text>
                              {w.skill ? (
                                <Text style={styles.workerDropdownItemSub} numberOfLines={1}>
                                  {w.skill}
                                </Text>
                              ) : null}
                            </View>
                          </View>
                          {selected && <AppIcon name="checkmark" size={16} color="#15803D" />}
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                )}
              </>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  pageWrapper: { flex: 1, backgroundColor: '#F8FAFC' },
  root: { flex: 1 },
  scroll: { paddingBottom: 50 },
  container: { padding: 16, gap: 14, maxWidth: 960, width: '100%', alignSelf: 'center' },

  // Site Dropdown / Box with No Cut Lines
  siteBoxContainer: {
    height: 42,
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    position: 'relative',
    width: '100%',
    overflow: 'hidden',
  },
  siteBoxText: {
    flex: 1,
    flexShrink: 1,
    minWidth: 0,
    fontSize: 13,
    fontWeight: '600',
    color: '#0F172A',
    marginHorizontal: 6,
  },
  pickerOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    opacity: 0,
    width: '100%',
    height: '100%',
    maxWidth: '100%',
    zIndex: 10,
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },

  // Inline Form
  inlineFormCard: {
    padding: 16,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: '#BFDBFE',
    gap: 14,
  },
  formCardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  formHeaderIcon: { width: 34, height: 34, borderRadius: 8, backgroundColor: '#EFF6FF', alignItems: 'center', justifyContent: 'center' },
  formTitle: { fontSize: 15, fontWeight: '800', color: '#0F172A' },
  formSubtitle: { fontSize: 11, color: '#64748B' },
  formErrorBox: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#FEF2F2', padding: 8, borderRadius: 8 },
  formErrorText: { fontSize: 12, color: '#DC2626', fontWeight: '600' },
  formBody: { gap: 12 },
  kindSelectorRow: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: 10,
    padding: 3,
    gap: 4,
  },
  kindTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 8,
  },
  kindTabActive: {
    backgroundColor: '#2563EB',
    shadowColor: '#2563EB',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 2,
  },
  kindTabText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#475569',
  },
  kindTabTextActive: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  inputGroup: { gap: 4 },
  inputLabel: { fontSize: 11, fontWeight: '700', color: '#334155' },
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
  twoColRow: { flexDirection: 'row', gap: 10, width: '100%' },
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
  datePickerBtnText: { fontSize: 13, color: '#0F172A', fontWeight: '600' },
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
    color: '#2563EB',
  },
  amountInput: {
    flex: 1,
    height: 40,
    fontSize: 18,
    fontWeight: '800',
    color: '#2563EB',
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
  workerModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.14)',
  },
  workerDropdownCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    overflow: 'hidden',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.16,
    shadowRadius: 16,
    elevation: 10,
  },
  workerDropdownScroll: {
    maxHeight: 224,
  },
  workerDropdownEmptyText: {
    padding: 14,
    fontSize: 13,
    color: '#64748B',
    textAlign: 'center',
  },
  workerDropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    gap: 8,
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  workerDropdownItemSelected: {
    backgroundColor: '#F0FDF4',
  },
  workerDropdownItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  workerDropdownItemText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#0F172A',
  },
  workerDropdownItemTextSelected: {
    color: '#15803D',
    fontWeight: '700',
  },
  workerDropdownItemSub: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 1,
  },
});
