import React, { useState, useMemo, useRef, useEffect } from 'react';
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
  KeyboardAvoidingView,
  Keyboard,
  Modal,
  useWindowDimensions,
} from 'react-native';
import { Colors } from '../../theme/colors';
import { AppIcon } from '../../components/icons/AppIcon';
import { Card } from '../../components/common/Card';
import { TopNavBar } from '../../components/common/TopNavBar';
import { CalendarPickerModal } from '../../components/common/CalendarPickerModal';
import { DropdownSearchInput } from '../../components/common/DropdownSearchInput';
import { Snapshot } from '../../types';
import {
  money,
  supplierSummary,
  sanitizeAmountInput,
  sortEntriesNewestFirst,
  extractPaymentNarration,
  getPaymentModeVisual,
  sortByName,
} from '../../finance';
import { today } from '../../forms';
import { showToast } from '../../context/ToastContext';

export interface SupplierPaymentPageProps {
  data: Snapshot;
  busy: boolean;
  error: string;
  onBack: () => void;
  onSave: (values: Record<string, string>) => Promise<boolean> | void;
  onRefresh?: () => void;
  refreshing?: boolean;
  onOpenProfile?: () => void;
  siteId?: string;
}

type DropdownKind = 'SITE' | 'SUPPLIER' | 'MODE';

interface AnchorRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const PAYMENT_MODES = [
  { key: 'CASH', label: 'Cash', icon: 'cash-outline' },
  { key: 'UPI', label: 'UPI', icon: 'phone-portrait-outline' },
  { key: 'BANK', label: 'Bank', icon: 'business-outline' },
  { key: 'CHEQUE', label: 'Cheque', icon: 'receipt-outline' },
];

export function SupplierPaymentPage({
  data,
  busy,
  onBack,
  onSave,
  onRefresh,
  refreshing = false,
  onOpenProfile,
  siteId: initialSiteId,
}: SupplierPaymentPageProps) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();

  const sortedSuppliers = useMemo(
    () =>
      (data.suppliers || [])
        .filter((s) => s.active !== false)
        .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''))),
    [data.suppliers]
  );

  const [formSiteId, setFormSiteId] = useState<string>(
    initialSiteId || (data.sites[0]?.id ? String(data.sites[0].id) : '')
  );
  const [formSupplierId, setFormSupplierId] = useState<string>(() =>
    sortedSuppliers[0]?.id ? String(sortedSuppliers[0].id) : ''
  );
  const [formDate, setFormDate] = useState(today());
  const [formAmount, setFormAmount] = useState('');
  const [formMode, setFormMode] = useState('CASH');
  const [formRef, setFormRef] = useState('');
  const [formNotes, setFormNotes] = useState('');

  // Floating Dropdown & Calendar State
  const [openDropdown, setOpenDropdown] = useState<DropdownKind | null>(null);
  const [supplierSearch, setSupplierSearch] = useState('');
  const [dropdownAnchor, setDropdownAnchor] = useState<AnchorRect | null>(null);
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);

  const siteTriggerRef = useRef<View>(null);
  const supplierTriggerRef = useRef<View>(null);
  const modeTriggerRef = useRef<View>(null);

  useEffect(() => {
    if (openDropdown !== 'SUPPLIER') {
      setSupplierSearch('');
    }
  }, [openDropdown]);

  const filteredSuppliers = useMemo(() => {
    const q = supplierSearch.trim().toLowerCase();
    if (!q) return sortedSuppliers;
    return sortedSuppliers.filter(
      (s) =>
        (s.name || '').toLowerCase().includes(q) ||
        String(s.phone || '').toLowerCase().includes(q)
    );
  }, [sortedSuppliers, supplierSearch]);

  const selectedSite = useMemo(
    () => data.sites.find((s) => s.id === formSiteId),
    [data.sites, formSiteId]
  );

  const selectedSupplier = useMemo(
    () => sortedSuppliers.find((s) => s.id === formSupplierId) || null,
    [sortedSuppliers, formSupplierId]
  );

  const selectedSupplierBalance = useMemo(() => {
    if (!selectedSupplier) return 0;
    return supplierSummary(selectedSupplier, data.entries).balance;
  }, [selectedSupplier, data.entries]);

  const openMenu = (kind: DropdownKind, ref: React.RefObject<View | null>) => {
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
            y: 180,
            width: Math.min(windowWidth - 32, 340),
            height: 42,
          });
        }
        setOpenDropdown(kind);
      });
    } else {
      setDropdownAnchor({
        x: 16,
        y: 180,
        width: Math.min(windowWidth - 32, 340),
        height: 42,
      });
      setOpenDropdown(kind);
    }
  };

  const menuPositionStyle = useMemo(() => {
    if (!dropdownAnchor) return {};
    const maxMenuH = openDropdown === 'SUPPLIER' ? 270 : 210;
    const menuWidth = Math.min(windowWidth - 16, Math.max(dropdownAnchor.width, 220));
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
      top: dropdownAnchor.y + dropdownAnchor.height + 4,
      left,
      width: menuWidth,
      maxHeight: Math.min(maxMenuH, Math.max(120, spaceBelow - 16)),
    };
  }, [dropdownAnchor, openDropdown, windowHeight, windowWidth]);

  const handleSelectSupplier = (sup: any) => {
    setFormSupplierId(String(sup.id));
    setFormAmount('');
    setOpenDropdown(null);
  };

  const handleSave = async () => {
    if (busy) return;
    if (!formSiteId) {
      showToast('Please select a work site', 'e');
      return;
    }
    if (!selectedSupplier) {
      showToast('Please select a supplier', 'e');
      return;
    }
    const numAmt = Number(formAmount || 0);
    if (!Number.isFinite(numAmt) || numAmt <= 0) {
      showToast('Please enter a valid payment amount', 'e');
      return;
    }

    const ok = await onSave({
      site_id: formSiteId,
      supplier_id: String(selectedSupplier.id),
      date: formDate,
      party: selectedSupplier.name,
      amount: String(numAmt),
      mode: formMode,
      reference: formRef.trim(),
      description: formNotes.trim() || `Paid to ${selectedSupplier.name}`,
    });

    if (ok !== false) {
      setFormAmount('');
      setFormRef('');
      setFormNotes('');
    }
  };

  const recentSupplierPayments = useMemo(
    () =>
      sortEntriesNewestFirst(
        (data.entries || []).filter((e) => !e.voided_at && e.kind === 'SUPPLIER_PAYMENT')
      ).slice(0, 5),
    [data.entries]
  );

  const formatDateLabel = (raw: any) => {
    const ymd = String(raw || '').slice(0, 10);
    const [y, m, d] = ymd.split('-');
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    if (y && m && d) {
      const mName = months[Number(m) - 1] || m;
      return `${Number(d)} ${mName} ${y}`;
    }
    return ymd;
  };

  return (
    <KeyboardAvoidingView
      style={styles.pageWrapper}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <TopNavBar
        title="Supplier Payment"
        subtitle="Record bill payment or advance to supplier"
        icon="storefront"
        onBack={onBack}
        onRefresh={onRefresh}
        refreshing={refreshing}
        onOpenProfile={onOpenProfile}
      />

      <ScrollView
        style={styles.root}
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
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
          <Card style={styles.formCard}>
            {/* Row 1: Work Site + Date */}
            <View style={styles.twoColRow}>
              <View style={styles.flexCol}>
                <Text style={styles.fieldLabel}>Work Site <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
                <Pressable
                  ref={siteTriggerRef}
                  onPress={() => openMenu('SITE', siteTriggerRef)}
                  style={[
                    styles.selectBox,
                    openDropdown === 'SITE' && styles.selectBoxActive,
                  ]}
                >
                  <AppIcon name="business-outline" size={15} color="#2563EB" />
                  <Text
                    style={[styles.selectText, !selectedSite && { color: '#94A3B8' }]}
                    numberOfLines={1}
                  >
                    {selectedSite?.name || 'Select site'}
                  </Text>
                  <AppIcon
                    name={openDropdown === 'SITE' ? 'chevron-up' : 'chevron-down'}
                    size={14}
                    color="#64748B"
                  />
                </Pressable>
              </View>

              <View style={styles.flexCol}>
                <Text style={styles.fieldLabel}>Date <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
                <Pressable
                  onPress={() => {
                    setOpenDropdown(null);
                    setIsCalendarOpen(true);
                  }}
                  style={styles.selectBox}
                >
                  <AppIcon name="calendar-outline" size={15} color="#2563EB" />
                  <Text style={styles.selectText} numberOfLines={1}>
                    {formDate}
                  </Text>
                </Pressable>
              </View>
            </View>

            {/* Row 2: Supplier */}
            <View style={styles.fieldGroup}>
              <View style={styles.labelBalanceRow}>
                <Text style={styles.fieldLabel}>Supplier <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
                {selectedSupplier ? (
                  <Text
                    style={[
                      styles.balanceHintText,
                      {
                        color:
                          selectedSupplierBalance > 0
                            ? '#DC2626'
                            : selectedSupplierBalance < 0
                              ? '#15803D'
                              : '#64748B',
                      },
                    ]}
                  >
                    {selectedSupplierBalance > 0
                      ? `To Pay: ${money(selectedSupplierBalance)}`
                      : selectedSupplierBalance < 0
                        ? `Advance: ${money(Math.abs(selectedSupplierBalance))}`
                        : 'Settled'}
                  </Text>
                ) : null}
              </View>
              <Pressable
                ref={supplierTriggerRef}
                onPress={() => openMenu('SUPPLIER', supplierTriggerRef)}
                style={[
                  styles.selectBox,
                  openDropdown === 'SUPPLIER' && styles.selectBoxActive,
                ]}
              >
                <AppIcon name="storefront-outline" size={15} color="#2563EB" />
                <Text
                  style={[styles.selectText, !selectedSupplier && { color: '#94A3B8' }]}
                  numberOfLines={1}
                >
                  {selectedSupplier ? selectedSupplier.name : 'Select supplier'}
                </Text>
                <AppIcon
                  name={openDropdown === 'SUPPLIER' ? 'chevron-up' : 'chevron-down'}
                  size={14}
                  color="#64748B"
                />
              </Pressable>
            </View>

            {/* Row 3: Amount + Mode */}
            <View style={styles.twoColRow}>
              <View style={styles.flexCol}>
                <Text style={styles.fieldLabel}>Amount (₹) <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
                <View style={styles.inputBox}>
                  <Text style={styles.prefix}>₹</Text>
                  <TextInput
                    value={formAmount}
                    onChangeText={(v) => setFormAmount(sanitizeAmountInput(v))}
                    placeholder="0"
                    placeholderTextColor="#94A3B8"
                    keyboardType="decimal-pad"
                    style={styles.textInput}
                  />
                </View>
              </View>

              <View style={styles.flexCol}>
                <Text style={styles.fieldLabel}>Payment Mode <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
                <Pressable
                  ref={modeTriggerRef}
                  onPress={() => openMenu('MODE', modeTriggerRef)}
                  style={[
                    styles.selectBox,
                    openDropdown === 'MODE' && styles.selectBoxActive,
                  ]}
                >
                  <AppIcon name="wallet-outline" size={15} color="#16A34A" />
                  <Text style={styles.selectText} numberOfLines={1}>
                    {formMode}
                  </Text>
                  <AppIcon
                    name={openDropdown === 'MODE' ? 'chevron-up' : 'chevron-down'}
                    size={14}
                    color="#64748B"
                  />
                </Pressable>
              </View>
            </View>

            {/* Row 4: Reference + Notes */}
            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>Reference # / UTR (Optional)</Text>
              <View style={styles.inputBox}>
                <TextInput
                  value={formRef}
                  onChangeText={setFormRef}
                  placeholder="e.g. UPI Ref / Cheque No."
                  placeholderTextColor="#94A3B8"
                  style={styles.textInput}
                />
              </View>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>Remarks (Optional)</Text>
              <View style={styles.inputBox}>
                <TextInput
                  value={formNotes}
                  onChangeText={setFormNotes}
                  placeholder="Add note..."
                  placeholderTextColor="#94A3B8"
                  style={styles.textInput}
                />
              </View>
            </View>

            {/* Save Button */}
            <Pressable
              onPress={handleSave}
              disabled={busy}
              style={({ pressed }) => [
                styles.saveBtn,
                busy && { opacity: 0.65 },
                pressed && !busy && { opacity: 0.9 },
              ]}
            >
              {busy ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <AppIcon name="checkmark-circle" size={18} color="#FFFFFF" />
                  <Text style={styles.saveBtnText}>Save Payment</Text>
                </>
              )}
            </Pressable>
          </Card>

          {/* Recent Supplier Payments (Top 5) */}
          {recentSupplierPayments.length > 0 ? (
            <View style={styles.recentSection}>
              <Text style={styles.recentHeading}>
                Recent Supplier Payments ({recentSupplierPayments.length})
              </Text>
              {recentSupplierPayments.map((item) => {
                const siteName =
                  data.sites.find((s) => s.id === (item.site_id || item.siteId))?.name || 'Site';
                const supName =
                  data.suppliers?.find((s) => s.id === (item.supplier_id || item.supplierId))
                    ?.name ||
                  item.party ||
                  'Supplier';
                const modeLabel = String(item.mode || 'CASH').toUpperCase();
                const cleanRef = item.reference
                  ? String(item.reference).replace(/\[doc:[^\]]+\]/g, '').trim()
                  : '';
                const rawNarration = extractPaymentNarration(item.description, '');
                const remarkSegs = rawNarration
                  .split(/\s*•\s*/)
                  .map((s) => s.trim())
                  .filter(
                    (s) =>
                      s.length > 0 &&
                      !/^Payment for\s+/i.test(s) &&
                      !/^Qty:\s*/i.test(s) &&
                      !/^@\s*₹/i.test(s) &&
                      !/^Paid to\s+/i.test(s)
                  );
                const cleanNote = remarkSegs.join(' • ');

                return (
                  <Card key={item.id} style={styles.recentCard}>
                    <View style={styles.recentTopRow}>
                      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                        <View style={styles.recentMetaRow}>
                          <Text style={styles.recentDate}>{formatDateLabel(item.date)}</Text>
                          <View style={styles.paidBadge}>
                            <Text style={styles.paidBadgeText}>Paid</Text>
                          </View>
                          {cleanRef ? (
                            <View style={styles.refBadge}>
                              <Text style={styles.refBadgeText} numberOfLines={1}>
                                #{cleanRef}
                              </Text>
                            </View>
                          ) : null}
                        </View>
                        <Text style={styles.recentParty} numberOfLines={1}>
                          {supName} • {siteName}
                        </Text>
                      </View>

                      <View style={styles.recentRightCol}>
                        <Text style={styles.recentAmt} numberOfLines={1}>
                          - {money(item.amount)}
                        </Text>
                        <View style={styles.modeBadge}>
                          <Text style={styles.modeBadgeText}>{modeLabel}</Text>
                        </View>
                      </View>
                    </View>

                    {cleanNote ? (
                      <View style={styles.recentNoteBox}>
                        <Text style={styles.recentNote} numberOfLines={2}>
                          {cleanNote}
                        </Text>
                      </View>
                    ) : null}
                  </Card>
                );
              })}
            </View>
          ) : null}
        </View>
      </ScrollView>

      {/* Anchored Floating Dropdown Modal */}
      <Modal
        transparent
        visible={openDropdown !== null}
        animationType="none"
        onRequestClose={() => setOpenDropdown(null)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpenDropdown(null)} />
          <View style={[styles.dropdownCard, menuPositionStyle]}>
            {openDropdown === 'SITE' ? (
              <ScrollView style={{ maxHeight: 200 }} nestedScrollEnabled keyboardShouldPersistTaps="handled">
                {data.sites.length === 0 ? (
                  <Text style={styles.emptyDropdownText}>No sites available.</Text>
                ) : (
                  sortByName(data.sites).map((s) => {
                    const selected = s.id === formSiteId;
                    return (
                      <Pressable
                        key={s.id}
                        onPress={() => {
                          setFormSiteId(s.id);
                          setOpenDropdown(null);
                        }}
                        style={[styles.dropdownItem, selected && styles.dropdownItemSelected]}
                      >
                        <Text
                          style={[
                            styles.dropdownItemText,
                            selected && styles.dropdownItemTextSelected,
                          ]}
                          numberOfLines={1}
                        >
                          {s.name}
                        </Text>
                        {selected ? <AppIcon name="checkmark" size={16} color="#1D4ED8" /> : null}
                      </Pressable>
                    );
                  })
                )}
              </ScrollView>
            ) : null}

            {openDropdown === 'SUPPLIER' ? (
              <>
                {sortedSuppliers.length > 0 ? (
                  <DropdownSearchInput
                    value={supplierSearch}
                    onChangeText={setSupplierSearch}
                    placeholder="Search supplier..."
                  />
                ) : null}
                <ScrollView style={{ maxHeight: 210 }} nestedScrollEnabled keyboardShouldPersistTaps="handled">
                  {filteredSuppliers.length === 0 ? (
                    <Text style={styles.emptyDropdownText}>No suppliers found.</Text>
                  ) : (
                    filteredSuppliers.map((sup) => {
                      const selected = sup.id === formSupplierId;
                      return (
                        <Pressable
                          key={sup.id}
                          onPress={() => handleSelectSupplier(sup)}
                          style={[styles.dropdownItem, selected && styles.dropdownItemSelected]}
                        >
                          <Text
                            style={[
                              styles.dropdownItemText,
                              selected && styles.dropdownItemTextSelected,
                            ]}
                            numberOfLines={1}
                          >
                            {sup.name}
                          </Text>
                          {selected ? <AppIcon name="checkmark" size={16} color="#1D4ED8" /> : null}
                        </Pressable>
                      );
                    })
                  )}
                </ScrollView>
              </>
            ) : null}

            {openDropdown === 'MODE' ? (
              <View>
                {PAYMENT_MODES.map((m) => {
                  const selected = m.key === formMode;
                  return (
                    <Pressable
                      key={m.key}
                      onPress={() => {
                        setFormMode(m.key);
                        setOpenDropdown(null);
                      }}
                      style={[styles.dropdownItem, selected && styles.dropdownItemSelected]}
                    >
                      <Text
                        style={[
                          styles.dropdownItemText,
                          selected && styles.dropdownItemTextSelected,
                        ]}
                      >
                        {m.label}
                      </Text>
                      {selected ? <AppIcon name="checkmark" size={16} color="#1D4ED8" /> : null}
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
          </View>
        </View>
      </Modal>

      {isCalendarOpen ? (
        <CalendarPickerModal
          visible={isCalendarOpen}
          title="Select Payment Date"
          selectedDate={formDate}
          onSelect={(d) => {
            if (d) setFormDate(d);
            setIsCalendarOpen(false);
          }}
          onClose={() => setIsCalendarOpen(false)}
        />
      ) : null}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  pageWrapper: { flex: 1, backgroundColor: '#F8FAFC' },
  root: { flex: 1 },
  scroll: { paddingBottom: 60 },
  container: {
    padding: 16,
    gap: 14,
    maxWidth: 720,
    width: '100%',
    alignSelf: 'center',
  },
  formCard: {
    padding: 16,
    gap: 13,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  twoColRow: {
    flexDirection: 'row',
    gap: 10,
  },
  flexCol: {
    flex: 1,
    minWidth: 0,
    gap: 5,
  },
  fieldGroup: {
    gap: 5,
  },
  labelBalanceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  balanceHintText: {
    fontSize: 11.5,
    fontWeight: '800',
  },
  selectBox: {
    height: 42,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    backgroundColor: '#F8FAFC',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    gap: 7,
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : {}),
  },
  selectBoxActive: {
    borderColor: '#2563EB',
    backgroundColor: '#FFFFFF',
  },
  selectText: {
    flex: 1,
    minWidth: 0,
    fontSize: 13.5,
    fontWeight: '600',
    color: '#0F172A',
  },
  inputBox: {
    height: 42,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    gap: 6,
  },
  prefix: {
    fontSize: 14,
    fontWeight: '800',
    color: '#2563EB',
  },
  textInput: {
    flex: 1,
    minWidth: 0,
    height: 40,
    fontSize: 14,
    fontWeight: '600',
    color: '#0F172A',
    padding: 0,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
  saveBtn: {
    height: 44,
    borderRadius: 11,
    backgroundColor: '#1E3A8A',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    marginTop: 2,
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : {}),
  },
  saveBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  recentSection: {
    gap: 8,
  },
  recentHeading: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0F172A',
    paddingHorizontal: 2,
  },
  recentCard: {
    padding: 11,
    gap: 6,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  recentTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  recentParty: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  recentMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  recentDate: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#64748B',
  },
  paidBadge: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 7,
    paddingVertical: 1.5,
    borderRadius: 5,
  },
  paidBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#15803D',
  },
  refBadge: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 5,
  },
  refBadgeText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#475569',
  },
  recentRightCol: {
    alignItems: 'flex-end',
    gap: 3,
    flexShrink: 0,
  },
  recentAmt: {
    fontSize: 14,
    fontWeight: '900',
    color: '#DC2626',
  },
  modeBadge: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 5,
  },
  modeBadgeText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#475569',
  },
  recentNoteBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 7,
    borderWidth: 1,
    borderColor: '#F1F5F9',
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  recentNote: {
    fontSize: 11.5,
    fontWeight: '500',
    color: '#334155',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.14)',
  },
  dropdownCard: {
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
  dropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    gap: 8,
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : {}),
  },
  dropdownItemSelected: {
    backgroundColor: '#EFF6FF',
  },
  dropdownItemText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: '#0F172A',
    flex: 1,
  },
  dropdownItemTextSelected: {
    color: '#1D4ED8',
    fontWeight: '700',
  },
  dropdownBalText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  emptyDropdownText: {
    padding: 14,
    fontSize: 13,
    color: '#64748B',
    textAlign: 'center',
  },
});
