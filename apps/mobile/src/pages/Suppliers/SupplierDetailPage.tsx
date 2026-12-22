import React, { useMemo, useState, useRef } from 'react';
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
  useWindowDimensions,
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
  sortByName,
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
  const { width: winWidth } = useWindowDimensions();
  const isNarrow = winWidth < 480;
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
  const [openMenu, setOpenMenu] = useState<'SITE' | 'MODE' | null>(null);
  const [commSiteAnchor, setCommSiteAnchor] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const commSiteTriggerRef = useRef<View | null>(null);

  const openCommSiteMenu = () => {
    if (openMenu === 'SITE') {
      setOpenMenu(null);
      return;
    }
    const node = commSiteTriggerRef.current;
    if (node && typeof node.measureInWindow === 'function') {
      node.measureInWindow((x, y, width, height) => {
        if (width > 0) {
          setCommSiteAnchor({ x, y, width, height });
        } else {
          setCommSiteAnchor({ x: 24, y: 200, width: 220, height: 40 });
        }
        setOpenMenu('SITE');
      });
    } else {
      setCommSiteAnchor({ x: 24, y: 200, width: 220, height: 40 });
      setOpenMenu('SITE');
    }
  };
  const [ledgerFilter, setLedgerFilter] = useState<'ALL' | 'BILLS' | 'PAID' | 'COMM'>('ALL');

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
    setOpenMenu(null);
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
    const rateStr = cType === 'PERCENT' && cVal > 0 ? String(cVal) : '';
    setCommRateInput(rateStr);
    setCommBaseAmount('');
    setNotes('');
    setOpenMenu(null);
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

  const filteredLedgerRows = useMemo(() => {
    if (ledgerFilter === 'ALL') return ledgerRows;
    return ledgerRows.filter((e) => {
      if (ledgerFilter === 'PAID') return e.kind === 'SUPPLIER_PAYMENT';
      if (ledgerFilter === 'COMM') return e.kind === 'COMMISSION';
      return e.kind !== 'SUPPLIER_PAYMENT' && e.kind !== 'COMMISSION';
    });
  }, [ledgerRows, ledgerFilter]);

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
    if (cleaned) Linking.openURL(`tel:${cleaned}`).catch(() => { });
  };

  return (
    <View style={styles.pageRoot}>
      <TopNavBar
        title="Supplier Ledger"
        onBack={onBack}
        actions={
          <Pressable
            onPress={() => onEdit(supplier)}
            style={({ pressed }) => [styles.headerEditBtn, pressed && { opacity: 0.75 }]}
            hitSlop={6}
            accessibilityLabel="Edit Supplier"
          >
            <AppIcon name="pencil" size={11} color="#2563EB" />
          </Pressable>
        }
      />

      <ScrollView
        style={styles.scrollArea}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Unified Profile, Balance & Actions Card */}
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
            </View>
            <View style={{ alignItems: 'flex-end', gap: 4, flexShrink: 0 }}>
              <View style={styles.catBadge}>
                <Text style={styles.catBadgeText}>
                  {CATEGORY_LABELS[supplier.category] || 'Supplier'}
                </Text>
              </View>
              {supplier.phone ? (
                <Pressable onPress={handleCall} style={styles.phoneBadge}>
                  <AppIcon name="call" size={11} color="#15803D" />
                  <Text style={styles.phoneBadgeText}>{supplier.phone}</Text>
                </Pressable>
              ) : null}
              {summary.opening !== 0 ? (
                <View style={styles.openingBadge}>
                  <Text style={styles.openingNote}>
                    Op: {money(Math.abs(summary.opening))}
                  </Text>
                </View>
              ) : null}
            </View>
          </View>

          {/* 4-Metric Cards (2x2 on mobile, 4-col on wide) */}
          <View style={[styles.metricsGrid, isNarrow && styles.metricsGridNarrow]}>
            <View style={[styles.metricCardBox, isNarrow && styles.metricCardBoxNarrow]}>
              <Text style={styles.metricLabel} numberOfLines={1}>Total Bills</Text>
              <Text style={[styles.metricValue, { color: '#D97706' }]} numberOfLines={1}>
                {money(summary.billed)}
              </Text>
            </View>
            <View style={[styles.metricCardBox, isNarrow && styles.metricCardBoxNarrow]}>
              <Text style={styles.metricLabel} numberOfLines={1}>Total Paid</Text>
              <Text style={[styles.metricValue, { color: '#16A34A' }]} numberOfLines={1}>
                {money(summary.paid)}
              </Text>
            </View>
            <View style={[styles.metricCardBox, isNarrow && styles.metricCardBoxNarrow]}>
              <Text style={styles.metricLabel} numberOfLines={1}>
                {summary.netCommission > 0
                  ? 'Comm (Pay)'
                  : summary.netCommission < 0
                    ? 'Comm (Rec)'
                    : 'Commission'}
              </Text>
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
                numberOfLines={1}
              >
                {summary.netCommission === 0
                  ? '₹0'
                  : money(Math.abs(summary.netCommission))}
              </Text>
            </View>
            <View
              style={[
                styles.metricCardBox,
                isNarrow && styles.metricCardBoxNarrow,
                { backgroundColor: balBg, borderColor: balBorder },
              ]}
            >
              <Text style={[styles.metricLabel, { color: balColor }]} numberOfLines={1}>
                {isPayable ? 'To Pay' : isReceivable ? 'To Receive' : 'Settled'}
              </Text>
              <Text style={[styles.metricValue, { color: balColor }]} numberOfLines={1}>
                {bal === 0 ? '₹0' : money(Math.abs(bal))}
              </Text>
            </View>
          </View>
        </View>

        {/* Systematic Ledger History */}
        <View style={styles.ledgerCard}>
          <View style={styles.ledgerHeader}>
            <Text style={styles.ledgerTitle}>Transactions ({filteredLedgerRows.length})</Text>
            <View style={styles.filterPillsRow}>
              {[
                { key: 'ALL', label: 'All' },
                { key: 'BILLS', label: 'Bills' },
                { key: 'PAID', label: 'Paid' },
                { key: 'COMM', label: 'Comm' },
              ].map((f) => {
                const active = ledgerFilter === f.key;
                return (
                  <Pressable
                    key={f.key}
                    onPress={() => setLedgerFilter(f.key as any)}
                    style={[styles.filterPill, active && styles.filterPillActive]}
                  >
                    <Text style={[styles.filterPillText, active && styles.filterPillTextActive]}>
                      {f.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {filteredLedgerRows.length === 0 ? (
            <View style={styles.emptyBox}>
              <AppIcon name="receipt-outline" size={26} color="#94A3B8" />
              <Text style={styles.emptyTitle}>No transactions yet</Text>
              <Text style={styles.emptySub}>
                Material bills, payments & commissions will show here
              </Text>
            </View>
          ) : (
            filteredLedgerRows.map((e, idx) => {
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
                ? `Paid · ${e.mode || 'CASH'}`
                : isComm
                  ? commPay
                    ? 'Comm (Pay)'
                    : 'Comm (Rec)'
                  : 'Material Bill';
              const badgeBg = isPayment ? '#DCFCE7' : isComm ? '#EFF6FF' : '#FEF3C7';
              const badgeColor = isPayment ? '#15803D' : isComm ? '#1D4ED8' : '#B45309';
              const isMaterialBill = !isPayment && !isComm;
              const cleanRef = e.reference
                ? String(e.reference).replace(/\[doc:[^\]]+\]/g, '').trim()
                : '';
              const rawYmd = String(e.date || '').slice(0, 10);
              const [y, m, d] = rawYmd.split('-');
              const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
              const fmtDate = y && m && d ? `${Number(d)} ${months[Number(m) - 1] || m} ${y}` : rawYmd;
              const rowTitle = siteName;

              return (
                <View
                  key={e.id}
                  style={[
                    styles.ledgerRow,
                    idx < filteredLedgerRows.length - 1 && styles.ledgerRowBorder,
                  ]}
                >
                  <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                    <View style={styles.ledgerMetaRow}>
                      <Text style={styles.ledgerRowSub}>{fmtDate}</Text>
                      <View style={[styles.typeBadge, { backgroundColor: badgeBg }]}>
                        <Text style={[styles.typeBadgeText, { color: badgeColor }]}>{badgeText}</Text>
                      </View>
                      {cleanRef ? (
                        <View style={styles.refPill}>
                          <Text style={styles.refPillText}>#{cleanRef}</Text>
                        </View>
                      ) : null}
                    </View>
                    <Text style={styles.ledgerRowTitle} numberOfLines={1}>
                      {rowTitle}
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

            <ScrollView
              style={{ maxHeight: 460 }}
              contentContainerStyle={{ gap: 11 }}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              {actionModal === 'PAYMENT' ? (
                <>
                  {/* Row 1: Work Site + Date */}
                  <View style={styles.twoColRow}>
                    <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
                      <Text style={styles.fieldLabel}>Work Site <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
                      <Pressable
                        onPress={() => setOpenMenu((m) => (m === 'SITE' ? null : 'SITE'))}
                        style={styles.inputBox}
                      >
                        <AppIcon name="business-outline" size={14} color="#2563EB" />
                        <Text style={[styles.dateText, !selectedSite && { color: '#94A3B8' }]} numberOfLines={1}>
                          {selectedSite?.name || 'Select site'}
                        </Text>
                        <AppIcon name={openMenu === 'SITE' ? 'chevron-up' : 'chevron-down'} size={13} color="#64748B" />
                      </Pressable>
                    </View>

                    <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
                      <Text style={styles.fieldLabel}>Date <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
                      <Pressable
                        onPress={() => {
                          setOpenMenu(null);
                          setIsCalendarOpen(true);
                        }}
                        style={styles.inputBox}
                      >
                        <AppIcon name="calendar-outline" size={14} color="#2563EB" />
                        <Text style={styles.dateText} numberOfLines={1}>{date}</Text>
                      </Pressable>
                    </View>
                  </View>

                  {openMenu === 'SITE' ? (
                    <View style={styles.inlineDropdownBox}>
                      <ScrollView style={{ maxHeight: 150 }} nestedScrollEnabled keyboardShouldPersistTaps="handled">
                        {data.sites.length === 0 ? (
                          <Text style={[styles.emptySub, { padding: 10 }]}>Create a site first</Text>
                        ) : (
                          sortByName(data.sites).map((s) => {
                            const active = s.id === siteId;
                            return (
                              <Pressable
                                key={s.id}
                                onPress={() => {
                                  setSiteId(s.id);
                                  setOpenMenu(null);
                                }}
                                style={[styles.inlineDropdownItem, active && styles.inlineDropdownItemActive]}
                              >
                                <Text style={[styles.inlineDropdownText, active && styles.inlineDropdownTextActive]} numberOfLines={1}>
                                  {s.name}
                                </Text>
                                {active ? <AppIcon name="checkmark" size={15} color="#1D4ED8" /> : null}
                              </Pressable>
                            );
                          })
                        )}
                      </ScrollView>
                    </View>
                  ) : null}

                  {/* Row 2: Amount + Payment Mode */}
                  <View style={styles.twoColRow}>
                    <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
                      <Text style={styles.fieldLabel}>Amount (₹) <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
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

                    <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
                      <Text style={styles.fieldLabel}>Payment Mode <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
                      <Pressable
                        onPress={() => setOpenMenu((m) => (m === 'MODE' ? null : 'MODE'))}
                        style={styles.inputBox}
                      >
                        <AppIcon name="wallet-outline" size={14} color="#16A34A" />
                        <Text style={styles.dateText} numberOfLines={1}>{mode}</Text>
                        <AppIcon name={openMenu === 'MODE' ? 'chevron-up' : 'chevron-down'} size={13} color="#64748B" />
                      </Pressable>
                    </View>
                  </View>

                  {openMenu === 'MODE' ? (
                    <View style={styles.inlineDropdownBox}>
                      {PAY_MODES.map((m) => {
                        const active = mode === m;
                        return (
                          <Pressable
                            key={m}
                            onPress={() => {
                              setMode(m);
                              setOpenMenu(null);
                            }}
                            style={[styles.inlineDropdownItem, active && styles.inlineDropdownItemActive]}
                          >
                            <Text style={[styles.inlineDropdownText, active && styles.inlineDropdownTextActive]}>
                              {m}
                            </Text>
                            {active ? <AppIcon name="checkmark" size={15} color="#1D4ED8" /> : null}
                          </Pressable>
                        );
                      })}
                    </View>
                  ) : null}
                </>
              ) : (
                <>
                  {/* Row 1: Work Site Dropdown + Date */}
                  <View style={styles.twoColRow}>
                    <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
                      <Text style={styles.fieldLabel}>Work Site <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
                      <Pressable
                        ref={commSiteTriggerRef}
                        onPress={openCommSiteMenu}
                        style={[
                          styles.inputBox,
                          openMenu === 'SITE' && { borderColor: '#2563EB' },
                        ]}
                      >
                        <AppIcon name="business-outline" size={14} color="#2563EB" />
                        <Text style={[styles.dateText, !selectedSite && { color: '#94A3B8' }]} numberOfLines={1}>
                          {selectedSite?.name || 'Select site'}
                        </Text>
                        <AppIcon name={openMenu === 'SITE' ? 'chevron-up' : 'chevron-down'} size={13} color="#64748B" />
                      </Pressable>
                    </View>

                    <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
                      <Text style={styles.fieldLabel}>Date <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
                      <Pressable
                        onPress={() => {
                          setOpenMenu(null);
                          setIsCalendarOpen(true);
                        }}
                        style={styles.inputBox}
                      >
                        <AppIcon name="calendar-outline" size={14} color="#2563EB" />
                        <Text style={styles.dateText} numberOfLines={1}>{date}</Text>
                      </Pressable>
                    </View>
                  </View>

                  {/* Row 2: Commission Type Segmented Control */}
                  <View style={styles.fieldGroup}>
                    <Text style={styles.fieldLabel}>Commission Type</Text>
                    <View style={styles.segmentedBar}>
                      <Pressable
                        onPress={() => setCommType('PERCENT')}
                        style={[styles.segmentedBtn, commType === 'PERCENT' && styles.segmentedBtnActive]}
                      >
                        <Text style={[styles.segmentedText, commType === 'PERCENT' && styles.segmentedTextActive]}>
                          % Percentage
                        </Text>
                      </Pressable>
                      <Pressable
                        onPress={() => setCommType('FIXED')}
                        style={[styles.segmentedBtn, commType === 'FIXED' && styles.segmentedBtnActive]}
                      >
                        <Text style={[styles.segmentedText, commType === 'FIXED' && styles.segmentedTextActive]}>
                          ₹ Fixed Amount
                        </Text>
                      </Pressable>
                    </View>
                  </View>

                  {/* Row 3: Direction Cards */}
                  <View style={styles.fieldGroup}>
                    <Text style={styles.fieldLabel}>Direction</Text>
                    <View style={styles.twoColRow}>
                      <Pressable
                        onPress={() => setCommDirection('PAY')}
                        style={[
                          styles.dirCardBtn,
                          commDirection === 'PAY' && styles.chipPayActive,
                        ]}
                      >
                        <AppIcon
                          name="arrow-up-circle"
                          size={15}
                          color={commDirection === 'PAY' ? '#DC2626' : '#94A3B8'}
                        />
                        <Text
                          style={[
                            styles.chipText,
                            commDirection === 'PAY' && { color: '#DC2626', fontWeight: '700' },
                          ]}
                        >
                          Pay
                        </Text>
                      </Pressable>
                      <Pressable
                        onPress={() => setCommDirection('RECEIVE')}
                        style={[
                          styles.dirCardBtn,
                          commDirection === 'RECEIVE' && styles.chipRecActive,
                        ]}
                      >
                        <AppIcon
                          name="arrow-down-circle"
                          size={15}
                          color={commDirection === 'RECEIVE' ? '#15803D' : '#94A3B8'}
                        />
                        <Text
                          style={[
                            styles.chipText,
                            commDirection === 'RECEIVE' && { color: '#15803D', fontWeight: '700' },
                          ]}
                        >
                          Receive
                        </Text>
                      </Pressable>
                    </View>
                  </View>

                  {/* Row 4: Amount / Rate Inputs */}
                  {commType === 'PERCENT' ? (
                    <View style={styles.twoColRow}>
                      <View style={{ flex: 1.2, minWidth: 0, gap: 5 }}>
                        <Text style={styles.fieldLabel}>Base Amount (₹) <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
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
                      <View style={{ flex: 0.8, minWidth: 0, gap: 5 }}>
                        <Text style={styles.fieldLabel}>Rate (%) <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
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
                    <View style={styles.fieldGroup}>
                      <Text style={styles.fieldLabel}>Commission Amount (₹) <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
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
            </ScrollView>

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

      {/* Anchored Floating Work Site Dropdown for Add Commission */}
      <Modal
        transparent
        visible={actionModal === 'COMMISSION' && openMenu === 'SITE' && Boolean(commSiteAnchor)}
        animationType="none"
        onRequestClose={() => setOpenMenu(null)}
      >
        <View style={{ flex: 1 }}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpenMenu(null)} />
          {commSiteAnchor ? (
            <View
              style={[
                styles.anchoredDropdownCard,
                {
                  top: commSiteAnchor.y + commSiteAnchor.height + 4,
                  left: commSiteAnchor.x,
                  width: Math.max(commSiteAnchor.width, 200),
                },
              ]}
            >
              <ScrollView style={{ maxHeight: 190 }} nestedScrollEnabled keyboardShouldPersistTaps="handled">
                {data.sites.length === 0 ? (
                  <Text style={[styles.emptySub, { padding: 12 }]}>Create a site first</Text>
                ) : (
                  sortByName(data.sites).map((s) => {
                    const active = s.id === siteId;
                    return (
                      <Pressable
                        key={s.id}
                        onPress={() => {
                          setSiteId(s.id);
                          setOpenMenu(null);
                        }}
                        style={[styles.inlineDropdownItem, active && styles.inlineDropdownItemActive]}
                      >
                        <Text style={[styles.inlineDropdownText, active && styles.inlineDropdownTextActive]} numberOfLines={1}>
                          {s.name}
                        </Text>
                        {active ? <AppIcon name="checkmark" size={15} color="#1D4ED8" /> : null}
                      </Pressable>
                    );
                  })
                )}
              </ScrollView>
            </View>
          ) : null}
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
    width: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#EFF6FF',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },

  heroCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 12,
    gap: 10,
  },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  avatarBox: {
    width: 40,
    height: 40,
    borderRadius: 11,
    backgroundColor: '#EEF2FF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  avatarText: { fontSize: 14, fontWeight: '800', color: '#3730A3' },
  heroName: { fontSize: 15.5, fontWeight: '800', color: '#0F172A' },
  heroShop: { fontSize: 12, color: '#64748B', fontWeight: '500', marginTop: 1 },
  heroBalanceRight: { alignItems: 'flex-end', gap: 3, flexShrink: 0 },
  balanceAmount: { fontSize: 16, fontWeight: '900' },
  balanceTag: {
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  balanceTagText: { fontSize: 10, fontWeight: '700' },
  heroBadgesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  catBadge: {
    backgroundColor: '#EFF6FF',
    borderColor: '#DBEAFE',
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  catBadgeText: { fontSize: 10.5, fontWeight: '700', color: '#1D4ED8' },
  commBadge: {
    backgroundColor: '#FEF3C7',
    borderColor: '#FDE68A',
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  commBadgeText: { fontSize: 10.5, fontWeight: '700', color: '#B45309' },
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
  phoneBadgeText: { fontSize: 10.5, fontWeight: '700', color: '#15803D' },
  openingBadge: {
    backgroundColor: '#F8FAFC',
    borderColor: '#E2E8F0',
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  openingNote: { fontSize: 10.5, fontWeight: '600', color: '#64748B' },

  metricsGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  metricsGridNarrow: {
    flexWrap: 'wrap',
  },
  metricCardBox: {
    flex: 1,
    minWidth: 0,
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingVertical: 8,
    paddingHorizontal: 8,
    alignItems: 'center',
    gap: 2,
  },
  metricCardBoxNarrow: {
    flexBasis: '47%',
    flexGrow: 1,
  },
  metricLabel: { fontSize: 10.5, fontWeight: '700', color: '#64748B' },
  metricValue: { fontSize: 13.5, fontWeight: '800' },

  quickActionRow: { flexDirection: 'row', gap: 8 },
  payActionBtn: {
    flex: 1,
    height: 38,
    borderRadius: 9,
    backgroundColor: '#2563EB',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  payActionText: { fontSize: 12.5, fontWeight: '700', color: '#FFFFFF' },
  commActionBtn: {
    flex: 1,
    height: 38,
    borderRadius: 9,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  commActionText: { fontSize: 12.5, fontWeight: '700', color: '#1D4ED8' },

  ledgerCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
  },
  ledgerHeader: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  filterPillsRow: { flexDirection: 'row', gap: 5 },
  filterPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  filterPillActive: { backgroundColor: '#2563EB', borderColor: '#2563EB' },
  filterPillText: { fontSize: 11, fontWeight: '600', color: '#64748B' },
  filterPillTextActive: { color: '#FFFFFF', fontWeight: '700' },
  ledgerMetaRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  typeBadge: { paddingHorizontal: 6, paddingVertical: 1.5, borderRadius: 5 },
  typeBadgeText: { fontSize: 10, fontWeight: '700' },
  refPill: {
    backgroundColor: '#F1F5F9',
    borderRadius: 5,
    paddingHorizontal: 5,
    paddingVertical: 1.5,
  },
  refPillText: { fontSize: 10, fontWeight: '600', color: '#475569' },
  inlineDropdownBox: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    overflow: 'hidden',
  },
  inlineDropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  inlineDropdownItemActive: { backgroundColor: '#EFF6FF' },
  inlineDropdownText: { fontSize: 13, fontWeight: '600', color: '#0F172A', flex: 1 },
  inlineDropdownTextActive: { color: '#1D4ED8', fontWeight: '700' },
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
    paddingHorizontal: 10,
    paddingVertical: 16,
  },
  modalCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 14,
    gap: 11,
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
  fieldGroup: { gap: 5 },
  fieldLabel: { fontSize: 12, fontWeight: '700', color: '#334155' },
  twoColRow: { flexDirection: 'row', gap: 8 },
  inputBox: {
    height: 40,
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    gap: 5,
  },
  prefix: { fontSize: 14, fontWeight: '800', color: '#2563EB' },
  textInput: {
    flex: 1,
    minWidth: 0,
    height: 38,
    fontSize: 14,
    fontWeight: '600',
    color: '#0F172A',
    padding: 0,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
  dateText: { flex: 1, minWidth: 0, fontSize: 13.5, fontWeight: '600', color: '#0F172A' },
  floatingOverlayBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.35)',
    justifyContent: 'center',
    padding: 20,
    zIndex: 50,
  },
  floatingOverlayCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    maxWidth: 380,
    width: '100%',
    alignSelf: 'center',
    overflow: 'hidden',
  },
  floatingOverlayHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    backgroundColor: '#F8FAFC',
  },
  floatingOverlayTitle: { fontSize: 13.5, fontWeight: '800', color: '#0F172A' },
  anchoredDropdownCard: {
    position: 'absolute',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    overflow: 'hidden',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.16,
    shadowRadius: 14,
    elevation: 12,
  },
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
  segmentedBar: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: 10,
    padding: 3,
    gap: 4,
  },
  segmentedBtn: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentedBtnActive: {
    backgroundColor: '#FFFFFF',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 2,
    elevation: 1,
  },
  segmentedText: { fontSize: 12, fontWeight: '600', color: '#64748B' },
  segmentedTextActive: { color: '#1D4ED8', fontWeight: '700' },
  dirCardBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 38,
    borderRadius: 9,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  commPreviewPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    borderColor: '#E2E8F0',
    borderWidth: 1,
    borderRadius: 9,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  commPreviewLabel: { fontSize: 12, fontWeight: '700', color: '#475569' },
  commPreviewText: { fontSize: 14, fontWeight: '800' },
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
