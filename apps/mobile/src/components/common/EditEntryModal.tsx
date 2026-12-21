import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  Pressable,
  ScrollView,
  StyleSheet,
  Modal,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { AppIcon } from '../icons/AppIcon';
import { CalendarPickerModal } from './CalendarPickerModal';
import { Row } from '../../types';
import { paise, extractPaymentNarration } from '../../finance';
import { entryLabels, today } from '../../forms';
import { showToast } from '../../context/ToastContext';

const MODES = ['CASH', 'UPI', 'BANK', 'CHEQUE', 'ONLINE', 'RECORD'];

export interface EditEntryValues {
  site_id: string;
  supplier_id?: string | null;
  amount: number;
  date: string;
  description: string;
  party: string;
  mode: string;
  reference: string;
  quantity?: number | null;
  unit?: string;
}

interface EditEntryModalProps {
  visible: boolean;
  entry: Row | null;
  sites: Row[];
  busy: boolean;
  onClose: () => void;
  onSave: (entry: Row, values: EditEntryValues) => Promise<void> | void;
}

function formatDateLabel(raw: string): string {
  const ymd = String(raw || '').slice(0, 10);
  if (!ymd) return 'Select Date';
  const parsed = new Date(`${ymd}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return ymd;
  return parsed.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function EditEntryModal({
  visible,
  entry,
  sites,
  busy,
  onClose,
  onSave,
}: EditEntryModalProps) {
  const docTag = useMemo(() => {
    if (!entry?.reference) return '';
    const match = String(entry.reference).match(/\[doc:[^\]]+\]/);
    return match ? match[0] : '';
  }, [entry]);

  const initialCleanRef = useMemo(() => {
    if (!entry?.reference) return '';
    return String(entry.reference).replace(/\[doc:[^\]]+\]/g, '').trim();
  }, [entry]);

  const [siteId, setSiteId] = useState<string>(entry?.site_id || sites[0]?.id || '');
  const [amountStr, setAmountStr] = useState<string>(
    entry ? String(Number(entry.amount || 0) / 100) : ''
  );
  const [dateStr, setDateStr] = useState<string>(
    entry?.date ? String(entry.date).slice(0, 10) : today()
  );
  const [mode, setMode] = useState<string>(String(entry?.mode || 'CASH').toUpperCase());
  const [party, setParty] = useState<string>(String(entry?.party || ''));
  const [description, setDescription] = useState<string>(
    entry ? extractPaymentNarration(entry.description, entryLabels[entry.kind] || 'Entry') : ''
  );
  const [reference, setReference] = useState<string>(initialCleanRef);
  const [calendarOpen, setCalendarOpen] = useState(false);

  if (!entry) return null;

  const canChangeSite = entry.kind !== 'SUPPLIER_PAYMENT';

  const handleSave = async () => {
    let amountPaise = 0;
    try {
      amountPaise = paise(amountStr);
      if (amountPaise <= 0) throw new Error('Amount must be greater than 0');
    } catch {
      showToast('Please enter a valid amount', 'w');
      return;
    }

    const cleanDesc = description.trim();
    if (!cleanDesc) {
      showToast('Please enter narration / description', 'w');
      return;
    }

    const cleanRef = reference.trim();
    const combinedRef = [cleanRef, docTag].filter(Boolean).join(' ').trim();

    await onSave(entry, {
      site_id: siteId || entry.site_id,
      amount: amountPaise,
      date: dateStr || today(),
      description: cleanDesc,
      party: party.trim(),
      mode: mode || 'CASH',
      reference: combinedRef,
    });
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.overlay}
      >
        <Pressable style={styles.backdrop} onPress={onClose} />
        <View style={styles.card}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerTitleWrap}>
              <View style={styles.headerIcon}>
                <AppIcon name="create-outline" size={17} color="#1D4ED8" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.title}>Edit Transaction</Text>
                <Text style={styles.subtitle} numberOfLines={1}>
                  {entryLabels[entry.kind] || entry.kind}
                </Text>
              </View>
            </View>
            <Pressable onPress={onClose} hitSlop={8} style={styles.closeBtn}>
              <AppIcon name="close" size={18} color="#64748B" />
            </Pressable>
          </View>

          <ScrollView style={styles.bodyScroll} showsVerticalScrollIndicator={false}>
            <View style={styles.formStack}>
              {/* Amount & Date Row */}
              <View style={styles.row2}>
                <View style={styles.fieldCol}>
                  <Text style={styles.label}>Amount (₹) <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
                  <TextInput
                    value={amountStr}
                    onChangeText={setAmountStr}
                    keyboardType="numeric"
                    placeholder="0"
                    placeholderTextColor="#94A3B8"
                    style={styles.input}
                  />
                </View>

                <View style={styles.fieldCol}>
                  <Text style={styles.label}>Date <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
                  <Pressable onPress={() => setCalendarOpen(true)} style={styles.dateBtn}>
                    <AppIcon name="calendar-outline" size={15} color="#1D4ED8" />
                    <Text style={styles.dateBtnText} numberOfLines={1}>
                      {formatDateLabel(dateStr)}
                    </Text>
                  </Pressable>
                </View>
              </View>

              {/* Narration */}
              <View style={styles.fieldBlock}>
                <Text style={styles.label}>Narration / Details <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
                <TextInput
                  value={description}
                  onChangeText={setDescription}
                  placeholder="What is this entry for?"
                  placeholderTextColor="#94A3B8"
                  style={styles.input}
                />
              </View>

              {/* Site Selection (if allowed) */}
              {canChangeSite && sites.length > 0 ? (
                <View style={styles.fieldBlock}>
                  <Text style={styles.label}>Work Site</Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.chipsRow}
                  >
                    {sites.map((s) => {
                      const active = s.id === siteId;
                      return (
                        <Pressable
                          key={s.id}
                          onPress={() => setSiteId(s.id)}
                          style={[styles.chip, active && styles.chipActive]}
                        >
                          <Text style={[styles.chipText, active && styles.chipTextActive]}>
                            {s.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </View>
              ) : null}

              {/* Payment Mode */}
              <View style={styles.fieldBlock}>
                <Text style={styles.label}>Payment Mode</Text>
                <View style={styles.chipsWrap}>
                  {MODES.map((m) => {
                    const active = mode === m;
                    return (
                      <Pressable
                        key={m}
                        onPress={() => setMode(m)}
                        style={[styles.chip, active && styles.chipActive]}
                      >
                        <Text style={[styles.chipText, active && styles.chipTextActive]}>{m}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Party & Reference */}
              <View style={styles.row2}>
                <View style={styles.fieldCol}>
                  <Text style={styles.label}>Party / Supplier</Text>
                  <TextInput
                    value={party}
                    onChangeText={setParty}
                    placeholder="Optional"
                    placeholderTextColor="#94A3B8"
                    style={styles.input}
                  />
                </View>
                <View style={styles.fieldCol}>
                  <Text style={styles.label}>Reference</Text>
                  <TextInput
                    value={reference}
                    onChangeText={setReference}
                    placeholder="Bill / Ref No."
                    placeholderTextColor="#94A3B8"
                    style={styles.input}
                  />
                </View>
              </View>
            </View>
          </ScrollView>

          {/* Footer Buttons */}
          <View style={styles.footer}>
            <Pressable onPress={onClose} disabled={busy} style={styles.cancelBtn}>
              <Text style={styles.cancelBtnText}>Cancel</Text>
            </Pressable>
            <Pressable onPress={handleSave} disabled={busy} style={styles.saveBtn}>
              {busy ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <AppIcon name="checkmark" size={16} color="#FFFFFF" />
                  <Text style={styles.saveBtnText}>Save Changes</Text>
                </>
              )}
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>

      <CalendarPickerModal
        visible={calendarOpen}
        title="Select Entry Date"
        selectedDate={dateStr || today()}
        maxDate={today()}
        maxDateMessage="Future dates cannot be selected."
        onSelect={(picked) => {
          if (picked) setDateStr(picked);
          setCalendarOpen(false);
        }}
        onClose={() => setCalendarOpen(false)}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
  },
  card: {
    width: '100%',
    maxWidth: 460,
    maxHeight: '88%',
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 16,
    gap: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.18,
    shadowRadius: 20,
    elevation: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  headerTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  headerIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0F172A',
  },
  subtitle: {
    fontSize: 11.5,
    color: '#64748B',
    fontWeight: '600',
  },
  closeBtn: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
  },
  bodyScroll: {
    maxHeight: 420,
  },
  formStack: {
    gap: 12,
  },
  row2: {
    flexDirection: 'row',
    gap: 10,
  },
  fieldCol: {
    flex: 1,
    gap: 4,
  },
  fieldBlock: {
    gap: 5,
  },
  label: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#475569',
  },
  input: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 11,
    height: 40,
    fontSize: 13.5,
    fontWeight: '600',
    color: '#0F172A',
  },
  dateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 10,
    height: 40,
  },
  dateBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
  },
  chipsRow: {
    flexDirection: 'row',
    gap: 6,
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  chipActive: {
    backgroundColor: '#EFF6FF',
    borderColor: '#3B82F6',
  },
  chipText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#64748B',
  },
  chipTextActive: {
    color: '#1D4ED8',
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  cancelBtn: {
    flex: 1,
    height: 42,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#475569',
  },
  saveBtn: {
    flex: 1.5,
    height: 42,
    flexDirection: 'row',
    gap: 6,
    borderRadius: 10,
    backgroundColor: '#1E40AF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtnText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
});
