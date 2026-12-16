import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  Pressable,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Keyboard,
  Platform,
  Switch,
} from 'react-native';
import { AppIcon } from '../../components/icons/AppIcon';
import { TopNavBar } from '../../components/common/TopNavBar';
import { Row } from '../../types';
import { sanitizeAmountInput } from '../../finance';
import { showToast } from '../../context/ToastContext';

export interface SupplierFormValues {
  name: string;
  phone: string;
  category: 'MATERIAL' | 'AGENT' | 'BOTH';
  shop_name: string;
  opening_balance: number; // integer paise (+ = Payable, - = Receivable)
  commission_type: 'NONE' | 'PERCENT' | 'FIXED';
  commission_value: number; // percent (e.g. 2.5) or paise if FIXED
  commission_direction: 'RECEIVE' | 'PAY';
  notes: string;
  active: boolean;
}

export interface SupplierFormPageProps {
  supplier?: Row;
  busy: boolean;
  onBack: () => void;
  onSave: (values: SupplierFormValues, supplierId?: string) => Promise<boolean> | void;
}

const CATEGORIES: Array<{ key: 'MATERIAL' | 'AGENT' | 'BOTH'; label: string; icon: string }> = [
  { key: 'MATERIAL', label: 'Supplier', icon: 'cube-outline' },
  { key: 'AGENT', label: 'Agent / Broker', icon: 'briefcase-outline' },
  { key: 'BOTH', label: 'Both', icon: 'layers-outline' },
];

const COMMISSION_TYPES: Array<{ key: 'NONE' | 'PERCENT' | 'FIXED'; label: string }> = [
  { key: 'NONE', label: 'None' },
  { key: 'PERCENT', label: '% Percent' },
  { key: 'FIXED', label: '₹ Fixed' },
];

export function SupplierFormPage({
  supplier,
  busy,
  onBack,
  onSave,
}: SupplierFormPageProps) {
  const isEdit = Boolean(supplier?.id);

  const [name, setName] = useState(String(supplier?.name || ''));
  const [phone, setPhone] = useState(String(supplier?.phone || ''));
  const [category, setCategory] = useState<'MATERIAL' | 'AGENT' | 'BOTH'>(
    (supplier?.category as any) || 'MATERIAL'
  );
  const [shopName, setShopName] = useState(
    String(supplier?.shop_name ?? supplier?.shopName ?? '')
  );

  // Opening Balance (+ Payable / - Receivable)
  const rawOpening = Number(supplier?.opening_balance ?? supplier?.openingBalance ?? 0);
  const [openingDir, setOpeningDir] = useState<'PAYABLE' | 'RECEIVABLE'>(
    rawOpening < 0 ? 'RECEIVABLE' : 'PAYABLE'
  );
  const [openingRupees, setOpeningRupees] = useState(() => {
    const absR = Math.abs(rawOpening) / 100;
    return absR > 0 ? (Number.isInteger(absR) ? String(absR) : absR.toFixed(2)) : '';
  });

  // Commission Settings
  const [commissionType, setCommissionType] = useState<'NONE' | 'PERCENT' | 'FIXED'>(
    ((supplier?.commission_type ?? supplier?.commissionType) as any) || 'NONE'
  );
  const [commissionDirection, setCommissionDirection] = useState<'RECEIVE' | 'PAY'>(
    ((supplier?.commission_direction ?? supplier?.commissionDirection) as any) || 'RECEIVE'
  );
  const [commissionInput, setCommissionInput] = useState(() => {
    const cType = String(supplier?.commission_type ?? supplier?.commissionType ?? 'NONE');
    const cVal = Number(supplier?.commission_value ?? supplier?.commissionValue ?? 0);
    if (cType === 'NONE' || cVal <= 0) return '';
    if (cType === 'FIXED') {
      const r = cVal / 100;
      return Number.isInteger(r) ? String(r) : r.toFixed(2);
    }
    return String(cVal);
  });

  const [notes, setNotes] = useState(String(supplier?.notes || ''));
  const [active, setActive] = useState<boolean>(supplier ? supplier.active !== false : true);

  // Keyboard scroll awareness
  const scrollRef = useRef<ScrollView>(null);
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  useEffect(() => {
    const showSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      (e) => {
        const h = e.endCoordinates?.height;
        setKeyboardHeight(h && h > 0 ? h : 280);
      }
    );
    const hideSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => setKeyboardHeight(0)
    );
    let removeVpListener: (() => void) | undefined;
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.visualViewport) {
      const onResize = () => {
        const winH = window.innerHeight;
        const vpH = window.visualViewport?.height || winH;
        const diff = winH - vpH;
        setKeyboardHeight(diff > 120 ? diff : 0);
      };
      window.visualViewport.addEventListener('resize', onResize);
      removeVpListener = () => window.visualViewport?.removeEventListener('resize', onResize);
    }
    return () => {
      showSub.remove();
      hideSub.remove();
      removeVpListener?.();
    };
  }, []);

  const scrollInputIntoView = (yOffset: number) => {
    setTimeout(() => scrollRef.current?.scrollTo({ y: yOffset, animated: true }), 90);
    setTimeout(() => scrollRef.current?.scrollTo({ y: yOffset, animated: true }), 260);
  };

  const handleSave = async () => {
    if (busy) return;
    const cleanName = name.trim();
    if (!cleanName) {
      showToast('Please enter supplier or agent name', 'e');
      return;
    }

    const cleanPhone = phone.replace(/[^\d+]/g, '').trim();
    if (cleanPhone && cleanPhone.replace(/\D/g, '').length < 10) {
      showToast('Enter a valid 10-digit mobile number or leave empty', 'e');
      return;
    }

    const openNum = Number(openingRupees || 0);
    if (!Number.isFinite(openNum) || openNum < 0) {
      showToast('Enter a valid opening balance', 'e');
      return;
    }
    const openPaiseAbs = Math.round(openNum * 100);
    const openingPaise = openingDir === 'RECEIVABLE' ? -openPaiseAbs : openPaiseAbs;

    let commValue = 0;
    if (commissionType !== 'NONE') {
      const parsed = Number(commissionInput || 0);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        showToast('Enter a valid commission rate or select None', 'e');
        return;
      }
      if (commissionType === 'PERCENT' && parsed > 100) {
        showToast('Commission percentage cannot exceed 100%', 'e');
        return;
      }
      commValue = commissionType === 'FIXED' ? Math.round(parsed * 100) : parsed;
    }

    Keyboard.dismiss();
    await onSave(
      {
        name: cleanName,
        phone: cleanPhone,
        category,
        shop_name: shopName.trim(),
        opening_balance: openingPaise,
        commission_type: commissionType,
        commission_value: commValue,
        commission_direction: commissionDirection,
        notes: notes.trim(),
        active,
      },
      supplier?.id
    );
  };

  return (
    <View style={styles.pageRoot}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <TopNavBar
          title={isEdit ? 'Edit Supplier / Vendor' : 'Add Supplier / Vendor'}
          onBack={() => !busy && onBack()}
        />

        <ScrollView
          ref={scrollRef}
          style={styles.scrollArea}
          contentContainerStyle={[
            styles.scrollContent,
            keyboardHeight > 0 && { paddingBottom: keyboardHeight + 90 },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Card 1: Basic Details */}
          <View style={styles.formCard}>
            <View style={styles.cardHeader}>
              <View style={[styles.cardIconBox, { backgroundColor: '#EFF6FF' }]}>
                <AppIcon name="person-outline" size={14} color="#1D4ED8" />
              </View>
              <Text style={styles.cardTitle}>Basic Details</Text>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>Full Name *</Text>
              <View style={styles.inputBox}>
                <AppIcon name="person-outline" size={15} color="#94A3B8" />
                <TextInput
                  value={name}
                  onChangeText={setName}
                  placeholder="e.g. Sharma Hardware / Ramesh Bhai"
                  placeholderTextColor="#94A3B8"
                  style={styles.textInput}
                />
              </View>
            </View>

            <View style={styles.twoColRow}>
              <View style={[styles.fieldGroup, { flex: 1 }]}>
                <Text style={styles.fieldLabel}>Mobile Number</Text>
                <View style={styles.inputBox}>
                  <AppIcon name="call-outline" size={15} color="#94A3B8" />
                  <TextInput
                    value={phone}
                    onChangeText={(val) => setPhone(val.replace(/[^\d+]/g, '').slice(0, 13))}
                    placeholder="10-digit mobile"
                    placeholderTextColor="#94A3B8"
                    keyboardType="phone-pad"
                    maxLength={13}
                    style={styles.textInput}
                  />
                </View>
              </View>

              <View style={[styles.fieldGroup, { flex: 1 }]}>
                <Text style={styles.fieldLabel}>Shop / Firm Name</Text>
                <View style={styles.inputBox}>
                  <AppIcon name="business-outline" size={15} color="#94A3B8" />
                  <TextInput
                    value={shopName}
                    onChangeText={setShopName}
                    onFocus={() => scrollInputIntoView(140)}
                    placeholder="Optional"
                    placeholderTextColor="#94A3B8"
                    style={styles.textInput}
                  />
                </View>
              </View>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>Role / Category</Text>
              <View style={styles.pillsRow}>
                {CATEGORIES.map((c) => {
                  const selected = category === c.key;
                  return (
                    <Pressable
                      key={c.key}
                      onPress={() => setCategory(c.key)}
                      style={[styles.pillBtn, selected && styles.pillBtnActive]}
                    >
                      <AppIcon
                        name={c.icon as any}
                        size={13}
                        color={selected ? '#FFFFFF' : '#64748B'}
                      />
                      <Text style={[styles.pillText, selected && styles.pillTextActive]}>
                        {c.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </View>

          {/* Card 2: Opening Balance */}
          <View style={styles.formCard}>
            <View style={styles.cardHeader}>
              <View style={[styles.cardIconBox, { backgroundColor: '#ECFDF5' }]}>
                <AppIcon name="wallet-outline" size={14} color="#059669" />
              </View>
              <Text style={styles.cardTitle}>Opening Balance (Optional)</Text>
            </View>

            <View style={styles.pillsRow}>
              <Pressable
                onPress={() => setOpeningDir('PAYABLE')}
                style={[
                  styles.pillBtn,
                  openingDir === 'PAYABLE' && styles.pillPayActive,
                ]}
              >
                <Text
                  style={[
                    styles.pillText,
                    openingDir === 'PAYABLE' && { color: '#DC2626', fontWeight: '700' },
                  ]}
                >
                  To Pay
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setOpeningDir('RECEIVABLE')}
                style={[
                  styles.pillBtn,
                  openingDir === 'RECEIVABLE' && styles.pillRecActive,
                ]}
              >
                <Text
                  style={[
                    styles.pillText,
                    openingDir === 'RECEIVABLE' && { color: '#15803D', fontWeight: '700' },
                  ]}
                >
                  To Receive
                </Text>
              </Pressable>
            </View>

            <View style={styles.inputBox}>
              <Text style={styles.prefixText}>₹</Text>
              <TextInput
                value={openingRupees}
                onChangeText={(v) => setOpeningRupees(sanitizeAmountInput(v))}
                onFocus={() => scrollInputIntoView(220)}
                placeholder="0"
                keyboardType="decimal-pad"
                placeholderTextColor="#94A3B8"
                style={styles.textInput}
              />
            </View>
          </View>

          {/* Card 3: Commission, Notes & Status */}
          <View style={styles.formCard}>
            <View style={styles.cardHeader}>
              <View style={[styles.cardIconBox, { backgroundColor: '#FEF3C7' }]}>
                <AppIcon name="pricetag-outline" size={14} color="#D97706" />
              </View>
              <Text style={styles.cardTitle}>Commission & Notes</Text>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>Commission Rule (Optional)</Text>
              <View style={styles.pillsRow}>
                {COMMISSION_TYPES.map((ct) => {
                  const selected = commissionType === ct.key;
                  return (
                    <Pressable
                      key={ct.key}
                      onPress={() => setCommissionType(ct.key)}
                      style={[styles.pillBtn, selected && styles.pillBtnActive]}
                    >
                      <Text style={[styles.pillText, selected && styles.pillTextActive]}>
                        {ct.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {commissionType !== 'NONE' ? (
                <View style={{ gap: 8, marginTop: 4 }}>
                  <View style={styles.pillsRow}>
                    <Pressable
                      onPress={() => setCommissionDirection('RECEIVE')}
                      style={[
                        styles.pillBtn,
                        commissionDirection === 'RECEIVE' && styles.pillRecActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.pillText,
                          commissionDirection === 'RECEIVE' && {
                            color: '#15803D',
                            fontWeight: '700',
                          },
                        ]}
                      >
                        Receive (From Vendor)
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => setCommissionDirection('PAY')}
                      style={[
                        styles.pillBtn,
                        commissionDirection === 'PAY' && styles.pillPayActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.pillText,
                          commissionDirection === 'PAY' && {
                            color: '#DC2626',
                            fontWeight: '700',
                          },
                        ]}
                      >
                        Pay (To Vendor/Agent)
                      </Text>
                    </Pressable>
                  </View>

                  <View style={styles.inputBox}>
                    <Text style={styles.prefixText}>
                      {commissionType === 'PERCENT' ? '%' : '₹'}
                    </Text>
                    <TextInput
                      value={commissionInput}
                      onChangeText={(v) => setCommissionInput(sanitizeAmountInput(v))}
                      onFocus={() => scrollInputIntoView(310)}
                      placeholder={
                        commissionType === 'PERCENT' ? 'e.g. 2.5' : 'e.g. 500'
                      }
                      keyboardType="decimal-pad"
                      placeholderTextColor="#94A3B8"
                      style={styles.textInput}
                    />
                  </View>
                </View>
              ) : null}
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>Notes (Optional)</Text>
              <View style={styles.inputBox}>
                <TextInput
                  value={notes}
                  onChangeText={setNotes}
                  onFocus={() => scrollInputIntoView(370)}
                  placeholder="Terms, material specialty, or remarks..."
                  placeholderTextColor="#94A3B8"
                  style={styles.textInput}
                />
              </View>
            </View>

            {isEdit ? (
              <View style={styles.switchRow}>
                <View>
                  <Text style={styles.fieldLabel}>Active Status</Text>
                  <Text style={styles.switchHint}>
                    {active ? 'Visible in dropdowns & active list' : 'Marked inactive'}
                  </Text>
                </View>
                <Switch value={active} onValueChange={setActive} />
              </View>
            ) : null}
          </View>
        </ScrollView>

        {/* Sticky Equal-Width Footer */}
        <View style={styles.footer}>
          <View style={styles.footerBtns}>
            <Pressable
              onPress={() => !busy && onBack()}
              disabled={busy}
              style={styles.cancelBtn}
            >
              <Text style={styles.cancelBtnText}>Cancel</Text>
            </Pressable>

            <Pressable
              onPress={handleSave}
              disabled={busy}
              style={[styles.saveBtn, busy && { opacity: 0.6 }]}
            >
              {busy ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.saveBtnText}>
                  {isEdit ? 'Update Supplier' : 'Save Supplier'}
                </Text>
              )}
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  pageRoot: { flex: 1, backgroundColor: '#F8FAFC' },
  scrollArea: { flex: 1 },
  scrollContent: {
    padding: 14,
    paddingBottom: 32,
    gap: 12,
    maxWidth: 680,
    width: '100%',
    alignSelf: 'center',
  },
  formCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    gap: 12,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  cardIconBox: {
    width: 26,
    height: 26,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: { fontSize: 13.5, fontWeight: '800', color: '#0F172A' },
  twoColRow: { flexDirection: 'row', gap: 10 },
  fieldGroup: { gap: 5 },
  fieldLabel: { fontSize: 11.5, fontWeight: '700', color: '#475569' },
  inputBox: {
    height: 40,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 9,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    gap: 7,
  },
  prefixText: { fontSize: 14, fontWeight: '800', color: '#2563EB' },
  textInput: {
    flex: 1,
    height: 36,
    fontSize: 13.5,
    fontWeight: '600',
    color: '#0F172A',
    padding: 0,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
  pillsRow: {
    flexDirection: 'row',
    gap: 7,
    flexWrap: 'wrap',
  },
  pillBtn: {
    flex: 1,
    minWidth: 88,
    height: 34,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 8,
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  pillBtnActive: {
    backgroundColor: '#2563EB',
    borderColor: '#2563EB',
  },
  pillPayActive: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FCA5A5',
  },
  pillRecActive: {
    backgroundColor: '#F0FDF4',
    borderColor: '#86EFAC',
  },
  pillText: { fontSize: 12, fontWeight: '600', color: '#475569' },
  pillTextActive: { color: '#FFFFFF', fontWeight: '700' },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  switchHint: { fontSize: 11.5, color: '#64748B', marginTop: 2 },
  footer: {
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: Platform.OS === 'ios' ? 20 : 14,
  },
  footerBtns: {
    flexDirection: 'row',
    gap: 10,
    maxWidth: 680,
    width: '100%',
    alignSelf: 'center',
  },
  cancelBtn: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  cancelBtnText: { fontSize: 14, fontWeight: '700', color: '#475569' },
  saveBtn: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    backgroundColor: '#2563EB',
    alignItems: 'center',
    justifyContent: 'center',
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  saveBtnText: { fontSize: 14, fontWeight: '700', color: '#FFFFFF' },
});
