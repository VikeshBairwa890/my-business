import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  Pressable,
  StyleSheet,
  Linking,
  Modal,
  TextInput,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { AppIcon } from '../../components/icons/AppIcon';
import { TopNavBar } from '../../components/common/TopNavBar';
import { CalendarPickerModal } from '../../components/common/CalendarPickerModal';
import { Row, Snapshot } from '../../types';
import {
  money,
  supplierSummary,
  sortEntriesNewestFirst,
  extractPaymentNarration,
  sanitizeAmountInput,
} from '../../finance';
import { today } from '../../forms';
import { showToast } from '../../context/ToastContext';

export interface SupplierDetailPageProps {
  supplier: Row;
  data: Snapshot;
  busy: boolean;
  onBack: () => void;
  onEdit: (supplier: Row) => void;
  onSaveEntry: (kind: string, values: Record<string, string>) => Promise<boolean> | void;
}

const CATEGORY_LABELS: Record<string, string> = {
  MATERIAL: 'Material Supplier',
  AGENT: 'Agent / Broker',
  BOTH: 'Supplier & Agent',
};

const PAY_MODES = ['CASH', 'UPI', 'BANK', 'CHEQUE'];

export function SupplierDetailPage({
  supplier,
  data,
  busy,
  onBack,
  onEdit,
  onSaveEntry,
}: SupplierDetailPageProps) {
  const summary = useMemo(
    () => supplierSummary(supplier, data.entries),
    [supplier, data.entries]
  );

  // Quick Action Modals: 'PAYMENT' | 'COMMISSION' | null
  const [actionModal, setActionModal] = useState<'PAYMENT' | 'COMMISSION' | null>(null);
  const [siteId, setSiteId] = useState<string>(data.sites[0]?.id || '');
  const [date, setDate] = useState(today());
  const [amountInput, setAmountInput] = useState('');
  const [mode, setMode] = useState('CASH');
  const [notes, setNotes] = useState('');
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);

  // Commission Modal Specifics
  const [commType, setCommType] = useState<'PERCENT' | 'FIXED'>(
    (supplier.commission_type ?? supplier.commissionType) === 'PERCENT' ? 'PERCENT' : 'FIXED'
  );
  const [commDirection, setCommDirection] = useState<'RECEIVE' | 'PAY'>(
    ((supplier.commission_direction ?? supplier.commissionDirection) as any) || 'PAY'
  );
  const [commRateInput, setCommRateInput] = useState(() => {
    const t = supplier.commission_type ?? supplier.commissionType;
    const v = Number(supplier.commission_value ?? supplier.commissionValue ?? 0);
    if (t === 'PERCENT' && v > 0) return String(v);
    if (t === 'FIXED' && v > 0) return String(v / 100);
    return '';
  });
  const [commBaseAmount, setCommBaseAmount] = useState('');

  const selectedSite = useMemo(
    () => data.sites.find((s) => s.id === siteId),
    [data.sites, siteId]
  );

  const openPaymentModal = () => {
    setSiteId(data.sites[0]?.id || '');
    setDate(today());
    const balRupees = summary.balance > 0 ? summary.balance / 100 : 0;
    setAmountInput(balRupees > 0 ? (Number.isInteger(balRupees) ? String(balRupees) : balRupees.toFixed(2)) : '');
    setMode('CASH');
    setNotes('');
    setActionModal('PAYMENT');
  };

  const openCommissionModal = () => {
    const firstSite = data.sites[0];
    setSiteId(firstSite?.id || '');
    setDate(today());
    const cType = supplier.commission_type ?? supplier.commissionType;
    const cVal = Number(supplier.commission_value ?? supplier.commissionValue ?? 0);
    const cDir = (supplier.commission_direction ?? supplier.commissionDirection) === 'RECEIVE' ? 'RECEIVE' : 'PAY';
    setCommType(cType === 'PERCENT' ? 'PERCENT' : 'FIXED');
    setCommDirection(cDir);
    const rateStr =
      cType === 'PERCENT' && cVal > 0
        ? String(cVal)
        : cType === 'FIXED' && cVal > 0
          ? String(cVal / 100)
          : '';
    setCommRateInput(rateStr);
    const contractRupees = Number(firstSite?.contract_amount || 0) / 100;
    setCommBaseAmount(contractRupees > 0 ? String(contractRupees) : '');
    setNotes('');
    setActionModal('COMMISSION');
  };

  const computedCommissionRupees = useMemo(() => {
    const val = Number(commRateInput || 0);
    if (!Number.isFinite(val) || val <= 0) return 0;
    if (commType === 'FIXED') return Math.round(val * 100) / 100;
    const base = Number(commBaseAmount || 0);
    if (!Number.isFinite(base) || base <= 0) return 0;
    return Math.round(((base * val) / 100) * 100) / 100;
  }, [commType, commRateInput, commBaseAmount]);

  const handleSaveAction = async () => {
    if (busy) return;
    if (!siteId) {
      showToast('Please select a work site', 'e');
      return;
    }

    if (actionModal === 'PAYMENT') {
      const cleanAmt = amountInput.trim();
      if (!cleanAmt || Number(cleanAmt) <= 0) {
        showToast('Enter a valid payment amount', 'e');
        return;
      }
      const ok = await onSaveEntry('SUPPLIER_PAYMENT', {
        site_id: siteId,
        supplier_id: supplier.id,
        date,
        party: supplier.name,
        amount: cleanAmt,
        mode,
        reference: '',
        description: notes.trim() || `Payment to ${supplier.name}`,
      });
      if (ok !== false) setActionModal(null);
      return;
    }

    if (actionModal === 'COMMISSION') {
      if (computedCommissionRupees <= 0) {
        showToast(
          commType === 'PERCENT'
            ? 'Enter valid base amount and percentage'
            : 'Enter a valid commission amount',
          'e'
        );
        return;
      }
      const rateLabel =
        commType === 'PERCENT'
          ? `${commRateInput}% on ₹${commBaseAmount}`
          : `Fixed ₹${commRateInput}`;
      const ok = await onSaveEntry('COMMISSION', {
        site_id: siteId,
        supplier_id: supplier.id,
        date,
        party: supplier.name,
        amount: String(computedCommissionRupees),
        mode: 'RECORD',
        reference: '',
        description: notes.trim() || `Commission (${rateLabel})`,
        commission_type: commType,
        commission_rate: commRateInput,
        commission_direction: commDirection,
      });
      if (ok !== false) setActionModal(null);
    }
  };

  // Ledger entries for this supplier
  const ledgerRows = useMemo(() => {
    const sId = supplier.id;
    const sNameKey = String(supplier.name || '').trim().toLowerCase();
    const list = (data.entries || []).filter((e) => {
      if (e.voided_at || e.voidedAt) return false;
      const entrySupId = e.supplier_id || e.supplierId;
      if (entrySupId) return entrySupId === sId;
      return (
        ['MATERIAL', 'SUPPLIER_PAYMENT'].includes(e.kind) &&
        String(e.party || '').trim().toLowerCase() === sNameKey
      );
    });
    return sortEntriesNewestFirst(list);
  }, [data.entries, supplier.id, supplier.name]);

  const bal = summary.balance;
  const isPayable = bal > 0;
  const isReceivable = bal < 0;
  const balColor = isPayable ? '#DC2626' : isReceivable ? '#15803D' : '#475569';
  const balBg = isPayable ? '#FEF2F2' : isReceivable ? '#F0FDF4' : '#F8FAFC';
  const balBorder = isPayable ? '#FECACA' : isReceivable ? '#BBF7D0' : '#E2E8F0';

  const commRuleText = useMemo(() => {
    const ct = String(supplier.commission_type ?? supplier.commissionType ?? 'NONE');
    const cv = Number(supplier.commission_value ?? supplier.commissionValue ?? 0);
    const cd = String(supplier.commission_direction ?? supplier.commissionDirection ?? 'RECEIVE');
    if (ct === 'NONE' || cv <= 0) return null;
    const valStr = ct === 'PERCENT' ? `${cv}%` : money(cv);
    return `${valStr} • ${cd === 'PAY' ? 'Payable' : 'Receivable'}`;
  }, [supplier]);

  const handleCall = () => {
    const cleaned = String(supplier.phone || '').replace(/[^0-9+]/g, '');
    if (cleaned) Linking.openURL(`tel:${cleaned}`).catch(() => {});
  };

  return (
    <View style={styles.pageRoot}>
      <TopNavBar
        title="Supplier Ledger"
        onBack={onBack}
        actions={
          <Pressable
            onPress={() => onEdit(supplier)}
            style={styles.headerEditBtn}
            accessibilityLabel="Edit Supplier"
          >
            <AppIcon name="create-outline" size={16} color="#2563EB" />
            <Text style={styles.headerEditText}>Edit</Text>
          </Pressable>
        }
      />

      <ScrollView
        style={styles.scrollArea}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Hero Card */}
        <View style={styles.heroCard}>
          <View style={styles.heroTop}>
            <View style={styles.avatarBox}>
              <Text style={styles.avatarText}>
                {String(supplier.name || 'S').slice(0, 2).toUpperCase()}
              </Text>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.heroName} numberOfLines={1}>
                {supplier.name}
              </Text>
              {(supplier.shop_name || supplier.shopName) ? (
                <Text style={styles.heroShop} numberOfLines={1}>
                  {supplier.shop_name || supplier.shopName}
                </Text>
              ) : null}
              <View style={styles.heroBadgesRow}>
                <View style={styles.catBadge}>
                  <Text style={styles.catBadgeText}>
                    {CATEGORY_LABELS[supplier.category] || 'Supplier'}
                  </Text>
                </View>
                {commRuleText ? (
                  <View style={styles.commBadge}>
                    <Text style={styles.commBadgeText}>{commRuleText}</Text>
                  </View>
                ) : null}
                {supplier.phone ? (
                  <Pressable onPress={handleCall} style={styles.phoneBadge}>
                    <AppIcon name="call" size={11} color="#15803D" />
                    <Text style={styles.phoneBadgeText}>{supplier.phone}</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          </View>

          {/* Net Balance Highlight */}
          <View style={[styles.balanceStrip, { backgroundColor: balBg, borderColor: balBorder }]}>
            <View>
              <Text style={styles.balanceLabel}>
                {isPayable
                  ? 'Net Payable (Dena Hai)'
                  : isReceivable
                    ? 'Net Receivable (Lena Hai)'
                    : 'Account Status'}
              </Text>
              <Text style={[styles.balanceAmount, { color: balColor }]}>
                {bal === 0 ? 'Settled (₹0)' : money(Math.abs(bal))}
              </Text>
            </View>
            {summary.opening !== 0 ? (
              <Text style={styles.openingNote}>
                Opening: {summary.opening > 0 ? `+${money(summary.opening)}` : `-${money(Math.abs(summary.opening))}`}
              </Text>
            ) : null}
          </View>

          {/* Quick Actions */}
          <View style={styles.quickActionRow}>
            <Pressable onPress={openPaymentModal} style={styles.payActionBtn}>
              <AppIcon name="cash-outline" size={16} color="#FFFFFF" />
              <Text style={styles.payActionText}>Record Payment</Text>
            </Pressable>
            <Pressable onPress={openCommissionModal} style={styles.commActionBtn}>
              <AppIcon name="pricetag-outline" size={16} color="#1D4ED8" />
              <Text style={styles.commActionText}>+ Add Commission</Text>
            </Pressable>
          </View>
        </View>

        {/* 4 Summary Metrics */}
        <View style={styles.metricsCard}>
          <View style={styles.metricItem}>
            <Text style={styles.metricLabel}>Bills</Text>
            <Text style={[styles.metricValue, { color: '#D97706' }]}>
              {money(summary.billed)}
            </Text>
          </View>
          <View style={styles.metricDivider} />
          <View style={styles.metricItem}>
            <Text style={styles.metricLabel}>Paid</Text>
            <Text style={[styles.metricValue, { color: '#16A34A' }]}>
              {money(summary.paid)}
            </Text>
          </View>
          <View style={styles.metricDivider} />
          <View style={styles.metricItem}>
            <Text style={styles.metricLabel}>Commission</Text>
            <Text
              style={[
                styles.metricValue,
                {
                  color:
                    summary.netCommission > 0
                      ? '#DC2626'
                      : summary.netCommission < 0
                        ? '#15803D'
                        : '#475569',
                },
              ]}
            >
              {summary.netCommission === 0
                ? '₹0'
                : `${summary.netCommission > 0 ? '+' : '-'}${money(Math.abs(summary.netCommission))}`}
            </Text>
          </View>
        </View>

        {/* Ledger History */}
        <View style={styles.ledgerCard}>
          <View style={styles.ledgerHeader}>
            <Text style={styles.ledgerTitle}>Ledger Entries ({ledgerRows.length})</Text>
          </View>

          {ledgerRows.length === 0 ? (
            <View style={styles.emptyBox}>
              <AppIcon name="receipt-outline" size={28} color="#94A3B8" />
              <Text style={styles.emptyTitle}>No transactions yet</Text>
              <Text style={styles.emptySub}>
                Material bills, payments & commissions will show here
              </Text>
            </View>
          ) : (
            ledgerRows.map((e, idx) => {
              const sId = e.site_id || e.siteId;
              const siteName = data.sites.find((s) => s.id === sId)?.name || 'Site';
              const isPayment = e.kind === 'SUPPLIER_PAYMENT';
              const isComm = e.kind === 'COMMISSION';
              const commPay =
                isComm &&
                String(e.commission_direction || e.commissionDirection || 'RECEIVE') === 'PAY';
              const prefix = isPayment || (isComm && !commPay) ? '-' : '+';
              const amtColor = isPayment
                ? '#16A34A'
                : isComm
                  ? commPay
                    ? '#DC2626'
                    : '#0284C7'
                  : '#D97706';
              const badgeText = isPayment
                ? `Paid (${e.mode || 'CASH'})`
                : isComm
                  ? commPay
                    ? 'Commission (Pay +)'
                    : 'Commission (Rec -)'
                  : 'Material Bill (+)';

              return (
                <View
                  key={e.id}
                  style={[
                    styles.ledgerRow,
                    idx < ledgerRows.length - 1 && styles.ledgerRowBorder,
                  ]}
                >
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <Text style={styles.ledgerRowTitle} numberOfLines={1}>
                      {extractPaymentNarration(e.description, badgeText)}
                    </Text>
                    <Text style={styles.ledgerRowSub} numberOfLines={1}>
                      {String(e.date || '').slice(0, 10)} · {siteName} · {badgeText}
                    </Text>
                  </View>
                  <Text style={[styles.ledgerRowAmt, { color: amtColor }]}>
                    {prefix}
                    {money(e.amount)}
                  </Text>
                </View>
              );
            })
          )}
        </View>
      </ScrollView>

      {/* Quick Payment / Commission Modal */}
      <Modal
        transparent
        visible={actionModal !== null}
        animationType="fade"
        onRequestClose={() => setActionModal(null)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => !busy && setActionModal(null)}
          />
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {actionModal === 'COMMISSION'
                  ? 'Add Commission'
                  : 'Record Supplier Payment'}
              </Text>
              <Pressable onPress={() => setActionModal(null)} hitSlop={8}>
                <AppIcon name="close" size={20} color="#64748B" />
              </Pressable>
            </View>

            {/* Site Picker Pills / Scroll */}
            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>Work Site *</Text>
              {data.sites.length === 0 ? (
                <Text style={styles.emptySub}>Create a site first</Text>
              ) : (
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {data.sites.map((s) => {
                      const active = s.id === siteId;
                      return (
                        <Pressable
                          key={s.id}
                          onPress={() => {
                            setSiteId(s.id);
                            if (actionModal === 'COMMISSION' && commType === 'PERCENT') {
                              const cr = Number(s.contract_amount || 0) / 100;
                              if (cr > 0) setCommBaseAmount(String(cr));
                            }
                          }}
                          style={[styles.chipBtn, active && styles.chipBtnActive]}
                        >
                          <Text
                            style={[styles.chipText, active && styles.chipTextActive]}
                          >
                            {s.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </ScrollView>
              )}
            </View>

            {actionModal === 'PAYMENT' ? (
              <>
                <View style={styles.twoColRow}>
                  <View style={{ flex: 1, gap: 5 }}>
                    <Text style={styles.fieldLabel}>Amount (₹) *</Text>
                    <View style={styles.inputBox}>
                      <Text style={styles.prefix}>₹</Text>
                      <TextInput
                        value={amountInput}
                        onChangeText={(v) => setAmountInput(sanitizeAmountInput(v))}
                        placeholder="0"
                        keyboardType="decimal-pad"
                        style={styles.textInput}
                      />
                    </View>
                  </View>
                  <View style={{ flex: 1, gap: 5 }}>
                    <Text style={styles.fieldLabel}>Date *</Text>
                    <Pressable
                      onPress={() => setIsCalendarOpen(true)}
                      style={styles.inputBox}
                    >
                      <Text style={styles.dateText}>{date}</Text>
                      <AppIcon name="calendar-outline" size={16} color="#2563EB" />
                    </Pressable>
                  </View>
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={styles.fieldLabel}>Payment Mode</Text>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {PAY_MODES.map((m) => {
                      const active = mode === m;
                      return (
                        <Pressable
                          key={m}
                          onPress={() => setMode(m)}
                          style={[
                            styles.chipBtn,
                            { flex: 1, alignItems: 'center' },
                            active && styles.chipBtnActive,
                          ]}
                        >
                          <Text style={[styles.chipText, active && styles.chipTextActive]}>
                            {m}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              </>
            ) : (
              <>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Pressable
                    onPress={() => setCommType('PERCENT')}
                    style={[
                      styles.chipBtn,
                      { flex: 1, alignItems: 'center' },
                      commType === 'PERCENT' && styles.chipBtnActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        commType === 'PERCENT' && styles.chipTextActive,
                      ]}
                    >
                      % Percentage
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setCommType('FIXED')}
                    style={[
                      styles.chipBtn,
                      { flex: 1, alignItems: 'center' },
                      commType === 'FIXED' && styles.chipBtnActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        commType === 'FIXED' && styles.chipTextActive,
                      ]}
                    >
                      ₹ Fixed Rupees
                    </Text>
                  </Pressable>
                </View>

                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Pressable
                    onPress={() => setCommDirection('PAY')}
                    style={[
                      styles.chipBtn,
                      { flex: 1, alignItems: 'center' },
                      commDirection === 'PAY' && styles.chipPayActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        commDirection === 'PAY' && { color: '#DC2626', fontWeight: '700' },
                      ]}
                    >
                      Pay to Vendor (+)
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setCommDirection('RECEIVE')}
                    style={[
                      styles.chipBtn,
                      { flex: 1, alignItems: 'center' },
                      commDirection === 'RECEIVE' && styles.chipRecActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        commDirection === 'RECEIVE' && {
                          color: '#15803D',
                          fontWeight: '700',
                        },
                      ]}
                    >
                      Receive from Vendor (-)
                    </Text>
                  </Pressable>
                </View>

                {commType === 'PERCENT' ? (
                  <View style={styles.twoColRow}>
                    <View style={{ flex: 1, gap: 5 }}>
                      <Text style={styles.fieldLabel}>Base Amount (₹) *</Text>
                      <View style={styles.inputBox}>
                        <Text style={styles.prefix}>₹</Text>
                        <TextInput
                          value={commBaseAmount}
                          onChangeText={(v) => setCommBaseAmount(sanitizeAmountInput(v))}
                          placeholder={
                            selectedSite?.contract_amount
                              ? String(Number(selectedSite.contract_amount) / 100)
                              : '100000'
                          }
                          keyboardType="decimal-pad"
                          style={styles.textInput}
                        />
                      </View>
                    </View>
                    <View style={{ flex: 0.7, gap: 5 }}>
                      <Text style={styles.fieldLabel}>Rate (%) *</Text>
                      <View style={styles.inputBox}>
                        <Text style={styles.prefix}>%</Text>
                        <TextInput
                          value={commRateInput}
                          onChangeText={(v) => setCommRateInput(sanitizeAmountInput(v))}
                          placeholder="2"
                          keyboardType="decimal-pad"
                          style={styles.textInput}
                        />
                      </View>
                    </View>
                  </View>
                ) : (
                  <View style={styles.twoColRow}>
                    <View style={{ flex: 1, gap: 5 }}>
                      <Text style={styles.fieldLabel}>Commission Amount (₹) *</Text>
                      <View style={styles.inputBox}>
                        <Text style={styles.prefix}>₹</Text>
                        <TextInput
                          value={commRateInput}
                          onChangeText={(v) => setCommRateInput(sanitizeAmountInput(v))}
                          placeholder="1500"
                          keyboardType="decimal-pad"
                          style={styles.textInput}
                        />
                      </View>
                    </View>
                    <View style={{ flex: 1, gap: 5 }}>
                      <Text style={styles.fieldLabel}>Date</Text>
                      <Pressable
                        onPress={() => setIsCalendarOpen(true)}
                        style={styles.inputBox}
                      >
                        <Text style={styles.dateText}>{date}</Text>
                      </Pressable>
                    </View>
                  </View>
                )}

                {computedCommissionRupees > 0 ? (
                  <View style={styles.commPreviewPill}>
                    <Text style={styles.commPreviewText}>
                      Calculated Commission: ₹{computedCommissionRupees.toLocaleString('en-IN')} (
                      {commDirection === 'PAY' ? 'Payable +' : 'Receivable -'})
                    </Text>
                  </View>
                ) : null}
              </>
            )}

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>Remarks (Optional)</Text>
              <View style={styles.inputBox}>
                <TextInput
                  value={notes}
                  onChangeText={setNotes}
                  placeholder="Add note..."
                  placeholderTextColor="#94A3B8"
                  style={styles.textInput}
                />
              </View>
            </View>

            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setActionModal(null)}
                disabled={busy}
                style={styles.cancelBtn}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={handleSaveAction}
                disabled={busy}
                style={[styles.saveBtn, busy && { opacity: 0.6 }]}
              >
                {busy ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.saveBtnText}>Save</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {isCalendarOpen && (
        <CalendarPickerModal
          visible={isCalendarOpen}
          title="Select Date"
          selectedDate={date}
          onSelect={(d) => {
            if (d) setDate(d);
            setIsCalendarOpen(false);
          }}
          onClose={() => setIsCalendarOpen(false)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  pageRoot: { flex: 1, backgroundColor: '#F8FAFC' },
  scrollArea: { flex: 1 },
  scrollContent: {
    padding: 14,
    gap: 12,
    maxWidth: 720,
    width: '100%',
    alignSelf: 'center',
  },
  headerEditBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  headerEditText: { fontSize: 12, fontWeight: '700', color: '#2563EB' },

  heroCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    gap: 12,
  },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatarBox: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: '#EEF2FF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: 17, fontWeight: '800', color: '#3730A3' },
  heroName: { fontSize: 17, fontWeight: '800', color: '#0F172A' },
  heroShop: { fontSize: 12.5, color: '#64748B', fontWeight: '500', marginTop: 1 },
  heroBadgesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  catBadge: {
    backgroundColor: '#EFF6FF',
    borderColor: '#DBEAFE',
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  catBadgeText: { fontSize: 11, fontWeight: '700', color: '#1D4ED8' },
  commBadge: {
    backgroundColor: '#FEF3C7',
    borderColor: '#FDE68A',
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  commBadgeText: { fontSize: 11, fontWeight: '700', color: '#B45309' },
  phoneBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F0FDF4',
    borderColor: '#BBF7D0',
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  phoneBadgeText: { fontSize: 11, fontWeight: '700', color: '#15803D' },

  balanceStrip: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  balanceLabel: { fontSize: 11, fontWeight: '700', color: '#64748B' },
  balanceAmount: { fontSize: 19, fontWeight: '900', marginTop: 2 },
  openingNote: { fontSize: 11.5, fontWeight: '600', color: '#64748B' },

  quickActionRow: { flexDirection: 'row', gap: 10 },
  payActionBtn: {
    flex: 1,
    height: 42,
    borderRadius: 10,
    backgroundColor: '#2563EB',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  payActionText: { fontSize: 13, fontWeight: '700', color: '#FFFFFF' },
  commActionBtn: {
    flex: 1,
    height: 42,
    borderRadius: 10,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  commActionText: { fontSize: 13, fontWeight: '700', color: '#1D4ED8' },

  metricsCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
  },
  metricItem: { flex: 1, alignItems: 'center', gap: 3 },
  metricLabel: { fontSize: 11, fontWeight: '700', color: '#64748B' },
  metricValue: { fontSize: 14.5, fontWeight: '800' },
  metricDivider: { width: 1, height: 26, backgroundColor: '#E2E8F0' },

  ledgerCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
  },
  ledgerHeader: {
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  ledgerTitle: { fontSize: 14, fontWeight: '800', color: '#0F172A' },
  ledgerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 11,
    gap: 10,
  },
  ledgerRowBorder: { borderBottomWidth: 1, borderBottomColor: '#F1F5F9' },
  ledgerRowTitle: { fontSize: 13.5, fontWeight: '700', color: '#0F172A' },
  ledgerRowSub: { fontSize: 11.5, color: '#64748B', fontWeight: '500' },
  ledgerRowAmt: { fontSize: 14.5, fontWeight: '800', flexShrink: 0 },

  emptyBox: { paddingVertical: 28, alignItems: 'center', gap: 6 },
  emptyTitle: { fontSize: 13.5, fontWeight: '700', color: '#475569' },
  emptySub: { fontSize: 11.5, color: '#94A3B8', textAlign: 'center' },

  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    padding: 16,
  },
  modalCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    gap: 12,
    maxWidth: 460,
    width: '100%',
    alignSelf: 'center',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalTitle: { fontSize: 16, fontWeight: '800', color: '#0F172A' },
  fieldGroup: { gap: 6 },
  fieldLabel: { fontSize: 12, fontWeight: '700', color: '#334155' },
  twoColRow: { flexDirection: 'row', gap: 10 },
  inputBox: {
    height: 42,
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    gap: 6,
  },
  prefix: { fontSize: 14, fontWeight: '800', color: '#2563EB' },
  textInput: {
    flex: 1,
    height: 38,
    fontSize: 14,
    fontWeight: '600',
    color: '#0F172A',
    padding: 0,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
  dateText: { flex: 1, fontSize: 13.5, fontWeight: '600', color: '#0F172A' },
  chipBtn: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    justifyContent: 'center',
  },
  chipBtnActive: { backgroundColor: '#EFF6FF', borderColor: '#2563EB' },
  chipPayActive: { backgroundColor: '#FEF2F2', borderColor: '#FCA5A5' },
  chipRecActive: { backgroundColor: '#F0FDF4', borderColor: '#86EFAC' },
  chipText: { fontSize: 12, fontWeight: '600', color: '#475569' },
  chipTextActive: { color: '#1D4ED8', fontWeight: '700' },
  commPreviewPill: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
    borderWidth: 1,
    borderRadius: 8,
    padding: 9,
  },
  commPreviewText: { fontSize: 12.5, fontWeight: '700', color: '#B45309', textAlign: 'center' },
  modalActions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  cancelBtn: {
    flex: 1,
    height: 44,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: { fontSize: 14, fontWeight: '700', color: '#475569' },
  saveBtn: {
    flex: 1,
    height: 44,
    borderRadius: 10,
    backgroundColor: '#2563EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtnText: { fontSize: 14, fontWeight: '700', color: '#FFFFFF' },
});
