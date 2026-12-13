import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  Pressable,
  StyleSheet,
  TextInput,
  RefreshControl,
  Platform,
} from 'react-native';
import { Colors } from '../../theme/colors';
import { AppIcon } from '../../components/icons/AppIcon';
import { TopNavBar } from '../../components/common/TopNavBar';
import { Row, Snapshot } from '../../types';
import { money, supplierSummary } from '../../finance';
import { SupplierFormPage, SupplierFormValues } from './SupplierFormPage';
import { SupplierDetailPage } from './SupplierDetailPage';

export { SupplierFormPage } from './SupplierFormPage';
export type { SupplierFormValues } from './SupplierFormPage';
export { SupplierDetailPage } from './SupplierDetailPage';

export interface SuppliersPageProps {
  data: Snapshot;
  busy: boolean;
  selectedSupplierId?: string | null;
  isNewSupplier?: boolean;
  onSelectSupplier: (id: string | null) => void;
  onOpenNewSupplier: () => void;
  onBackToList: () => void;
  onSaveSupplier: (values: SupplierFormValues, supplierId?: string) => Promise<boolean>;
  onSaveEntry: (kind: string, values: Record<string, string>) => Promise<boolean> | void;
  onOpenProfile?: () => void;
  onBack?: () => void;
  refreshing: boolean;
  onRefresh: () => void;
}

export function SuppliersPage({
  data,
  busy,
  selectedSupplierId,
  isNewSupplier = false,
  onSelectSupplier,
  onOpenNewSupplier,
  onBackToList,
  onSaveSupplier,
  onSaveEntry,
  onOpenProfile,
  onBack,
  refreshing,
  onRefresh,
}: SuppliersPageProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | 'MATERIAL' | 'AGENT'>('ALL');
  const [editingSupplier, setEditingSupplier] = useState<Row | null>(null);

  const suppliers = data.suppliers || [];

  const selectedSupplier = useMemo(
    () => (selectedSupplierId ? suppliers.find((s) => s.id === selectedSupplierId) : undefined),
    [suppliers, selectedSupplierId]
  );

  // Totals & sorted list
  const { items, totalPayable, totalReceivable } = useMemo(() => {
    let paySum = 0;
    let recSum = 0;
    const enriched = suppliers.map((s) => {
      const sum = supplierSummary(s, data.entries);
      if (sum.balance > 0) paySum += sum.balance;
      else if (sum.balance < 0) recSum += Math.abs(sum.balance);
      return { supplier: s, summary: sum };
    });

    const q = search.trim().toLowerCase();
    const filtered = enriched
      .filter(({ supplier: s }) => {
        if (categoryFilter === 'MATERIAL' && !['MATERIAL', 'BOTH'].includes(s.category)) {
          return false;
        }
        if (categoryFilter === 'AGENT' && !['AGENT', 'BOTH'].includes(s.category)) {
          return false;
        }
        if (!q) return true;
        return (
          String(s.name || '').toLowerCase().includes(q) ||
          String(s.shop_name || s.shopName || '').toLowerCase().includes(q) ||
          String(s.phone || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if ((a.supplier.active !== false) !== (b.supplier.active !== false)) {
          return a.supplier.active !== false ? -1 : 1;
        }
        return Math.abs(b.summary.balance) - Math.abs(a.summary.balance);
      });

    return { items: filtered, totalPayable: paySum, totalReceivable: recSum };
  }, [suppliers, data.entries, search, categoryFilter]);

  if (isNewSupplier || editingSupplier) {
    return (
      <SupplierFormPage
        supplier={editingSupplier || undefined}
        busy={busy}
        onBack={() => {
          setEditingSupplier(null);
          onBackToList();
        }}
        onSave={async (vals, id) => {
          const ok = await onSaveSupplier(vals, id);
          if (ok) {
            setEditingSupplier(null);
            onBackToList();
          }
          return ok;
        }}
      />
    );
  }

  if (selectedSupplier) {
    return (
      <SupplierDetailPage
        supplier={selectedSupplier}
        data={data}
        busy={busy}
        onBack={() => onSelectSupplier(null)}
        onEdit={(s) => setEditingSupplier(s)}
        onSaveEntry={onSaveEntry}
      />
    );
  }

  return (
    <View style={styles.pageWrapper}>
      <TopNavBar
        title="Suppliers & Vendors"
        userInitials={data.user?.name}
        organizationName={data.organization?.name}
        onOpenProfile={onOpenProfile}
        onRefresh={onRefresh}
        refreshing={refreshing}
        onBack={onBack}
        actions={
          <Pressable
            onPress={onOpenNewSupplier}
            style={({ pressed }) => [styles.navAddBtn, pressed && { opacity: 0.85 }]}
          >
            <Text style={styles.navAddBtnText}>Add Supplier</Text>
          </Pressable>
        }
      />

      <ScrollView
        style={styles.root}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={Colors.primary}
          />
        }
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.container}>
          {/* Summary Strip */}
          <View style={styles.summaryStrip}>
            <View style={[styles.summaryTile, { borderColor: '#FECACA', backgroundColor: '#FEF2F2' }]}>
              <Text style={styles.summaryLabel}>Total To Pay</Text>
              <Text style={[styles.summaryVal, { color: '#DC2626' }]}>
                {money(totalPayable)}
              </Text>
            </View>
            <View style={[styles.summaryTile, { borderColor: '#BBF7D0', backgroundColor: '#F0FDF4' }]}>
              <Text style={styles.summaryLabel}>Total To Receive</Text>
              <Text style={[styles.summaryVal, { color: '#15803D' }]}>
                {money(totalReceivable)}
              </Text>
            </View>
          </View>

          {/* Search & Category Tabs */}
          <View style={styles.searchBox}>
            <AppIcon name="search" size={16} color="#94A3B8" />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search supplier, shop or mobile..."
              placeholderTextColor="#94A3B8"
              style={styles.searchInput}
            />
            {search ? (
              <Pressable onPress={() => setSearch('')} hitSlop={8}>
                <AppIcon name="close-circle" size={16} color="#94A3B8" />
              </Pressable>
            ) : null}
          </View>

          <View style={styles.filterRow}>
            {[
              { key: 'ALL', label: 'All' },
              { key: 'MATERIAL', label: 'Suppliers' },
              { key: 'AGENT', label: 'Agents / Brokers' },
            ].map((f) => {
              const active = categoryFilter === f.key;
              return (
                <Pressable
                  key={f.key}
                  onPress={() => setCategoryFilter(f.key as any)}
                  style={[styles.filterPill, active && styles.filterPillActive]}
                >
                  <Text style={[styles.filterText, active && styles.filterTextActive]}>
                    {f.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* Suppliers List */}
          {items.length === 0 ? (
            <View style={styles.emptyBox}>
              <AppIcon name="storefront-outline" size={34} color="#CBD5E1" />
              <Text style={styles.emptyTitle}>No suppliers or agents yet</Text>
              <Text style={styles.emptySub}>
                Add dukandaars or brokers to track +/- payments & commission
              </Text>
              <Pressable onPress={onOpenNewSupplier} style={styles.emptyBtn}>
                <AppIcon name="add" size={16} color="#FFFFFF" />
                <Text style={styles.emptyBtnText}>Add First Supplier</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.listCard}>
              {items.map(({ supplier: s, summary }, idx) => {
                const bal = summary.balance;
                const ct = String(s.commission_type ?? s.commissionType ?? 'NONE');
                const cv = Number(s.commission_value ?? s.commissionValue ?? 0);
                const cd = String(s.commission_direction ?? s.commissionDirection ?? 'RECEIVE');
                const commLabel =
                  ct !== 'NONE' && cv > 0
                    ? `${ct === 'PERCENT' ? `${cv}%` : money(cv)} ${cd === 'PAY' ? 'Pay' : 'Rec'}`
                    : '';

                return (
                  <Pressable
                    key={s.id}
                    onPress={() => onSelectSupplier(s.id)}
                    style={({ pressed }) => [
                      styles.rowItem,
                      idx < items.length - 1 && styles.rowBorder,
                      pressed && { backgroundColor: '#F8FAFC' },
                    ]}
                  >
                    <View style={styles.avatar}>
                      <Text style={styles.avatarText}>
                        {String(s.name || 'S').slice(0, 2).toUpperCase()}
                      </Text>
                    </View>

                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.rowName} numberOfLines={1}>
                        {s.name}
                      </Text>
                      <Text style={styles.rowMeta} numberOfLines={1}>
                        {[
                          s.category === 'AGENT'
                            ? 'Agent / Broker'
                            : s.category === 'BOTH'
                              ? 'Supplier & Agent'
                              : 'Material Supplier',
                          s.shop_name || s.shopName,
                          commLabel,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </Text>
                    </View>

                    <View style={styles.rowRight}>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text
                          style={[
                            styles.rowBalance,
                            {
                              color:
                                bal > 0 ? '#DC2626' : bal < 0 ? '#15803D' : '#64748B',
                            },
                          ]}
                        >
                          {bal === 0 ? '₹0' : money(Math.abs(bal))}
                        </Text>
                        <Text style={styles.rowBalLabel}>
                          {bal > 0 ? 'To Pay' : bal < 0 ? 'To Receive' : 'Settled'}
                        </Text>
                      </View>
                      <Pressable
                        onPress={(e) => {
                          e.stopPropagation?.();
                          setEditingSupplier(s);
                        }}
                        style={styles.editIconBtn}
                        hitSlop={6}
                      >
                        <AppIcon name="create-outline" size={15} color="#475569" />
                      </Pressable>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  pageWrapper: { flex: 1, backgroundColor: '#F8FAFC' },
  root: { flex: 1 },
  scrollContent: { padding: 14, paddingBottom: 32 },
  container: { maxWidth: 720, width: '100%', alignSelf: 'center', gap: 12 },

  navAddBtn: {
    backgroundColor: '#2563EB',
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 8,
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  navAddBtnText: { fontSize: 12, fontWeight: '700', color: '#FFFFFF' },

  summaryStrip: { flexDirection: 'row', gap: 10 },
  summaryTile: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    gap: 3,
  },
  summaryLabel: { fontSize: 11, fontWeight: '700', color: '#64748B' },
  summaryVal: { fontSize: 16, fontWeight: '900' },

  searchBox: {
    height: 42,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    height: 38,
    fontSize: 13.5,
    color: '#0F172A',
    padding: 0,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
  filterRow: { flexDirection: 'row', gap: 8 },
  filterPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  filterPillActive: { backgroundColor: '#EFF6FF', borderColor: '#2563EB' },
  filterText: { fontSize: 12, fontWeight: '600', color: '#64748B' },
  filterTextActive: { color: '#1D4ED8', fontWeight: '700' },

  listCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
  },
  rowItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 11,
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  rowBorder: { borderBottomWidth: 1, borderBottomColor: '#F1F5F9' },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#EEF2FF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: 13, fontWeight: '800', color: '#3730A3' },
  rowName: { fontSize: 14.5, fontWeight: '700', color: '#0F172A' },
  rowMeta: { fontSize: 11.5, color: '#64748B', marginTop: 2 },
  rowRight: { flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 0 },
  rowBalance: { fontSize: 14, fontWeight: '800' },
  rowBalLabel: { fontSize: 10.5, fontWeight: '600', color: '#64748B' },
  editIconBtn: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },

  emptyBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingVertical: 34,
    paddingHorizontal: 20,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: { fontSize: 15, fontWeight: '800', color: '#334155' },
  emptySub: { fontSize: 12.5, color: '#64748B', textAlign: 'center' },
  emptyBtn: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#2563EB',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
  },
  emptyBtnText: { fontSize: 13, fontWeight: '700', color: '#FFFFFF' },
});
