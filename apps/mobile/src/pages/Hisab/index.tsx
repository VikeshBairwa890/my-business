import React, { useState, useMemo } from 'react';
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
import { BillImageViewerModal } from '../../components/bills/BillImageViewerModal';
import { getDocFromIndexedDB, fetchDocFromServer } from '../../storage/docStorage';

interface HisabPageProps {
  data: Snapshot;
  onOpenEntry: (kind: string, siteId?: string, workerId?: string, bill?: Row) => void;
  onOpenVoidModal: (entry: Row) => void;
  onOpenProfile?: () => void;
  onBack?: () => void;
  refreshing: boolean;
  onRefresh: () => void;
}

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

  // Document photo viewer state
  const [viewingDoc, setViewingDoc] = useState<{
    url: string;
    title: string;
    date: string;
    amount: number | string;
    party: string;
  } | null>(null);

  const handleOpenDoc = async (docId: string, entry: Row) => {
    try {
      const local = await getDocFromIndexedDB(docId);
      if (local && local.dataUrl) {
        setViewingDoc({
          url: local.dataUrl,
          title: entry.description || 'Bill Photo',
          date: String(entry.date).slice(0, 10),
          amount: entry.amount,
          party: entry.party || '',
        });
        return;
      }
      const remote = await fetchDocFromServer(docId);
      if (remote && remote.blobUrl) {
        setViewingDoc({
          url: remote.blobUrl,
          title: entry.description || 'Bill Photo',
          date: String(entry.date).slice(0, 10),
          amount: entry.amount,
          party: entry.party || '',
        });
      }
    } catch (err) {
      console.warn('Could not open doc:', err);
    }
  };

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
              <Text style={styles.statKpiFoot}>{t('chaiRentFuel', 'Chai, Rent, Fuel')}</Text>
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
                  {t('sortedByDate', 'Sorted by date (latest first)')}
                </Text>
              ) : null}
            </View>

            {filteredEntries.map((e) => {
              const isReceipt = e.kind === 'RECEIPT';
              const isMaterial = e.kind === 'MATERIAL';
              const isWage = e.kind === 'WAGE_PAYMENT';
              const isExpense = e.kind === 'EXPENSE';
              const isSupplierPay = e.kind === 'SUPPLIER_PAYMENT';
              const isBill = isMaterial || isExpense;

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

              const baseNarration = extractPaymentNarration(e.description, entryLabels[e.kind] || 'Entry');
              const narrationText = cleanRef
                ? `${baseNarration} • ${t('ref', 'Ref')}: ${cleanRef}`
                : baseNarration;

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
                          { color: isReceipt ? '#15803D' : '#0F172A' },
                        ]}
                        numberOfLines={1}
                      >
                        {isReceipt ? '+' : '-'} {money(e.amount)}
                      </Text>
                      <View style={styles.modeBadge}>
                        <Text style={styles.modeBadgeText}>{e.mode || 'CASH'}</Text>
                      </View>
                    </View>
                  </View>

                  {/* Row 2: Full-width Clean Narration Box */}
                  <View style={styles.narrationStrip}>
                    <Text style={styles.entryTitle} numberOfLines={2} ellipsizeMode="tail">
                      {narrationText}
                    </Text>
                  </View>

                  {/* Row 3: Consistent Compact Footer Strip */}
                  <View style={styles.entryCardFooter}>
                    <View style={styles.footerLeftWrap}>
                      {e.voided_at ? (
                        <>
                          <View style={styles.voidTag}>
                            <Text style={styles.voidTagText}>{t('voided', 'VOIDED')}</Text>
                          </View>
                          {e.void_reason || e.voidReason ? (
                            <Text style={styles.voidReasonText} numberOfLines={1} ellipsizeMode="tail">
                              {e.void_reason || e.voidReason}
                            </Text>
                          ) : null}
                        </>
                      ) : isBill ? (
                        <>
                          {pendingAmount > 0 ? (
                            <View style={styles.pendingTag}>
                              <Text style={styles.pendingTagText} numberOfLines={1}>
                                {t('pendingAmt', 'Pending: {amount}').replace('{amount}', money(pendingAmount))}
                              </Text>
                            </View>
                          ) : (
                            <View style={styles.paidTag}>
                              <Text style={styles.paidTagText} numberOfLines={1}>{t('fullPaid', 'Full Paid')}</Text>
                            </View>
                          )}
                          {paid > 0 && pendingAmount > 0 ? (
                            <Text style={styles.paidSoFarText} numberOfLines={1}>
                              {t('paidAmount', '(Paid {amount})').replace('{amount}', money(paid))}
                            </Text>
                          ) : null}
                        </>
                      ) : null}

                      {docId ? (
                        <Pressable
                          onPress={() => handleOpenDoc(docId, e)}
                          style={({ pressed }) => [
                            styles.viewDocBadge,
                            pressed && { opacity: 0.8, transform: [{ scale: 0.98 }] },
                          ]}
                        >
                          <AppIcon name="image" size={12} color="#2563EB" />
                          <Text style={styles.viewDocBadgeText} numberOfLines={1}>
                            {lang === 'hi' ? 'फोटो देखें' : 'Bill Photo'}
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>

                    {!e.voided_at ? (
                      <View style={styles.btnActionRow}>
                        {isBill && pendingAmount > 0 ? (
                          <Pressable
                            onPress={() =>
                              onOpenEntry('SUPPLIER_PAYMENT', e.site_id, undefined, e)
                            }
                            style={styles.payBillBtn}
                          >
                            <AppIcon name="cash" size={13} color="#2563EB" />
                            <Text style={styles.payBillBtnText}>{t('payBill', 'Pay Bill')}</Text>
                          </Pressable>
                        ) : null}

                        <Pressable
                          onPress={() => onOpenVoidModal(e)}
                          style={styles.voidBtn}
                        >
                          <AppIcon name="trash-outline" size={13} color="#DC2626" />
                          <Text style={styles.voidBtnText}>{t('void', 'Void')}</Text>
                        </Pressable>
                      </View>
                    ) : (
                      <Text style={styles.voidedFootLabel}>
                        {t('cancelledLabel', 'Cancelled')}
                      </Text>
                    )}
                  </View>
                </Card>
              );
            })}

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

      {/* Bill & Parchi Full Image Viewer Modal */}
      {viewingDoc && (
        <BillImageViewerModal
          visible={!!viewingDoc}
          imageUrl={viewingDoc.url}
          title={viewingDoc.title}
          date={viewingDoc.date}
          amount={viewingDoc.amount}
          party={viewingDoc.party}
          onClose={() => setViewingDoc(null)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  pageWrapper: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  viewDocBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 6,
    paddingVertical: 2.5,
    borderRadius: 5,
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
  narrationStrip: {
    backgroundColor: '#F8FAFC',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: '#F1F5F9',
    minHeight: 26,
    justifyContent: 'center',
  },
  entryTitle: {
    fontSize: 12,
    fontWeight: '500',
    color: '#1E293B',
    lineHeight: 16,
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
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#FEF2F2',
    paddingHorizontal: 7,
    paddingVertical: 3.5,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  voidBtnText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#DC2626',
  },
});


export { VoidEntryPage } from './VoidEntryPage';
export type { VoidEntryPageProps } from './VoidEntryPage';
