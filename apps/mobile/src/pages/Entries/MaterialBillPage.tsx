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
import { BillImageViewerModal } from '../../components/bills/BillImageViewerModal';
import { BillAttachmentPicker } from '../../components/bills/BillAttachmentPicker';
import {
  saveDocToIndexedDB,
  uploadDocToServer,
  getDocFromIndexedDB,
  fetchDocFromServer,
} from '../../storage/docStorage';
import { Snapshot, Row } from '../../types';
import {
  money,
  paise,
  sanitizeAmountInput,
  sortEntriesNewestFirst,
  extractPaymentNarration,
  getPaymentModeVisual,
} from '../../finance';
import { today } from '../../forms';
import { showToast } from '../../context/ToastContext';
import { EditEntryValues } from '../../components/common/EditEntryModal';

export interface MaterialBillPageProps {
  data: Snapshot;
  busy: boolean;
  error?: string;
  onBack: () => void;
  onSave: (values: Record<string, string>) => Promise<boolean> | void;
  onUpdateEntry?: (entry: Row, values: EditEntryValues) => Promise<void>;
  onRefresh?: () => void;
  refreshing?: boolean;
  onOpenProfile?: () => void;
  onAddSupplier?: () => void;
  siteId?: string;
  bill?: Row;
}

type DropdownKind = 'SITE' | 'SUPPLIER' | 'UNIT' | 'MODE';

interface AnchorRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const MATERIAL_UNITS = [
  'Bags',
  'Tons',
  'Kg',
  'Pcs',
  'Sq.Ft',
  'Brass',
  'Truck',
  'Ltr',
  'Bundle',
  'Cft',
  'Job',
];

const BILL_MODE_OPTIONS = [
  { key: 'RECORD', label: 'Due / Credit', icon: 'document-text-outline' },
  { key: 'CASH', label: 'Cash', icon: 'cash-outline' },
  { key: 'UPI', label: 'UPI', icon: 'qr-code-outline' },
  { key: 'BANK', label: 'Bank', icon: 'business-outline' },
  { key: 'CHEQUE', label: 'Cheque', icon: 'receipt-outline' },
];

export function MaterialBillPage({
  data,
  busy,
  onBack,
  onSave,
  onUpdateEntry,
  onRefresh,
  refreshing = false,
  onOpenProfile,
  onAddSupplier,
  siteId: initialSiteId,
  bill: initialBill,
}: MaterialBillPageProps) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();

  // Form State
  const activeSuppliers = useMemo(
    () =>
      (data.suppliers || [])
        .filter((s) => s.active !== false)
        .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''))),
    [data.suppliers]
  );

  const khataSuppliers = useMemo(() => {
    const existingNames = new Set(
      activeSuppliers.map((s) => String(s.name || '').trim().toLowerCase())
    );
    return (data.khataParties || [])
      .filter((k) => {
        if (k.active === false) return false;
        const cat = String(k.category || '').toUpperCase();
        const nameKey = String(k.name || '').trim().toLowerCase();
        return cat === 'SUPPLIER' && nameKey.length > 0 && !existingNames.has(nameKey);
      })
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
  }, [activeSuppliers, data.khataParties]);

  const [formSiteId, setFormSiteId] = useState<string>(
    initialSiteId || (data.sites[0]?.id ? String(data.sites[0].id) : '')
  );
  const [formSupplierId, setFormSupplierId] = useState<string>(() =>
    activeSuppliers[0]?.id ? String(activeSuppliers[0].id) : 'CUSTOM'
  );
  const [userChoseCustomSupplier, setUserChoseCustomSupplier] = useState<boolean>(false);
  const [applyCommission, setApplyCommission] = useState<boolean>(true);
  const [formDate, setFormDate] = useState(today());
  const [formParty, setFormParty] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formQty, setFormQty] = useState('');
  const [formUnit, setFormUnit] = useState('Bags');
  const [formRate, setFormRate] = useState('');
  const [formAmount, setFormAmount] = useState('');
  const [formMode, setFormMode] = useState('RECORD');
  const [formNotes, setFormNotes] = useState('');
  const [formPhotoUrl, setFormPhotoUrl] = useState('');
  const [formPhotoName, setFormPhotoName] = useState('');

  // Dropdown & Modal State
  const [openDropdown, setOpenDropdown] = useState<DropdownKind | null>(null);
  const [dropdownAnchor, setDropdownAnchor] = useState<AnchorRect | null>(null);
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [showPhotoPicker, setShowPhotoPicker] = useState(false);

  const siteTriggerRef = useRef<View>(null);
  const supplierTriggerRef = useRef<View>(null);
  const unitTriggerRef = useRef<View>(null);
  const modeTriggerRef = useRef<View>(null);

  // Image Viewer & Editing Bill State
  const [viewingImage, setViewingImage] = useState<{ url: string; title: string } | null>(null);
  const [editingBill, setEditingBill] = useState<Row | null>(null);
  const [editingDocId, setEditingDocId] = useState<string>('');

  useEffect(() => {
    if (
      !editingBill &&
      !userChoseCustomSupplier &&
      !formParty.trim() &&
      formSupplierId === 'CUSTOM' &&
      activeSuppliers.length > 0
    ) {
      setFormSupplierId(String(activeSuppliers[0].id));
    }
  }, [activeSuppliers, editingBill, formParty, formSupplierId, userChoseCustomSupplier]);

  // Keyboard awareness for Native & Mobile Web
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
            y: Math.round(windowHeight * 0.28),
            width: Math.min(windowWidth - 32, 600),
            height: 44,
          });
        }
        setOpenDropdown(kind);
      });
    } else {
      setDropdownAnchor({
        x: 16,
        y: Math.round(windowHeight * 0.28),
        width: Math.min(windowWidth - 32, 600),
        height: 44,
      });
      setOpenDropdown(kind);
    }
  };

  const menuPositionStyle = useMemo(() => {
    if (!dropdownAnchor) return {};
    const maxMenuH = 220;
    const minW = openDropdown === 'UNIT' ? 140 : openDropdown === 'MODE' ? 190 : dropdownAnchor.width;
    const menuWidth = Math.min(windowWidth - 16, Math.max(dropdownAnchor.width, minW));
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

  const selectedSite = useMemo(
    () => data.sites.find((s) => s.id === formSiteId),
    [data.sites, formSiteId]
  );

  const selectedSupplier = useMemo(
    () =>
      formSupplierId && formSupplierId !== 'CUSTOM'
        ? (data.suppliers || []).find((s) => s.id === formSupplierId) || null
        : null,
    [data.suppliers, formSupplierId]
  );

  const billCommission = useMemo(() => {
    if (!selectedSupplier) return null;
    const cType = String(selectedSupplier.commission_type ?? selectedSupplier.commissionType ?? 'NONE');
    const cVal = Number(selectedSupplier.commission_value ?? selectedSupplier.commissionValue ?? 0);
    const cDir =
      String(selectedSupplier.commission_direction ?? selectedSupplier.commissionDirection ?? 'RECEIVE') === 'PAY'
        ? 'PAY'
        : 'RECEIVE';
    if (cType === 'NONE' || cVal <= 0) return null;
    const billAmtRupees = Number(formAmount || 0);
    let commRupees = 0;
    if (cType === 'FIXED') {
      commRupees = Math.round(cVal) / 100;
    } else if (cType === 'PERCENT' && billAmtRupees > 0) {
      commRupees = Math.round(((billAmtRupees * cVal) / 100) * 100) / 100;
    }
    return {
      type: cType as 'PERCENT' | 'FIXED',
      rate: cVal,
      direction: cDir as 'RECEIVE' | 'PAY',
      rupees: commRupees,
      label: cType === 'PERCENT' ? `${cVal}%` : money(cVal),
    };
  }, [selectedSupplier, formAmount]);

  const selectedModeObj = useMemo(
    () => BILL_MODE_OPTIONS.find((b) => b.key === formMode) || BILL_MODE_OPTIONS[0],
    [formMode]
  );

  const recentMaterialBills = useMemo(() => {
    const valid = (data.entries || []).filter(
      (e) => e.kind === 'MATERIAL' && !e.voided_at && !e.voidedAt
    );
    return sortEntriesNewestFirst(valid).slice(0, 10);
  }, [data.entries]);

  const resetItemFields = () => {
    setEditingBill(null);
    setEditingDocId('');
    setFormDescription('');
    setFormQty('');
    setFormRate('');
    setFormAmount('');
    setFormNotes('');
    setFormPhotoUrl('');
    setFormPhotoName('');
    setShowPhotoPicker(false);
  };

  const resetForm = () => {
    setFormParty('');
    resetItemFields();
  };

  const handleLoadBillIntoForm = async (bill: Row) => {
    const docMatch = bill.reference ? String(bill.reference).match(/\[doc:([^\]]+)\]/) : null;
    const docId = docMatch ? docMatch[1] : '';

    setEditingBill(bill);
    setEditingDocId(docId);
    setFormSiteId(String(bill.site_id || bill.siteId || ''));
    const billSupId = bill.supplier_id || bill.supplierId;
    setFormSupplierId(billSupId ? String(billSupId) : 'CUSTOM');
    setFormParty(String(bill.party || ''));
    setFormDate(String(bill.date || today()).slice(0, 10));
    const cleanBaseDesc = extractPaymentNarration(bill.description, 'Material Purchase')
      .replace(/\s*•\s*Qty:.*$/i, '')
      .trim();
    setFormDescription(cleanBaseDesc || 'Material Purchase');
    const qtyVal = bill.quantity ? String(bill.quantity) : '';
    setFormQty(qtyVal);
    setFormUnit(bill.unit ? String(bill.unit) : 'Bags');
    setFormRate('');
    setFormAmount(String(Number(bill.amount || 0) / 100));
    setFormMode(String(bill.mode || 'RECORD'));
    setFormNotes('');
    setFormPhotoUrl('');
    setFormPhotoName('');
    setShowPhotoPicker(Boolean(docId));

    scrollRef.current?.scrollTo({ y: 0, animated: true });

    if (docId) {
      try {
        const local = await getDocFromIndexedDB(docId);
        if (local && local.dataUrl) {
          setFormPhotoUrl(local.dataUrl);
          setFormPhotoName((local as any).name || 'bill.jpg');
          return;
        }
        const remote = await fetchDocFromServer(docId);
        if (remote && remote.blobUrl) {
          setFormPhotoUrl(remote.blobUrl);
          setFormPhotoName('bill.jpg');
        }
      } catch {
        // ignore if doc missing
      }
    }
  };

  useEffect(() => {
    if (initialBill) {
      handleLoadBillIntoForm(initialBill);
    }
  }, [initialBill?.id]);

  const handleCalculateAmount = (qtyStr: string, rateStr: string) => {
    const q = parseFloat(qtyStr);
    const r = parseFloat(rateStr);
    if (!isNaN(q) && !isNaN(r) && q > 0 && r > 0) {
      setFormAmount(sanitizeAmountInput(String(Math.round(q * r * 100) / 100)));
    }
  };

  const handleSaveBill = async () => {
    if (busy) return;
    if (!formSiteId) {
      showToast('Please select a work site', 'e');
      return;
    }
    if (!formDescription.trim()) {
      showToast('Please enter material item description', 'e');
      return;
    }
    const cleanAmount = formAmount.trim();
    if (!cleanAmount || Number(cleanAmount) <= 0) {
      showToast('Please enter a valid bill amount', 'e');
      return;
    }

    Keyboard.dismiss();
    let finalDocId = '';
    if (formPhotoUrl) {
      if (editingBill && editingDocId && formPhotoUrl.startsWith('blob:')) {
        finalDocId = editingDocId;
      } else {
        const genId = 'doc_' + Date.now();
        try {
          await saveDocToIndexedDB(
            genId,
            formPhotoName || 'bill.jpg',
            formPhotoUrl,
            'image/jpeg'
          );
          uploadDocToServer(
            genId,
            formPhotoName || 'bill.jpg',
            formPhotoUrl,
            'image/jpeg'
          ).catch(() => {});
          finalDocId = genId;
        } catch {
          if (editingBill && editingDocId) finalDocId = editingDocId;
        }
      }
    }

    const descParts = [formDescription.trim()];
    if (formQty && formUnit) {
      descParts.push(`Qty: ${formQty} ${formUnit}`);
      if (formRate) descParts.push(`@ ₹${formRate}`);
    }
    if (formNotes.trim()) {
      descParts.push(formNotes.trim());
    }

    const combinedRef = finalDocId ? `[doc:${finalDocId}]` : '';

    const partyName = selectedSupplier
      ? selectedSupplier.name
      : formParty.trim() || 'Material Supplier';

    if (editingBill && onUpdateEntry) {
      let amountPaise = 0;
      try {
        amountPaise = paise(cleanAmount);
      } catch (err: any) {
        showToast(err?.message || 'Enter a valid amount', 'e');
        return;
      }
      await onUpdateEntry(editingBill, {
        site_id: formSiteId,
        date: formDate,
        amount: amountPaise,
        description: descParts.join(' • '),
        party: partyName,
        mode: formMode,
        reference: combinedRef,
      });
      if (initialBill) {
        onBack();
        return;
      }
      resetItemFields();
    } else {
      const ok = await onSave({
        site_id: formSiteId,
        ...(selectedSupplier ? { supplier_id: selectedSupplier.id } : {}),
        date: formDate,
        party: partyName,
        description: descParts.join(' • '),
        quantity: formQty.trim() || '',
        unit: formUnit.trim() || 'job',
        amount: cleanAmount,
        mode: formMode,
        reference: combinedRef,
        due_date: '',
        ...(selectedSupplier && applyCommission && billCommission && billCommission.rupees > 0
          ? {
              commission_amount: String(billCommission.rupees),
              commission_type: billCommission.type,
              commission_rate: String(billCommission.rate),
              commission_direction: billCommission.direction,
            }
          : {}),
      });

      if (ok !== false) {
        resetItemFields();
      }
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.pageWrapper}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <TopNavBar
        title="Material Bill"
        icon="cube"
        userInitials={data.user?.name}
        organizationName={data.organization?.name}
        onOpenProfile={onOpenProfile}
        onRefresh={onRefresh}
        refreshing={refreshing}
        onBack={onBack}
      />

      <ScrollView
        ref={scrollRef}
        style={styles.root}
        contentContainerStyle={[
          styles.scroll,
          keyboardHeight > 0 && { paddingBottom: keyboardHeight + 90 },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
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
          {/* 1. MATERIAL BILL ENTRY FORM */}
          <Card style={styles.inlineFormCard}>
            <View style={styles.formCardHeader}>
              <View style={styles.formHeaderLeft}>
                <View style={styles.formHeaderIcon}>
                  <AppIcon name="cube" size={20} color="#D97706" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.formTitle}>
                    {editingBill ? 'Edit Material Bill' : 'Record Material Bill'}
                  </Text>
                  <Text style={styles.formSubtitle}>
                    Log supplier material purchase & quantity
                  </Text>
                </View>
              </View>
            </View>

            <View style={styles.formBody}>
              {/* Work Site Dropdown (Full Row) */}
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Work Site *</Text>
                <View ref={siteTriggerRef} collapsable={false}>
                  <Pressable
                    onPress={() => openMenu('SITE', siteTriggerRef)}
                    style={[
                      styles.dropdownTrigger,
                      openDropdown === 'SITE' && styles.dropdownTriggerActive,
                    ]}
                  >
                    <View style={styles.dropdownLeft}>
                      <AppIcon name="business-outline" size={17} color="#0284C7" />
                      <Text
                        style={[
                          styles.dropdownText,
                          !selectedSite && styles.dropdownPlaceholder,
                        ]}
                        numberOfLines={1}
                      >
                        {selectedSite ? selectedSite.name : 'Select work site'}
                      </Text>
                    </View>
                    <AppIcon
                      name={openDropdown === 'SITE' ? 'chevron-up' : 'chevron-down'}
                      size={16}
                      color="#64748B"
                    />
                  </Pressable>
                </View>
              </View>

              {/* Supplier / Vendor Selector (Full Row Dropdown) */}
              <View style={styles.inputGroup}>
                <View style={styles.notesHeaderRow}>
                  <Text style={styles.inputLabel}>Supplier / Vendor</Text>
                  {onAddSupplier ? (
                    <Pressable
                      onPress={onAddSupplier}
                      style={({ pressed }) => [
                        styles.optionalTogglePill,
                        pressed && { opacity: 0.75 },
                      ]}
                    >
                      <AppIcon name="add-circle-outline" size={13} color="#3730A3" />
                      <Text style={[styles.optionalToggleText, { color: '#3730A3' }]}>
                        Add Supplier
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
                <View ref={supplierTriggerRef} collapsable={false}>
                  <Pressable
                    onPress={() => openMenu('SUPPLIER', supplierTriggerRef)}
                    style={[
                      styles.dropdownTrigger,
                      openDropdown === 'SUPPLIER' && styles.dropdownTriggerActive,
                    ]}
                  >
                    <View style={styles.dropdownLeft}>
                      <AppIcon name="storefront-outline" size={17} color="#3730A3" />
                      <Text
                        style={[
                          styles.dropdownText,
                          !selectedSupplier && !formParty.trim() && styles.dropdownPlaceholder,
                        ]}
                        numberOfLines={1}
                      >
                        {selectedSupplier
                          ? `${selectedSupplier.name}${
                              selectedSupplier.shop_name || selectedSupplier.shopName
                                ? ` (${selectedSupplier.shop_name || selectedSupplier.shopName})`
                                : ''
                            }`
                          : formParty.trim()
                          ? formParty.trim()
                          : activeSuppliers.length > 0
                          ? 'Select supplier or custom name'
                          : 'Select from Suppliers / Custom'}
                      </Text>
                    </View>
                    <AppIcon
                      name={openDropdown === 'SUPPLIER' ? 'chevron-up' : 'chevron-down'}
                      size={16}
                      color="#64748B"
                    />
                  </Pressable>
                </View>
                {formSupplierId === 'CUSTOM' && (
                  <View style={[styles.textInputBox, { marginTop: 4 }]}>
                    <TextInput
                      value={formParty}
                      onChangeText={setFormParty}
                      onFocus={() => scrollInputIntoView(90)}
                      placeholder="Custom supplier name (e.g. Sharma Hardware)"
                      placeholderTextColor="#94A3B8"
                      style={styles.textInput}
                    />
                  </View>
                )}
              </View>

              {/* Date & Payment Mode (Single Row) */}
              <View style={styles.twoColRow}>
                <View style={[styles.inputGroup, styles.halfCol]}>
                  <Text style={styles.inputLabel}>Bill Date *</Text>
                  <Pressable
                    onPress={() => setIsCalendarOpen(true)}
                    style={styles.datePickerBtn}
                  >
                    <Text style={styles.datePickerBtnText} numberOfLines={1}>
                      {formDate}
                    </Text>
                    <AppIcon name="calendar-outline" size={17} color="#2563EB" />
                  </Pressable>
                </View>

                <View style={[styles.inputGroup, styles.halfCol]}>
                  <Text style={styles.inputLabel}>Payment Mode *</Text>
                  <View ref={modeTriggerRef} collapsable={false}>
                    <Pressable
                      onPress={() => openMenu('MODE', modeTriggerRef)}
                      style={[
                        styles.dropdownTrigger,
                        openDropdown === 'MODE' && styles.dropdownTriggerActive,
                      ]}
                    >
                      <View style={styles.dropdownLeft}>
                        <AppIcon name={selectedModeObj.icon} size={16} color="#D97706" />
                        <Text style={styles.dropdownText} numberOfLines={1}>
                          {selectedModeObj.label}
                        </Text>
                      </View>
                      <AppIcon
                        name={openDropdown === 'MODE' ? 'chevron-up' : 'chevron-down'}
                        size={15}
                        color="#64748B"
                      />
                    </Pressable>
                  </View>
                </View>
              </View>

              {/* Rate & Qty (Single Row) */}
              <View style={styles.twoColRow}>
                <View style={[styles.inputGroup, styles.halfCol]}>
                  <Text style={styles.inputLabel}>Rate (₹)</Text>
                  <View style={styles.textInputBox}>
                    <TextInput
                      value={formRate}
                      onChangeText={(v) => {
                        const clean = sanitizeAmountInput(v);
                        setFormRate(clean);
                        handleCalculateAmount(formQty, clean);
                      }}
                      onFocus={() => scrollInputIntoView(200)}
                      placeholder="380"
                      keyboardType="decimal-pad"
                      placeholderTextColor="#94A3B8"
                      style={styles.textInput}
                    />
                  </View>
                </View>

                <View style={[styles.inputGroup, styles.halfCol]}>
                  <Text style={styles.inputLabel}>Qty</Text>
                  <View style={styles.textInputBox}>
                    <TextInput
                      value={formQty}
                      onChangeText={(v) => {
                        const clean = sanitizeAmountInput(v);
                        setFormQty(clean);
                        handleCalculateAmount(clean, formRate);
                      }}
                      onFocus={() => scrollInputIntoView(200)}
                      placeholder="50"
                      keyboardType="decimal-pad"
                      placeholderTextColor="#94A3B8"
                      style={styles.textInput}
                    />
                  </View>
                </View>
              </View>

              {/* Unit & Amount (Single Row) */}
              <View style={styles.twoColRow}>
                <View style={[styles.inputGroup, styles.halfCol]}>
                  <Text style={styles.inputLabel}>Unit</Text>
                  <View ref={unitTriggerRef} collapsable={false}>
                    <Pressable
                      onPress={() => openMenu('UNIT', unitTriggerRef)}
                      style={[
                        styles.dropdownTrigger,
                        openDropdown === 'UNIT' && styles.dropdownTriggerActive,
                      ]}
                    >
                      <Text style={styles.dropdownText} numberOfLines={1}>
                        {formUnit || 'Bags'}
                      </Text>
                      <AppIcon
                        name={openDropdown === 'UNIT' ? 'chevron-up' : 'chevron-down'}
                        size={14}
                        color="#64748B"
                      />
                    </Pressable>
                  </View>
                </View>

                <View style={[styles.inputGroup, styles.halfCol]}>
                  <Text style={styles.inputLabel}>Bill Amount (₹) *</Text>
                  <View style={styles.amountBoxContainer}>
                    <Text style={styles.amountCurrencyPrefix}>₹</Text>
                    <TextInput
                      value={formAmount}
                      onChangeText={(val) => setFormAmount(sanitizeAmountInput(val))}
                      onFocus={() => scrollInputIntoView(270)}
                      placeholder="19000"
                      keyboardType="decimal-pad"
                      placeholderTextColor="#94A3B8"
                      style={styles.amountInput}
                    />
                  </View>
                </View>
              </View>

              {/* Material Item / Description (Single Full Row) */}
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Material Item / Description *</Text>
                <View style={styles.textInputBox}>
                  <TextInput
                    value={formDescription}
                    onChangeText={setFormDescription}
                    onFocus={() => scrollInputIntoView(340)}
                    placeholder="e.g. Ultratech Cement, 10mm Steel TMT"
                    placeholderTextColor="#94A3B8"
                    style={styles.textInput}
                  />
                </View>
              </View>

              {/* Commission Preview Strip (if selected supplier has commission rule) */}
              {!editingBill && billCommission ? (
                <Pressable
                  onPress={() => setApplyCommission((v) => !v)}
                  style={[
                    styles.commissionStrip,
                    !applyCommission && styles.commissionStripMuted,
                  ]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.commissionTitle}>
                      {applyCommission ? 'Commission Applied' : 'Commission Skipped'} ({billCommission.label} ·{' '}
                      {billCommission.direction === 'PAY' ? 'Pay +' : 'Receive -'})
                    </Text>
                    <Text style={styles.commissionSub}>
                      {billCommission.rupees > 0
                        ? `₹${billCommission.rupees.toLocaleString('en-IN')} will be recorded in ${selectedSupplier?.name}'s ledger`
                        : 'Enter bill amount to calculate commission'}
                    </Text>
                  </View>
                  <AppIcon
                    name={applyCommission ? 'checkbox' : 'square-outline'}
                    size={19}
                    color={applyCommission ? '#B45309' : '#94A3B8'}
                  />
                </Pressable>
              ) : null}

              {/* Notes / Remarks + Optional Bill Photo Pill */}
              <View style={styles.inputGroup}>
                <View style={styles.notesHeaderRow}>
                  <Text style={styles.inputLabel}>Notes / Remarks</Text>
                  <Pressable
                    onPress={() => setShowPhotoPicker((v) => !v)}
                    style={[
                      styles.optionalTogglePill,
                      (showPhotoPicker || Boolean(formPhotoUrl)) && styles.optionalTogglePillActive,
                    ]}
                  >
                    <AppIcon
                      name="camera-outline"
                      size={13}
                      color={showPhotoPicker || formPhotoUrl ? '#B45309' : '#64748B'}
                    />
                    <Text
                      style={[
                        styles.optionalToggleText,
                        (showPhotoPicker || Boolean(formPhotoUrl)) && styles.optionalToggleTextActive,
                      ]}
                    >
                      {formPhotoUrl ? 'Photo Attached' : showPhotoPicker ? 'Hide Photo' : '+ Bill Photo'}
                    </Text>
                  </Pressable>
                </View>
                <View style={styles.textInputBox}>
                  <TextInput
                    value={formNotes}
                    onChangeText={setFormNotes}
                    onFocus={() => scrollInputIntoView(400)}
                    placeholder="e.g. 1st Floor Slab or Challan #12"
                    placeholderTextColor="#94A3B8"
                    style={styles.textInput}
                  />
                </View>
              </View>

              {/* Optional Bill Photo Attachment */}
              {showPhotoPicker || Boolean(formPhotoUrl) ? (
                <View style={styles.inputGroup}>
                  <BillAttachmentPicker
                    photoUrl={formPhotoUrl}
                    photoName={formPhotoName}
                    onPhotoSelected={(url, name) => {
                      setFormPhotoUrl(url);
                      setFormPhotoName(name);
                    }}
                    onPhotoRemoved={() => {
                      setFormPhotoUrl('');
                      setFormPhotoName('');
                    }}
                  />
                </View>
              ) : null}

              {/* Action Buttons (Equal Width) */}
              <View style={styles.formActionRow}>
                <Pressable
                  onPress={resetForm}
                  disabled={busy}
                  style={styles.formCancelBtn}
                >
                  <Text style={styles.formCancelBtnText}>
                    {editingBill ? 'Cancel Edit' : 'Clear'}
                  </Text>
                </Pressable>

                <Pressable
                  onPress={handleSaveBill}
                  disabled={busy}
                  style={[styles.formSaveBtn, busy && { opacity: 0.6 }]}
                >
                  {busy ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <>
                      <AppIcon name="checkmark" size={17} color="#FFFFFF" />
                      <Text style={styles.formSaveBtnText}>
                        {editingBill ? 'Update Bill' : 'Save Bill'}
                      </Text>
                    </>
                  )}
                </Pressable>
              </View>
            </View>
          </Card>

          {/* 2. RECENT MATERIAL BILLS (TOP 10) */}
          <Card style={styles.recentCard}>
            <View style={styles.recentHeaderRow}>
              <View style={styles.recentHeaderLeft}>
                <View style={styles.recentHeaderIcon}>
                  <AppIcon name="time-outline" size={17} color="#D97706" />
                </View>
                <View>
                  <Text style={styles.recentTitle}>Recent Material Bills</Text>
                  <Text style={styles.recentSubtitle}>Latest 10 material entries</Text>
                </View>
              </View>
              <View style={styles.recentCountBadge}>
                <Text style={styles.recentCountText}>Top {recentMaterialBills.length}</Text>
              </View>
            </View>

            {recentMaterialBills.length === 0 ? (
              <View style={styles.emptyStateBox}>
                <AppIcon name="cube-outline" size={26} color="#94A3B8" />
                <Text style={styles.emptyStateTitle}>No material bills yet</Text>
                <Text style={styles.emptyStateSubtitle}>
                  Your latest material bills will appear here
                </Text>
              </View>
            ) : (
              <View style={styles.recentList}>
                {recentMaterialBills.map((entry) => {
                  const sId = entry.site_id || entry.siteId;
                  const sName = data.sites.find((s) => s.id === sId)?.name || 'Site';
                  const supplier = entry.party || 'Material Supplier';
                  const narration = extractPaymentNarration(
                    entry.description,
                    'Material Purchase'
                  );
                  const isDue = (entry.mode || 'RECORD') === 'RECORD';
                  const modeVisual = getPaymentModeVisual(entry.mode);
                  const dateLabel = String(entry.date || '').slice(0, 10);

                  return (
                    <Pressable
                      key={entry.id}
                      onPress={() => handleLoadBillIntoForm(entry)}
                      style={styles.recentItemRow}
                    >
                      <View style={styles.recentItemLeft}>
                        <View style={styles.recentItemIcon}>
                          <AppIcon name="cube-outline" size={16} color="#D97706" />
                        </View>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={styles.recentItemName} numberOfLines={1}>
                            {narration}
                          </Text>
                          <Text style={styles.recentItemSub} numberOfLines={1}>
                            {sName} · {supplier}
                          </Text>
                          <Text style={styles.recentItemDate}>{dateLabel}</Text>
                        </View>
                      </View>

                      <View style={styles.recentItemRight}>
                        <Text style={styles.recentItemAmount}>{money(entry.amount)}</Text>
                        <View
                          style={[
                            styles.modeBadge,
                            isDue
                              ? { backgroundColor: '#FEF3C7', borderColor: '#FDE68A' }
                              : { backgroundColor: modeVisual.bg, borderColor: modeVisual.border },
                          ]}
                        >
                          <Text
                            style={[
                              styles.modeBadgeText,
                              { color: isDue ? '#B45309' : modeVisual.color },
                            ]}
                          >
                            {isDue ? 'Due / Credit' : modeVisual.label}
                          </Text>
                        </View>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </Card>
        </View>
      </ScrollView>

      {/* Floating Dropdown Overlay Modal */}
      <Modal
        transparent
        visible={openDropdown !== null}
        animationType="none"
        onRequestClose={() => setOpenDropdown(null)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setOpenDropdown(null)}
          />
          <View style={[styles.floatingDropdownCard, menuPositionStyle]}>
            {openDropdown === 'SITE' && (
              data.sites.length === 0 ? (
                <Text style={styles.dropdownEmptyText}>
                  No sites available. Create a site first.
                </Text>
              ) : (
                <ScrollView
                  style={styles.dropdownScroll}
                  nestedScrollEnabled
                  keyboardShouldPersistTaps="handled"
                >
                  {data.sites.map((s) => {
                    const selected = s.id === formSiteId;
                    return (
                      <Pressable
                        key={s.id}
                        onPress={() => {
                          setFormSiteId(String(s.id));
                          setOpenDropdown(null);
                        }}
                        style={[
                          styles.dropdownItem,
                          selected && styles.dropdownItemSelected,
                        ]}
                      >
                        <View style={styles.dropdownItemLeft}>
                          <AppIcon
                            name="business-outline"
                            size={15}
                            color={selected ? '#1D4ED8' : '#64748B'}
                          />
                          <View style={{ flex: 1 }}>
                            <Text
                              style={[
                                styles.dropdownItemText,
                                selected && styles.dropdownItemTextSelected,
                              ]}
                              numberOfLines={1}
                            >
                              {s.name}
                            </Text>
                            {s.address ? (
                              <Text style={styles.dropdownItemSub} numberOfLines={1}>
                                {s.address}
                              </Text>
                            ) : null}
                          </View>
                        </View>
                        {selected && <AppIcon name="checkmark" size={16} color="#1D4ED8" />}
                      </Pressable>
                    );
                  })}
                </ScrollView>
              )
            )}

            {openDropdown === 'UNIT' && (
              <ScrollView
                style={styles.dropdownScroll}
                nestedScrollEnabled
                keyboardShouldPersistTaps="handled"
              >
                {MATERIAL_UNITS.map((u) => {
                  const selected = u === formUnit;
                  return (
                    <Pressable
                      key={u}
                      onPress={() => {
                        setFormUnit(u);
                        setOpenDropdown(null);
                      }}
                      style={[
                        styles.dropdownItem,
                        selected && styles.dropdownItemSelected,
                      ]}
                    >
                      <Text
                        style={[
                          styles.dropdownItemText,
                          selected && styles.dropdownItemTextSelected,
                        ]}
                      >
                        {u}
                      </Text>
                      {selected && <AppIcon name="checkmark" size={16} color="#1D4ED8" />}
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}

            {openDropdown === 'SUPPLIER' && (
              <ScrollView
                style={styles.dropdownScroll}
                nestedScrollEnabled
                keyboardShouldPersistTaps="handled"
              >
                {activeSuppliers.length === 0 && khataSuppliers.length === 0 ? (
                  <View style={styles.dropdownEmptyRow}>
                    <Text style={styles.dropdownEmptyInlineText}>
                      No saved suppliers yet. Add one or enter a custom name below.
                    </Text>
                  </View>
                ) : null}
                {activeSuppliers.map((sup) => {
                  const selected = sup.id === formSupplierId;
                  const ct = String(sup.commission_type ?? sup.commissionType ?? 'NONE');
                  const cv = Number(sup.commission_value ?? sup.commissionValue ?? 0);
                  const cd = String(sup.commission_direction ?? sup.commissionDirection ?? 'RECEIVE');
                  const commSub =
                    ct !== 'NONE' && cv > 0
                      ? `Comm: ${ct === 'PERCENT' ? `${cv}%` : money(cv)} (${cd === 'PAY' ? 'Pay' : 'Rec'})`
                      : sup.shop_name || sup.shopName || '';
                  return (
                    <Pressable
                      key={sup.id}
                      onPress={() => {
                        setUserChoseCustomSupplier(false);
                        setFormSupplierId(String(sup.id));
                        setOpenDropdown(null);
                      }}
                      style={[
                        styles.dropdownItem,
                        selected && styles.dropdownItemSelected,
                      ]}
                    >
                      <View style={styles.dropdownItemLeft}>
                        <AppIcon
                          name="storefront-outline"
                          size={15}
                          color={selected ? '#1D4ED8' : '#64748B'}
                        />
                        <View style={{ flex: 1 }}>
                          <Text
                            style={[
                              styles.dropdownItemText,
                              selected && styles.dropdownItemTextSelected,
                            ]}
                            numberOfLines={1}
                          >
                            {sup.name}
                          </Text>
                          {commSub ? (
                            <Text style={styles.dropdownItemSub} numberOfLines={1}>
                              {commSub}
                            </Text>
                          ) : null}
                        </View>
                      </View>
                      {selected && <AppIcon name="checkmark" size={16} color="#1D4ED8" />}
                    </Pressable>
                  );
                })}
                {khataSuppliers.map((kp) => {
                  const selected =
                    formSupplierId === 'CUSTOM' &&
                    formParty.trim().toLowerCase() === String(kp.name || '').trim().toLowerCase();
                  return (
                    <Pressable
                      key={`khata-${kp.id}`}
                      onPress={() => {
                        setUserChoseCustomSupplier(true);
                        setFormSupplierId('CUSTOM');
                        setFormParty(String(kp.name || ''));
                        setOpenDropdown(null);
                      }}
                      style={[
                        styles.dropdownItem,
                        selected && styles.dropdownItemSelected,
                      ]}
                    >
                      <View style={styles.dropdownItemLeft}>
                        <AppIcon
                          name="storefront-outline"
                          size={15}
                          color={selected ? '#1D4ED8' : '#64748B'}
                        />
                        <View style={{ flex: 1 }}>
                          <Text
                            style={[
                              styles.dropdownItemText,
                              selected && styles.dropdownItemTextSelected,
                            ]}
                            numberOfLines={1}
                          >
                            {kp.name}
                          </Text>
                          <Text style={styles.dropdownItemSub} numberOfLines={1}>
                            Khata Supplier{kp.phone ? ` · ${kp.phone}` : ''}
                          </Text>
                        </View>
                      </View>
                      {selected && <AppIcon name="checkmark" size={16} color="#1D4ED8" />}
                    </Pressable>
                  );
                })}
                <Pressable
                  onPress={() => {
                    setUserChoseCustomSupplier(true);
                    setFormSupplierId('CUSTOM');
                    setOpenDropdown(null);
                  }}
                  style={[
                    styles.dropdownItem,
                    formSupplierId === 'CUSTOM' && !formParty.trim() && styles.dropdownItemSelected,
                  ]}
                >
                  <View style={styles.dropdownItemLeft}>
                    <AppIcon name="create-outline" size={15} color="#64748B" />
                    <Text style={styles.dropdownItemText}>Other / Custom Supplier Name</Text>
                  </View>
                  {formSupplierId === 'CUSTOM' && (
                    <AppIcon name="checkmark" size={16} color="#1D4ED8" />
                  )}
                </Pressable>
                {onAddSupplier ? (
                  <Pressable
                    onPress={() => {
                      setOpenDropdown(null);
                      onAddSupplier();
                    }}
                    style={[styles.dropdownItem, styles.dropdownAddAction]}
                  >
                    <View style={styles.dropdownItemLeft}>
                      <AppIcon name="add-circle" size={16} color="#3730A3" />
                      <Text style={[styles.dropdownItemText, { color: '#3730A3' }]}>
                        + Add New Supplier
                      </Text>
                    </View>
                  </Pressable>
                ) : null}
              </ScrollView>
            )}

            {openDropdown === 'MODE' && (
              <ScrollView
                style={styles.dropdownScroll}
                nestedScrollEnabled
                keyboardShouldPersistTaps="handled"
              >
                {BILL_MODE_OPTIONS.map((m) => {
                  const selected = m.key === formMode;
                  return (
                    <Pressable
                      key={m.key}
                      onPress={() => {
                        setFormMode(m.key);
                        setOpenDropdown(null);
                      }}
                      style={[
                        styles.dropdownItem,
                        selected && styles.dropdownItemSelected,
                      ]}
                    >
                      <View style={styles.dropdownItemLeft}>
                        <AppIcon
                          name={m.icon}
                          size={16}
                          color={selected ? '#B45309' : '#64748B'}
                        />
                        <Text
                          style={[
                            styles.dropdownItemText,
                            selected && styles.dropdownItemTextSelected,
                          ]}
                        >
                          {m.label}
                        </Text>
                      </View>
                      {selected && <AppIcon name="checkmark" size={16} color="#1D4ED8" />}
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {isCalendarOpen && (
        <CalendarPickerModal
          visible={isCalendarOpen}
          title="Select Bill Date"
          selectedDate={formDate}
          allowClear={false}
          onSelect={(d) => {
            if (d) setFormDate(d);
            setIsCalendarOpen(false);
          }}
          onClose={() => setIsCalendarOpen(false)}
        />
      )}

      {viewingImage && (
        <BillImageViewerModal
          visible={!!viewingImage}
          imageUrl={viewingImage.url}
          title={viewingImage.title}
          onClose={() => setViewingImage(null)}
        />
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  pageWrapper: { flex: 1, backgroundColor: '#F8FAFC' },
  root: { flex: 1 },
  scroll: { paddingBottom: 40 },
  container: { padding: 14, gap: 14, maxWidth: 820, width: '100%', alignSelf: 'center' },

  inlineFormCard: {
    padding: 16,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 14,
  },
  formCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  formHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  formHeaderIcon: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  formTitle: { fontSize: 16, fontWeight: '800', color: '#0F172A' },
  formSubtitle: { fontSize: 12, color: '#64748B', marginTop: 1 },
  formBody: { gap: 12 },
  inputGroup: { gap: 6 },
  inputLabel: { fontSize: 12, fontWeight: '700', color: '#334155' },

  twoColRow: { flexDirection: 'row', gap: 10, width: '100%' },
  halfCol: { flex: 1, minWidth: 0 },
  notesHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  optionalTogglePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  optionalTogglePillActive: {
    backgroundColor: '#FEF3C7',
    borderColor: '#FDE68A',
  },
  optionalToggleText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
  },
  optionalToggleTextActive: {
    color: '#B45309',
  },

  // Dropdown Trigger & Floating Modal
  dropdownTrigger: {
    height: 44,
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 11,
    gap: 6,
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  dropdownTriggerActive: {
    borderColor: '#2563EB',
    backgroundColor: '#FFFFFF',
  },
  dropdownLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  dropdownText: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '600',
    color: '#0F172A',
  },
  dropdownPlaceholder: {
    color: '#94A3B8',
    fontWeight: '500',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.14)',
  },
  floatingDropdownCard: {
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
  dropdownScroll: { maxHeight: 216 },
  dropdownEmptyText: {
    padding: 14,
    fontSize: 13,
    color: '#64748B',
    textAlign: 'center',
  },
  dropdownEmptyRow: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#F8FAFC',
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  dropdownEmptyInlineText: {
    fontSize: 12,
    color: '#64748B',
    lineHeight: 17,
  },
  dropdownAddAction: {
    backgroundColor: '#EEF2FF',
    borderBottomWidth: 0,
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
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  dropdownItemSelected: { backgroundColor: '#EFF6FF' },
  dropdownItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  dropdownItemText: { fontSize: 13.5, fontWeight: '700', color: '#0F172A' },
  dropdownItemTextSelected: { color: '#1D4ED8' },
  dropdownItemSub: { fontSize: 11, color: '#64748B', marginTop: 1 },

  // Inputs & Date
  textInputBox: {
    height: 44,
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 11,
    width: '100%',
  },
  textInput: {
    flex: 1,
    height: 40,
    fontSize: 14,
    color: '#0F172A',
    padding: 0,
    minWidth: 0,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
  datePickerBtn: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    width: '100%',
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  datePickerBtnText: { fontSize: 14, color: '#0F172A', fontWeight: '600' },
  amountBoxContainer: {
    height: 44,
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    gap: 6,
    width: '100%',
  },
  amountCurrencyPrefix: { fontSize: 18, fontWeight: '800', color: '#D97706' },
  amountInput: {
    flex: 1,
    height: 42,
    fontSize: 18,
    fontWeight: '800',
    color: '#D97706',
    padding: 0,
    minWidth: 0,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },

  // Action Buttons
  formActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 4,
    width: '100%',
  },
  formCancelBtn: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  formCancelBtnText: { fontSize: 14, fontWeight: '700', color: '#475569' },
  formSaveBtn: {
    flex: 1,
    height: 46,
    flexDirection: 'row',
    gap: 6,
    borderRadius: 12,
    backgroundColor: '#2563EB',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#2563EB',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.22,
    shadowRadius: 6,
    elevation: 3,
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  formSaveBtnText: { fontSize: 14, fontWeight: '700', color: '#FFFFFF' },
  commissionStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  commissionStripMuted: {
    backgroundColor: '#F8FAFC',
    borderColor: '#E2E8F0',
    opacity: 0.75,
  },
  commissionTitle: { fontSize: 12.5, fontWeight: '700', color: '#92400E' },
  commissionSub: { fontSize: 11, color: '#B45309', marginTop: 1 },

  // Recent Material Bills Card
  recentCard: {
    padding: 16,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 12,
  },
  recentHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    gap: 8,
  },
  recentHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  recentHeaderIcon: {
    width: 34,
    height: 34,
    borderRadius: 8,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  recentTitle: { fontSize: 14, fontWeight: '800', color: '#0F172A' },
  recentSubtitle: { fontSize: 11, color: '#64748B' },
  recentCountBadge: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
  },
  recentCountText: { fontSize: 11, fontWeight: '700', color: '#475569' },
  emptyStateBox: {
    paddingVertical: 24,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  emptyStateTitle: { fontSize: 13, fontWeight: '700', color: '#475569' },
  emptyStateSubtitle: { fontSize: 11, color: '#94A3B8' },
  recentList: { gap: 8 },
  recentItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 12,
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 10,
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  recentItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  recentItemIcon: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  recentItemName: { fontSize: 13, fontWeight: '700', color: '#0F172A' },
  recentItemSub: { fontSize: 11, color: '#64748B', fontWeight: '500', marginTop: 1 },
  recentItemDate: { fontSize: 11, color: '#94A3B8', marginTop: 2 },
  recentItemRight: { alignItems: 'flex-end', gap: 4, flexShrink: 0 },
  recentItemAmount: { fontSize: 14, fontWeight: '800', color: '#0F172A' },
  modeBadge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, borderWidth: 1 },
  modeBadgeText: { fontSize: 10, fontWeight: '700' },
});
