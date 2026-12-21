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
import { DropdownSearchInput } from '../../components/common/DropdownSearchInput';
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

interface BillLineItem {
  id: string;
  description: string;
  qty: string;
  unit: string;
  rate: string;
  amount: string;
}

const createEmptyLineItem = (index = 0): BillLineItem => ({
  id: `item_${Date.now()}_${index}_${Math.random().toString(36).slice(2, 6)}`,
  description: '',
  qty: '',
  unit: 'Bags',
  rate: '',
  amount: '',
});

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
  const isNarrow = windowWidth < 380;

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
  const [formInvoiceNo, setFormInvoiceNo] = useState('');
  const [formParty, setFormParty] = useState('');
  const [committedItems, setCommittedItems] = useState<BillLineItem[]>([]);
  const [draftItem, setDraftItem] = useState<BillLineItem>(() => createEmptyLineItem(0));
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [formMode, setFormMode] = useState('RECORD');
  const [formNotes, setFormNotes] = useState('');
  const [formPhotoUrl, setFormPhotoUrl] = useState('');
  const [formPhotoName, setFormPhotoName] = useState('');

  // Dropdown & Modal State
  const [openDropdown, setOpenDropdown] = useState<DropdownKind | null>(null);
  const [supplierSearch, setSupplierSearch] = useState('');
  const [dropdownAnchor, setDropdownAnchor] = useState<AnchorRect | null>(null);
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [showPhotoPicker, setShowPhotoPicker] = useState(false);

  useEffect(() => {
    if (openDropdown !== 'SUPPLIER') {
      setSupplierSearch('');
    }
  }, [openDropdown]);

  const filteredActiveSuppliers = useMemo(() => {
    const q = supplierSearch.trim().toLowerCase();
    if (!q) return activeSuppliers;
    return activeSuppliers.filter(
      (sup) =>
        (sup.name || '').toLowerCase().includes(q) ||
        String(sup.phone || '').toLowerCase().includes(q)
    );
  }, [activeSuppliers, supplierSearch]);

  const filteredKhataSuppliers = useMemo(() => {
    const q = supplierSearch.trim().toLowerCase();
    if (!q) return khataSuppliers;
    return khataSuppliers.filter(
      (kp) =>
        (kp.name || '').toLowerCase().includes(q) ||
        String(kp.phone || '').toLowerCase().includes(q)
    );
  }, [khataSuppliers, supplierSearch]);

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
    const maxMenuH = openDropdown === 'SUPPLIER' ? 280 : 220;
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

  const totalBillRupees = useMemo(() => {
    const committedSum = committedItems.reduce(
      (sum, item) => sum + (item.id === editingItemId ? 0 : Number(item.amount) || 0),
      0
    );
    const draftAmt = Number(draftItem.amount) || 0;
    return Math.round((committedSum + draftAmt) * 100) / 100;
  }, [committedItems, editingItemId, draftItem.amount]);

  const linkedCommissionEntry = useMemo(() => {
    if (!editingBill) return null;
    const billSupId = editingBill.supplier_id || editingBill.supplierId;
    const billSiteId = editingBill.site_id || editingBill.siteId;
    const billDate = String(editingBill.date || '').slice(0, 10);
    const expectedDesc = `Commission on ${editingBill.description || 'Material Bill'}`;
    const candidates = (data.entries || []).filter(
      (e) => e.kind === 'COMMISSION' && !e.voided_at && !e.voidedAt
    );
    const exactLinked = candidates.find(
      (e) => (e.linked_entry_id || e.linkedEntryId) === editingBill.id
    );
    if (exactLinked) return exactLinked;
    return (
      candidates.find(
        (e) =>
          (e.supplier_id || e.supplierId) === billSupId &&
          (e.site_id || e.siteId) === billSiteId &&
          String(e.date || '').slice(0, 10) === billDate &&
          String(e.description || '') === expectedDesc
      ) ||
      candidates.find(
        (e) =>
          (e.supplier_id || e.supplierId) === billSupId &&
          (e.site_id || e.siteId) === billSiteId &&
          String(e.date || '').slice(0, 10) === billDate &&
          String(e.description || '').startsWith('Commission on ')
      ) ||
      null
    );
  }, [editingBill, data.entries]);

  const billCommission = useMemo(() => {
    if (editingBill) {
      if (!linkedCommissionEntry) return null;
      const cType = String(
        linkedCommissionEntry.commission_type ?? linkedCommissionEntry.commissionType ?? 'FIXED'
      );
      const cRate = Number(
        linkedCommissionEntry.commission_rate ?? linkedCommissionEntry.commissionRate ?? 0
      );
      const cDir =
        String(
          linkedCommissionEntry.commission_direction ??
          linkedCommissionEntry.commissionDirection ??
          'RECEIVE'
        ) === 'PAY'
          ? 'PAY'
          : 'RECEIVE';
      const storedRupees = Number(linkedCommissionEntry.amount || 0) / 100;
      const commRupees =
        cType === 'PERCENT' && cRate > 0 && totalBillRupees > 0
          ? Math.round(((totalBillRupees * cRate) / 100) * 100) / 100
          : storedRupees;
      return {
        type: (cType === 'PERCENT' ? 'PERCENT' : 'FIXED') as 'PERCENT' | 'FIXED',
        rate: cRate,
        direction: cDir as 'RECEIVE' | 'PAY',
        rupees: commRupees,
        label: cType === 'PERCENT' && cRate > 0 ? `${cRate}%` : money(Number(linkedCommissionEntry.amount || 0)),
      };
    }

    if (!selectedSupplier) return null;
    const cType = String(selectedSupplier.commission_type ?? selectedSupplier.commissionType ?? 'NONE');
    const cVal = Number(selectedSupplier.commission_value ?? selectedSupplier.commissionValue ?? 0);
    const cDir =
      String(selectedSupplier.commission_direction ?? selectedSupplier.commissionDirection ?? 'RECEIVE') === 'PAY'
        ? 'PAY'
        : 'RECEIVE';
    if (cType === 'NONE' || cVal <= 0) return null;
    const billAmtRupees = totalBillRupees;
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
  }, [editingBill, linkedCommissionEntry, selectedSupplier, totalBillRupees]);

  const selectedModeObj = useMemo(
    () => BILL_MODE_OPTIONS.find((b) => b.key === formMode) || BILL_MODE_OPTIONS[0],
    [formMode]
  );

  const recentMaterialBills = useMemo(() => {
    const valid = (data.entries || []).filter(
      (e) => e.kind === 'MATERIAL' && !e.voided_at && !e.voidedAt
    );
    return sortEntriesNewestFirst(valid).slice(0, 5);
  }, [data.entries]);

  const draftNameInputRef = useRef<TextInput>(null);

  const resetItemFields = () => {
    setEditingItemId(null);
    setEditingBill(null);
    setEditingDocId('');
    setFormInvoiceNo('');
    setCommittedItems([]);
    setDraftItem(createEmptyLineItem(0));
    setFormNotes('');
    setFormPhotoUrl('');
    setFormPhotoName('');
    setShowPhotoPicker(false);
  };

  const updateDraftItem = (patch: Partial<BillLineItem>) => {
    setDraftItem((prev) => {
      const next = { ...prev, ...patch };
      if ('qty' in patch || 'rate' in patch) {
        const q = parseFloat(next.qty);
        const r = parseFloat(next.rate);
        if (!isNaN(q) && !isNaN(r) && q > 0 && r > 0) {
          next.amount = sanitizeAmountInput(String(Math.round(q * r * 100) / 100));
        }
      }
      return next;
    });
  };

  const handleCommitDraftItem = () => {
    if (!draftItem.description.trim()) {
      showToast('Please enter item name first', 'w');
      return;
    }
    if (!draftItem.amount.trim() || Number(draftItem.amount.trim()) <= 0) {
      showToast('Please enter a valid item amount', 'w');
      return;
    }
    if (editingItemId !== null) {
      const targetId = editingItemId;
      setCommittedItems((prev) =>
        prev.map((it) => (it.id === targetId ? { ...draftItem, id: targetId } : it))
      );
      setEditingItemId(null);
    } else {
      setCommittedItems((prev) => [...prev, draftItem]);
    }
    setDraftItem(createEmptyLineItem(committedItems.length + 1));
    setTimeout(() => draftNameInputRef.current?.focus(), 40);
  };

  const handleEditCommittedItem = (item: BillLineItem) => {
    setEditingItemId(item.id);
    setDraftItem({ ...item });
    setTimeout(() => draftNameInputRef.current?.focus(), 40);
  };

  const handleRemoveCommittedItem = (itemId: string) => {
    setCommittedItems((prev) => prev.filter((it) => it.id !== itemId));
    if (editingItemId === itemId) {
      setEditingItemId(null);
      setDraftItem(createEmptyLineItem(committedItems.length));
    }
  };

  const resetForm = () => {
    setFormParty('');
    resetItemFields();
  };

  const handleLoadBillIntoForm = async (bill: Row) => {
    const rawRef = bill.reference ? String(bill.reference) : '';
    const docMatch = rawRef.match(/\[doc:([^\]]+)\]/);
    const docId = docMatch ? docMatch[1] : '';
    const invoiceText = rawRef.replace(/\[doc:[^\]]+\]/g, '').trim();

    setEditingBill(bill);
    setEditingDocId(docId);
    setFormInvoiceNo(invoiceText);
    setFormSiteId(String(bill.site_id || bill.siteId || ''));
    const billSupId = bill.supplier_id || bill.supplierId;
    const billParty = String(bill.party || '').trim();
    const matchedSup =
      !billSupId && billParty
        ? activeSuppliers.find(
          (s) => String(s.name || '').trim().toLowerCase() === billParty.toLowerCase()
        )
        : undefined;
    const resolvedSupId = billSupId
      ? String(billSupId)
      : matchedSup
        ? String(matchedSup.id)
        : 'CUSTOM';
    setFormSupplierId(resolvedSupId);
    setFormParty(resolvedSupId === 'CUSTOM' ? billParty : '');
    setFormDate(String(bill.date || today()).slice(0, 10));
    const rawNarration = extractPaymentNarration(bill.description, 'Material Purchase');
    const billTotalAmtStr = String(Number(bill.amount || 0) / 100);

    const segments = rawNarration.split(/\s*•\s*/).filter(Boolean);
    const firstSeg = segments[0] || 'Material Purchase';
    const multiParts = firstSeg.split(/\s*(?:\+|,)\s*(?=[^()]*\([^()]*₹[\d,.]+\))/);

    let parsedItems: BillLineItem[] = [];
    let parsedNotes = '';

    if (multiParts.length > 1) {
      parsedItems = multiParts.map((part, idx) => {
        const m = part.trim().match(/^(.+?)\s*\(([^)]+)\)$/);
        if (!m) {
          return {
            id: `edit_${bill.id}_${idx}`,
            description: part.trim(),
            qty: '',
            unit: 'Bags',
            rate: '',
            amount: idx === 0 ? billTotalAmtStr : '',
          };
        }
        const name = m[1].trim();
        const meta = m[2].trim();
        const amtMatch = meta.match(/₹([\d,.]+)\s*$/);
        const amt = amtMatch ? amtMatch[1].replace(/,/g, '') : '';
        const qtyMatch = meta.match(/^([\d.]+)\s+([^\s@·=]+)/);
        const rateMatch = meta.match(/@\s*₹([\d,.]+)/);
        return {
          id: `edit_${bill.id}_${idx}`,
          description: name,
          qty: qtyMatch ? qtyMatch[1] : '',
          unit: qtyMatch ? qtyMatch[2] : 'Bags',
          rate: rateMatch ? rateMatch[1].replace(/,/g, '') : '',
          amount: amt,
        };
      });
      parsedNotes = segments.slice(1).join(' • ');
    } else {
      let parsedQty = bill.quantity ? String(bill.quantity) : '';
      let parsedUnit = bill.unit ? String(bill.unit) : 'Bags';
      let parsedRate = '';
      const noteParts: string[] = [];
      for (let i = 1; i < segments.length; i++) {
        const seg = segments[i].trim();
        const qm = seg.match(/^Qty:\s*([\d.]+)\s+(.+)$/i);
        const rm = seg.match(/^@\s*₹([\d,.]+)$/i);
        if (qm) {
          parsedQty = parsedQty || qm[1];
          parsedUnit = qm[2].trim();
        } else if (rm) {
          parsedRate = rm[1].replace(/,/g, '');
        } else if (seg) {
          noteParts.push(seg);
        }
      }
      parsedItems = [
        {
          id: `edit_${bill.id}`,
          description: firstSeg || 'Material Purchase',
          qty: parsedQty,
          unit: parsedUnit,
          rate: parsedRate,
          amount: billTotalAmtStr,
        },
      ];
      parsedNotes = noteParts.join(' • ');
    }

    if (parsedItems.length <= 1) {
      setCommittedItems([]);
      setDraftItem(parsedItems[0] || createEmptyLineItem(0));
    } else {
      setCommittedItems(parsedItems);
      setDraftItem(createEmptyLineItem(parsedItems.length));
    }
    setEditingItemId(null);
    setFormMode(String(bill.mode || 'RECORD'));
    setFormNotes(parsedNotes);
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

  const handleSaveBill = async () => {
    if (busy) return;
    if (!formSiteId) {
      showToast('Please select a work site', 'e');
      return;
    }

    const hasDraftInput = Boolean(draftItem.description.trim()) || Boolean(draftItem.amount.trim());

    if (hasDraftInput || editingItemId !== null) {
      if (!draftItem.description.trim()) {
        showToast('Please enter item name', 'e');
        return;
      }
      if (!draftItem.amount.trim() || Number(draftItem.amount.trim()) <= 0) {
        showToast('Please enter a valid item amount', 'e');
        return;
      }
    }

    const nonEmptyItems: BillLineItem[] =
      editingItemId !== null
        ? committedItems.map((it) =>
          it.id === editingItemId ? { ...draftItem, id: editingItemId } : it
        )
        : hasDraftInput
          ? [...committedItems, draftItem]
          : [...committedItems];

    if (nonEmptyItems.length === 0) {
      showToast('Please enter material item description', 'e');
      return;
    }

    for (let i = 0; i < nonEmptyItems.length; i++) {
      const it = nonEmptyItems[i];
      if (!it.description.trim()) {
        showToast(`Please enter item #${i + 1} name`, 'e');
        return;
      }
      if (!it.amount.trim() || Number(it.amount.trim()) <= 0) {
        showToast(`Please enter a valid amount for item #${i + 1}`, 'e');
        return;
      }
    }

    const totalNum =
      Math.round(nonEmptyItems.reduce((sum, it) => sum + (Number(it.amount) || 0), 0) * 100) / 100;
    const cleanAmount = String(totalNum);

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
          ).catch(() => { });
          finalDocId = genId;
        } catch {
          if (editingBill && editingDocId) finalDocId = editingDocId;
        }
      }
    }

    let finalDescription = '';
    if (nonEmptyItems.length === 1) {
      const single = nonEmptyItems[0];
      const descParts = [single.description.trim()];
      if (single.qty && single.unit) {
        descParts.push(`Qty: ${single.qty} ${single.unit}`);
        if (single.rate) descParts.push(`@ ₹${single.rate}`);
      }
      if (formNotes.trim()) {
        descParts.push(formNotes.trim());
      }
      finalDescription = descParts.join(' • ');
    } else {
      const itemsText = nonEmptyItems
        .map((it) => {
          const qtyRate = it.qty
            ? `${it.qty} ${it.unit}${it.rate ? ` @ ₹${it.rate}` : ''} = `
            : '';
          return `${it.description.trim()} (${qtyRate}₹${Number(it.amount).toLocaleString('en-IN')})`;
        })
        .join(' + ');
      finalDescription = formNotes.trim() ? `${itemsText} • ${formNotes.trim()}` : itemsText;
    }

    const combinedRef = [
      formInvoiceNo.trim(),
      finalDocId ? `[doc:${finalDocId}]` : '',
    ]
      .filter(Boolean)
      .join(' ');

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
      const qtyNum =
        nonEmptyItems.length === 1
          ? nonEmptyItems[0].qty.trim()
            ? Number(nonEmptyItems[0].qty.trim())
            : null
          : nonEmptyItems.length;
      const unitStr =
        nonEmptyItems.length === 1 ? nonEmptyItems[0].unit.trim() || 'job' : 'Items';

      await onUpdateEntry(editingBill, {
        site_id: formSiteId,
        supplier_id: selectedSupplier ? selectedSupplier.id : null,
        date: formDate,
        amount: amountPaise,
        description: finalDescription,
        party: partyName,
        mode: formMode,
        reference: combinedRef,
        quantity: qtyNum !== null && !isNaN(qtyNum) ? qtyNum : null,
        unit: unitStr,
      });

      if (linkedCommissionEntry) {
        const cType = String(
          linkedCommissionEntry.commission_type ?? linkedCommissionEntry.commissionType ?? 'FIXED'
        );
        const cRate = Number(
          linkedCommissionEntry.commission_rate ?? linkedCommissionEntry.commissionRate ?? 0
        );
        const nextCommPaise =
          cType === 'PERCENT' && cRate > 0
            ? Math.round((amountPaise * cRate) / 100)
            : Number(linkedCommissionEntry.amount || 0);
        const nextCommDesc = `Commission on ${finalDescription}`;
        const nextSupId = selectedSupplier ? selectedSupplier.id : null;
        if (
          nextCommPaise > 0 &&
          (nextCommPaise !== Number(linkedCommissionEntry.amount || 0) ||
            formSiteId !== (linkedCommissionEntry.site_id || linkedCommissionEntry.siteId) ||
            nextSupId !== (linkedCommissionEntry.supplier_id || linkedCommissionEntry.supplierId || null) ||
            formDate !== String(linkedCommissionEntry.date || '').slice(0, 10) ||
            partyName !== String(linkedCommissionEntry.party || '') ||
            nextCommDesc !== String(linkedCommissionEntry.description || ''))
        ) {
          await onUpdateEntry(linkedCommissionEntry, {
            site_id: formSiteId,
            supplier_id: nextSupId,
            date: formDate,
            amount: nextCommPaise,
            description: nextCommDesc,
            party: partyName,
            mode: String(linkedCommissionEntry.mode || 'RECORD'),
            reference: String(linkedCommissionEntry.reference || ''),
          });
        }
      }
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
        description: finalDescription,
        quantity: nonEmptyItems.length === 1 ? nonEmptyItems[0].qty.trim() : String(nonEmptyItems.length),
        unit: nonEmptyItems.length === 1 ? nonEmptyItems[0].unit.trim() || 'job' : 'Items',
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
                <Text style={styles.inputLabel}>Work Site <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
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

              {/* Supplier / Vendor & Invoice # (2-Column Row) */}
              <View style={styles.inputGroup}>
                <View style={styles.twoColRow}>
                  <View style={[styles.inputGroup, styles.halfCol]}>
                    <Text style={styles.inputLabel}>Supplier / Vendor</Text>
                    <View ref={supplierTriggerRef} collapsable={false}>
                      <Pressable
                        onPress={() => openMenu('SUPPLIER', supplierTriggerRef)}
                        style={[
                          styles.dropdownTrigger,
                          openDropdown === 'SUPPLIER' && styles.dropdownTriggerActive,
                        ]}
                      >
                        <View style={styles.dropdownLeft}>
                          <AppIcon name="storefront-outline" size={16} color="#3730A3" />
                          <Text
                            style={[
                              styles.dropdownText,
                              !selectedSupplier && !formParty.trim() && styles.dropdownPlaceholder,
                            ]}
                            numberOfLines={1}
                          >
                            {selectedSupplier
                              ? selectedSupplier.name
                              : formSupplierId === 'CUSTOM'
                                ? 'Other / Custom Supplier'
                                : activeSuppliers.length > 0
                                  ? 'Select supplier'
                                  : 'Suppliers / Custom'}
                          </Text>
                        </View>
                        <AppIcon
                          name={openDropdown === 'SUPPLIER' ? 'chevron-up' : 'chevron-down'}
                          size={15}
                          color="#64748B"
                        />
                      </Pressable>
                    </View>
                  </View>

                  <View style={[styles.inputGroup, styles.halfCol]}>
                    <Text style={styles.inputLabel}>Invoice / Bill #</Text>
                    <View style={styles.textInputBox}>
                      <TextInput
                        value={formInvoiceNo}
                        onChangeText={setFormInvoiceNo}
                        onFocus={() => scrollInputIntoView(90)}
                        placeholder="e.g. INV-104"
                        placeholderTextColor="#94A3B8"
                        style={styles.textInput}
                      />
                    </View>
                  </View>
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
                  <Text style={styles.inputLabel}>Bill Date <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
                  <Pressable
                    onPress={() => setIsCalendarOpen(true)}
                    style={styles.datePickerBtn}
                  >
                    <View style={styles.dropdownLeft}>
                      <AppIcon name="calendar-outline" size={16} color="#2563EB" />
                      <Text style={styles.datePickerBtnText} numberOfLines={1}>
                        {formDate}
                      </Text>
                    </View>
                    <AppIcon name="chevron-down" size={14} color="#64748B" />
                  </Pressable>
                </View>

                <View style={[styles.inputGroup, styles.halfCol]}>
                  <Text style={styles.inputLabel}>Payment Mode <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
                  <View ref={modeTriggerRef} collapsable={false}>
                    <Pressable
                      onPress={() => openMenu('MODE', modeTriggerRef)}
                      style={[
                        styles.dropdownTrigger,
                        openDropdown === 'MODE' && styles.dropdownTriggerActive,
                      ]}
                    >
                      <View style={styles.dropdownLeft}>
                        <AppIcon name={selectedModeObj.icon} size={isNarrow ? 14 : 16} color="#D97706" />
                        <Text
                          style={[styles.dropdownText, isNarrow && { fontSize: 12 }]}
                          numberOfLines={1}
                        >
                          {isNarrow && selectedModeObj.key === 'RECORD' ? 'Credit / Due' : selectedModeObj.label}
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

              {/* Bill Items Section: Always-Visible 1-Row Draft + Row-List Table Below */}
              <View style={styles.invoiceItemsSection}>
                <View style={styles.invoiceItemsHeader}>
                  <Text style={styles.inputLabel}>Material Items <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
                  <Pressable
                    onPress={handleCommitDraftItem}
                    style={({ pressed }) => [
                      styles.addItemCompactPill,
                      pressed && { opacity: 0.78 },
                    ]}
                  >
                    <Text style={styles.addItemCompactPillText}>
                      {editingItemId !== null ? 'Update Item' : 'Add Item'}
                    </Text>
                  </Pressable>
                </View>

                <View style={styles.invoiceTableCard}>
                  {/* Row 1: Full-width Item Name */}
                  <View style={{ gap: 2 }}>
                    <Text style={styles.invoiceTableHeadText}>Item Name <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
                    <View style={[styles.invoiceMetricBox, { height: 32, paddingHorizontal: 8 }]}>
                      <TextInput
                        ref={draftNameInputRef}
                        value={draftItem.description}
                        onChangeText={(v) => updateDraftItem({ description: v })}
                        onFocus={() => scrollInputIntoView(210)}
                        placeholder="e.g. Cement, Saria, Bricks"
                        placeholderTextColor="#94A3B8"
                        style={[styles.invoiceRowInput, { fontSize: 12.5 }]}
                      />
                    </View>
                  </View>

                  {/* Row 2: Rate, Qty, Unit, Amount */}
                  <View style={{ gap: 2 }}>
                    <View style={styles.invoiceTableHeadRow}>
                      <Text style={[styles.invoiceTableHeadText, { flex: 0.95 }]}>Rate (₹)</Text>
                      <Text style={[styles.invoiceTableHeadText, { flex: 0.75 }]}>Qty</Text>
                      <Text style={[styles.invoiceTableHeadText, { flex: 1.05 }]}>Unit</Text>
                      <Text style={[styles.invoiceTableHeadText, { flex: 1.25 }]}>Amount (₹) <Text style={{ color: '#DC2626', fontWeight: '800' }}>*</Text></Text>
                    </View>

                    <View style={styles.invoiceSingleRow}>
                      <View style={[styles.invoiceMetricBox, { flex: 0.95, height: 32 }]}>
                        <TextInput
                          value={draftItem.rate}
                          onChangeText={(v) => updateDraftItem({ rate: sanitizeAmountInput(v) })}
                          placeholder="380"
                          keyboardType="decimal-pad"
                          placeholderTextColor="#94A3B8"
                          style={[styles.invoiceRowInput, { fontSize: 12 }]}
                        />
                      </View>

                      <View style={[styles.invoiceMetricBox, { flex: 0.75, height: 32 }]}>
                        <TextInput
                          value={draftItem.qty}
                          onChangeText={(v) => updateDraftItem({ qty: sanitizeAmountInput(v) })}
                          placeholder="50"
                          keyboardType="decimal-pad"
                          placeholderTextColor="#94A3B8"
                          style={[styles.invoiceRowInput, { fontSize: 12 }]}
                        />
                      </View>

                      <View
                        ref={unitTriggerRef}
                        collapsable={false}
                        style={{ flex: 1.05, minWidth: 0 }}
                      >
                        <Pressable
                          onPress={() => openMenu('UNIT', unitTriggerRef)}
                          style={[styles.invoiceUnitBtn, { height: 32 }]}
                        >
                          <Text
                            style={[styles.invoiceUnitText, { fontSize: 11.5 }]}
                            numberOfLines={1}
                          >
                            {draftItem.unit || 'Bags'}
                          </Text>
                          <AppIcon name="chevron-down" size={9} color="#64748B" />
                        </Pressable>
                      </View>

                      <View style={[styles.invoiceMetricBox, styles.invoiceAmountBox, { flex: 1.25, height: 32 }]}>
                        <TextInput
                          value={draftItem.amount}
                          onChangeText={(val) =>
                            updateDraftItem({ amount: sanitizeAmountInput(val) })
                          }
                          placeholder="19000"
                          keyboardType="decimal-pad"
                          placeholderTextColor="#94A3B8"
                          style={[
                            styles.invoiceRowInput,
                            styles.invoiceAmountInput,
                            { fontSize: 12.5 },
                          ]}
                        />
                      </View>
                    </View>
                  </View>
                </View>

                {/* Committed Items Row-List Table Format */}
                {committedItems.length > 0 ? (
                  <View style={styles.committedListCard}>
                    <View style={styles.committedHeadRow}>
                      <Text style={[styles.committedHeadText, { flex: 1.45 }]}>Item</Text>
                      <Text style={[styles.committedHeadText, { flex: 0.72 }]}>Rate</Text>
                      <Text style={[styles.committedHeadText, { flex: 0.58 }]}>Qty</Text>
                      <Text style={[styles.committedHeadText, { flex: 0.85 }]}>Unit</Text>
                      <Text style={[styles.committedHeadText, { flex: 1.25, textAlign: 'right' }]}>
                        Amt
                      </Text>
                      <View style={{ width: 50 }} />
                    </View>
                    {committedItems.map((it, idx) => {
                      const isRowEditing = it.id === editingItemId;
                      return (
                        <View
                          key={it.id}
                          style={[
                            styles.committedItemRow,
                            idx < committedItems.length - 1 && styles.committedItemRowBorder,
                            isRowEditing && { backgroundColor: '#EFF6FF' },
                          ]}
                        >
                          <Text
                            style={[
                              styles.committedCellName,
                              { flex: 1.45 },
                              isNarrow && { fontSize: 10.5 },
                            ]}
                            numberOfLines={1}
                          >
                            {idx + 1}. {it.description}
                          </Text>
                          <Text
                            style={[
                              styles.committedCellMuted,
                              { flex: 0.72 },
                              isNarrow && { fontSize: 10 },
                            ]}
                            numberOfLines={1}
                          >
                            {it.rate ? `₹${it.rate}` : '—'}
                          </Text>
                          <Text
                            style={[
                              styles.committedCellMuted,
                              { flex: 0.58 },
                              isNarrow && { fontSize: 10 },
                            ]}
                            numberOfLines={1}
                          >
                            {it.qty || '—'}
                          </Text>
                          <Text
                            style={[
                              styles.committedCellMuted,
                              { flex: 0.85 },
                              isNarrow && { fontSize: 10 },
                            ]}
                            numberOfLines={1}
                          >
                            {it.qty ? it.unit : '—'}
                          </Text>
                          <Text
                            style={[
                              styles.committedItemAmt,
                              { flex: 1.25, textAlign: 'right' },
                              isNarrow && { fontSize: 10.5 },
                            ]}
                            numberOfLines={1}
                          >
                            ₹{Number(it.amount || 0).toLocaleString('en-IN')}
                          </Text>
                          <View style={styles.committedRowActions}>
                            <Pressable
                              onPress={() => handleEditCommittedItem(it)}
                              hitSlop={6}
                              style={styles.committedEditBtn}
                            >
                              <AppIcon name="pencil" size={10} color="#1D4ED8" />
                            </Pressable>
                            <Pressable
                              onPress={() => handleRemoveCommittedItem(it.id)}
                              hitSlop={6}
                              style={styles.invoiceItemDeleteBtn}
                            >
                              <AppIcon name="close" size={10} color="#DC2626" />
                            </Pressable>
                          </View>
                        </View>
                      );
                    })}
                  </View>
                ) : null}

                {/* Total Bill Bar (Right Below Last Item) */}
                {totalBillRupees > 0 ? (
                  <View style={styles.invoiceBottomTotalBar}>
                    <Text style={styles.invoiceBottomTotalLabel}>Total Bill</Text>
                    <Text style={styles.invoiceBottomTotalVal}>
                      ₹{totalBillRupees.toLocaleString('en-IN')}
                    </Text>
                  </View>
                ) : null}
              </View>

              {/* Commission Preview Strip (if selected supplier has commission rule) */}
              {billCommission ? (
                <Pressable
                  onPress={() => !editingBill && setApplyCommission((v) => !v)}
                  disabled={Boolean(editingBill)}
                  style={[
                    styles.commissionStrip,
                    !editingBill && !applyCommission && styles.commissionStripMuted,
                  ]}
                >
                  <AppIcon
                    name="pricetag-outline"
                    size={13}
                    color={editingBill || applyCommission ? '#B45309' : '#64748B'}
                  />
                  <Text style={styles.commissionTitle} numberOfLines={1}>
                    Commission ({billCommission.label} · {billCommission.direction === 'PAY' ? 'Pay' : 'Receive'})
                  </Text>
                  {(editingBill || applyCommission) && billCommission.rupees > 0 ? (
                    <Text style={styles.commissionAmtText}>
                      {billCommission.direction === 'PAY' ? '+' : '-'}₹
                      {billCommission.rupees.toLocaleString('en-IN')}
                    </Text>
                  ) : !editingBill && !applyCommission ? (
                    <Text style={styles.commissionSkippedText}>Skipped</Text>
                  ) : null}
                  {!editingBill ? (
                    <AppIcon
                      name={applyCommission ? 'checkbox' : 'square-outline'}
                      size={17}
                      color={applyCommission ? '#B45309' : '#94A3B8'}
                    />
                  ) : null}
                </Pressable>
              ) : null}

              {/* Notes / Remarks */}
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Notes / Remarks</Text>
                <View style={[styles.textInputBox, { height: 64, alignItems: 'flex-start', paddingVertical: 8 }]}>
                  <TextInput
                    value={formNotes}
                    onChangeText={setFormNotes}
                    onFocus={() => scrollInputIntoView(400)}
                    placeholder="e.g. 1st Floor Slab or Challan #12"
                    placeholderTextColor="#94A3B8"
                    multiline
                    textAlignVertical="top"
                    style={[styles.textInput, { height: 48, fontSize: 13 }]}
                  />
                </View>
              </View>

              {/* Bill Document / Photo Attachment */}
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

          {/* 2. RECENT MATERIAL BILLS (TOP 5) - Hidden when editing an existing bill */}
          {!initialBill?.id && (
            <Card style={styles.recentCard}>
              <View style={styles.recentHeaderRow}>
                <View style={styles.recentHeaderLeft}>
                  <View style={styles.recentHeaderIcon}>
                    <AppIcon name="time-outline" size={17} color="#D97706" />
                  </View>
                  <View>
                    <Text style={styles.recentTitle}>Recent Material Bills</Text>
                    <Text style={styles.recentSubtitle}>Latest 5 material entries</Text>
                  </View>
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
                    const isDue = (entry.mode || 'RECORD') === 'RECORD';
                    const modeVisual = getPaymentModeVisual(entry.mode);
                    const rawDateStr = String(entry.date || '').slice(0, 10);
                    let dateLabel = rawDateStr;
                    if (/^\d{4}-\d{2}-\d{2}$/.test(rawDateStr)) {
                      const [dy, dm, dd] = rawDateStr.split('-').map(Number);
                      dateLabel = new Date(dy, dm - 1, dd).toLocaleDateString('en-GB', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                      });
                    }

                    const invoiceLabel = entry.reference
                      ? String(entry.reference).replace(/\[doc:[^\]]+\]/g, '').trim()
                      : '';

                    return (
                      <View key={entry.id} style={styles.recentItemCard}>
                        <View style={styles.recentTopRow}>
                          <View style={styles.recentTopLeft}>
                            <Text style={styles.recentItemName} numberOfLines={1}>
                              {supplier}
                              <Text style={styles.recentItemSite}> · {sName}</Text>
                            </Text>
                            <View style={styles.recentMetaRow}>
                              <View style={styles.recentDatePill}>
                                <Text style={styles.recentItemDate}>{dateLabel}</Text>
                              </View>
                              {invoiceLabel ? (
                                <View style={styles.recentInvPill}>
                                  <Text style={styles.recentInvText} numberOfLines={1}>
                                    #{invoiceLabel}
                                  </Text>
                                </View>
                              ) : null}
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
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}
            </Card>
          )}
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
                  const selected = u === (draftItem.unit || 'Bags');
                  return (
                    <Pressable
                      key={u}
                      onPress={() => {
                        updateDraftItem({ unit: u });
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
              <>
                {(activeSuppliers.length > 0 || khataSuppliers.length > 0) && (
                  <DropdownSearchInput
                    value={supplierSearch}
                    onChangeText={setSupplierSearch}
                    placeholder="Search supplier..."
                  />
                )}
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
                  ) : filteredActiveSuppliers.length === 0 && filteredKhataSuppliers.length === 0 ? (
                    <View style={styles.dropdownEmptyRow}>
                      <Text style={styles.dropdownEmptyInlineText}>
                        No matching supplier found.
                      </Text>
                    </View>
                  ) : null}
                  {filteredActiveSuppliers.map((sup) => {
                  const selected = sup.id === formSupplierId;
                  const ct = String(sup.commission_type ?? sup.commissionType ?? 'NONE');
                  const cv = Number(sup.commission_value ?? sup.commissionValue ?? 0);
                  const cd = String(sup.commission_direction ?? sup.commissionDirection ?? 'RECEIVE');
                  const commSub =
                    ct !== 'NONE' && cv > 0
                      ? `Comm: ${ct === 'PERCENT' ? `${cv}%` : money(cv)} (${cd === 'PAY' ? 'Pay' : 'Rec'})`
                      : '';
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
                  {filteredKhataSuppliers.map((kp) => {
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
              </>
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
    gap: 7,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 7,
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  commissionStripMuted: {
    backgroundColor: '#F8FAFC',
    borderColor: '#E2E8F0',
    opacity: 0.78,
  },
  commissionTitle: { flex: 1, fontSize: 12, fontWeight: '700', color: '#92400E' },
  commissionAmtText: { fontSize: 12.5, fontWeight: '800', color: '#B45309' },
  commissionSkippedText: { fontSize: 11, fontWeight: '600', color: '#64748B' },
  invoiceItemsSection: {
    gap: 6,
  },
  invoiceItemsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  invoiceHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  invoiceHeaderTotal: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#1D4ED8',
  },
  addItemCompactPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 99,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  addItemCompactPillText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  invoiceTableCard: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    padding: 5,
    gap: 5,
    width: '100%',
    overflow: 'hidden',
  },
  invoiceTableHeadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 2,
    paddingBottom: 3,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  invoiceTableHeadText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#64748B',
    minWidth: 0,
  },
  invoiceSingleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    width: '100%',
  },
  invoiceSingleRowBorder: {
    paddingBottom: 5,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  invoiceRowInput: {
    width: '100%',
    minWidth: 0,
    fontSize: 11,
    fontWeight: '600',
    color: '#0F172A',
    padding: 0,
    margin: 0,
    ...(Platform.OS === 'web' ? { outlineStyle: 'none' as any } : {}),
  },
  invoiceItemDeleteBtn: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#FEE2E2',
    borderWidth: 1,
    borderColor: '#FECACA',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  invoiceMetricCell: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  invoiceMetricLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#64748B',
  },
  invoiceMetricBox: {
    height: 33,
    minWidth: 0,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 7,
    paddingHorizontal: 4,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  invoiceAmountBox: {
    borderColor: '#93C5FD',
  },
  invoiceAmountInput: {
    fontWeight: '800',
    color: '#1D4ED8',
  },
  invoiceUnitBtn: {
    height: 33,
    width: '100%',
    minWidth: 0,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 7,
    paddingHorizontal: 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 1,
    ...(Platform.OS === 'web' ? { cursor: 'pointer', boxSizing: 'border-box' as any } : {}),
  },
  invoiceUnitText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#0F172A',
    flex: 1,
  },
  addAnotherItemBtn: {
    height: 34,
    borderRadius: 9,
    borderWidth: 1.2,
    borderStyle: 'dashed',
    borderColor: '#93C5FD',
    backgroundColor: '#EFF6FF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  addAnotherItemBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#1D4ED8',
  },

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
  recentList: { gap: 10 },
  recentItemCard: {
    paddingVertical: 11,
    paddingHorizontal: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 8,
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  recentTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  committedListCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 9,
    overflow: 'hidden',
  },
  committedHeadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 5,
    backgroundColor: '#F8FAFC',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  committedHeadText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#64748B',
    minWidth: 0,
  },
  committedItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 7,
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  committedItemRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  committedCellName: {
    minWidth: 0,
    fontSize: 11.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  committedCellMuted: {
    minWidth: 0,
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
  },
  committedItemAmt: {
    minWidth: 0,
    fontSize: 11.5,
    fontWeight: '800',
    color: '#1D4ED8',
  },
  committedRowActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginLeft: 4,
    flexShrink: 0,
  },
  committedEditBtn: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    alignItems: 'center',
    justifyContent: 'center',
    ...(Platform.OS === 'web' ? { cursor: 'pointer' } : {}),
  },
  invoiceBottomTotalBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 9,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  invoiceBottomTotalLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#1E40AF',
  },
  invoiceBottomTotalVal: {
    fontSize: 14.5,
    fontWeight: '800',
    color: '#1D4ED8',
  },
  recentTopLeft: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  recentMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  recentDatePill: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  recentItemDate: { fontSize: 10.5, fontWeight: '700', color: '#475569' },
  recentInvPill: {
    backgroundColor: '#EEF2FF',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  recentInvText: { fontSize: 10.5, fontWeight: '700', color: '#3730A3' },
  recentItemName: { fontSize: 14, fontWeight: '800', color: '#0F172A' },
  recentItemSite: { fontSize: 12.5, fontWeight: '600', color: '#64748B' },
  recentNarrationBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: '#F1F5F9',
  },
  recentNarrationText: {
    fontSize: 12,
    color: '#334155',
    fontWeight: '500',
    lineHeight: 17,
  },
  recentNoteBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F8FAFC',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  recentNoteText: {
    flex: 1,
    fontSize: 11.5,
    color: '#475569',
    fontWeight: '500',
  },
  recentItemRight: { alignItems: 'flex-end', gap: 4, flexShrink: 0 },
  recentItemAmount: { fontSize: 14.5, fontWeight: '800', color: '#0F172A' },
  modeBadge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, borderWidth: 1 },
  modeBadgeText: { fontSize: 10, fontWeight: '700' },
});
