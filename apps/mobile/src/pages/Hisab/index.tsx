import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  Pressable,
  StyleSheet,
  RefreshControl,
  TextInput,
  Platform,
} from 'react-native';
import { Colors } from '../../theme/colors';
import { AppIcon } from '../../components/icons/AppIcon';
import { Ionicons } from '@expo/vector-icons';
import { Card } from '../../components/common/Card';
import { EmptyState } from '../../components/common/EmptyState';
import { TopNavBar } from '../../components/common/TopNavBar';
import { Snapshot, Row } from '../../types';
import { money, sortEntriesNewestFirst, extractPaymentNarration } from '../../finance';
import { entryLabels } from '../../forms';
import { useLanguage } from '../../i18n';

interface HisabPageProps {
  data: Snapshot;
  onOpenEntry?: (kind: string, siteId?: string, workerId?: string, bill?: Row) => void;
  onOpenVoidModal?: (entry: Row) => void;
  onOpenProfile?: () => void;
  onBack?: () => void;
  refreshing: boolean;
  onRefresh: () => void;
}

const PAGE_SIZE = 10;

export function HisabPage({
  data,
  onOpenEntry,
  onOpenVoidModal,
  onOpenProfile,
  onBack,
  refreshing,
  onRefresh,
}: HisabPageProps) {
  const { t, lang } = useLanguage();
  const [search, setSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const scrollRef = useRef<ScrollView>(null);

  const query = search.trim().toLowerCase();

  const activeEntries = useMemo(
    () => data.entries.filter((e) => !e.voided_at),
    [data.entries]
  );

  // Financial KPI totals
  const stats = useMemo(() => {
    let totalInflow = 0;
    let totalMaterial = 0;
    let totalLabour = 0;
    let totalExpense = 0;
    let totalSupplierPaid = 0;

    for (const e of activeEntries) {
      const amt = Number(e.amount || 0);
      if (e.kind === 'RECEIPT') totalInflow += amt;
      else if (e.kind === 'MATERIAL') totalMaterial += amt;
      else if (e.kind === 'WAGE_PAYMENT') totalLabour += amt;
      else if (e.kind === 'EXPENSE') totalExpense += amt;
      else if (e.kind === 'SUPPLIER_PAYMENT') totalSupplierPaid += amt;
    }

    const netCash = totalInflow - (totalLabour + totalSupplierPaid);
    const totalOutflowBills = totalMaterial + totalExpense + totalLabour;

    return {
      totalInflow,
      totalMaterial,
      totalLabour,
      totalExpense,
      totalSupplierPaid,
      netCash,
      totalOutflowBills,
    };
  }, [activeEntries]);

  // Filtered entries list
  const filteredEntries = useMemo(() => {
    const sorted = sortEntriesNewestFirst(data.entries);
    if (!query) return sorted;
    return sorted.filter((e) => {
      const desc = (e.description || '').toLowerCase();
      const party = (e.party || '').toLowerCase();
      const site = (data.sites.find((s) => s.id === e.site_id)?.name || '').toLowerCase();
      const worker = (data.workers.find((w) => w.id === e.worker_id)?.name || '').toLowerCase();
      return (
        desc.includes(query) ||
        party.includes(query) ||
        site.includes(query) ||
        worker.includes(query)
      );
    });
  }, [data.entries, data.sites, data.workers, query]);

  const totalPages = Math.max(1, Math.ceil(filteredEntries.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);

  useEffect(() => {
    setCurrentPage(1);
  }, [query]);

  const paginatedEntries = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredEntries.slice(start, start + PAGE_SIZE);
  }, [filteredEntries, safePage]);

  const pageItems = useMemo(() => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const pages: Array<number | '...'> = [1];
    const start = Math.max(2, safePage - 1);
    const end = Math.min(totalPages - 1, safePage + 1);
    if (start > 2) pages.push('...');
    for (let p = start; p <= end; p++) pages.push(p);
    if (end < totalPages - 1) pages.push('...');
    pages.push(totalPages);
    return pages;
  }, [totalPages, safePage]);

  const goToPage = (page: number) => {
    const next = Math.max(1, Math.min(page, totalPages));
    setCurrentPage(next);
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  };

  return (
    <View style={styles.pageWrapper}>
      {/* Top Navigation Bar */}
      <TopNavBar
        title={t('hisabTitle', 'Hisab & Ledger')}
        subtitle={t('hisabSubtitle', 'Money in, costs incurred & cash paid out')}
        userInitials={data.user.name}
        organizationName={data.organization.name}
        onOpenProfile={onOpenProfile}
        onRefresh={onRefresh}
        refreshing={refreshing}
        onBack={onBack}
      />

      <ScrollView
        ref={scrollRef}
        style={styles.root}
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={Colors.primary}
          />
        }
      >
        <View style={styles.container}>


          {/* 1. FINANCIAL SUMMARY OVERVIEW STRIP */}
          <View style={styles.statsSummaryGrid}>
            {/* Total Inflow (Paisa Aaya) */}
            <View style={[styles.statKpiCard, styles.statKpiGreen]}>
              <View style={styles.statKpiTop}>
                <View style={[styles.statIconBadge, { backgroundColor: '#DCFCE7' }]}>
                  <AppIcon name="arrow-down" size={14} color="#16A34A" />
                </View>
                <Text style={[styles.statKpiLabel, { color: '#166534' }]}>{t('totalInflow', 'Total Inflow')}</Text>
              </View>
              <Text style={[styles.statKpiValue, { color: '#15803D' }]}>
                {money(stats.totalInflow)}
              </Text>
              <Text style={styles.statKpiFoot}>{t('clientReceipts', 'Client Receipts')}</Text>
            </View>

            {/* Total Material Bills */}
            <View style={[styles.statKpiCard, styles.statKpiAmber]}>
              <View style={styles.statKpiTop}>
                <View style={[styles.statIconBadge, { backgroundColor: '#FEF3C7' }]}>
                  <AppIcon name="cube" size={14} color="#D97706" />
                </View>
                <Text style={[styles.statKpiLabel, { color: '#92400E' }]}>{t('materialBills', 'Material Bills')}</Text>
              </View>
              <Text style={[styles.statKpiValue, { color: '#B45309' }]}>
                {money(stats.totalMaterial)}
              </Text>
              <Text style={styles.statKpiFoot}>{t('suppliesCost', 'Supplies Cost')}</Text>
            </View>

            {/* Labour Payments */}
            <View style={[styles.statKpiCard, styles.statKpiPurple]}>
              <View style={styles.statKpiTop}>
                <View style={[styles.statIconBadge, { backgroundColor: '#F3E8FF' }]}>
                  <AppIcon name="people" size={14} color="#7E22CE" />
                </View>
                <Text style={[styles.statKpiLabel, { color: '#6B21A8' }]}>{t('labourPaid', 'Labour Paid')}</Text>
              </View>
              <Text style={[styles.statKpiValue, { color: '#7E22CE' }]}>
                {money(stats.totalLabour)}
              </Text>
              <Text style={styles.statKpiFoot}>{t('wagesAndAdvance', 'Wages & Advance')}</Text>
            </View>

            {/* Other Expenses */}
            <View style={[styles.statKpiCard, styles.statKpiRed]}>
              <View style={styles.statKpiTop}>
                <View style={[styles.statIconBadge, { backgroundColor: '#FEE2E2' }]}>
                  <AppIcon name="receipt" size={14} color="#DC2626" />
                </View>
                <Text style={[styles.statKpiLabel, { color: '#991B1B' }]}>{t('otherExpenses', 'Other Expenses')}</Text>
              </View>
              <Text style={[styles.statKpiValue, { color: '#B91C1C' }]}>
                {money(stats.totalExpense)}
              </Text>
              <Text style={styles.statKpiFoot}>{t('chaiRentFuel', 'Tea, Rent, Fuel')}</Text>
            </View>
          </View>

          {/* 2. SEARCH & FILTER TOOLBAR */}
          <View style={styles.toolbarCard}>
            {/* Search Input */}
            <View style={styles.searchBox}>
              <AppIcon name="search" size={16} color="#64748B" />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder={t('searchHisabPlaceholder', 'Search description, party or site...')}
                placeholderTextColor="#94A3B8"
                style={styles.searchInput}
              />
              {search ? (
                <Pressable onPress={() => setSearch('')}>
                  <AppIcon name="close-circle" size={16} color="#94A3B8" />
                </Pressable>
              ) : null}
            </View>
          </View>

          {/* 4. TRANSACTION ENTRIES LIST */}
          <View style={styles.entriesListSection}>
            <View style={styles.listHeaderRow}>
              <Text style={styles.listHeaderTitle}>
                {t('transactions', 'Transactions')} ({filteredEntries.length})
              </Text>
              {filteredEntries.length > 0 ? (
                <Text style={styles.listHeaderSub}>
                  {totalPages > 1
                    ? `Page ${safePage} of ${totalPages}`
                    : t('sortedByDate', 'Sorted by date (latest first)')}
                </Text>
              ) : null}
            </View>

            {paginatedEntries.map((e) => {
              const isReceipt = e.kind === 'RECEIPT';
              const isMaterial = e.kind === 'MATERIAL';
              const isWage = e.kind === 'WAGE_PAYMENT';
              const isExpense = e.kind === 'EXPENSE';
              const isCommission = e.kind === 'COMMISSION';
              const isSupplierPay = e.kind === 'SUPPLIER_PAYMENT';
              const isBill = isMaterial || isExpense;
              const commPay =
                isCommission &&
                String(e.commission_direction || e.commissionDirection || 'RECEIVE').toUpperCase() === 'PAY';

              const paid = activeEntries
                .filter((p) => p.linked_entry_id === e.id)
                .reduce((s, p) => s + Number(p.amount), 0);
              const pendingAmount = Number(e.amount) - paid;
              const siteName = data.sites.find((s) => s.id === e.site_id)?.name;
              const workerName = e.worker_id
                ? data.workers.find((w) => w.id === e.worker_id)?.name
                : null;

              const iconName = isReceipt
                ? 'arrow-down-circle'
                : isMaterial
                  ? 'cube'
                  : isWage
                    ? 'people'
                    : isExpense
                      ? 'receipt'
                      : 'cash';

              const iconBg = isReceipt
                ? '#DCFCE7'
                : isMaterial
                  ? '#FEF3C7'
                  : isWage
                    ? '#F3E8FF'
                    : isExpense
                      ? '#FEE2E2'
                      : '#EFF6FF';

              const iconColor = isReceipt
                ? '#16A34A'
                : isMaterial
                  ? '#D97706'
                  : isWage
                    ? '#7E22CE'
                    : isExpense
                      ? '#DC2626'
                      : '#2563EB';

              const kindLabel = isReceipt
                ? t('paymentIn', 'Payment In')
                : isMaterial
                  ? t('material', 'Material')
                  : isWage
                    ? t('labour', 'Labour')
                    : isExpense
                      ? t('expense', 'Expense')
                      : isCommission
                        ? (commPay ? 'Comm (Pay)' : 'Comm (Rec)')
                        : t('billPaid', 'Bill Paid');

              const rawDate = String(e.date || '').slice(0, 10);
              const parsedDate = new Date(`${rawDate}T00:00:00`);
              const formattedDate = Number.isNaN(parsedDate.getTime())
                ? rawDate
                : parsedDate.toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                });

              const personName = workerName || e.party || '';
              const metaSubtitle = personName
                ? `${siteName || t('workSite', 'Work Site')} • ${personName}`
                : (siteName || t('workSite', 'Work Site'));

              const docMatch = e.reference ? String(e.reference).match(/\[doc:([^\]]+)\]/) : null;
              const cleanRef = e.reference ? String(e.reference).replace(/\[doc:[^\]]+\]/g, '').trim() : '';
              const docId = docMatch ? docMatch[1] : null;

              const rawBaseNarration = extractPaymentNarration(e.description, entryLabels[e.kind] || 'Entry');
              let baseNarration = rawBaseNarration;
              if (isMaterial) {
                const segs = rawBaseNarration.split(/\s*•\s*/).filter(Boolean);
                const remarkSegs = segs
                  .slice(1)
                  .map((s) => s.trim())
                  .filter(
                    (s) =>
                      s.length > 0 &&
                      !/^Qty:\s*/i.test(s) &&
                      !/^@\s*₹/i.test(s) &&
                      !/^Purchase from\s+/i.test(s)
                  );
                baseNarration = remarkSegs.join(' • ');
              } else if (isCommission) {
                const segs = rawBaseNarration.split(/\s*•\s*/).filter(Boolean);
                baseNarration = segs
                  .map((s) => s.trim())
                  .filter(
                    (s) =>
                      s.length > 0 &&
                      !/^Qty:\s*/i.test(s) &&
                      !/^@\s*₹/i.test(s)
                  )
                  .join(' • ');
              }
              const refLabel = cleanRef ? `${t('ref', 'Ref')}: ${cleanRef}` : '';
              const narrationText = [baseNarration, refLabel].filter(Boolean).join(' • ');

              return (
                <Card
                  key={e.id}
                  style={[
                    styles.entryCard,
                    e.voided_at ? styles.entryCardVoided : null,
                  ]}
                >
                  {/* Row 1: Category Icon + Date/Type + Site/Party on Left, Amount + Mode on Right */}
                  <View style={styles.entryMainRow}>
                    <View style={[styles.entryIconBox, { backgroundColor: iconBg }]}>
                      <AppIcon name={iconName as any} size={15} color={iconColor} />
                    </View>

                    <View style={styles.entryHeaderMetaCol}>
                      <View style={styles.entryMetaRow}>
                        <Text style={styles.entryDateText} numberOfLines={1}>
                          {formattedDate}
                        </Text>
                        <Text style={styles.entryMetaDot}>•</Text>
                        <Text style={[styles.entryKindText, { color: iconColor }]} numberOfLines={1}>
                          {kindLabel}
                        </Text>
                      </View>
                      <Text style={styles.entrySitePartyText} numberOfLines={1} ellipsizeMode="tail">
                        {metaSubtitle}
                      </Text>
                    </View>

                    <View style={styles.entryAmountCol}>
                      <Text
                        style={[
                          styles.entryAmountText,
                          { color: isReceipt || (isCommission && !commPay) ? '#15803D' : '#0F172A' },
                        ]}
                        numberOfLines={1}
                      >
                        {isReceipt || (isCommission && !commPay) ? '+' : '-'} {money(e.amount)}
                      </Text>
                      <View style={styles.modeBadge}>
                        <Text style={styles.modeBadgeText}>{e.mode || 'CASH'}</Text>
                      </View>
                    </View>
                  </View>

                  {/* Row 2: Clean Full-Width Narration (only when present) */}
                  {narrationText ? (
                    <View style={styles.narrationStrip}>
                      <Text style={styles.entryTitle} numberOfLines={1} ellipsizeMode="tail">
                        {narrationText}
                      </Text>
                    </View>
                  ) : null}

                  {/* Row 3: Status Strip (only for Voided entries) */}
                  {e.voided_at ? (
                    <View style={styles.entryCardFooter}>
                      <View style={styles.footerLeftWrap}>
                        <View style={styles.voidTag}>
                          <Text style={styles.voidTagText}>{t('voided', 'VOIDED')}</Text>
                        </View>
                        {e.void_reason || e.voidReason ? (
                          <Text style={styles.voidReasonText} numberOfLines={1} ellipsizeMode="tail">
                            {e.void_reason || e.voidReason}
                          </Text>
                        ) : null}
                      </View>
                      <Text style={styles.voidedFootLabel}>
                        {t('cancelledLabel', 'Cancelled')}
                      </Text>
                    </View>
                  ) : null}
                </Card>
              );
            })}

            {/* Numbered Pagination Bar */}
            {totalPages > 1 ? (
              <View style={styles.paginationCard}>
                <Text style={styles.paginationInfoText}>
                  Showing {(safePage - 1) * PAGE_SIZE + 1}–
                  {Math.min(safePage * PAGE_SIZE, filteredEntries.length)} of{' '}
                  {filteredEntries.length}
                </Text>
                <View style={styles.paginationControls}>
                  <Pressable
                    onPress={() => goToPage(safePage - 1)}
                    disabled={safePage <= 1}
                    style={[
                      styles.pageNavBtn,
                      safePage <= 1 && styles.pageNavBtnDisabled,
                    ]}
                    accessibilityLabel="Previous page"
                  >
                    <AppIcon
                      name="chevron-back"
                      size={15}
                      color={safePage <= 1 ? '#CBD5E1' : '#334155'}
                    />
                  </Pressable>

                  {pageItems.map((item, idx) =>
                    item === '...' ? (
                      <Text key={`ellipsis-${idx}`} style={styles.pageEllipsis}>
                        ...
                      </Text>
                    ) : (
                      <Pressable
                        key={`page-${item}`}
                        onPress={() => goToPage(item)}
                        style={[
                          styles.pageNumBtn,
                          item === safePage && styles.pageNumBtnActive,
                        ]}
                      >
                        <Text
                          style={[
                            styles.pageNumText,
                            item === safePage && styles.pageNumTextActive,
                          ]}
                        >
                          {item}
                        </Text>
                      </Pressable>
                    )
                  )}

                  <Pressable
                    onPress={() => goToPage(safePage + 1)}
                    disabled={safePage >= totalPages}
                    style={[
                      styles.pageNavBtn,
                      safePage >= totalPages && styles.pageNavBtnDisabled,
                    ]}
                    accessibilityLabel="Next page"
                  >
                    <AppIcon
                      name="chevron-forward"
                      size={15}
                      color={safePage >= totalPages ? '#CBD5E1' : '#334155'}
                    />
                  </Pressable>
                </View>
              </View>
            ) : null}

            {/* Empty State */}
            {!filteredEntries.length ? (
              <EmptyState
                title={t('noLedgerEntries', 'No Ledger Entries Found')}
                description={
                  query
                    ? t('noFilterMatchDesc', 'No records match your search. Try a different query or clear filters.')
                    : t('noLedgerEntriesDesc', 'Add a payment, material bill, labour advance or expense to start tracking ledger.')
                }
              />
            ) : null}
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  pageWrapper: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  viewDocBadge: {
    width: 26,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#EFF6FF',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  viewDocBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  root: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  scroll: {
    paddingBottom: 110,
  },
  container: {
    maxWidth: 760,
    width: '100%',
    alignSelf: 'center',
    paddingHorizontal: 16,
    paddingTop: 12,
    gap: 14,
  },

  /* 1. KPI Stats Summary Grid */
  statsSummaryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  statKpiCard: {
    flex: 1,
    flexBasis: '48%',
    minWidth: 140,
    backgroundColor: '#FFFFFF',
    borderRadius: 11,
    padding: 10,
    gap: 2,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  statKpiGreen: {
    backgroundColor: '#F0FDF4',
    borderColor: '#BBF7D0',
  },
  statKpiAmber: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  statKpiPurple: {
    backgroundColor: '#FAF5FF',
    borderColor: '#E9D5FF',
  },
  statKpiRed: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  statKpiTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  statIconBadge: {
    width: 20,
    height: 20,
    borderRadius: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statKpiLabel: {
    fontSize: 11,
    fontWeight: '700',
  },
  statKpiValue: {
    fontSize: 16,
    fontWeight: '900',
    marginTop: 1,
  },
  statKpiFoot: {
    fontSize: 10,
    color: '#64748B',
  },

  /* 2. Toolbar Box */
  toolbarCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 8,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 2,
    elevation: 1,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 9,
    paddingHorizontal: 10,
    height: 36,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: '#0F172A',
    backgroundColor: 'transparent',
    paddingVertical: 2,
  },

  /* 4. Entries List */
  entriesListSection: {
    gap: 8,
  },
  listHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  listHeaderTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#0F172A',
  },
  listHeaderSub: {
    fontSize: 11,
    color: '#64748B',
  },
  entryCard: {
    width: '100%',
    padding: 10,
    gap: 6,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 2,
    elevation: 1,
  },
  entryCardVoided: {
    opacity: 0.65,
    backgroundColor: '#FAFAFA',
  },
  entryMainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  entryIconBox: {
    width: 30,
    height: 30,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  entryHeaderMetaCol: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  entryMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  entryDateText: {
    fontSize: 12,
    color: '#0F172A',
    fontWeight: '700',
  },
  entryMetaDot: {
    fontSize: 9,
    color: '#CBD5E1',
  },
  entryKindText: {
    fontSize: 11,
    fontWeight: '700',
    flexShrink: 1,
  },
  entrySitePartyText: {
    fontSize: 11,
    color: '#475569',
    fontWeight: '600',
  },
  narrationActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  narrationStrip: {
    flex: 1,
    minWidth: 0,
    backgroundColor: '#F8FAFC',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: '#F1F5F9',
    justifyContent: 'center',
  },
  entryTitle: {
    fontSize: 11.5,
    fontWeight: '500',
    color: '#1E293B',
    lineHeight: 15,
  },
  voidTag: {
    backgroundColor: '#FEF2F2',
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#FECACA',
    flexShrink: 0,
  },
  voidTagText: {
    fontSize: 8.5,
    fontWeight: '900',
    color: '#DC2626',
  },
  voidReasonText: {
    fontSize: 10.5,
    color: '#64748B',
    fontStyle: 'italic',
    flexShrink: 1,
  },
  voidedFootLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#94A3B8',
    flexShrink: 0,
  },
  entryAmountCol: {
    alignItems: 'flex-end',
    gap: 2,
    flexShrink: 0,
  },
  entryAmountText: {
    fontSize: 14,
    fontWeight: '900',
  },
  modeBadge: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  modeBadgeText: {
    fontSize: 8.5,
    fontWeight: '800',
    color: '#475569',
  },
  entryCardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    gap: 6,
    minHeight: 28,
  },
  footerLeftWrap: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 5,
  },
  pendingTag: {
    backgroundColor: '#FFFBEB',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  pendingTagText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#B45309',
  },
  paidTag: {
    backgroundColor: '#F0FDF4',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#BBF7D0',
  },
  paidTagText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#15803D',
  },
  paidSoFarText: {
    fontSize: 9.5,
    color: '#64748B',
  },
  btnActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginLeft: 'auto',
  },
  payBillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  payBillBtnText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#1D4ED8',
  },
  voidBtn: {
    width: 26,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FEF2F2',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#FECACA',
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : {}),
  },
  voidBtnText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#DC2626',
  },
  paginationCard: {
    marginTop: 6,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 10,
  },
  paginationInfoText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#64748B',
  },
  paginationControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  pageNavBtn: {
    width: 30,
    height: 30,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : {}),
  },
  pageNavBtnDisabled: {
    opacity: 0.55,
  },
  pageNumBtn: {
    minWidth: 30,
    height: 30,
    paddingHorizontal: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : {}),
  },
  pageNumBtnActive: {
    backgroundColor: '#1E3A8A',
    borderColor: '#1E3A8A',
  },
  pageNumText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  pageNumTextActive: {
    color: '#FFFFFF',
  },
  pageEllipsis: {
    fontSize: 12,
    fontWeight: '700',
    color: '#94A3B8',
    paddingHorizontal: 3,
  },
});


export { VoidEntryPage } from './VoidEntryPage';
export type { VoidEntryPageProps } from './VoidEntryPage';
