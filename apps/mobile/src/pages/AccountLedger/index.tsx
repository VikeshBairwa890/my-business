import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  Pressable,
  TextInput,
  StyleSheet,
  RefreshControl,
} from 'react-native';
import { Colors } from '../../theme/colors';
import { AppIcon } from '../../components/icons/AppIcon';
import { TopNavBar } from '../../components/common/TopNavBar';
import { Card } from '../../components/common/Card';
import { EmptyState } from '../../components/common/EmptyState';
import { CalendarPickerModal } from '../../components/common/CalendarPickerModal';
import { Snapshot, Row } from '../../types';
import { money, extractPaymentNarration, formatReadableNarration } from '../../finance';
import { entryLabels, today } from '../../forms';

export type LedgerSection = 'PASSBOOK' | 'LABOUR' | 'MATERIAL' | 'PAYMENTS' | 'EXPENSE';

interface AccountLedgerPageProps {
  data: Snapshot;
  onBack: () => void;
  onOpenProfile?: () => void;
  onEditEntry?: (entry: Row) => void;
  onOpenMaterialBill?: (entry: Row) => void;
  onLongPressEntry?: (entry: Row) => void;
  activeSection?: LedgerSection | null;
  onActiveSectionChange?: (section: LedgerSection | null) => void;
  selectedSupplierKey?: string | null;
  onSelectedSupplierKeyChange?: (key: string | null) => void;
  refreshing: boolean;
  onRefresh: () => void;
}

interface CleanLedgerEntry {
  id: string;
  rawEntry: Row;
  date: string;
  badgeText: string;
  badgeBg: string;
  badgeColor: string;
  invoiceRef?: string;
  mode?: string;
  sitePartyLine: string;
  narration: string;
  amount: number;
  amountPrefix: string;
  amountColor: string;
  amountSubLabel: string;
}

function formatDateLabel(raw: unknown): string {
  const ymd = String(raw || '').slice(0, 10);
  if (!ymd) return '-';
  const parsed = new Date(`${ymd}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return ymd;
  return parsed.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function getSortTs(row: Row): number {
  const ymd = String(row?.date || '').slice(0, 10);
  const dayMs = ymd ? new Date(`${ymd}T00:00:00`).getTime() : 0;
  const created = new Date(
    row?.createdAt || row?.created_at || row?.updatedAt || row?.updated_at || 0
  ).getTime();
  return (Number.isNaN(dayMs) ? 0 : dayMs) * 1000 + ((Number.isNaN(created) ? 0 : created) % 86400000);
}

function matchesDateFilter(
  rawDate: unknown,
  customFrom: string,
  customTo: string
): boolean {
  const from = customFrom.trim();
  const to = customTo.trim();
  if (!from && !to) return true;
  const ymd = String(rawDate || '').slice(0, 10);
  if (!ymd) return false;
  if (from && ymd < from) return false;
  if (to && ymd > to) return false;
  return true;
}

function CleanEntryList({
  rows,
  emptyTitle,
  emptyDesc,
  onEditEntry,
  onLongPressMaterial,
}: {
  rows: CleanLedgerEntry[];
  emptyTitle: string;
  emptyDesc: string;
  onEditEntry?: (entry: Row) => void;
  onLongPressMaterial?: (entry: Row) => void;
}) {
  if (rows.length === 0) {
    return <EmptyState title={emptyTitle} description={emptyDesc} />;
  }

  const hasAnyEditSlot = Boolean(onEditEntry || onLongPressMaterial);

  return (
    <View style={styles.listStack}>
      {rows.map((item) => {
        const editHandler =
          item.rawEntry.kind === 'MATERIAL' && onLongPressMaterial
            ? onLongPressMaterial
            : onEditEntry;
        return (
          <Card key={item.id} style={styles.entryCard}>
            <View style={styles.entryTopRow}>
              <View style={styles.entryLeftCol}>
                <Text style={styles.entrySitePartyText} numberOfLines={1}>
                  {item.sitePartyLine}
                </Text>
                <View style={styles.entryMetaLine}>
                  <Text style={styles.entryDateText}>{item.date}</Text>
                  <View style={[styles.typeBadge, { backgroundColor: item.badgeBg }]}>
                    <Text style={[styles.typeBadgeText, { color: item.badgeColor }]}>
                      {item.badgeText}
                    </Text>
                  </View>
                  {item.invoiceRef ? (
                    <View style={styles.modeTag}>
                      <Text style={styles.modeTagText}>#{item.invoiceRef}</Text>
                    </View>
                  ) : null}
                </View>
              </View>

              <View style={styles.entryRightCol}>
                <Text style={[styles.entryAmountText, { color: item.amountColor }]} numberOfLines={1}>
                  {item.amountPrefix ? `${item.amountPrefix} ` : ''}
                  {money(item.amount)}
                </Text>
                {item.mode ? (
                  <View style={styles.modeTag}>
                    <Text style={styles.modeTagText}>{item.mode}</Text>
                  </View>
                ) : null}
              </View>
              {editHandler ? (
                <Pressable
                  onPress={() => editHandler(item.rawEntry)}
                  hitSlop={6}
                  style={({ pressed }) => [styles.entryEditBtn, { marginLeft: 4 }, pressed && { opacity: 0.75 }]}
                >
                  <AppIcon name="pencil" size={11} color="#1D4ED8" />
                </Pressable>
              ) : hasAnyEditSlot ? (
                <View
                  pointerEvents="none"
                  style={[
                    styles.entryEditBtn,
                    { marginLeft: 4, opacity: 0, borderWidth: 0, backgroundColor: 'transparent' },
                  ]}
                />
              ) : null}
            </View>

            {item.narration ? (
              <View style={styles.narrationRow}>
                <View style={styles.narrationBox}>
                  <Text style={styles.narrationText} numberOfLines={3}>
                    {item.narration}
                  </Text>
                </View>
              </View>
            ) : null}
          </Card>
        );
      })}
    </View>
  );
}

export function AccountLedgerPage({
  data,
  onBack,
  onOpenProfile,
  onEditEntry,
  onOpenMaterialBill,
  onLongPressEntry,
  activeSection: controlledSection,
  onActiveSectionChange,
  selectedSupplierKey: controlledSupplierKey,
  onSelectedSupplierKeyChange,
  refreshing,
  onRefresh,
}: AccountLedgerPageProps) {
  const [internalSection, setInternalSection] = useState<LedgerSection | null>(null);
  const activeSection = controlledSection !== undefined ? controlledSection : internalSection;
  const setActiveSection = (section: LedgerSection | null) => {
    if (onActiveSectionChange) onActiveSectionChange(section);
    else setInternalSection(section);
  };
  const [search, setSearch] = useState('');
  const [selectedWorkerId, setSelectedWorkerId] = useState<string | null>(null);
  const [workerPickerOpen, setWorkerPickerOpen] = useState(false);
  const [workerSearch, setWorkerSearch] = useState('');
  const [internalSupplierKey, setInternalSupplierKey] = useState<string | null>(null);
  const selectedSupplierKey =
    controlledSupplierKey !== undefined ? controlledSupplierKey : internalSupplierKey;
  const setSelectedSupplierKey = (key: string | null) => {
    if (onSelectedSupplierKeyChange) onSelectedSupplierKeyChange(key);
    else setInternalSupplierKey(key);
  };
  const [paymentFilter, setPaymentFilter] = useState<'ALL' | 'IN' | 'OUT'>('ALL');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [calendarTarget, setCalendarTarget] = useState<'from' | 'to' | null>(null);

  const query = search.trim().toLowerCase();

  const siteMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of data.sites || []) {
      map.set(s.id, s.name || 'Work Site');
    }
    return map;
  }, [data.sites]);

  const workerMap = useMemo(() => {
    const map = new Map<string, Row>();
    for (const w of data.workers || []) {
      map.set(w.id, w);
    }
    return map;
  }, [data.workers]);

  const activeEntries = useMemo(
    () => (data.entries || []).filter((e) => !e.voided_at && !e.voidedAt),
    [data.entries]
  );

  // 1. Passbook Rows (All cash Money In vs Money Out)
  const passbookRows = useMemo<CleanLedgerEntry[]>(() => {
    const rows = activeEntries
      .filter(
        (e) =>
          ['RECEIPT', 'WAGE_PAYMENT', 'SUPPLIER_PAYMENT'].includes(e.kind) &&
          matchesDateFilter(e.date, customFrom, customTo)
      )
      .sort((a, b) => getSortTs(b) - getSortTs(a))
      .map((e) => {
        const amt = Number(e.amount || 0);
        const isIn = e.kind === 'RECEIPT';
        const siteName = siteMap.get(e.site_id) || 'Work Site';
        const wName = e.worker_id ? workerMap.get(e.worker_id)?.name : null;
        const person = wName || e.party || '';
        const narration =
          e.kind === 'SUPPLIER_PAYMENT'
            ? ''
            : formatReadableNarration(e.description, entryLabels[e.kind] || e.kind);
        const cleanRef = e.reference ? String(e.reference).replace(/\[doc:[^\]]+\]/g, '').trim() : '';

        return {
          id: e.id,
          rawEntry: e,
          date: formatDateLabel(e.date),
          badgeText: isIn ? 'Received' : 'Paid',
          badgeBg: isIn ? '#DCFCE7' : '#FEE2E2',
          badgeColor: isIn ? '#15803D' : '#DC2626',
          invoiceRef: cleanRef || undefined,
          mode: e.mode || 'CASH',
          sitePartyLine: person ? `${siteName} • ${person}` : siteName,
          narration,
          amount: amt,
          amountPrefix: isIn ? '+' : '-',
          amountColor: isIn ? '#15803D' : '#DC2626',
          amountSubLabel: isIn ? 'Money In' : 'Money Out',
        };
      });

    if (!query) return rows;
    return rows.filter(
      (r) =>
        r.sitePartyLine.toLowerCase().includes(query) ||
        r.narration.toLowerCase().includes(query) ||
        r.date.toLowerCase().includes(query)
    );
  }, [activeEntries, siteMap, workerMap, query, customFrom, customTo]);

  // 2. Worker Inline Dropdown filtered list (scales to 500+ workers cleanly)
  const filteredWorkers = useMemo(() => {
    const q = workerSearch.trim().toLowerCase();
    const list = [...(data.workers || [])].sort((a, b) =>
      String(a.name || '').localeCompare(String(b.name || ''))
    );
    if (!q) return list;
    return list.filter(
      (w) =>
        String(w.name || '').toLowerCase().includes(q) ||
        String(w.skill || '').toLowerCase().includes(q)
    );
  }, [data.workers, workerSearch]);

  // 2b. Selected Worker Summary (Opening + Period Earned/Paid -> Closing Due/Advance) + Payment/Receipt Entries Only
  const selectedWorkerData = useMemo(() => {
    if (!selectedWorkerId) return null;
    const worker = workerMap.get(selectedWorkerId);
    if (!worker) return null;

    const from = customFrom.trim();
    const to = customTo.trim();
    let openingEarned = 0;
    let openingPaid = 0;
    let periodEarned = 0;
    let periodPaid = 0;

    for (const a of data.attendance || []) {
      if (a.worker_id !== selectedWorkerId) continue;
      const amt = Number(a.amount || 0);
      const ymd = String(a.date || '').slice(0, 10);
      if (from && ymd && ymd < from) {
        openingEarned += amt;
      } else if ((!from || (ymd && ymd >= from)) && (!to || (ymd && ymd <= to))) {
        periodEarned += amt;
      }
    }

    for (const e of activeEntries) {
      if (e.worker_id !== selectedWorkerId) continue;
      if (e.kind !== 'WAGE_PAYMENT' && e.kind !== 'EXPENSE') continue;
      const amt = Number(e.amount || 0);
      const ymd = String(e.date || '').slice(0, 10);
      const inRange = (!from || (ymd && ymd >= from)) && (!to || (ymd && ymd <= to));
      if (e.kind === 'EXPENSE') {
        if (from && ymd && ymd < from) openingEarned += amt;
        else if (inRange) periodEarned += amt;
      } else {
        if (from && ymd && ymd < from) openingPaid += amt;
        else if (inRange) periodPaid += amt;
      }
    }

    const openingBalance = openingEarned - openingPaid;
    const earned = periodEarned;
    const paid = periodPaid;
    const balance = openingBalance + earned - paid;

    const rows: CleanLedgerEntry[] = activeEntries
      .filter(
        (e) =>
          e.worker_id === selectedWorkerId &&
          (e.kind === 'WAGE_PAYMENT' || e.kind === 'EXPENSE' || e.kind === 'RECEIPT') &&
          matchesDateFilter(e.date, customFrom, customTo)
      )
      .sort((a, b) => getSortTs(b) - getSortTs(a))
      .map((e) => {
        const amt = Number(e.amount || 0);
        const isIn = e.kind === 'RECEIPT';
        const isWorkerExp = e.kind === 'EXPENSE';
        const siteName = siteMap.get(e.site_id) || 'Work Site';
        const narration = extractPaymentNarration(
          e.description,
          isWorkerExp ? 'Worker Expense' : isIn ? 'Payment Received' : 'Wage Paid'
        );
        const cleanRef = e.reference ? String(e.reference).replace(/\[doc:[^\]]+\]/g, '').trim() : '';

        return {
          id: e.id,
          rawEntry: e,
          date: formatDateLabel(e.date),
          badgeText: isWorkerExp ? 'Expense' : isIn ? 'Received' : 'Paid',
          badgeBg: isWorkerExp ? '#FEF3C7' : isIn ? '#DCFCE7' : '#FEE2E2',
          badgeColor: isWorkerExp ? '#B45309' : isIn ? '#15803D' : '#DC2626',
          mode: e.mode || 'CASH',
          sitePartyLine: siteName,
          narration: cleanRef ? `${narration} • Ref: ${cleanRef}` : narration,
          amount: amt,
          amountPrefix: isWorkerExp || isIn ? '+' : '-',
          amountColor: isWorkerExp ? '#B45309' : isIn ? '#15803D' : '#DC2626',
          amountSubLabel: isWorkerExp ? 'Added to Worker' : isIn ? 'Received Back' : 'Paid to Worker',
        };
      });

    return { worker, openingBalance, hasFromFilter: Boolean(from), earned, paid, balance, rows };
  }, [selectedWorkerId, workerMap, data.attendance, activeEntries, siteMap, customFrom, customTo]);

  // 3. Supplier / Material Ledger List
  const supplierLedgerList = useMemo(() => {
    const supplierNameById = new Map<string, string>();
    for (const s of data.suppliers || []) {
      if (s?.id && s?.name) supplierNameById.set(s.id, String(s.name).trim());
    }

    const materialBills = activeEntries.filter((e) => e.kind === 'MATERIAL');
    const billIdToKey = new Map<string, string>();
    const groups = new Map<
      string,
      { key: string; name: string; billed: number; paid: number; commNet: number; billsCount: number }
    >();

    for (const b of materialBills) {
      const sId = b.supplier_id || b.supplierId;
      const partyName = (sId ? supplierNameById.get(sId) : '') || String(b.party || '').trim() || 'General Material';
      const key = partyName.toLowerCase();
      billIdToKey.set(b.id, key);
      const prev = groups.get(key) || { key, name: partyName, billed: 0, paid: 0, commNet: 0, billsCount: 0 };
      prev.billed += Number(b.amount || 0);
      prev.billsCount += 1;
      groups.set(key, prev);
    }

    for (const p of activeEntries) {
      if (p.kind !== 'SUPPLIER_PAYMENT') continue;
      const sId = p.supplier_id || p.supplierId;
      const linkedKey = p.linked_entry_id ? billIdToKey.get(p.linked_entry_id) : undefined;
      const supName = sId ? supplierNameById.get(sId) : '';
      const fallbackKey = (supName || String(p.party || '').trim()).toLowerCase();
      const targetKey = linkedKey || (groups.has(fallbackKey) ? fallbackKey : undefined);
      if (targetKey && groups.has(targetKey)) {
        groups.get(targetKey)!.paid += Number(p.amount || 0);
      }
    }

    for (const c of activeEntries) {
      if (c.kind !== 'COMMISSION') continue;
      const sId = c.supplier_id || c.supplierId;
      const partyName = (sId ? supplierNameById.get(sId) : '') || String(c.party || '').trim();
      if (!partyName) continue;
      const key = partyName.toLowerCase();
      const prev = groups.get(key) || { key, name: partyName, billed: 0, paid: 0, commNet: 0, billsCount: 0 };
      const amt = Number(c.amount || 0);
      const dir = String(c.commission_direction || c.commissionDirection || 'RECEIVE').toUpperCase();
      prev.commNet += dir === 'PAY' ? amt : -amt;
      groups.set(key, prev);
    }

    const arr = Array.from(groups.values()).map((g) => ({
      ...g,
      pending: Math.max(0, g.billed - g.paid + g.commNet),
    }));
    arr.sort((a, b) => b.pending - a.pending || b.billed - a.billed);

    if (!query) return arr;
    return arr.filter((g) => g.name.toLowerCase().includes(query));
  }, [activeEntries, data.suppliers, query]);

  // 3b. Selected Supplier Detail Rows
  const selectedSupplierRows = useMemo<CleanLedgerEntry[]>(() => {
    if (!selectedSupplierKey) return [];
    const supplierNameById = new Map<string, string>();
    for (const s of data.suppliers || []) {
      if (s?.id && s?.name) supplierNameById.set(s.id, String(s.name).trim());
    }
    const resolveSupKey = (e: Row) => {
      const sId = e.supplier_id || e.supplierId;
      const byId = sId ? supplierNameById.get(sId) : '';
      return (byId || String(e.party || '').trim() || 'General Material').toLowerCase();
    };

    const matchingBillIds = new Set<string>();
    const combined: Array<Row & { __rowType: 'BILL' | 'PAYMENT' | 'COMMISSION' }> = [];

    for (const e of activeEntries) {
      if (e.kind !== 'MATERIAL') continue;
      if (resolveSupKey(e) === selectedSupplierKey) {
        matchingBillIds.add(e.id);
        if (matchesDateFilter(e.date, customFrom, customTo)) {
          combined.push({ ...e, __rowType: 'BILL' });
        }
      }
    }

    for (const e of activeEntries) {
      if (e.kind !== 'SUPPLIER_PAYMENT') continue;
      const matchesLinked = e.linked_entry_id && matchingBillIds.has(e.linked_entry_id);
      const matchesParty = !e.linked_entry_id && resolveSupKey(e) === selectedSupplierKey;
      if ((matchesLinked || matchesParty) && matchesDateFilter(e.date, customFrom, customTo)) {
        combined.push({ ...e, __rowType: 'PAYMENT' });
      }
    }

    for (const e of activeEntries) {
      if (e.kind !== 'COMMISSION') continue;
      if (resolveSupKey(e) === selectedSupplierKey && matchesDateFilter(e.date, customFrom, customTo)) {
        combined.push({ ...e, __rowType: 'COMMISSION' });
      }
    }

    return combined
      .sort((a, b) => getSortTs(b) - getSortTs(a))
      .map((e) => {
        const amt = Number(e.amount || 0);
        const siteName = siteMap.get(e.site_id) || 'Work Site';
        const sId = e.supplier_id || e.supplierId;
        const partyName = (sId ? supplierNameById.get(sId) : '') || String(e.party || '').trim();
        const cleanRef = e.reference ? String(e.reference).replace(/\[doc:[^\]]+\]/g, '').trim() : '';
        const billTitle = partyName ? `${partyName} · ${siteName}` : siteName;
        const isBill = e.__rowType === 'BILL';
        const isComm = e.__rowType === 'COMMISSION';
        const commPay =
          isComm &&
          String(e.commission_direction || e.commissionDirection || 'RECEIVE').toUpperCase() === 'PAY';

        return {
          id: e.id,
          rawEntry: e,
          date: formatDateLabel(e.date),
          badgeText: isBill
            ? 'Material Bill'
            : isComm
              ? commPay
                ? 'Comm (Pay +)'
                : 'Comm (Rec -)'
              : 'Bill Paid',
          badgeBg: isBill ? '#FEF3C7' : isComm ? '#EFF6FF' : '#DCFCE7',
          badgeColor: isBill ? '#B45309' : isComm ? '#1D4ED8' : '#15803D',
          invoiceRef: isBill && cleanRef ? cleanRef : undefined,
          mode: e.mode || (isBill ? 'BILL' : isComm ? 'RECORD' : 'CASH'),
          sitePartyLine: billTitle,
          narration: '',
          amount: amt,
          amountPrefix: isBill ? '' : isComm ? (commPay ? '+' : '-') : '-',
          amountColor: isBill ? '#B45309' : isComm ? (commPay ? '#DC2626' : '#0284C7') : '#15803D',
          amountSubLabel: isBill ? 'Bill Added' : isComm ? 'Commission' : 'Paid to Supplier',
        };
      });
  }, [selectedSupplierKey, activeEntries, data.suppliers, siteMap, customFrom, customTo]);

  // 4. Payments Rows
  const paymentRows = useMemo<CleanLedgerEntry[]>(() => {
    const filtered = activeEntries
      .filter((e) => {
        if (!matchesDateFilter(e.date, customFrom, customTo)) return false;
        if (paymentFilter === 'IN') return e.kind === 'RECEIPT';
        if (paymentFilter === 'OUT') return ['WAGE_PAYMENT', 'SUPPLIER_PAYMENT'].includes(e.kind);
        return ['RECEIPT', 'WAGE_PAYMENT', 'SUPPLIER_PAYMENT'].includes(e.kind);
      })
      .sort((a, b) => getSortTs(b) - getSortTs(a))
      .map((e) => {
        const amt = Number(e.amount || 0);
        const isIn = e.kind === 'RECEIPT';
        const siteName = siteMap.get(e.site_id) || 'Work Site';
        const person = e.worker_id ? workerMap.get(e.worker_id)?.name : e.party;
        const cleanRef = e.reference ? String(e.reference).replace(/\[doc:[^\]]+\]/g, '').trim() : '';
        const narration =
          e.kind === 'SUPPLIER_PAYMENT'
            ? ''
            : extractPaymentNarration(e.description, entryLabels[e.kind] || 'Payment');

        return {
          id: e.id,
          rawEntry: e,
          date: formatDateLabel(e.date),
          badgeText: isIn ? 'Received' : 'Paid',
          badgeBg: isIn ? '#DCFCE7' : '#FEE2E2',
          badgeColor: isIn ? '#15803D' : '#DC2626',
          invoiceRef: cleanRef || undefined,
          mode: e.mode || 'CASH',
          sitePartyLine: person ? `${siteName} • ${person}` : siteName,
          narration,
          amount: amt,
          amountPrefix: isIn ? '+' : '-',
          amountColor: isIn ? '#15803D' : '#DC2626',
          amountSubLabel: isIn ? 'Money In' : 'Money Out',
        };
      });

    if (!query) return filtered;
    return filtered.filter(
      (r) =>
        r.sitePartyLine.toLowerCase().includes(query) ||
        r.narration.toLowerCase().includes(query) ||
        r.date.toLowerCase().includes(query)
    );
  }, [activeEntries, paymentFilter, query, siteMap, workerMap, customFrom, customTo]);

  // 5. Expenses Rows
  const expenseRows = useMemo<CleanLedgerEntry[]>(() => {
    const filtered = activeEntries
      .filter((e) => e.kind === 'EXPENSE' && matchesDateFilter(e.date, customFrom, customTo))
      .sort((a, b) => getSortTs(b) - getSortTs(a))
      .map((e) => {
        const amt = Number(e.amount || 0);
        const siteName = siteMap.get(e.site_id) || 'Work Site';
        const narration = extractPaymentNarration(e.description, 'Other Expense');
        return {
          id: e.id,
          rawEntry: e,
          date: formatDateLabel(e.date),
          badgeText: 'Expense',
          badgeBg: '#FEE2E2',
          badgeColor: '#DC2626',
          mode: e.mode || 'RECORD',
          sitePartyLine: e.party ? `${siteName} • ${e.party}` : siteName,
          narration,
          amount: amt,
          amountPrefix: '-',
          amountColor: '#DC2626',
          amountSubLabel: 'Site Expense',
        };
      });

    if (!query) return filtered;
    return filtered.filter(
      (r) =>
        r.sitePartyLine.toLowerCase().includes(query) ||
        r.narration.toLowerCase().includes(query) ||
        r.date.toLowerCase().includes(query)
    );
  }, [activeEntries, query, siteMap, customFrom, customTo]);

  const menuItems: Array<{
    key: LedgerSection;
    title: string;
    subtitle: string;
    icon: string;
    iconBg: string;
    iconColor: string;
  }> = [
      {
        key: 'PASSBOOK',
        title: 'Passbook',
        subtitle: 'All money received and paid out',
        icon: 'book-outline',
        iconBg: '#EFF6FF',
        iconColor: '#1D4ED8',
      },
      {
        key: 'LABOUR',
        title: 'Labour',
        subtitle: 'Select worker to view balance & payments',
        icon: 'people-outline',
        iconBg: '#F3E8FF',
        iconColor: '#7E22CE',
      },
      {
        key: 'MATERIAL',
        title: 'Material',
        subtitle: 'Supplier bills & payment history',
        icon: 'cube-outline',
        iconBg: '#FEF3C7',
        iconColor: '#D97706',
      },
      {
        key: 'PAYMENTS',
        title: 'Payments',
        subtitle: 'Receipts & outgoing payments',
        icon: 'swap-horizontal-outline',
        iconBg: '#DCFCE7',
        iconColor: '#15803D',
      },
      {
        key: 'EXPENSE',
        title: 'Expenses',
        subtitle: 'Other site expenses (tea, fuel, rent)',
        icon: 'receipt-outline',
        iconBg: '#FEE2E2',
        iconColor: '#DC2626',
      },
    ];

  const selectedSupplier = selectedSupplierKey
    ? supplierLedgerList.find((s) => s.key === selectedSupplierKey)
    : null;

  const navTitle = selectedSupplier
    ? selectedSupplier.name
    : activeSection === 'PASSBOOK'
      ? 'Passbook'
      : activeSection === 'LABOUR'
        ? 'Labour Ledger'
        : activeSection === 'MATERIAL'
          ? 'Material'
          : activeSection === 'PAYMENTS'
            ? 'Payments'
            : activeSection === 'EXPENSE'
              ? 'Expenses'
              : 'Report';

  const navSubtitle = selectedSupplier
    ? 'Material Bills & Payment History'
    : activeSection === 'PASSBOOK'
      ? 'Money In & Money Out Register'
      : activeSection === 'LABOUR'
        ? 'Worker Balance & Payment History'
        : activeSection === 'MATERIAL'
          ? 'Supplier-wise Bills & Payments'
          : activeSection === 'PAYMENTS'
            ? 'Client Receipts & Outgoing Payments'
            : activeSection === 'EXPENSE'
              ? 'Miscellaneous Site Expenses'
              : 'Select a category to view report';

  const handleBack = () => {
    if (selectedSupplierKey) {
      setSelectedSupplierKey(null);
      return;
    }
    if (activeSection) {
      setActiveSection(null);
      setSearch('');
      setSelectedWorkerId(null);
      setWorkerPickerOpen(false);
      setWorkerSearch('');
      setCustomFrom('');
      setCustomTo('');
      return;
    }
    onBack();
  };

  const showDateFilter =
    activeSection === 'PASSBOOK' ||
    activeSection === 'LABOUR' ||
    activeSection === 'PAYMENTS' ||
    activeSection === 'EXPENSE' ||
    (activeSection === 'MATERIAL' && Boolean(selectedSupplierKey));

  return (
    <View style={styles.pageWrapper}>
      <TopNavBar
        title={navTitle}
        subtitle={navSubtitle}
        userInitials={data.user.name}
        organizationName={data.organization.name}
        onOpenProfile={onOpenProfile}
        onBack={handleBack}
        onRefresh={onRefresh}
        refreshing={refreshing}
      />

      <ScrollView
        style={styles.root}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} />
        }
      >
        <View style={styles.container}>
          {/* ===================================================== */}
          {/* HOME MENU: 5 Vertical Category Rows                   */}
          {/* ===================================================== */}
          {!activeSection ? (
            <View style={styles.menuList}>
              {menuItems.map((item) => (
                <Pressable
                  key={item.key}
                  onPress={() => {
                    setActiveSection(item.key);
                    setSearch('');
                    if (item.key === 'LABOUR') {
                      const firstWorker = [...(data.workers || [])].sort((a, b) =>
                        String(a.name || '').localeCompare(String(b.name || ''))
                      )[0];
                      setSelectedWorkerId(firstWorker ? firstWorker.id : null);
                    } else {
                      setSelectedWorkerId(null);
                    }
                    setWorkerPickerOpen(false);
                    setWorkerSearch('');
                    setSelectedSupplierKey(null);
                    setCustomFrom('');
                    setCustomTo('');
                  }}
                  style={({ pressed }) => [styles.menuCard, pressed && styles.menuCardPressed]}
                >
                  <View style={[styles.menuIconBox, { backgroundColor: item.iconBg }]}>
                    <AppIcon name={item.icon as any} size={20} color={item.iconColor} />
                  </View>
                  <View style={styles.menuTextCol}>
                    <Text style={styles.menuTitle}>{item.title}</Text>
                    <Text style={styles.menuSub} numberOfLines={1}>
                      {item.subtitle}
                    </Text>
                  </View>
                  <AppIcon name="chevron-forward" size={18} color="#94A3B8" />
                </Pressable>
              ))}
            </View>
          ) : null}

          {/* ===================================================== */}
          {/* SEARCH BAR (Passbook, Material list, Payments, Expense)*/}
          {/* ===================================================== */}
          {activeSection &&
            activeSection !== 'LABOUR' &&
            !selectedSupplierKey ? (
            <View style={styles.searchBox}>
              <AppIcon name="search" size={16} color="#64748B" />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder={
                  activeSection === 'MATERIAL'
                    ? 'Search supplier name...'
                    : 'Search date, site or narration...'
                }
                placeholderTextColor="#94A3B8"
                style={styles.searchInput}
              />
              {search ? (
                <Pressable onPress={() => setSearch('')}>
                  <AppIcon name="close-circle" size={16} color="#94A3B8" />
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {/* ===================================================== */}
          {/* APP-STANDARD CALENDAR DATE FILTER (From / To)         */}
          {/* ===================================================== */}
          {showDateFilter ? (
            <View style={styles.customDateRow}>
              <Pressable
                onPress={() => setCalendarTarget('from')}
                style={({ pressed }) => [styles.customDateField, pressed && { opacity: 0.85 }]}
              >
                <AppIcon name="calendar-outline" size={16} color={Colors.primary} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.customDateLabel}>From Date</Text>
                  <Text
                    style={[
                      styles.customDateValue,
                      !customFrom && styles.customDatePlaceholder,
                    ]}
                    numberOfLines={1}
                  >
                    {customFrom ? formatDateLabel(customFrom) : 'Select date'}
                  </Text>
                </View>
              </Pressable>

              <Pressable
                onPress={() => setCalendarTarget('to')}
                style={({ pressed }) => [styles.customDateField, pressed && { opacity: 0.85 }]}
              >
                <AppIcon name="calendar-outline" size={16} color={Colors.primary} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.customDateLabel}>To Date</Text>
                  <Text
                    style={[
                      styles.customDateValue,
                      !customTo && styles.customDatePlaceholder,
                    ]}
                    numberOfLines={1}
                  >
                    {customTo ? formatDateLabel(customTo) : 'Select date'}
                  </Text>
                </View>
              </Pressable>

              {customFrom || customTo ? (
                <Pressable
                  onPress={() => {
                    setCustomFrom('');
                    setCustomTo('');
                  }}
                  style={styles.clearDateBtn}
                >
                  <AppIcon name="close-circle" size={16} color="#64748B" />
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {/* ===================================================== */}
          {/* 2. LABOUR: Search-in-Bar Worker Selector              */}
          {/* ===================================================== */}
          {activeSection === 'LABOUR' ? (
            <View style={styles.workerComboCard}>
              {!workerPickerOpen ? (
                <Pressable
                  onPress={() => setWorkerPickerOpen(true)}
                  style={({ pressed }) => [styles.selectBarInner, pressed && { opacity: 0.85 }]}
                >
                  <View style={styles.selectBarIcon}>
                    <AppIcon name="person" size={16} color="#7E22CE" />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.selectBarValue} numberOfLines={1}>
                      {selectedWorkerData
                        ? `${selectedWorkerData.worker.name}${selectedWorkerData.worker.skill ? ` (${selectedWorkerData.worker.skill})` : ''}`
                        : 'Choose a worker...'}
                    </Text>
                  </View>
                  <AppIcon name="chevron-down" size={18} color="#64748B" />
                </Pressable>
              ) : (
                <View style={styles.selectBarInner}>
                  <View style={styles.selectBarIcon}>
                    <AppIcon name="search" size={16} color="#7E22CE" />
                  </View>
                  <TextInput
                    value={workerSearch}
                    onChangeText={setWorkerSearch}
                    placeholder="Search worker by name or skill..."
                    placeholderTextColor="#94A3B8"
                    style={styles.comboSearchInput}
                    autoFocus
                  />
                  <Pressable
                    onPress={() => {
                      if (workerSearch) {
                        setWorkerSearch('');
                      } else {
                        setWorkerPickerOpen(false);
                      }
                    }}
                    hitSlop={6}
                  >
                    <AppIcon name={workerSearch ? 'close-circle' : 'chevron-up'} size={18} color="#64748B" />
                  </Pressable>
                </View>
              )}

              {/* Connected Dropdown List directly under the search/select bar */}
              {workerPickerOpen ? (
                <View style={styles.inlineDropdownSection}>
                  <ScrollView
                    style={styles.inlineDropdownScroll}
                    nestedScrollEnabled
                    showsVerticalScrollIndicator
                    keyboardShouldPersistTaps="handled"
                  >
                    {filteredWorkers.length > 0 ? (
                      filteredWorkers.map((w, idx) => {
                        const initials = String(w.name || 'W')
                          .trim()
                          .split(/\s+/)
                          .slice(0, 2)
                          .map((p: string) => p[0]?.toUpperCase() || '')
                          .join('');

                        return (
                          <Pressable
                            key={w.id}
                            onPress={() => {
                              setSelectedWorkerId(w.id);
                              setWorkerPickerOpen(false);
                              setWorkerSearch('');
                            }}
                            style={[
                              styles.dropdownItem,
                              idx < filteredWorkers.length - 1 && styles.dropdownItemBorder,
                            ]}
                          >
                            <View style={styles.dropdownAvatar}>
                              <Text style={styles.dropdownAvatarText}>{initials || 'W'}</Text>
                            </View>
                            <View style={{ flex: 1, minWidth: 0 }}>
                              <Text style={styles.dropdownItemName} numberOfLines={1}>
                                {w.name}
                              </Text>
                              <Text style={styles.dropdownItemSkill} numberOfLines={1}>
                                {w.skill || 'Worker'}
                              </Text>
                            </View>
                            <AppIcon name="chevron-forward" size={15} color="#CBD5E1" />
                          </Pressable>
                        );
                      })
                    ) : (
                      <Text style={styles.dropdownEmptyText}>No workers found.</Text>
                    )}
                  </ScrollView>
                </View>
              ) : null}
            </View>
          ) : null}

          {/* ===================================================== */}
          {/* 1. PASSBOOK                                           */}
          {/* ===================================================== */}
          {activeSection === 'PASSBOOK' ? (
            <CleanEntryList
              onEditEntry={onEditEntry}
              onLongPressMaterial={onLongPressEntry || onOpenMaterialBill}
              rows={passbookRows}
              emptyTitle="No Passbook Entries"
              emptyDesc="No money received or outgoing payments match this filter."
            />
          ) : null}

          {/* ===================================================== */}
          {/* 2b. LABOUR REPORT (Below Select Bar & Date Filter)    */}
          {/* ===================================================== */}
          {activeSection === 'LABOUR' ? (
            selectedWorkerData ? (
              <View style={styles.listStack}>
                {/* Worker Summary Card (Due vs Advance auto-calculation) */}
                <Card style={styles.summaryHeroCard}>
                  <View style={styles.summaryHeroHeader}>
                    <View>
                      <Text style={styles.summaryHeroTitle}>
                        {selectedWorkerData.worker.name}
                      </Text>
                      <Text style={styles.summaryHeroSub}>
                        {selectedWorkerData.worker.skill || 'Worker'}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.statusChip,
                        {
                          backgroundColor:
                            selectedWorkerData.balance > 0
                              ? '#FFFBEB'
                              : selectedWorkerData.balance < 0
                                ? '#EFF6FF'
                                : '#F0FDF4',
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.statusChipText,
                          {
                            color:
                              selectedWorkerData.balance > 0
                                ? '#B45309'
                                : selectedWorkerData.balance < 0
                                  ? '#1D4ED8'
                                  : '#15803D',
                          },
                        ]}
                      >
                        {selectedWorkerData.balance > 0
                          ? 'To Pay'
                          : selectedWorkerData.balance < 0
                            ? 'Advance'
                            : 'Settled'}
                      </Text>
                    </View>
                  </View>

                  {selectedWorkerData.hasFromFilter && selectedWorkerData.openingBalance !== 0 ? (
                    <View style={styles.openingRow}>
                      <Text style={styles.openingLabel}>
                        {selectedWorkerData.openingBalance > 0
                          ? 'Previous Due'
                          : 'Previous Advance'}
                      </Text>
                      <Text
                        style={[
                          styles.openingVal,
                          {
                            color:
                              selectedWorkerData.openingBalance > 0
                                ? '#B45309'
                                : '#1D4ED8',
                          },
                        ]}
                      >
                        {money(Math.abs(selectedWorkerData.openingBalance))}
                      </Text>
                    </View>
                  ) : null}

                  <View style={styles.summaryMiniGrid}>
                    <View style={styles.summaryMiniBox}>
                      <Text style={styles.summaryMiniLabel}>Earned</Text>
                      <Text style={[styles.summaryMiniVal, { color: '#15803D' }]}>
                        {money(selectedWorkerData.earned)}
                      </Text>
                    </View>
                    <View style={styles.summaryMiniBox}>
                      <Text style={styles.summaryMiniLabel}>Paid</Text>
                      <Text style={[styles.summaryMiniVal, { color: '#1D4ED8' }]}>
                        {money(selectedWorkerData.paid)}
                      </Text>
                    </View>
                    <View style={styles.summaryMiniBox}>
                      <Text style={styles.summaryMiniLabel}>
                        {selectedWorkerData.balance < 0 ? 'Advance' : 'Balance Due'}
                      </Text>
                      <Text
                        style={[
                          styles.summaryMiniVal,
                          {
                            color:
                              selectedWorkerData.balance > 0
                                ? '#B45309'
                                : selectedWorkerData.balance < 0
                                  ? '#1D4ED8'
                                  : '#15803D',
                          },
                        ]}
                      >
                        {money(Math.abs(selectedWorkerData.balance))}
                      </Text>
                    </View>
                  </View>
                </Card>

                <CleanEntryList
                  onEditEntry={onEditEntry}
                  onLongPressMaterial={onLongPressEntry || onOpenMaterialBill}
                  rows={selectedWorkerData.rows}
                  emptyTitle="No Payment Entries"
                  emptyDesc="No wage payments or receipts match this filter for the selected worker."
                />
              </View>
            ) : !workerPickerOpen ? (
              <View style={styles.subtleHintBox}>
                <AppIcon name="information-circle-outline" size={16} color="#64748B" />
                <Text style={styles.subtleHintText}>
                  Choose a worker above to view their balance and payment history.
                </Text>
              </View>
            ) : null
          ) : null}

          {/* ===================================================== */}
          {/* 3. MATERIAL LIST & SUPPLIER DETAIL                    */}
          {/* ===================================================== */}
          {activeSection === 'MATERIAL' ? (
            selectedSupplierKey && selectedSupplier ? (
              <View style={styles.listStack}>
                <Card style={styles.summaryHeroCard}>
                  <View style={styles.summaryMiniGrid}>
                    <View style={styles.summaryMiniBox}>
                      <Text style={styles.summaryMiniLabel}>Total Billed</Text>
                      <Text style={[styles.summaryMiniVal, { color: '#0F172A' }]}>
                        {money(selectedSupplier.billed)}
                      </Text>
                    </View>
                    <View style={styles.summaryMiniBox}>
                      <Text style={styles.summaryMiniLabel}>Paid</Text>
                      <Text style={[styles.summaryMiniVal, { color: '#15803D' }]}>
                        {money(selectedSupplier.paid)}
                      </Text>
                    </View>
                    <View style={styles.summaryMiniBox}>
                      <Text style={styles.summaryMiniLabel}>Pending</Text>
                      <Text style={[styles.summaryMiniVal, { color: '#B45309' }]}>
                        {money(selectedSupplier.pending)}
                      </Text>
                    </View>
                  </View>
                </Card>

                <CleanEntryList
                  onEditEntry={onEditEntry}
                  onLongPressMaterial={onLongPressEntry || onOpenMaterialBill}
                  rows={selectedSupplierRows}
                  emptyTitle="No Material Entries"
                  emptyDesc="No material bills or payments match this filter."
                />
              </View>
            ) : supplierLedgerList.length > 0 ? (
              <View style={styles.listStack}>
                {supplierLedgerList.map((s) => (
                  <Pressable
                    key={s.key}
                    onPress={() => setSelectedSupplierKey(s.key)}
                  >
                    <Card style={styles.partyCard}>
                      <View style={styles.partyTopRow}>
                        <View style={[styles.partyAvatar, { backgroundColor: '#FEF3C7' }]}>
                          <AppIcon name="cube" size={16} color="#D97706" />
                        </View>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={styles.partyName} numberOfLines={1}>
                            {s.name}
                          </Text>
                        </View>
                        <AppIcon name="chevron-forward" size={16} color="#94A3B8" />
                      </View>
                    </Card>
                  </Pressable>
                ))}
              </View>
            ) : (
              <EmptyState
                title="No Material Bills Found"
                description="Material bills and supplier payments will appear here."
              />
            )
          ) : null}

          {/* ===================================================== */}
          {/* 4. PAYMENTS                                           */}
          {/* ===================================================== */}
          {activeSection === 'PAYMENTS' ? (
            <View style={styles.listStack}>
              <View style={styles.subFilterRow}>
                {[
                  { key: 'ALL' as const, label: 'All' },
                  { key: 'IN' as const, label: 'Received' },
                  { key: 'OUT' as const, label: 'Paid Out' },
                ].map((f) => (
                  <Pressable
                    key={f.key}
                    onPress={() => setPaymentFilter(f.key)}
                    style={[
                      styles.subFilterPill,
                      paymentFilter === f.key && styles.subFilterPillActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.subFilterText,
                        paymentFilter === f.key && styles.subFilterTextActive,
                      ]}
                    >
                      {f.label}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <CleanEntryList
                onEditEntry={onEditEntry}
                onLongPressMaterial={onLongPressEntry || onOpenMaterialBill}
                rows={paymentRows}
                emptyTitle="No Payments Found"
                emptyDesc="No receipts or outgoing payments match this filter."
              />
            </View>
          ) : null}

          {/* ===================================================== */}
          {/* 5. EXPENSES                                           */}
          {/* ===================================================== */}
          {activeSection === 'EXPENSE' ? (
            <CleanEntryList
              onEditEntry={onEditEntry}
              onLongPressMaterial={onLongPressEntry || onOpenMaterialBill}
              rows={expenseRows}
              emptyTitle="No Expenses Found"
              emptyDesc="No site expenses match this filter."
            />
          ) : null}
        </View>
      </ScrollView>

      {/* App-Standard Calendar Picker Modal */}
      <CalendarPickerModal
        visible={calendarTarget !== null}
        title={calendarTarget === 'from' ? 'Select From Date' : 'Select To Date'}
        selectedDate={
          calendarTarget === 'from'
            ? customFrom || today()
            : customTo || today()
        }
        minDate={calendarTarget === 'to' ? customFrom || undefined : undefined}
        maxDate={calendarTarget === 'from' ? customTo || today() : today()}
        minDateMessage="To Date cannot be earlier than From Date."
        maxDateMessage={
          calendarTarget === 'from' && customTo
            ? 'From Date cannot be later than To Date.'
            : 'Future dates cannot be selected.'
        }
        allowClear
        onSelect={(picked) => {
          if (calendarTarget === 'from') setCustomFrom(picked || '');
          else if (calendarTarget === 'to') setCustomTo(picked || '');
          setCalendarTarget(null);
        }}
        onClose={() => setCalendarTarget(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  pageWrapper: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  root: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 110,
  },
  container: {
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
    paddingHorizontal: 16,
    paddingTop: 14,
    gap: 10,
  },

  /* 5-Item Vertical Menu */
  menuList: {
    gap: 10,
  },
  menuCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  menuCardPressed: {
    opacity: 0.85,
    backgroundColor: '#F8FAFC',
  },
  menuIconBox: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  menuTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  menuTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0F172A',
  },
  menuSub: {
    fontSize: 12,
    color: '#64748B',
    fontWeight: '500',
  },

  /* Search & Inline Select Dropdown */
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    paddingHorizontal: 10,
    height: 38,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: '#0F172A',
    backgroundColor: 'transparent',
  },
  workerComboCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    overflow: 'hidden',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  selectBarInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  selectBarIcon: {
    width: 32,
    height: 32,
    borderRadius: 9,
    backgroundColor: '#F3E8FF',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  selectBarValue: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  comboSearchInput: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '600',
    color: '#0F172A',
    backgroundColor: 'transparent',
    paddingVertical: 2,
  },
  inlineDropdownSection: {
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 6,
    backgroundColor: '#FFFFFF',
  },
  inlineDropdownScroll: {
    maxHeight: 260,
  },
  dropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: 8,
    gap: 10,
  },
  dropdownItemBorder: {
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  dropdownAvatar: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: '#F3E8FF',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  dropdownAvatarText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#7E22CE',
  },
  dropdownItemName: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
  },
  dropdownItemSkill: {
    fontSize: 11,
    color: '#64748B',
  },
  dropdownBalChip: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    flexShrink: 0,
  },
  dropdownBalText: {
    fontSize: 10.5,
    fontWeight: '800',
  },
  dropdownEmptyText: {
    textAlign: 'center',
    fontSize: 12,
    color: '#64748B',
    paddingVertical: 16,
  },
  subtleHintBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 14,
    paddingHorizontal: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  subtleHintText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
  },

  /* Date Filter */
  dateFilterWrap: {
    gap: 8,
  },
  dateChipsRow: {
    flexDirection: 'row',
    gap: 6,
    paddingVertical: 2,
  },
  dateChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  dateChipActive: {
    backgroundColor: '#0F172A',
    borderColor: '#0F172A',
  },
  dateChipText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#475569',
  },
  dateChipTextActive: {
    color: '#FFFFFF',
  },
  customDateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  customDateField: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  clearDateBtn: {
    width: 34,
    height: 34,
    borderRadius: 9,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  customDateLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#64748B',
  },
  customDateValue: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  customDatePlaceholder: {
    color: '#94A3B8',
    fontWeight: '600',
  },

  /* Summary Card */
  summaryHeroCard: {
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
    gap: 10,
  },
  summaryHeroHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  summaryHeroTitle: {
    fontSize: 15,
    fontWeight: '900',
    color: '#0F172A',
  },
  summaryHeroSub: {
    fontSize: 11.5,
    color: '#64748B',
    fontWeight: '600',
    marginTop: 1,
  },
  statusChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  statusChipText: {
    fontSize: 11.5,
    fontWeight: '800',
  },
  openingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  openingLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
  },
  openingVal: {
    fontSize: 11.5,
    fontWeight: '800',
  },
  summaryMiniGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  summaryMiniBox: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    padding: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    gap: 2,
  },
  summaryMiniLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#64748B',
  },
  summaryMiniVal: {
    fontSize: 13.5,
    fontWeight: '900',
  },

  /* Clean Entry Cards */
  listStack: {
    gap: 6,
  },
  entryCard: {
    padding: 8,
    gap: 5,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  entryTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  entryLeftCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  entryMetaLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexWrap: 'wrap',
  },
  entryDateText: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#64748B',
  },
  typeBadge: {
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  typeBadgeText: {
    fontSize: 9.5,
    fontWeight: '800',
  },
  modeTag: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  modeTagText: {
    fontSize: 8.5,
    fontWeight: '800',
    color: '#475569',
  },
  entrySitePartyText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  entryRightCol: {
    alignItems: 'flex-end',
    gap: 2,
    flexShrink: 0,
  },
  entryAmountText: {
    fontSize: 13.5,
    fontWeight: '900',
  },
  narrationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  narrationBox: {
    flex: 1,
    minWidth: 0,
    backgroundColor: '#F8FAFC',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: '#F1F5F9',
  },
  entryEditBtn: {
    width: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#EFF6FF',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    flexShrink: 0,
  },
  narrationText: {
    fontSize: 11.5,
    fontWeight: '500',
    color: '#1E293B',
    lineHeight: 15,
  },

  /* Supplier List Cards */
  partyCard: {
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  partyTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  partyAvatar: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  partyName: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#0F172A',
  },
  partySkill: {
    fontSize: 11.5,
    color: '#64748B',
    marginTop: 1,
  },
  partyRightSummary: {
    alignItems: 'flex-end',
    gap: 1,
    flexShrink: 0,
  },
  partyPendingAmt: {
    fontSize: 13.5,
    fontWeight: '900',
  },
  partyPendingLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#64748B',
  },

  /* Payment Filter Pills */
  subFilterRow: {
    flexDirection: 'row',
    gap: 8,
  },
  subFilterPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  subFilterPillActive: {
    backgroundColor: '#EFF6FF',
    borderColor: '#93C5FD',
  },
  subFilterText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#64748B',
  },
  subFilterTextActive: {
    color: '#1D4ED8',
  },
});
