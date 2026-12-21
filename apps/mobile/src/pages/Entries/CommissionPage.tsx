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
  sanitizeAmountInput,
  sortEntriesNewestFirst,
  formatCommissionNarration,
} from '../../finance';
import { today } from '../../forms';
import { showToast } from '../../context/ToastContext';

export interface CommissionPageProps {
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

type DropdownKind = 'SUPPLIER';

interface AnchorRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function CommissionPage({
  data,
  busy,
  onBack,
  onSave,
  onRefresh,
  refreshing = false,
  onOpenProfile,
  siteId: initialSiteId,
}: CommissionPageProps) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();

  const activeSuppliers = useMemo(
    () =>
      (data.suppliers || [])
        .filter((s) => s.active !== false)
        .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''))),
    [data.suppliers]
  );

  const [formSiteId] = useState<string>(
    initialSiteId || (data.sites[0]?.id ? String(data.sites[0].id) : '')
  );
  const initialSupplier = activeSuppliers[0] || null;
  const initialCommType =
    (initialSupplier?.commission_type ?? initialSupplier?.commissionType) === 'PERCENT'
      ? 'PERCENT'
      : 'FIXED';
  const initialCommDir =
    (initialSupplier?.commission_direction ?? initialSupplier?.commissionDirection) === 'RECEIVE'
      ? 'RECEIVE'
      : 'PAY';
  const initialCommVal = Number(
    initialSupplier?.commission_value ?? initialSupplier?.commissionValue ?? 0
  );

  const [formSupplierId, setFormSupplierId] = useState<string>(() =>
    initialSupplier?.id ? String(initialSupplier.id) : 'CUSTOM'
  );
  const [customParty, setCustomParty] = useState('');
  const [formDate, setFormDate] = useState(today());
  const [commType, setCommType] = useState<'PERCENT' | 'FIXED'>(initialCommType);
  const [commDirection, setCommDirection] = useState<'PAY' | 'RECEIVE'>(initialCommDir);
  const [commRateInput, setCommRateInput] = useState(() =>
    initialCommType === 'PERCENT' && initialCommVal > 0 ? String(initialCommVal) : ''
  );
  const [commBaseAmount, setCommBaseAmount] = useState('');
  const [invoiceNo, setInvoiceNo] = useState('');
  const [formNotes, setFormNotes] = useState('');

  // Floating Dropdown & Calendar State
  const [openDropdown, setOpenDropdown] = useState<DropdownKind | null>(null);
  const [supplierSearch, setSupplierSearch] = useState('');
  const [dropdownAnchor, setDropdownAnchor] = useState<AnchorRect | null>(null);
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);

  const supplierTriggerRef = useRef<View>(null);

  useEffect(() => {
    if (openDropdown !== 'SUPPLIER') {
      setSupplierSearch('');
    }
  }, [openDropdown]);

  const filteredSuppliers = useMemo(() => {
    const q = supplierSearch.trim().toLowerCase();
    if (!q) return activeSuppliers;
    return activeSuppliers.filter(
      (s) =>
        (s.name || '').toLowerCase().includes(q) ||
        String(s.phone || '').toLowerCase().includes(q)
    );
  }, [activeSuppliers, supplierSearch]);

  const selectedSupplier = useMemo(
    () =>
      formSupplierId && formSupplierId !== 'CUSTOM'
        ? activeSuppliers.find((s) => s.id === formSupplierId) || null
        : null,
    [activeSuppliers, formSupplierId]
  );

  const computedCommissionRupees = useMemo(() => {
    const val = Number(commRateInput || 0);
    if (!Number.isFinite(val) || val <= 0) return 0;
    if (commType === 'FIXED') return Math.round(val * 100) / 100;
    const base = Number(commBaseAmount || 0);
    if (!Number.isFinite(base) || base <= 0) return 0;
    return Math.round(((base * val) / 100) * 100) / 100;
  }, [commType, commRateInput, commBaseAmount]);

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
    const cType = sup.commission_type ?? sup.commissionType;
    const cVal = Number(sup.commission_value ?? sup.commissionValue ?? 0);
    const cDir = (sup.commission_direction ?? sup.commissionDirection) === 'RECEIVE' ? 'RECEIVE' : 'PAY';
    setCommType(cType === 'PERCENT' ? 'PERCENT' : 'FIXED');
    setCommDirection(cDir);
    setCommRateInput(cType === 'PERCENT' && cVal > 0 ? String(cVal) : '');
    setCommBaseAmount('');
    setOpenDropdown(null);
  };

  const handleSave = async () => {
    if (busy) return;
    if (!formSiteId) {
      showToast('Please select a work site', 'e');
      return;
    }
    const resolvedParty = selectedSupplier ? selectedSupplier.name : customParty.trim();
    if (!resolvedParty) {
      showToast('Please select a supplier or enter party name', 'e');
      return;
    }
    if (computedCommissionRupees <= 0) {
      showToast(
        commType === 'PERCENT'
          ? 'Enter valid bill amount and percentage'
          : 'Enter a valid commission amount',
        'e'
      );
      return;
    }

    const rateLabel =
      commType === 'PERCENT'
        ? `${commRateInput}% on ₹${commBaseAmount}`
        : `Fixed ₹${commRateInput}`;

    const ok = await onSave({
      site_id: formSiteId,
      supplier_id: selectedSupplier ? String(selectedSupplier.id) : '',
      date: formDate,
      party: resolvedParty,
      amount: String(computedCommissionRupees),
      mode: 'RECORD',
      reference: invoiceNo.trim(),
      description: formNotes.trim() || `Commission (${rateLabel})`,
      commission_type: commType,
      commission_rate: commRateInput,
      commission_direction: commDirection,
    });

    if (ok !== false) {
      setCommBaseAmount('');
      setInvoiceNo('');
      if (commType === 'FIXED') setCommRateInput('');
      setFormNotes('');
    }
  };

  const recentCommissions = useMemo(
    () =>
      sortEntriesNewestFirst(
        (data.entries || []).filter((e) => !e.voided_at && e.kind === 'COMMISSION')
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
        title="Commission"
        subtitle="Record payable or receivable commission"
        icon="pricetag"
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
            {/* Row 1: Supplier / Party + Date */}
            <View style={styles.fieldGroup}>
              <View style={styles.twoColRow}>
                <View style={styles.flexCol}>
                  <Text style={styles.fieldLabel}>
                    Supplier / Party <Text style={styles.requiredStar}>*</Text>
                  </Text>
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
                      style={[
                        styles.selectText,
                        !selectedSupplier && formSupplierId !== 'CUSTOM' && { color: '#94A3B8' },
                      ]}
                      numberOfLines={1}
                    >
                      {selectedSupplier ? selectedSupplier.name : 'Other / Custom Party'}
                    </Text>
                    <AppIcon
                      name={openDropdown === 'SUPPLIER' ? 'chevron-up' : 'chevron-down'}
                      size={14}
                      color="#64748B"
                    />
                  </Pressable>
                </View>

                <View style={styles.flexCol}>
                  <Text style={styles.fieldLabel}>
                    Date <Text style={styles.requiredStar}>*</Text>
                  </Text>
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

              {formSupplierId === 'CUSTOM' ? (
                <View style={[styles.inputBox, { marginTop: 6 }]}>
                  <AppIcon name="person-outline" size={15} color="#64748B" />
                  <TextInput
                    value={customParty}
                    onChangeText={setCustomParty}
                    placeholder="Enter supplier or agent name..."
                    placeholderTextColor="#94A3B8"
                    style={styles.textInput}
                  />
                </View>
              ) : null}
            </View>

            {/* Row 3 & 4: Commission Type & Direction (only for Other / Custom Party) */}
            {formSupplierId === 'CUSTOM' ? (
              <>
                {/* Row 3: Commission Type */}
                <View style={styles.fieldGroup}>
                  <Text style={styles.fieldLabel}>Commission Type</Text>
                  <View style={styles.segmentTrack}>
                    <Pressable
                      onPress={() => setCommType('PERCENT')}
                      style={[styles.segmentBtn, commType === 'PERCENT' && styles.segmentBtnActive]}
                    >
                      <Text
                        style={[
                          styles.segmentBtnText,
                          commType === 'PERCENT' && styles.segmentBtnTextActive,
                        ]}
                      >
                        % Percentage
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => setCommType('FIXED')}
                      style={[styles.segmentBtn, commType === 'FIXED' && styles.segmentBtnActive]}
                    >
                      <Text
                        style={[
                          styles.segmentBtnText,
                          commType === 'FIXED' && styles.segmentBtnTextActive,
                        ]}
                      >
                        ₹ Fixed Amount
                      </Text>
                    </Pressable>
                  </View>
                </View>

                {/* Row 4: Direction */}
                <View style={styles.fieldGroup}>
                  <Text style={styles.fieldLabel}>Direction</Text>
                  <View style={styles.twoColRow}>
                    <Pressable
                      onPress={() => setCommDirection('PAY')}
                      style={[
                        styles.dirBtn,
                        commDirection === 'PAY' && styles.dirBtnPayActive,
                      ]}
                    >
                      <AppIcon
                        name="arrow-up-circle"
                        size={15}
                        color={commDirection === 'PAY' ? '#DC2626' : '#94A3B8'}
                      />
                      <Text
                        style={[
                          styles.dirBtnText,
                          commDirection === 'PAY' && { color: '#DC2626', fontWeight: '800' },
                        ]}
                      >
                        Pay
                      </Text>
                    </Pressable>

                    <Pressable
                      onPress={() => setCommDirection('RECEIVE')}
                      style={[
                        styles.dirBtn,
                        commDirection === 'RECEIVE' && styles.dirBtnRecActive,
                      ]}
                    >
                      <AppIcon
                        name="arrow-down-circle"
                        size={15}
                        color={commDirection === 'RECEIVE' ? '#15803D' : '#94A3B8'}
                      />
                      <Text
                        style={[
                          styles.dirBtnText,
                          commDirection === 'RECEIVE' && { color: '#15803D', fontWeight: '800' },
                        ]}
                      >
                        Receive
                      </Text>
                    </Pressable>
                  </View>
                </View>
              </>
            ) : null}

            {/* Row 5: Invoice No. + Amount (same row) */}
            {commType === 'PERCENT' ? (
              <>
                <View style={styles.twoColRow}>
                  <View style={styles.flexCol}>
                    <Text style={styles.fieldLabel}>Invoice No.</Text>
                    <View style={styles.inputBox}>
                      <AppIcon name="receipt-outline" size={14} color="#64748B" />
                      <TextInput
                        value={invoiceNo}
                        onChangeText={setInvoiceNo}
                        placeholder="INV-101"
                        placeholderTextColor="#94A3B8"
                        style={styles.textInput}
                      />
                    </View>
                  </View>

                  <View style={styles.flexCol}>
                    <Text style={styles.fieldLabel}>
                      Bill Amount (₹) <Text style={styles.requiredStar}>*</Text>
                    </Text>
                    <View style={styles.inputBox}>
                      <Text style={styles.prefix}>₹</Text>
                      <TextInput
                        value={commBaseAmount}
                        onChangeText={(v) => setCommBaseAmount(sanitizeAmountInput(v))}
                        placeholder="10000"
                        placeholderTextColor="#94A3B8"
                        keyboardType="decimal-pad"
                        style={styles.textInput}
                      />
                    </View>
                  </View>
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={styles.fieldLabel}>
                    Rate (%) <Text style={styles.requiredStar}>*</Text>
                  </Text>
                  <View style={styles.inputBox}>
                    <Text style={styles.prefix}>%</Text>
                    <TextInput
                      value={commRateInput}
                      onChangeText={(v) => setCommRateInput(sanitizeAmountInput(v))}
                      placeholder="5"
                      placeholderTextColor="#94A3B8"
                      keyboardType="decimal-pad"
                      style={styles.textInput}
                    />
                  </View>
                </View>
              </>
            ) : (
              <View style={styles.twoColRow}>
                <View style={styles.flexCol}>
                  <Text style={styles.fieldLabel}>Invoice No.</Text>
                  <View style={styles.inputBox}>
                    <AppIcon name="receipt-outline" size={14} color="#64748B" />
                    <TextInput
                      value={invoiceNo}
                      onChangeText={setInvoiceNo}
                      placeholder="INV-101"
                      placeholderTextColor="#94A3B8"
                      style={styles.textInput}
                    />
                  </View>
                </View>

                <View style={styles.flexCol}>
                  <Text style={styles.fieldLabel}>
                    Amount (₹) <Text style={styles.requiredStar}>*</Text>
                  </Text>
                  <View style={styles.inputBox}>
                    <Text style={styles.prefix}>₹</Text>
                    <TextInput
                      value={commRateInput}
                      onChangeText={(v) => setCommRateInput(sanitizeAmountInput(v))}
                      placeholder="500"
                      placeholderTextColor="#94A3B8"
                      keyboardType="decimal-pad"
                      style={styles.textInput}
                    />
                  </View>
                </View>
              </View>
            )}

            {computedCommissionRupees > 0 ? (
              <View style={styles.commPreviewPill}>
                <Text style={styles.commPreviewLabel}>Total Commission</Text>
                <Text
                  style={[
                    styles.commPreviewText,
                    { color: commDirection === 'PAY' ? '#DC2626' : '#15803D' },
                  ]}
                >
                  ₹{computedCommissionRupees.toLocaleString('en-IN')}
                </Text>
              </View>
            ) : null}

            {/* Row 6: Remarks */}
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
                  <Text style={styles.saveBtnText}>Save Commission</Text>
                </>
              )}
            </Pressable>
          </Card>

          {/* Recent Commissions List (Top 5) */}
          {recentCommissions.length > 0 ? (
            <View style={styles.recentSection}>
              <Text style={styles.recentHeading}>
                Recent Commissions ({recentCommissions.length})
              </Text>
              {recentCommissions.map((item) => {
                const siteName =
                  data.sites.find((s) => s.id === (item.site_id || item.siteId))?.name || 'Site';
                const partyName = item.party || 'Party';
                const isPay =
                  String(item.commission_direction || item.commissionDirection || 'RECEIVE').toUpperCase() ===
                  'PAY';
                const cleanNote = formatCommissionNarration(item);

                return (
                  <Card key={item.id} style={styles.recentCard}>
                    <View style={styles.recentTopRow}>
                      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                        <View style={styles.recentMetaRow}>
                          <Text style={styles.recentDate}>{formatDateLabel(item.date)}</Text>
                          <View
                            style={[
                              styles.dirBadge,
                              { backgroundColor: isPay ? '#FEE2E2' : '#DCFCE7' },
                            ]}
                          >
                            <Text
                              style={[
                                styles.dirBadgeText,
                                { color: isPay ? '#DC2626' : '#15803D' },
                              ]}
                            >
                              {isPay ? 'Pay' : 'Receive'}
                            </Text>
                          </View>
                        </View>
                        <Text style={styles.recentParty} numberOfLines={1}>
                          {partyName} • {siteName}
                        </Text>
                      </View>

                      <View style={styles.recentRightCol}>
                        <Text
                          style={[
                            styles.recentAmt,
                            { color: isPay ? '#DC2626' : '#15803D' },
                          ]}
                          numberOfLines={1}
                        >
                          {isPay ? '-' : '+'} {money(item.amount)}
                        </Text>
                        <View style={styles.modeBadge}>
                          <Text style={styles.modeBadgeText}>RECORD</Text>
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
            {openDropdown === 'SUPPLIER' ? (
              <>
                {activeSuppliers.length > 0 ? (
                  <DropdownSearchInput
                    value={supplierSearch}
                    onChangeText={setSupplierSearch}
                    placeholder="Search supplier..."
                  />
                ) : null}
                <ScrollView style={{ maxHeight: 210 }} nestedScrollEnabled keyboardShouldPersistTaps="handled">
                  {filteredSuppliers.map((sup) => {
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
                  })}
                  <Pressable
                    onPress={() => {
                      setFormSupplierId('CUSTOM');
                      setOpenDropdown(null);
                    }}
                    style={[
                      styles.dropdownItem,
                      formSupplierId === 'CUSTOM' && styles.dropdownItemSelected,
                    ]}
                  >
                    <Text
                      style={[
                        styles.dropdownItemText,
                        formSupplierId === 'CUSTOM' && styles.dropdownItemTextSelected,
                      ]}
                    >
                      Other / Custom Party
                    </Text>
                    {formSupplierId === 'CUSTOM' ? (
                      <AppIcon name="checkmark" size={16} color="#1D4ED8" />
                    ) : null}
                  </Pressable>
                </ScrollView>
              </>
            ) : null}
          </View>
        </View>
      </Modal>

      {isCalendarOpen ? (
        <CalendarPickerModal
          visible={isCalendarOpen}
          title="Select Date"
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
  fieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  requiredStar: {
    color: '#DC2626',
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
  segmentTrack: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: 10,
    padding: 3,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : {}),
  },
  segmentBtnActive: {
    backgroundColor: '#FFFFFF',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 2,
    elevation: 1,
  },
  segmentBtnText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#64748B',
  },
  segmentBtnTextActive: {
    color: '#1D4ED8',
    fontWeight: '800',
  },
  dirBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 40,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : {}),
  },
  dirBtnPayActive: {
    borderColor: '#FCA5A5',
    backgroundColor: '#FEF2F2',
  },
  dirBtnRecActive: {
    borderColor: '#86EFAC',
    backgroundColor: '#F0FDF4',
  },
  dirBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#475569',
  },
  commPreviewPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  commPreviewLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#475569',
  },
  commPreviewText: {
    fontSize: 15,
    fontWeight: '900',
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
  dirBadge: {
    paddingHorizontal: 7,
    paddingVertical: 1.5,
    borderRadius: 5,
  },
  dirBadgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  recentRightCol: {
    alignItems: 'flex-end',
    gap: 3,
    flexShrink: 0,
  },
  recentAmt: {
    fontSize: 14,
    fontWeight: '900',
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
  emptyDropdownText: {
    padding: 14,
    fontSize: 13,
    color: '#64748B',
    textAlign: 'center',
  },
});
