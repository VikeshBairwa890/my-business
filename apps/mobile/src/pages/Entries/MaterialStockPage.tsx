import React, { useMemo, useRef, useState } from 'react';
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
import { Snapshot } from '../../types';
import { sortByName, sanitizeAmountInput, sortEntriesNewestFirst } from '../../finance';
import { today } from '../../forms';
import { showToast } from '../../context/ToastContext';

export interface MaterialStockPageProps {
  data: Snapshot;
  busy: boolean;
  onBack: () => void;
  onSave: (values: Record<string, string>) => Promise<boolean> | void;
  onRefresh?: () => void;
  refreshing?: boolean;
  onOpenProfile?: () => void;
  siteId?: string;
}

interface StockRow {
  key: string;
  name: string;
  unit: string;
  inQty: number;
  usedQty: number;
  remaining: number;
}

type DropdownKind = 'SITE' | 'ITEM';

function parseMaterialBillItems(entry: any): Array<{ name: string; qty: number; unit: string }> {
  const rawDesc = String(entry.description || '').split('•')[0].trim();
  const segments = rawDesc.split('+').map((s) => s.trim()).filter(Boolean);
  const parsed: Array<{ name: string; qty: number; unit: string }> = [];

  for (const seg of segments) {
    const match = seg.match(/^([^(]+?)\s*\(\s*([\d.]+)\s+([A-Za-z]+)/);
    if (match) {
      const name = match[1].trim();
      const qty = Number(match[2] || 0);
      const unit = match[3].trim() || 'Bags';
      if (name && qty > 0) {
        parsed.push({ name, qty, unit });
        continue;
      }
    }
  }

  if (parsed.length > 0) return parsed;

  const fallbackQty = Number(entry.quantity || 0);
  const fallbackName = rawDesc.replace(/\s*\([^)]*\)\s*/g, '').trim() || 'Material';
  const fallbackUnit = String(entry.unit || 'Bags').trim() || 'Bags';
  if (fallbackQty > 0) {
    return [{ name: fallbackName, qty: fallbackQty, unit: fallbackUnit }];
  }
  return [];
}

function fmtQty(n: number): string {
  if (!Number.isFinite(n)) return '0';
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, '');
}

export function MaterialStockPage({
  data,
  busy,
  onBack,
  onSave,
  onRefresh,
  refreshing = false,
  onOpenProfile,
  siteId: initialSiteId,
}: MaterialStockPageProps) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const sortedSites = useMemo(() => sortByName(data.sites || []), [data.sites]);

  const [formSiteId, setFormSiteId] = useState<string>(
    initialSiteId || (sortedSites[0]?.id ? String(sortedSites[0].id) : '')
  );
  const [formDate, setFormDate] = useState(today());
  const [itemName, setItemName] = useState('');
  const [usedQty, setUsedQty] = useState('');
  const [unit, setUnit] = useState('Bags');
  const [notes, setNotes] = useState('');

  const [openDropdown, setOpenDropdown] = useState<DropdownKind | null>(null);
  const [dropdownAnchor, setDropdownAnchor] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);

  const siteTriggerRef = useRef<View>(null);
  const itemTriggerRef = useRef<View>(null);

  const selectedSite = useMemo(
    () => sortedSites.find((s) => s.id === formSiteId) || null,
    [sortedSites, formSiteId]
  );

  const stockRows: StockRow[] = useMemo(() => {
    const map = new Map<string, StockRow>();
    const siteEntries = (data.entries || []).filter(
      (e) => !e.voided_at && !e.voidedAt && (e.site_id || e.siteId) === formSiteId
    );

    for (const e of siteEntries) {
      if (e.kind === 'MATERIAL') {
        const items = parseMaterialBillItems(e);
        for (const it of items) {
          const key = `${it.name.toLowerCase()}__${it.unit.toLowerCase()}`;
          const prev = map.get(key) || {
            key,
            name: it.name,
            unit: it.unit,
            inQty: 0,
            usedQty: 0,
            remaining: 0,
          };
          prev.inQty += it.qty;
          prev.remaining = prev.inQty - prev.usedQty;
          map.set(key, prev);
        }
      } else if (e.kind === 'STOCK_USAGE') {
        const nm = String(e.description || 'Material').trim();
        const u = String(e.unit || 'Bags').trim() || 'Bags';
        const q = Number(e.quantity || 0);
        if (!nm || q <= 0) continue;
        const key = `${nm.toLowerCase()}__${u.toLowerCase()}`;
        const prev = map.get(key) || {
          key,
          name: nm,
          unit: u,
          inQty: 0,
          usedQty: 0,
          remaining: 0,
        };
        prev.usedQty += q;
        prev.remaining = prev.inQty - prev.usedQty;
        map.set(key, prev);
      }
    }

    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [data.entries, formSiteId]);

  const recentUsage = useMemo(
    () =>
      sortEntriesNewestFirst(
        (data.entries || []).filter(
          (e) =>
            !e.voided_at &&
            !e.voidedAt &&
            e.kind === 'STOCK_USAGE' &&
            (e.site_id || e.siteId) === formSiteId
        )
      ).slice(0, 5),
    [data.entries, formSiteId]
  );

  const openMenu = (kind: DropdownKind, ref: React.RefObject<View | null>) => {
    Keyboard.dismiss();
    if (openDropdown === kind) {
      setOpenDropdown(null);
      return;
    }
    const node = ref.current;
    if (node && typeof node.measureInWindow === 'function') {
      node.measureInWindow((x, y, width, height) => {
        setDropdownAnchor(
          width > 0
            ? { x, y, width, height }
            : { x: 16, y: 180, width: Math.min(windowWidth - 32, 320), height: 42 }
        );
        setOpenDropdown(kind);
      });
    } else {
      setDropdownAnchor({ x: 16, y: 180, width: Math.min(windowWidth - 32, 320), height: 42 });
      setOpenDropdown(kind);
    }
  };

  const menuPositionStyle = useMemo(() => {
    if (!dropdownAnchor) return {};
    const maxMenuH = 220;
    const menuWidth = Math.min(windowWidth - 16, Math.max(dropdownAnchor.width, 210));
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
        maxHeight: maxMenuH,
      };
    }
    return {
      position: 'absolute' as const,
      top: dropdownAnchor.y + dropdownAnchor.height + 4,
      left,
      width: menuWidth,
      maxHeight: maxMenuH,
    };
  }, [dropdownAnchor, windowHeight, windowWidth]);

  const handleSaveUsage = async () => {
    if (busy) return;
    if (!formSiteId) {
      showToast('Please select a work site', 'e');
      return;
    }
    const cleanItem = itemName.trim();
    if (!cleanItem) {
      showToast('Select or enter material item name', 'e');
      return;
    }
    const q = Number(usedQty || 0);
    if (!Number.isFinite(q) || q <= 0) {
      showToast('Enter a valid used quantity', 'e');
      return;
    }

    const ok = await onSave({
      site_id: formSiteId,
      date: formDate,
      description: cleanItem,
      quantity: String(q),
      unit: unit.trim() || 'Bags',
      party: notes.trim(),
      amount: '0',
      mode: 'RECORD',
    });

    if (ok !== false) {
      setUsedQty('');
      setNotes('');
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.pageWrapper}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <TopNavBar
        title="Material Stock"
        subtitle="Aaya vs Laga (Site Inventory)"
        icon="layers"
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
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} />
          ) : undefined
        }
      >
        <View style={styles.container}>
          {/* Record Stock Usage Card */}
          <Card style={styles.formCard}>
            <View style={styles.twoColRow}>
              <View style={styles.flexCol}>
                <Text style={styles.fieldLabel}>
                  Work Site <Text style={styles.requiredStar}>*</Text>
                </Text>
                <Pressable
                  ref={siteTriggerRef}
                  onPress={() => openMenu('SITE', siteTriggerRef)}
                  style={[styles.selectBox, openDropdown === 'SITE' && styles.selectBoxActive]}
                >
                  <AppIcon name="business-outline" size={15} color="#2563EB" />
                  <Text style={styles.selectText} numberOfLines={1}>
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

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>
                Material Item (Maal Laga) <Text style={styles.requiredStar}>*</Text>
              </Text>
              <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                <View style={[styles.inputBox, { flex: 1 }]}>
                  <AppIcon name="cube-outline" size={15} color="#2563EB" />
                  <TextInput
                    value={itemName}
                    onChangeText={setItemName}
                    placeholder="Select or type item (e.g. Cement)"
                    placeholderTextColor="#94A3B8"
                    style={styles.textInput}
                  />
                </View>
                <View ref={itemTriggerRef} collapsable={false}>
                  <Pressable
                    onPress={() => openMenu('ITEM', itemTriggerRef)}
                    style={[styles.pickBtn, openDropdown === 'ITEM' && styles.selectBoxActive]}
                  >
                    <Text style={styles.pickBtnText}>Stock</Text>
                    <AppIcon name="chevron-down" size={12} color="#1E3A8A" />
                  </Pressable>
                </View>
              </View>
            </View>

            <View style={styles.twoColRow}>
              <View style={styles.flexCol}>
                <Text style={styles.fieldLabel}>
                  Qty Used <Text style={styles.requiredStar}>*</Text>
                </Text>
                <View style={styles.inputBox}>
                  <TextInput
                    value={usedQty}
                    onChangeText={(v) => setUsedQty(sanitizeAmountInput(v))}
                    placeholder="e.g. 15"
                    placeholderTextColor="#94A3B8"
                    keyboardType="decimal-pad"
                    style={styles.textInput}
                  />
                </View>
              </View>

              <View style={styles.flexCol}>
                <Text style={styles.fieldLabel}>Unit</Text>
                <View style={styles.inputBox}>
                  <TextInput
                    value={unit}
                    onChangeText={setUnit}
                    placeholder="Bags / Tons"
                    placeholderTextColor="#94A3B8"
                    style={styles.textInput}
                  />
                </View>
              </View>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>Work / Note (Optional)</Text>
              <View style={styles.inputBox}>
                <TextInput
                  value={notes}
                  onChangeText={setNotes}
                  placeholder="e.g. Slab casting, Plaster..."
                  placeholderTextColor="#94A3B8"
                  style={styles.textInput}
                />
              </View>
            </View>

            <Pressable
              onPress={handleSaveUsage}
              disabled={busy}
              style={({ pressed }) => [
                styles.saveBtn,
                busy && { opacity: 0.6 },
                pressed && { opacity: 0.88 },
              ]}
            >
              {busy ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <AppIcon name="checkmark-circle" size={18} color="#FFFFFF" />
                  <Text style={styles.saveBtnText}>Record Stock Used</Text>
                </>
              )}
            </Pressable>
          </Card>

          {/* Live Site Stock Summary */}
          <Card style={styles.stockCard}>
            <View style={styles.stockHeader}>
              <Text style={styles.sectionTitle}>
                Site Stock ({stockRows.length})
              </Text>
              <Text style={styles.sectionSub}>{selectedSite?.name || 'Site'}</Text>
            </View>

            {stockRows.length === 0 ? (
              <Text style={styles.emptyText}>
                No material bills recorded for this site yet.
              </Text>
            ) : (
              stockRows.map((row, idx) => {
                const isLow = row.remaining <= 5;
                return (
                  <View
                    key={row.key}
                    style={[
                      styles.stockRow,
                      idx < stockRows.length - 1 && styles.rowBorder,
                    ]}
                  >
                    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text style={styles.stockItemName} numberOfLines={1}>
                          {row.name}
                        </Text>
                        {isLow ? (
                          <View style={styles.lowBadge}>
                            <Text style={styles.lowBadgeText}>
                              {row.remaining <= 0 ? 'Out' : 'Low'}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                      <Text style={styles.stockMeta}>
                        Aaya: {fmtQty(row.inQty)} • Laga: {fmtQty(row.usedQty)} {row.unit}
                      </Text>
                    </View>

                    <View style={{ alignItems: 'flex-end' }}>
                      <Text
                        style={[
                          styles.stockRemaining,
                          { color: row.remaining <= 0 ? '#DC2626' : isLow ? '#D97706' : '#15803D' },
                        ]}
                      >
                        {fmtQty(row.remaining)} {row.unit}
                      </Text>
                      <Text style={styles.stockRemLabel}>Bacha</Text>
                    </View>
                  </View>
                );
              })
            )}
          </Card>

          {/* Recent Stock Usage */}
          {recentUsage.length > 0 ? (
            <Card style={styles.stockCard}>
              <Text style={styles.sectionTitle}>Recent Usage ({recentUsage.length})</Text>
              {recentUsage.map((u, idx) => (
                <View
                  key={u.id}
                  style={[
                    styles.stockRow,
                    idx < recentUsage.length - 1 && styles.rowBorder,
                  ]}
                >
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <Text style={styles.usageDate}>{String(u.date || '').slice(0, 10)}</Text>
                    <Text style={styles.stockItemName} numberOfLines={1}>
                      {u.description}
                      {u.party ? ` · ${u.party}` : ''}
                    </Text>
                  </View>
                  <Text style={[styles.stockRemaining, { color: '#D97706' }]}>
                    -{fmtQty(Number(u.quantity || 0))} {u.unit || 'Bags'}
                  </Text>
                </View>
              ))}
            </Card>
          ) : null}
        </View>
      </ScrollView>

      {/* Dropdown Modal */}
      <Modal
        transparent
        visible={openDropdown !== null}
        animationType="none"
        onRequestClose={() => setOpenDropdown(null)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpenDropdown(null)} />
          <View style={[styles.dropdownCard, menuPositionStyle]}>
            <ScrollView style={{ maxHeight: 215 }} nestedScrollEnabled keyboardShouldPersistTaps="handled">
              {openDropdown === 'SITE' ? (
                sortedSites.map((s) => {
                  const selected = s.id === formSiteId;
                  return (
                    <Pressable
                      key={s.id}
                      onPress={() => {
                        setFormSiteId(String(s.id));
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
              ) : stockRows.length === 0 ? (
                <Text style={styles.emptyText}>No stock items on this site yet.</Text>
              ) : (
                stockRows.map((row) => (
                  <Pressable
                    key={row.key}
                    onPress={() => {
                      setItemName(row.name);
                      setUnit(row.unit);
                      setOpenDropdown(null);
                    }}
                    style={styles.dropdownItem}
                  >
                    <Text style={styles.dropdownItemText} numberOfLines={1}>
                      {row.name}
                    </Text>
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#15803D' }}>
                      {fmtQty(row.remaining)} {row.unit}
                    </Text>
                  </Pressable>
                ))
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {isCalendarOpen ? (
        <CalendarPickerModal
          visible={isCalendarOpen}
          title="Select Date"
          selectedDate={formDate}
          allowClear={false}
          onSelect={(d) => {
            setFormDate(d);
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
  scroll: { padding: 14, paddingBottom: 36 },
  container: { maxWidth: 680, width: '100%', alignSelf: 'center', gap: 12 },

  formCard: { padding: 14, gap: 12, borderRadius: 16, borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: '#FFFFFF' },
  twoColRow: { flexDirection: 'row', gap: 10 },
  flexCol: { flex: 1, minWidth: 0, gap: 5 },
  fieldGroup: { gap: 5 },
  fieldLabel: { fontSize: 12, fontWeight: '700', color: '#334155' },
  requiredStar: { color: '#DC2626', fontWeight: '800' },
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
  selectBoxActive: { borderColor: '#2563EB', backgroundColor: '#FFFFFF' },
  selectText: { flex: 1, minWidth: 0, fontSize: 13.5, fontWeight: '600', color: '#0F172A' },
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
  textInput: {
    flex: 1,
    minWidth: 0,
    height: 40,
    fontSize: 13.5,
    fontWeight: '600',
    color: '#0F172A',
    padding: 0,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
  pickBtn: {
    height: 42,
    paddingHorizontal: 11,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#BFDBFE',
    backgroundColor: '#EFF6FF',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : {}),
  },
  pickBtnText: { fontSize: 12.5, fontWeight: '700', color: '#1E3A8A' },
  saveBtn: {
    height: 44,
    borderRadius: 11,
    backgroundColor: '#1E3A8A',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : {}),
  },
  saveBtnText: { fontSize: 14, fontWeight: '800', color: '#FFFFFF' },

  stockCard: { padding: 14, gap: 10, borderRadius: 16, borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: '#FFFFFF' },
  stockHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { fontSize: 14, fontWeight: '800', color: '#0F172A' },
  sectionSub: { fontSize: 12, fontWeight: '600', color: '#64748B' },
  emptyText: { fontSize: 12.5, color: '#64748B', paddingVertical: 10, textAlign: 'center' },
  stockRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8, gap: 10 },
  rowBorder: { borderBottomWidth: 1, borderBottomColor: '#F1F5F9' },
  stockItemName: { fontSize: 13.5, fontWeight: '700', color: '#0F172A' },
  stockMeta: { fontSize: 11.5, color: '#64748B' },
  stockRemaining: { fontSize: 14, fontWeight: '800' },
  stockRemLabel: { fontSize: 10, fontWeight: '700', color: '#64748B' },
  lowBadge: { backgroundColor: '#FEF3C7', borderRadius: 5, paddingHorizontal: 6, paddingVertical: 1 },
  lowBadgeText: { fontSize: 10, fontWeight: '800', color: '#B45309' },
  usageDate: { fontSize: 11, fontWeight: '600', color: '#64748B' },

  modalBackdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.12)' },
  dropdownCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
    shadowColor: '#0F172A',
    shadowOpacity: 0.14,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  dropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : {}),
  },
  dropdownItemSelected: { backgroundColor: '#EFF6FF' },
  dropdownItemText: { fontSize: 13.5, fontWeight: '600', color: '#1E293B', flex: 1 },
  dropdownItemTextSelected: { color: '#1D4ED8', fontWeight: '700' },
});

