import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  Pressable,
  StyleSheet,
  TextInput,
  Platform,
  ActivityIndicator,
  Modal,
  useWindowDimensions,
} from 'react-native';
import * as SecureStore from 'expo-secure-store';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { AppIcon } from '../../components/icons/AppIcon';
import { TopNavBar } from '../../components/common/TopNavBar';
import { Card } from '../../components/common/Card';
import { SearchBar } from '../../components/common/SearchBar';
import { CalendarPickerModal } from '../../components/common/CalendarPickerModal';
import { Snapshot } from '../../types';
import { sanitizeAmountInput } from '../../finance';
import { today } from '../../forms';
import { showToast } from '../../context/ToastContext';
import {
  listQuotations,
  createQuotation,
  updateQuotation,
  deleteQuotation,
} from '../../api';
import { getBusinessProfile } from '../../storage/profileStorage';

export interface QuotationLineItem {
  id: string;
  description: string;
  qty: string;
  unit: string;
  rate: string;
  amount: string;
}

export interface QuotationRecord {
  id: string;
  quoteNo: string;
  date: string;
  validUntil?: string;
  projectName: string;
  clientName: string;
  clientPhone: string;
  address: string;
  workType: 'LABOUR' | 'MATERIAL';
  discountType?: 'FIXED' | 'PERCENT';
  discountValue?: string;
  gstPercent: string;
  notes: string;
  items: QuotationLineItem[];
  subtotal: number; // rupees
  totalAmount: number; // rupees
  status: 'DRAFT' | 'SENT' | 'PENDING' | 'CANCELLED' | 'CONVERTED';
  convertedSiteId?: string | null;
  createdAt: string;
}

export interface QuotationsPageProps {
  data: Snapshot;
  token: string | null;
  busy?: boolean;
  onBack: () => void;
  onConvertToSite: (siteValues: Record<string, string>) => Promise<string | null | void> | string | null | void;
  onUpdateLinkedSite?: (siteId: string, siteValues: Record<string, string>) => Promise<boolean> | boolean;
  onOpenProfile?: () => void;
}

const QUOTATIONS_KEY = 'thekabook_quotations_v1';

const QUOTATION_UNITS = [
  'Sq Ft',
  'Sq M',
  'Rft',
  'Cft',
  'Bags',
  'Tons',
  'Kg',
  'Nos',
  'Pcs',
  'Point',
  'Set',
  'Box',
  'Roll',
  'Sheet',
  'Ltr',
  'Brass',
  'Truck',
  'Bundle',
  'Day',
  'Hour',
  'Visit',
  'Job',
  'Lumsum',
];

async function loadQuotations(): Promise<QuotationRecord[]> {
  try {
    let raw: string | null = null;
    if (Platform.OS === 'web') {
      raw = typeof localStorage !== 'undefined' ? localStorage.getItem(QUOTATIONS_KEY) : null;
    } else {
      raw = await SecureStore.getItemAsync(QUOTATIONS_KEY);
    }
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch { }
  return [];
}

async function persistQuotations(list: QuotationRecord[]): Promise<void> {
  try {
    const serialized = JSON.stringify(list);
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') localStorage.setItem(QUOTATIONS_KEY, serialized);
      return;
    }
    await SecureStore.setItemAsync(QUOTATIONS_KEY, serialized);
  } catch { }
}

function emptyItem(idx = 0): QuotationLineItem {
  return {
    id: `qi-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    description: '',
    qty: '',
    unit: 'Sq Ft',
    rate: '',
    amount: '',
  };
}

function escHtml(v: string) {
  return String(v || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatInr(rupees: number) {
  return `₹${Math.round(rupees).toLocaleString('en-IN')}`;
}

function formatPdfInr(rupees: number) {
  return `<span class="rs">₹</span>${Math.round(rupees).toLocaleString('en-IN')}`;
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatPrettyDate(isoDate: string) {
  const parts = String(isoDate || '').slice(0, 10).split('-');
  if (parts.length !== 3) return isoDate;
  const year = parts[0];
  const monthIdx = parseInt(parts[1], 10) - 1;
  const day = parseInt(parts[2], 10);
  if (!Number.isFinite(monthIdx) || monthIdx < 0 || monthIdx > 11 || !Number.isFinite(day)) {
    return isoDate;
  }
  return `${day} ${SHORT_MONTHS[monthIdx]} ${year}`;
}

function computeQuotationTotalFallback(q: QuotationRecord): number {
  if (Number(q.totalAmount || 0) > 0) return Number(q.totalAmount);
  const sub = (q.items || []).reduce((s, it) => s + (Number(it.amount || 0) || 0), 0);
  const rawDisc = Number(q.discountValue || 0) || 0;
  const disc =
    rawDisc > 0
      ? Math.min(
        sub,
        q.discountType === 'PERCENT'
          ? Math.round(((sub * rawDisc) / 100) * 100) / 100
          : Math.round(rawDisc * 100) / 100
      )
      : 0;
  const taxable = Math.max(0, sub - disc);
  const gstPct = Number(q.gstPercent || 0) || 0;
  const gst = gstPct > 0 ? Math.round(((taxable * gstPct) / 100) * 100) / 100 : 0;
  return taxable + gst;
}

export function QuotationsPage({
  data,
  token,
  busy = false,
  onBack,
  onConvertToSite,
  onUpdateLinkedSite,
  onOpenProfile,
}: QuotationsPageProps) {
  const [quotations, setQuotations] = useState<QuotationRecord[]>([]);
  const [search, setSearch] = useState('');
  const [mode, setMode] = useState<'LIST' | 'FORM'>('LIST');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [pdfBusyId, setPdfBusyId] = useState<string | null>(null);
  const [convertingId, setConvertingId] = useState<string | null>(null);
  const [savingQuote, setSavingQuote] = useState(false);
  const [pendingDeleteQuote, setPendingDeleteQuote] = useState<QuotationRecord | null>(null);
  const [pendingSyncConfirm, setPendingSyncConfirm] = useState<{
    existing: QuotationRecord;
    payload: Omit<QuotationRecord, 'id' | 'quoteNo' | 'createdAt'> & { quoteNo?: string };
    linkedSiteId: string;
  } | null>(null);

  // Form State
  const [date, setDate] = useState(today());
  const [validUntil, setValidUntil] = useState('');
  const [calTarget, setCalTarget] = useState<'DATE' | 'VALID_UNTIL' | null>(null);
  const [projectName, setProjectName] = useState('');
  const [clientName, setClientName] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [address, setAddress] = useState('');
  const [workType, setWorkType] = useState<'LABOUR' | 'MATERIAL'>('MATERIAL');
  const [discountType, setDiscountType] = useState<'FIXED' | 'PERCENT'>('FIXED');
  const [discountValue, setDiscountValue] = useState('');
  const [gstPercent, setGstPercent] = useState('');
  const [notes, setNotes] = useState('');
  const [committedItems, setCommittedItems] = useState<QuotationLineItem[]>([]);
  const [draftItem, setDraftItem] = useState<QuotationLineItem>(() => emptyItem(0));
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [isUnitMenuOpen, setIsUnitMenuOpen] = useState(false);
  const [unitMenuRect, setUnitMenuRect] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const unitTriggerRef = useRef<View | null>(null);
  const [actionMenuQuote, setActionMenuQuote] = useState<QuotationRecord | null>(null);
  const [actionMenuRect, setActionMenuRect] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const actionTriggerRefs = useRef<Record<string, View | null>>({});
  const { width: winWidth, height: winHeight } = useWindowDimensions();

  const openActionMenu = (q: QuotationRecord) => {
    const ref = actionTriggerRefs.current[q.id];
    if (ref && typeof (ref as any).measureInWindow === 'function') {
      (ref as any).measureInWindow((x: number, y: number, width: number, height: number) => {
        setActionMenuRect({ x, y, width, height });
        setActionMenuQuote(q);
      });
    } else {
      setActionMenuRect(null);
      setActionMenuQuote(q);
    }
  };

  const openUnitMenu = () => {
    const ref = unitTriggerRef.current;
    if (ref && typeof (ref as any).measureInWindow === 'function') {
      (ref as any).measureInWindow((x: number, y: number, width: number, height: number) => {
        setUnitMenuRect({ x, y, width, height });
        setIsUnitMenuOpen(true);
      });
    } else {
      setUnitMenuRect(null);
      setIsUnitMenuOpen(true);
    }
  };

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const remote = await listQuotations(token);
        if (active && Array.isArray(remote)) {
          // One-time migration of any local quotations if DB has none yet
          if (remote.length === 0) {
            const local = await loadQuotations();
            if (local.length > 0) {
              const migrated: QuotationRecord[] = [];
              for (const item of local) {
                try {
                  const created = await createQuotation(token, {
                    quoteNo: item.quoteNo,
                    date: item.date,
                    projectName: item.projectName,
                    clientName: item.clientName,
                    clientPhone: item.clientPhone || '',
                    address: item.address || '',
                    workType: item.workType || 'MATERIAL',
                    discountType: item.discountType === 'PERCENT' ? 'PERCENT' : 'FIXED',
                    discountValue: item.discountValue || '',
                    gstPercent: item.gstPercent || '',
                    notes: item.notes || '',
                    items: item.items || [],
                    subtotal: Number(item.subtotal || 0),
                    totalAmount: Number(item.totalAmount || 0),
                    status: item.status || 'DRAFT',
                    convertedSiteId: item.convertedSiteId || null,
                  });
                  migrated.push(created);
                } catch { }
              }
              if (active && migrated.length > 0) {
                setQuotations(migrated);
                await persistQuotations([]);
                return;
              }
            }
          }
          setQuotations(remote);
          return;
        }
      } catch { }
      const fallback = await loadQuotations();
      if (active) setQuotations(fallback);
    })();
    return () => {
      active = false;
    };
  }, [token]);

  const resetForm = () => {
    setEditingId(null);
    setDate(today());
    setValidUntil('');
    setProjectName('');
    setClientName('');
    setClientPhone('');
    setAddress('');
    setWorkType('MATERIAL');
    setDiscountType('FIXED');
    setDiscountValue('');
    setGstPercent('');
    setNotes('');
    setCommittedItems([]);
    setDraftItem(emptyItem(0));
    setEditingItemId(null);
  };

  const openNewForm = () => {
    resetForm();
    setMode('FORM');
  };

  const openEditForm = (q: QuotationRecord) => {
    setEditingId(q.id);
    setDate(q.date);
    setValidUntil(q.validUntil || '');
    setProjectName(q.projectName);
    setClientName(q.clientName);
    setClientPhone(q.clientPhone);
    setAddress(q.address);
    setWorkType(q.workType);
    setDiscountType(q.discountType === 'PERCENT' ? 'PERCENT' : 'FIXED');
    setDiscountValue(q.discountValue || '');
    setGstPercent(q.gstPercent);
    setNotes(q.notes);
    setCommittedItems(q.items.length > 0 ? q.items : []);
    setDraftItem(emptyItem(q.items.length));
    setEditingItemId(null);
    setMode('FORM');
  };

  const updateDraftItem = (patch: Partial<QuotationLineItem>) => {
    setDraftItem((prev) => {
      const next = { ...prev, ...patch };
      if (patch.qty !== undefined || patch.rate !== undefined) {
        const q = Number(next.qty || 0);
        const r = Number(next.rate || 0);
        if (q > 0 && r > 0) {
          next.amount = String(Math.round(q * r * 100) / 100);
        }
      }
      return next;
    });
  };

  const handleCommitDraftItem = () => {
    if (!draftItem.description.trim()) {
      showToast('Enter work item description', 'e');
      return;
    }
    const amt = Number(draftItem.amount || 0);
    if (!amt || amt <= 0) {
      showToast('Enter valid amount for item', 'e');
      return;
    }
    const cleanItem: QuotationLineItem = {
      ...draftItem,
      description: draftItem.description.trim(),
      unit: draftItem.unit.trim() || 'Sq Ft',
    };
    if (editingItemId) {
      setCommittedItems((prev) => prev.map((it) => (it.id === editingItemId ? cleanItem : it)));
      setEditingItemId(null);
    } else {
      setCommittedItems((prev) => [...prev, cleanItem]);
    }
    setDraftItem(emptyItem(committedItems.length + 1));
  };

  const handleEditCommittedItem = (item: QuotationLineItem) => {
    setDraftItem({ ...item });
    setEditingItemId(item.id);
  };

  const handleRemoveCommittedItem = (id: string) => {
    setCommittedItems((prev) => prev.filter((it) => it.id !== id));
    if (editingItemId === id) {
      setEditingItemId(null);
      setDraftItem(emptyItem(committedItems.length));
    }
  };

  const draftHasValidItem = Boolean(draftItem.description.trim() && Number(draftItem.amount || 0) > 0);

  const effectiveItems = useMemo(() => {
    if (!draftHasValidItem) return committedItems;
    if (editingItemId) {
      return committedItems.map((it) => (it.id === editingItemId ? draftItem : it));
    }
    return [...committedItems, draftItem];
  }, [committedItems, draftItem, draftHasValidItem, editingItemId]);

  const { subtotal, discountAmt, gstAmt, totalAmount } = useMemo(() => {
    const sub = effectiveItems.reduce((s, it) => s + (Number(it.amount || 0) || 0), 0);
    const rawDisc = Number(discountValue || 0);
    const disc =
      rawDisc > 0
        ? Math.min(
          sub,
          discountType === 'PERCENT'
            ? Math.round(((sub * rawDisc) / 100) * 100) / 100
            : Math.round(rawDisc * 100) / 100
        )
        : 0;
    const taxable = Math.max(0, sub - disc);
    const gstPct = Number(gstPercent || 0);
    const gst = gstPct > 0 ? Math.round(((taxable * gstPct) / 100) * 100) / 100 : 0;
    return { subtotal: sub, discountAmt: disc, gstAmt: gst, totalAmount: taxable + gst };
  }, [effectiveItems, discountType, discountValue, gstPercent]);

  const buildSiteValuesFromQuotation = (q: {
    quoteNo: string;
    date: string;
    projectName: string;
    clientName: string;
    clientPhone: string;
    address: string;
    workType: 'LABOUR' | 'MATERIAL';
    notes: string;
    items: QuotationLineItem[];
    totalAmount: number;
  }): Record<string, string> => {
    const itemsSummary = q.items
      .map((it, i) => `${i + 1}. ${it.description}${it.qty ? ` (${it.qty} ${it.unit})` : ''} - ${formatInr(Number(it.amount || 0))}`)
      .join('\n');
    const combinedNotes = [
      `Converted from ${q.quoteNo} (${q.date})`,
      itemsSummary,
      q.notes ? `Terms: ${q.notes}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    return {
      name: q.projectName,
      owner_name: q.clientName,
      phone: q.clientPhone,
      address: q.address,
      work_type: q.workType,
      pricing: 'FIXED',
      contract_amount: String(Math.round(q.totalAmount * 100) / 100),
      quantity: '0',
      unit: 'job',
      unit_rate: '0',
      remaining_estimate: '0',
      start_date: today(),
      end_date: '',
      status: 'ONGOING',
      notes: combinedNotes,
    };
  };

  const commitSaveQuotation = async (
    existing: QuotationRecord | null,
    payload: Omit<QuotationRecord, 'id' | 'quoteNo' | 'createdAt'> & { quoteNo?: string },
    syncSiteId?: string | null
  ) => {
    if (savingQuote) return;
    setSavingQuote(true);
    try {
      let saved: QuotationRecord;
      if (existing) {
        saved = await updateQuotation(token, existing.id, payload);
        setQuotations((prev) => prev.map((q) => (q.id === existing.id ? saved : q)));
      } else {
        saved = await createQuotation(token, payload);
        setQuotations((prev) => [saved, ...prev]);
      }

      if (syncSiteId && onUpdateLinkedSite) {
        await onUpdateLinkedSite(syncSiteId, buildSiteValuesFromQuotation(saved));
      }

      showToast(existing ? 'Quotation updated' : 'Quotation saved', 's');
      resetForm();
      setMode('LIST');
    } catch (e: any) {
      showToast(e?.message || 'Failed to save quotation', 'e');
    } finally {
      setSavingQuote(false);
    }
  };

  const handleSaveQuotation = async () => {
    if (!projectName.trim()) {
      showToast('Enter project / work name', 'e');
      return;
    }
    if (!clientName.trim()) {
      showToast('Enter client name', 'e');
      return;
    }
    const validItems = effectiveItems
      .filter((it) => it.description.trim() && Number(it.amount || 0) > 0)
      .map((it) => ({
        ...it,
        description: it.description.trim(),
        unit: it.unit.trim() || 'Sq Ft',
      }));
    if (validItems.length === 0) {
      showToast('Add at least 1 work item with amount', 'e');
      return;
    }

    const existing = editingId ? quotations.find((q) => q.id === editingId) || null : null;

    // Compute totals directly from validItems so saved amount is never stale/0
    const finalSubtotal = validItems.reduce((s, it) => s + (Number(it.amount || 0) || 0), 0);
    const rawDisc = Number(discountValue || 0) || 0;
    const finalDisc =
      rawDisc > 0
        ? Math.min(
          finalSubtotal,
          discountType === 'PERCENT'
            ? Math.round(((finalSubtotal * rawDisc) / 100) * 100) / 100
            : Math.round(rawDisc * 100) / 100
        )
        : 0;
    const finalTaxable = Math.max(0, finalSubtotal - finalDisc);
    const finalGstPct = Number(gstPercent || 0) || 0;
    const finalGst = finalGstPct > 0 ? Math.round(((finalTaxable * finalGstPct) / 100) * 100) / 100 : 0;
    const finalTotal = finalTaxable + finalGst;

    const payload = {
      ...(existing ? { quoteNo: existing.quoteNo } : {}),
      date,
      validUntil: validUntil.trim(),
      projectName: projectName.trim(),
      clientName: clientName.trim(),
      clientPhone: clientPhone.trim(),
      address: address.trim(),
      workType,
      discountType,
      discountValue: discountValue.trim(),
      gstPercent: gstPercent.trim(),
      notes: notes.trim(),
      items: validItems,
      subtotal: finalSubtotal,
      totalAmount: finalTotal,
      status: existing ? existing.status : ('DRAFT' as const),
      convertedSiteId: existing?.convertedSiteId || null,
    };

    const linkedSiteId = existing?.convertedSiteId || null;
    const linkedSiteExists = Boolean(
      linkedSiteId && data.sites.some((s) => s.id === linkedSiteId)
    );

    if (existing && existing.status === 'CONVERTED' && linkedSiteExists && onUpdateLinkedSite) {
      setPendingSyncConfirm({ existing, payload, linkedSiteId: linkedSiteId! });
      return;
    }

    await commitSaveQuotation(existing, payload);
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteQuotation(token, id);
      setQuotations((prev) => prev.filter((q) => q.id !== id));
      showToast('Quotation removed', 's');
    } catch (e: any) {
      showToast(e?.message || 'Failed to delete quotation', 'e');
    }
  };

  const handleGeneratePdf = async (q: QuotationRecord) => {
    if (pdfBusyId) return;
    setPdfBusyId(q.id);
    try {
      const pdfSubtotal =
        Number(q.subtotal || 0) > 0
          ? Number(q.subtotal)
          : (q.items || []).reduce((s, it) => s + (Number(it.amount || 0) || 0), 0);
      const pdfRawDisc = Number(q.discountValue || 0);
      const pdfDiscAmt =
        pdfRawDisc > 0
          ? Math.min(
            pdfSubtotal,
            q.discountType === 'PERCENT'
              ? Math.round(((pdfSubtotal * pdfRawDisc) / 100) * 100) / 100
              : Math.round(pdfRawDisc * 100) / 100
          )
          : 0;
      const pdfTaxable = Math.max(0, pdfSubtotal - pdfDiscAmt);
      const pdfGstPct = Number(q.gstPercent || 0);
      const pdfGstAmt =
        pdfGstPct > 0 ? Math.round(((pdfTaxable * pdfGstPct) / 100) * 100) / 100 : 0;
      const profile = await getBusinessProfile();
      let storedLogo: string | null = null;
      try {
        if (Platform.OS === 'web' && typeof localStorage !== 'undefined') {
          storedLogo =
            localStorage.getItem('thekabook_contractor_avatar') ||
            localStorage.getItem('contractor_avatar') ||
            localStorage.getItem('thekabook_user_avatar');
        } else {
          storedLogo =
            (await SecureStore.getItemAsync('thekabook_contractor_avatar')) ||
            (await SecureStore.getItemAsync('contractor_avatar')) ||
            (await SecureStore.getItemAsync('thekabook_user_avatar'));
        }
      } catch { }
      const companyLogo =
        (data.organization as any)?.logo ||
        profile?.logo ||
        data.user?.avatar ||
        storedLogo ||
        '';
      const orgName = profile?.firmName || data.organization?.name || 'ThekaBook Contractor';
      const orgPhone = profile?.phone || (data.organization as any)?.phone || data.user?.phone || '';
      const orgAddress = profile?.address || (data.organization as any)?.address || '';
      const orgGstin = profile?.gstin || (data.organization as any)?.gstin || '';
      const rowsHtml = q.items
        .map(
          (it, idx) => `
          <tr class="${idx % 2 === 1 ? 'alt' : ''}">
            <td style="color:#1e293b;font-weight:700;text-align:center">${idx + 1}</td>
            <td style="font-weight:700;color:#0f172a">${escHtml(it.description)}</td>
            <td style="text-align:right;color:#0f172a;font-weight:600">${it.qty ? escHtml(it.qty) : '—'}</td>
            <td style="text-align:center;color:#0f172a;font-weight:600">${it.qty ? escHtml(it.unit || 'Sq Ft') : '—'}</td>
            <td style="text-align:right;color:#0f172a;font-weight:600">${it.rate ? `<span class="rs">₹</span>${escHtml(it.rate)}` : '—'}</td>
            <td style="text-align:right;font-weight:800;color:#0f172a">${formatPdfInr(Number(it.amount || 0))}</td>
          </tr>`
        )
        .join('');

      const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escHtml(q.quoteNo)} - ${escHtml(q.projectName)}</title>
  <style>
    @page { size: A4 portrait; margin: 10mm; }
    * { box-sizing: border-box; }
    .rs { font-weight: 400; font-family: sans-serif; margin-right: 1px; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
      color: #0f172a;
      margin: 0;
      padding: 16px;
      background: #f1f5f9;
    }
    .sheet {
      width: 100%;
      max-width: 720px;
      margin: 0 auto;
      background: #ffffff;
      border: 1px solid #475569;
      display: flex;
      flex-direction: column;
    }
    .topRow {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 14px 16px;
      border-bottom: 1px solid #475569;
      gap: 16px;
    }
    .brandWrap { display: flex; align-items: center; gap: 12px; }
    .logoBox {
      width: 58px;
      height: 58px;
      border-radius: 8px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      padding: 3px;
      overflow: hidden;
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .logoBox img { width: 100%; height: 100%; object-fit: contain; }
    .brandName { font-size: 17px; font-weight: 800; color: #0f172a; }
    .brandMeta { font-size: 11.5px; color: #1e293b; font-weight: 500; line-height: 1.45; margin-top: 2px; }
    .docTitle { font-size: 24px; font-weight: 800; color: #0f172a; letter-spacing: 0.5px; flex-shrink: 0; }

    .grid2 {
      display: flex;
      border-bottom: 1px solid #475569;
    }
    .gridCol {
      flex: 1;
      padding: 8px 14px;
      font-size: 12px;
      line-height: 1.65;
    }
    .gridCol:first-child { border-right: 1px solid #475569; }
    .kvRow { display: flex; gap: 6px; }
    .kvKey { width: 92px; color: #1e293b; font-weight: 600; flex-shrink: 0; }
    .kvVal { font-weight: 700; color: #0f172a; }

    .subHeadRow {
      display: flex;
      background: #f1f5f9;
      border-bottom: 1px solid #475569;
    }
    .subHeadCell {
      flex: 1;
      padding: 5px 14px;
      font-size: 11.5px;
      font-weight: 800;
      color: #0f172a;
    }
    .subHeadCell:first-child { border-right: 1px solid #475569; }

    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th {
      background: #f1f5f9;
      color: #0f172a;
      text-align: left;
      padding: 7px 10px;
      font-size: 11.5px;
      font-weight: 800;
      border-right: 1px solid #94a3b8;
      border-bottom: 1px solid #475569;
    }
    th:last-child { border-right: none; }
    td {
      padding: 8px 10px;
      border-right: 1px solid #cbd5e1;
      border-bottom: 1px solid #e2e8f0;
      vertical-align: top;
    }
    td:last-child { border-right: none; }
    tbody tr:last-child td { border-bottom: 1px solid #e2e8f0; }
    .tableArea { flex: 1; display: flex; flex-direction: column; }

    .bottomSplit {
      display: flex;
      border-top: 1px solid #475569;
    }
    .bottomLeft {
      flex: 1.15;
      padding: 12px 14px;
      border-right: 1px solid #475569;
      font-size: 11.5px;
      line-height: 1.6;
      color: #0f172a;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 14px;
    }
    .bottomRight {
      flex: 0.85;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    .totBox { padding: 10px 14px; font-size: 12px; }
    .totLine { display: flex; justify-content: space-between; padding: 3px 0; color: #0f172a; font-weight: 600; }
    .totGrand {
      display: flex;
      justify-content: space-between;
      padding-top: 7px;
      margin-top: 5px;
      border-top: 1px solid #64748b;
      font-size: 13.5px;
      font-weight: 800;
      color: #0f172a;
    }
    .signArea {
      border-top: 1px solid #475569;
      padding: 10px 14px 8px;
      text-align: center;
      font-size: 11.5px;
      color: #0f172a;
      font-weight: 600;
    }
    .signSpace { height: 42px; }

    @media print {
      * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      body { background: #ffffff; padding: 1px; }
      .sheet { width: calc(100% - 2px); max-width: 100%; }
    }
    @media (max-width: 560px) {
      body { padding: 8px; }
      .sheet { min-height: auto; }
      .topRow, .grid2, .subHeadRow, .bottomSplit { flex-direction: column; }
      .gridCol:first-child, .subHeadCell:first-child, .bottomLeft { border-right: none; border-bottom: 1px solid #475569; }
      th, td { padding: 6px 5px; font-size: 11px; }
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="topRow">
      <div class="brandWrap">
        ${companyLogo ? `<div class="logoBox"><img src="${companyLogo}" alt="Logo" /></div>` : ''}
        <div>
          <div class="brandName">${escHtml(orgName)}</div>
          <div class="brandMeta">
            ${orgAddress ? `${escHtml(orgAddress)}<br/>` : ''}
            ${orgPhone ? `Ph: ${escHtml(orgPhone)}` : ''}
            ${orgPhone && orgGstin ? ' &bull; ' : ''}
            ${orgGstin ? `GSTIN: ${escHtml(orgGstin)}` : ''}
          </div>
        </div>
      </div>
      <div class="docTitle">QUOTATION</div>
    </div>

    <div class="grid2">
      <div class="gridCol">
        <div class="kvRow"><span class="kvKey">Quote #</span><span class="kvVal">: ${escHtml(q.quoteNo)}</span></div>
        <div class="kvRow"><span class="kvKey">Quote Date</span><span class="kvVal">: ${escHtml(formatPrettyDate(q.date))}</span></div>
        ${q.validUntil ? `<div class="kvRow"><span class="kvKey">Valid Until</span><span class="kvVal">: ${escHtml(formatPrettyDate(q.validUntil))}</span></div>` : ''}
      </div>
      <div class="gridCol">
        <div class="kvRow"><span class="kvKey">Project</span><span class="kvVal">: ${escHtml(q.projectName)}</span></div>
        <div class="kvRow"><span class="kvKey">Work Scope</span><span class="kvVal">: ${q.workType === 'LABOUR' ? 'Labour Only' : 'Labour + Material'}</span></div>
      </div>
    </div>

    <div class="subHeadRow">
      <div class="subHeadCell">Prepared For</div>
      <div class="subHeadCell">Site / Address</div>
    </div>
    <div class="grid2">
      <div class="gridCol">
        <div style="font-weight:800;color:#0f172a;font-size:13px;">${escHtml(q.clientName)}</div>
        ${q.clientPhone ? `<div>Ph: ${escHtml(q.clientPhone)}</div>` : ''}
      </div>
      <div class="gridCol">
        <div style="font-weight:700;color:#0f172a;">${escHtml(q.projectName)}</div>
        ${q.address ? `<div>${escHtml(q.address)}</div>` : '<div style="color:#94a3b8;">—</div>'}
      </div>
    </div>

    <div class="tableArea">
      <table>
        <thead>
          <tr>
            <th style="width:36px;text-align:center">#</th>
            <th>Item &amp; Description</th>
            <th style="text-align:right;width:72px">Qty</th>
            <th style="text-align:center;width:72px">Unit</th>
            <th style="text-align:right;width:85px">Rate</th>
            <th style="text-align:right;width:105px">Amount</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>

    <div class="bottomSplit">
      <div class="bottomLeft">
        <div>
          <div style="font-weight:800;color:#0f172a;margin-bottom:3px;">Terms &amp; Notes:</div>
          <div>${q.notes ? escHtml(q.notes).replace(/\n/g, '<br/>') : 'Quotation subject to site verification and final measurement.'}</div>
        </div>
        <div style="font-style:italic;color:#475569;">Looking forward for your business.</div>
      </div>
      <div class="bottomRight">
        <div class="totBox">
          <div class="totLine"><span>Sub Total</span><strong>${formatPdfInr(pdfSubtotal)}</strong></div>
          ${pdfDiscAmt > 0 ? `<div class="totLine" style="color:#15803d;font-weight:700;"><span>Discount${q.discountType === 'PERCENT' ? ` (${escHtml(q.discountValue || '')}%)` : ''}</span><span>- ${formatPdfInr(pdfDiscAmt)}</span></div>` : ''}
          ${pdfGstAmt > 0 ? `<div class="totLine"><span>GST (${escHtml(q.gstPercent)}%)</span><strong>+ ${formatPdfInr(pdfGstAmt)}</strong></div>` : ''}
          <div class="totGrand"><span>Total</span><span>${formatPdfInr(pdfSubtotal - pdfDiscAmt + pdfGstAmt)}</span></div>
        </div>
        <div class="signArea">
          <div style="font-weight:700;color:#0f172a;">For ${escHtml(orgName)}</div>
          <div class="signSpace"></div>
          <div>Authorized Signature</div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;

      if (Platform.OS === 'web') {
        const win = window.open('', '_blank');
        if (win) {
          win.document.write(html);
          win.document.close();
          win.focus();
          setTimeout(() => win.print(), 250);
        } else {
          showToast('Allow popups to print quotation PDF', 'w');
        }
      } else {
        const { uri } = await Print.printToFileAsync({ html });
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: `${q.quoteNo} Quotation` });
        } else {
          showToast('PDF generated successfully', 's');
        }
      }

      if (q.status === 'DRAFT') {
        try {
          const updated = await updateQuotation(token, q.id, { status: 'SENT' });
          setQuotations((prev) => prev.map((item) => (item.id === q.id ? updated : item)));
        } catch { }
      }
    } catch {
      showToast('Could not generate quotation PDF', 'e');
    } finally {
      setPdfBusyId(null);
    }
  };

  const handleConvert = async (q: QuotationRecord) => {
    if (convertingId || busy) return;
    setConvertingId(q.id);
    try {
      const createdSiteId = await onConvertToSite(buildSiteValuesFromQuotation(q));
      if (!createdSiteId && createdSiteId !== undefined) return;
      const updated = await updateQuotation(token, q.id, {
        status: 'CONVERTED',
        ...(createdSiteId ? { convertedSiteId: createdSiteId } : {}),
      });
      setQuotations((prev) => prev.map((item) => (item.id === q.id ? updated : item)));
    } catch (e: any) {
      showToast(e?.message || 'Failed to update quotation status', 'e');
    } finally {
      setConvertingId(null);
    }
  };

  const handleStatusChange = async (q: QuotationRecord, nextStatus: 'DRAFT' | 'PENDING' | 'CANCELLED') => {
    if (q.status === 'CONVERTED') return;
    try {
      const updated = await updateQuotation(token, q.id, { status: nextStatus });
      setQuotations((prev) => prev.map((item) => (item.id === q.id ? updated : item)));
      showToast(`Marked as ${nextStatus}`, 's');
    } catch (e: any) {
      showToast(e?.message || 'Failed to update status', 'e');
    }
  };

  const filteredQuotations = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = !q
      ? quotations
      : quotations.filter(
        (item) =>
          item.projectName.toLowerCase().includes(q) ||
          item.clientName.toLowerCase().includes(q) ||
          item.quoteNo.toLowerCase().includes(q)
      );
    return [...list].sort((a, b) => {
      const na = parseInt(String(a.quoteNo || '').replace(/\D/g, ''), 10) || 0;
      const nb = parseInt(String(b.quoteNo || '').replace(/\D/g, ''), 10) || 0;
      if (na !== nb) return na - nb;
      return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
    });
  }, [quotations, search]);

  return (
    <View style={styles.pageWrapper}>
      <TopNavBar
        title={mode === 'FORM' ? (editingId ? 'Edit Quotation' : 'New Quotation') : 'Quotations & Estimates'}
        subtitle={mode === 'FORM' ? 'Prepare client estimate & PDF' : 'Create estimates & convert to Work Sites'}
        icon="document-text"
        onBack={() => {
          if (mode === 'FORM') {
            resetForm();
            setMode('LIST');
          } else {
            onBack();
          }
        }}
        onOpenProfile={onOpenProfile}
        actions={
          mode === 'LIST' ? (
            <Pressable
              onPress={openNewForm}
              style={({ pressed }) => [styles.navAddBtn, pressed && { opacity: 0.85 }]}
            >
              <Text style={styles.navAddBtnText}>New Quote</Text>
            </Pressable>
          ) : undefined
        }
      />

      <ScrollView
        style={styles.root}
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.container}>
          {mode === 'FORM' ? (
            <Card style={styles.formCard}>
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>
                  Project / Work Name <Text style={styles.req}>*</Text>
                </Text>
                <View style={styles.inputBox}>
                  <TextInput
                    value={projectName}
                    onChangeText={setProjectName}
                    placeholder="e.g. Sharma Villa Painting"
                    placeholderTextColor="#94A3B8"
                    style={styles.textInput}
                  />
                </View>
              </View>

              <View style={styles.twoColRow}>
                <View style={styles.flexCol}>
                  <Text style={styles.fieldLabel}>
                    Date <Text style={styles.req}>*</Text>
                  </Text>
                  <Pressable onPress={() => setCalTarget('DATE')} style={styles.selectBox}>
                    <AppIcon name="calendar-outline" size={15} color="#2563EB" />
                    <Text style={styles.selectText}>{date}</Text>
                  </Pressable>
                </View>

                <View style={styles.flexCol}>
                  <Text style={styles.fieldLabel}>Valid Until (Optional)</Text>
                  <Pressable onPress={() => setCalTarget('VALID_UNTIL')} style={styles.selectBox}>
                    <AppIcon name="time-outline" size={15} color="#B45309" />
                    <Text style={[styles.selectText, !validUntil && { color: '#94A3B8', fontWeight: '500' }]}>
                      {validUntil || 'Select expiry'}
                    </Text>
                  </Pressable>
                </View>
              </View>

              <View style={styles.twoColRow}>
                <View style={styles.flexCol}>
                  <Text style={styles.fieldLabel}>
                    Client Name <Text style={styles.req}>*</Text>
                  </Text>
                  <View style={styles.inputBox}>
                    <TextInput
                      value={clientName}
                      onChangeText={setClientName}
                      placeholder="e.g. Rajesh Sharma"
                      placeholderTextColor="#94A3B8"
                      style={styles.textInput}
                    />
                  </View>
                </View>

                <View style={styles.flexCol}>
                  <Text style={styles.fieldLabel}>Client Phone</Text>
                  <View style={styles.inputBox}>
                    <TextInput
                      value={clientPhone}
                      onChangeText={(v) => setClientPhone(v.replace(/[^\d+]/g, '').slice(0, 13))}
                      placeholder="10-digit mobile"
                      placeholderTextColor="#94A3B8"
                      keyboardType="phone-pad"
                      style={styles.textInput}
                    />
                  </View>
                </View>
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Site Address (Optional)</Text>
                <View style={styles.inputBox}>
                  <TextInput
                    value={address}
                    onChangeText={setAddress}
                    placeholder="e.g. Sector 14, Jaipur"
                    placeholderTextColor="#94A3B8"
                    style={styles.textInput}
                  />
                </View>
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Work Scope</Text>
                <View style={styles.twoColRow}>
                  {([
                    { key: 'MATERIAL', label: 'Labour + Material' },
                    { key: 'LABOUR', label: 'Labour Only' },
                  ] as const).map((opt) => {
                    const active = workType === opt.key;
                    return (
                      <Pressable
                        key={opt.key}
                        onPress={() => setWorkType(opt.key)}
                        style={[styles.scopeBtn, active && styles.scopeBtnActive]}
                      >
                        <Text style={[styles.scopeBtnText, active && styles.scopeBtnTextActive]}>
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Work Items (exact Material Bill UI & colors) */}
              <View style={styles.itemsHeader}>
                <Text style={styles.fieldLabel}>
                  Work Items <Text style={styles.req}>*</Text>
                </Text>
                <View style={styles.itemsHeaderActions}>
                  {editingItemId ? (
                    <Pressable
                      onPress={() => {
                        setEditingItemId(null);
                        setDraftItem(emptyItem(committedItems.length));
                      }}
                      style={styles.cancelEditPill}
                    >
                      <Text style={styles.cancelEditPillText}>Cancel</Text>
                    </Pressable>
                  ) : null}
                  <Pressable
                    onPress={handleCommitDraftItem}
                    style={({ pressed }) => [
                      styles.addItemBtn,
                      pressed && { opacity: 0.78 },
                    ]}
                  >
                    <Text style={styles.addItemBtnText}>
                      {editingItemId ? 'Update Item' : 'Add Item'}
                    </Text>
                  </Pressable>
                </View>
              </View>

              <View style={styles.itemBox}>
                {/* Row 1: Full-width Item Description */}
                <View style={{ gap: 2 }}>
                  <Text style={styles.invoiceTableHeadText}>
                    Item Description <Text style={styles.req}>*</Text>
                  </Text>
                  <View style={[styles.invoiceMetricBox, { height: 32, paddingHorizontal: 8 }]}>
                    <TextInput
                      value={draftItem.description}
                      onChangeText={(v) => updateDraftItem({ description: v })}
                      placeholder="e.g. Wall Plaster, Exterior Paint"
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
                    <Text style={[styles.invoiceTableHeadText, { flex: 0.95 }]}>Unit</Text>
                    <Text style={[styles.invoiceTableHeadText, { flex: 1.25 }]}>
                      Amount (₹) <Text style={styles.req}>*</Text>
                    </Text>
                  </View>

                  <View style={styles.invoiceSingleRow}>
                    <View style={[styles.invoiceMetricBox, { flex: 0.95, height: 32 }]}>
                      <TextInput
                        value={draftItem.rate}
                        onChangeText={(v) => updateDraftItem({ rate: sanitizeAmountInput(v) })}
                        placeholder="45"
                        keyboardType="decimal-pad"
                        placeholderTextColor="#94A3B8"
                        style={[styles.invoiceRowInput, { fontSize: 12 }]}
                      />
                    </View>

                    <View style={[styles.invoiceMetricBox, { flex: 0.75, height: 32 }]}>
                      <TextInput
                        value={draftItem.qty}
                        onChangeText={(v) => updateDraftItem({ qty: sanitizeAmountInput(v) })}
                        placeholder="100"
                        keyboardType="decimal-pad"
                        placeholderTextColor="#94A3B8"
                        style={[styles.invoiceRowInput, { fontSize: 12 }]}
                      />
                    </View>

                    <View
                      ref={unitTriggerRef}
                      collapsable={false}
                      style={{ flex: 0.95, minWidth: 0 }}
                    >
                      <Pressable
                        onPress={openUnitMenu}
                        style={[styles.invoiceUnitBtn, { height: 32 }]}
                      >
                        <Text style={[styles.invoiceUnitText, { fontSize: 11.5 }]} numberOfLines={1}>
                          {draftItem.unit || 'Sq Ft'}
                        </Text>
                        <AppIcon name="chevron-down" size={9} color="#64748B" />
                      </Pressable>
                    </View>

                    <View style={[styles.invoiceMetricBox, styles.invoiceAmountBox, { flex: 1.25, height: 32 }]}>
                      <TextInput
                        value={draftItem.amount}
                        onChangeText={(v) => updateDraftItem({ amount: sanitizeAmountInput(v) })}
                        placeholder="4500"
                        keyboardType="decimal-pad"
                        placeholderTextColor="#94A3B8"
                        style={[styles.invoiceRowInput, styles.invoiceAmountInput, { fontSize: 12.5 }]}
                      />
                    </View>
                  </View>
                </View>
              </View>

              {committedItems.length > 0 ? (
                <View style={styles.committedListCard}>
                  <View style={styles.committedHeadRow}>
                    <Text style={[styles.committedHeadText, { flex: 1.45 }]}>Item</Text>
                    <Text style={[styles.committedHeadText, { flex: 0.72 }]}>Rate</Text>
                    <Text style={[styles.committedHeadText, { flex: 0.58 }]}>Qty</Text>
                    <Text style={[styles.committedHeadText, { flex: 0.85 }]}>Unit</Text>
                    <Text style={[styles.committedHeadText, { flex: 1.25, textAlign: 'right' }]}>Amt</Text>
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
                        <Text style={[styles.committedCellName, { flex: 1.45 }]} numberOfLines={1}>
                          {idx + 1}. {it.description}
                        </Text>
                        <Text style={[styles.committedCellMuted, { flex: 0.72 }]} numberOfLines={1}>
                          {it.rate ? `₹${it.rate}` : '—'}
                        </Text>
                        <Text style={[styles.committedCellMuted, { flex: 0.58 }]} numberOfLines={1}>
                          {it.qty || '—'}
                        </Text>
                        <Text style={[styles.committedCellMuted, { flex: 0.85 }]} numberOfLines={1}>
                          {it.qty ? (it.unit || 'Sq Ft') : '—'}
                        </Text>
                        <Text style={[styles.committedItemAmt, { flex: 1.25, textAlign: 'right' }]} numberOfLines={1}>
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
                            style={styles.committedDeleteBtn}
                          >
                            <AppIcon name="close" size={10} color="#DC2626" />
                          </Pressable>
                        </View>
                      </View>
                    );
                  })}
                </View>
              ) : null}

              <View style={styles.twoColRow}>
                <View style={styles.flexCol}>
                  <Text style={styles.fieldLabel}>Discount (Optional)</Text>
                  <View style={styles.discountBox}>
                    <TextInput
                      value={discountValue}
                      onChangeText={(v) => setDiscountValue(sanitizeAmountInput(v))}
                      placeholder={discountType === 'PERCENT' ? 'e.g. 5' : 'e.g. 5000'}
                      keyboardType="decimal-pad"
                      placeholderTextColor="#94A3B8"
                      style={[styles.textInput, { flex: 1, minWidth: 0 }]}
                    />
                    <View style={styles.discToggleWrap}>
                      {(['FIXED', 'PERCENT'] as const).map((t) => {
                        const active = discountType === t;
                        return (
                          <Pressable
                            key={t}
                            onPress={() => setDiscountType(t)}
                            style={[styles.discToggleBtn, active && styles.discToggleBtnActive]}
                          >
                            <Text style={[styles.discToggleText, active && styles.discToggleTextActive]}>
                              {t === 'FIXED' ? '₹' : '%'}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                </View>

                <View style={styles.flexCol}>
                  <Text style={styles.fieldLabel}>GST % (Optional)</Text>
                  <View style={styles.inputBox}>
                    <TextInput
                      value={gstPercent}
                      onChangeText={(v) => setGstPercent(sanitizeAmountInput(v))}
                      placeholder="0"
                      keyboardType="decimal-pad"
                      placeholderTextColor="#94A3B8"
                      style={styles.textInput}
                    />
                  </View>
                </View>
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Terms & Notes (Optional)</Text>
                <View style={styles.notesInputBox}>
                  <TextInput
                    value={notes}
                    onChangeText={setNotes}
                    placeholder={'e.g.\n1. 50% advance before work starts\n2. Quotation valid for 15 days'}
                    placeholderTextColor="#94A3B8"
                    multiline
                    numberOfLines={3}
                    textAlignVertical="top"
                    style={[styles.textInput, styles.notesTextInput]}
                  />
                </View>
              </View>

              <View style={styles.totalBar}>
                {(discountAmt > 0 || gstAmt > 0) ? (
                  <>
                    <View style={styles.totalRowLine}>
                      <Text style={styles.totalSubLabel}>Subtotal</Text>
                      <Text style={styles.totalSubVal}>{formatInr(subtotal)}</Text>
                    </View>
                    {discountAmt > 0 ? (
                      <View style={styles.totalRowLine}>
                        <Text style={styles.totalDiscLabel}>
                          Discount{discountType === 'PERCENT' && discountValue ? ` (${discountValue}%)` : ''}
                        </Text>
                        <Text style={styles.totalDiscVal}>- {formatInr(discountAmt)}</Text>
                      </View>
                    ) : null}
                    {gstAmt > 0 ? (
                      <View style={styles.totalRowLine}>
                        <Text style={styles.totalSubLabel}>
                          GST{gstPercent ? ` (${gstPercent}%)` : ''}
                        </Text>
                        <Text style={styles.totalSubVal}>+ {formatInr(gstAmt)}</Text>
                      </View>
                    ) : null}
                    <View style={styles.totalDivider} />
                  </>
                ) : null}
                <View style={styles.totalGrandRow}>
                  <Text style={styles.totalLabel}>Total Estimate</Text>
                  <Text style={styles.totalVal}>{formatInr(totalAmount)}</Text>
                </View>
              </View>

              <Pressable
                onPress={handleSaveQuotation}
                style={({ pressed }) => [styles.saveBtn, pressed && { opacity: 0.88 }]}
              >
                <AppIcon name="checkmark-circle" size={18} color="#FFFFFF" />
                <Text style={styles.saveBtnText}>
                  {editingId ? 'Update Quotation' : 'Save Quotation'}
                </Text>
              </Pressable>
            </Card>
          ) : (
            <>
              <SearchBar
                value={search}
                onChangeText={setSearch}
                placeholder="Search by quote #, project or client..."
              />

              {filteredQuotations.length === 0 ? (
                <Card style={styles.emptyCard}>
                  <AppIcon name="document-text-outline" size={34} color="#CBD5E1" />
                  <Text style={styles.emptyTitle}>No quotations yet</Text>
                  <Text style={styles.emptySub}>
                    Tap "+ New Quote" to prepare a client estimate PDF and convert approved quotes into active Work Sites.
                  </Text>
                </Card>
              ) : (
                filteredQuotations.map((q) => {
                  const isConverted = q.status === 'CONVERTED';
                  const isCancelled = q.status === 'CANCELLED';
                  const isPending = q.status === 'PENDING';
                  const statusBg = isConverted
                    ? '#DCFCE7'
                    : isCancelled
                      ? '#FEE2E2'
                      : isPending
                        ? '#FEF3C7'
                        : q.status === 'SENT'
                          ? '#EFF6FF'
                          : '#F1F5F9';
                  const statusColor = isConverted
                    ? '#15803D'
                    : isCancelled
                      ? '#DC2626'
                      : isPending
                        ? '#B45309'
                        : q.status === 'SENT'
                          ? '#1D4ED8'
                          : '#475569';

                  const displayTotal = computeQuotationTotalFallback(q);

                  return (
                    <Card key={q.id} style={styles.quoteCard}>
                      {/* Top Block: Left (Date + QT-No, Project, Client • Items) | Right (Amount + Status pill) */}
                      <View style={styles.quoteCardHead}>
                        <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                          <View style={styles.quoteTopMetaLeft}>
                            <Text style={styles.quoteDate}>{formatPrettyDate(q.date)}</Text>
                            <View style={styles.quoteNoPill}>
                              <Text style={styles.quoteNoPillText}>{q.quoteNo}</Text>
                            </View>
                          </View>
                          <Text style={styles.quoteTitle} numberOfLines={1}>
                            {q.projectName}
                          </Text>
                        </View>

                        <View style={styles.quoteRightCol}>
                          <Text style={styles.quoteAmt}>{formatInr(displayTotal)}</Text>
                          <View style={[styles.statusPill, { backgroundColor: statusBg }]}>
                            <Text style={[styles.statusText, { color: statusColor }]}>
                              {q.status.charAt(0) + q.status.slice(1).toLowerCase()}
                            </Text>
                          </View>
                        </View>
                      </View>

                      <View style={styles.quoteDivider} />

                      {/* Row 4: Convert/Status scroller on left + Share, Edit, Delete icons on right */}
                      <View style={styles.quoteActionsRow}>
                        <View style={styles.quoteActionsLeft}>
                          {!isConverted ? (
                            <View
                              ref={(el) => {
                                actionTriggerRefs.current[q.id] = el;
                              }}
                              collapsable={false}
                              style={{ minWidth: 145, maxWidth: 175 }}
                            >
                              <Pressable
                                onPress={() => openActionMenu(q)}
                                disabled={convertingId === q.id || busy}
                                style={[
                                  styles.convertBtn,
                                  isPending && { backgroundColor: '#FFFBEB', borderColor: '#FDE68A' },
                                  isCancelled && { backgroundColor: '#FEF2F2', borderColor: '#FECACA' },
                                ]}
                              >
                                {convertingId === q.id ? (
                                  <ActivityIndicator
                                    size="small"
                                    color={isCancelled ? '#B91C1C' : isPending ? '#B45309' : '#047857'}
                                  />
                                ) : (
                                  <>
                                    <AppIcon
                                      name={
                                        isCancelled
                                          ? 'close-circle-outline'
                                          : isPending
                                            ? 'time-outline'
                                            : 'business-outline'
                                      }
                                      size={14}
                                      color={isCancelled ? '#B91C1C' : isPending ? '#B45309' : '#047857'}
                                    />
                                    <Text
                                      style={[
                                        styles.convertBtnText,
                                        isPending && { color: '#B45309' },
                                        isCancelled && { color: '#B91C1C' },
                                      ]}
                                      numberOfLines={1}
                                    >
                                      {isCancelled
                                        ? 'Cancelled'
                                        : isPending
                                          ? 'Pending'
                                          : 'Convert to Site'}
                                    </Text>
                                    <AppIcon
                                      name="chevron-down"
                                      size={12}
                                      color={isCancelled ? '#B91C1C' : isPending ? '#B45309' : '#047857'}
                                    />
                                  </>
                                )}
                              </Pressable>
                            </View>
                          ) : (
                            <View style={styles.convertedBadge}>
                              <AppIcon name="checkmark-circle" size={14} color="#047857" />
                              <Text style={styles.convertedBadgeText} numberOfLines={1}>
                                Site Linked
                              </Text>
                            </View>
                          )}
                        </View>

                        <View style={styles.quoteActionsRight}>
                          <Pressable
                            onPress={() => handleGeneratePdf(q)}
                            disabled={pdfBusyId === q.id}
                            style={styles.pdfBtn}
                            hitSlop={6}
                          >
                            {pdfBusyId === q.id ? (
                              <ActivityIndicator size="small" color="#1E3A8A" />
                            ) : (
                              <AppIcon name="share-social-outline" size={16} color="#1E3A8A" />
                            )}
                          </Pressable>

                          <Pressable onPress={() => openEditForm(q)} style={styles.iconActionBtn} hitSlop={6}>
                            <AppIcon name="create-outline" size={16} color="#475569" />
                          </Pressable>

                          {!isConverted ? (
                            <Pressable onPress={() => setPendingDeleteQuote(q)} style={styles.iconActionBtn} hitSlop={6}>
                              <AppIcon name="trash-outline" size={16} color="#DC2626" />
                            </Pressable>
                          ) : null}
                        </View>
                      </View>
                    </Card>
                  );
                })
              )}
            </>
          )}
        </View>
      </ScrollView>

      <Modal
        visible={isUnitMenuOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsUnitMenuOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setIsUnitMenuOpen(false)}
          />
          <View
            style={[
              styles.floatingDropdownCard,
              unitMenuRect
                ? {
                  position: 'absolute',
                  top: Math.min(unitMenuRect.y + unitMenuRect.height + 4, Math.max(20, winHeight - 240)),
                  left: Math.min(Math.max(12, unitMenuRect.x - 20), Math.max(12, winWidth - 152)),
                  width: Math.max(130, unitMenuRect.width + 20),
                }
                : {
                  marginTop: 140,
                  marginHorizontal: 20,
                  width: 160,
                  alignSelf: 'center',
                },
            ]}
          >
            <ScrollView
              style={styles.dropdownScroll}
              nestedScrollEnabled
              keyboardShouldPersistTaps="handled"
            >
              {QUOTATION_UNITS.map((u) => {
                const selected = u === (draftItem.unit || 'Sq Ft');
                return (
                  <Pressable
                    key={u}
                    onPress={() => {
                      updateDraftItem({ unit: u });
                      setIsUnitMenuOpen(false);
                    }}
                    style={[styles.dropdownItem, selected && styles.dropdownItemSelected]}
                  >
                    <Text
                      style={[
                        styles.dropdownItemText,
                        selected && styles.dropdownItemTextSelected,
                      ]}
                    >
                      {u}
                    </Text>
                    {selected ? <AppIcon name="checkmark" size={14} color="#1D4ED8" /> : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal
        visible={Boolean(actionMenuQuote)}
        transparent
        animationType="fade"
        onRequestClose={() => setActionMenuQuote(null)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setActionMenuQuote(null)}
          />
          <View
            style={[
              styles.floatingDropdownCard,
              actionMenuRect
                ? {
                  position: 'absolute',
                  top: Math.min(actionMenuRect.y + actionMenuRect.height + 4, Math.max(20, winHeight - 200)),
                  left: Math.min(Math.max(12, actionMenuRect.x), Math.max(12, winWidth - 202)),
                  width: Math.max(180, actionMenuRect.width),
                }
                : {
                  marginTop: 180,
                  marginHorizontal: 20,
                  width: 210,
                  alignSelf: 'center',
                },
            ]}
          >
            <ScrollView style={styles.dropdownScroll} nestedScrollEnabled>
              <Pressable
                onPress={() => {
                  const target = actionMenuQuote;
                  setActionMenuQuote(null);
                  if (target) handleConvert(target);
                }}
                style={styles.dropdownItem}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <AppIcon name="business-outline" size={15} color="#15803D" />
                  <Text style={[styles.dropdownItemText, { color: '#15803D', fontWeight: '700' }]}>
                    Convert to Site
                  </Text>
                </View>
              </Pressable>

              <Pressable
                onPress={() => {
                  const target = actionMenuQuote;
                  setActionMenuQuote(null);
                  if (target) handleStatusChange(target, 'PENDING');
                }}
                style={[
                  styles.dropdownItem,
                  actionMenuQuote?.status === 'PENDING' && styles.dropdownItemSelected,
                ]}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <AppIcon name="time-outline" size={15} color="#B45309" />
                  <Text style={[styles.dropdownItemText, { color: '#B45309', fontWeight: '700' }]}>
                    Pending
                  </Text>
                </View>
                {actionMenuQuote?.status === 'PENDING' ? (
                  <AppIcon name="checkmark" size={14} color="#B45309" />
                ) : null}
              </Pressable>

              <Pressable
                onPress={() => {
                  const target = actionMenuQuote;
                  setActionMenuQuote(null);
                  if (target) handleStatusChange(target, 'CANCELLED');
                }}
                style={[
                  styles.dropdownItem,
                  actionMenuQuote?.status === 'CANCELLED' && styles.dropdownItemSelected,
                ]}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <AppIcon name="close-circle-outline" size={15} color="#DC2626" />
                  <Text style={[styles.dropdownItemText, { color: '#DC2626', fontWeight: '700' }]}>
                    Cancelled
                  </Text>
                </View>
                {actionMenuQuote?.status === 'CANCELLED' ? (
                  <AppIcon name="checkmark" size={14} color="#DC2626" />
                ) : null}
              </Pressable>

              {(actionMenuQuote?.status === 'PENDING' || actionMenuQuote?.status === 'CANCELLED') ? (
                <Pressable
                  onPress={() => {
                    const target = actionMenuQuote;
                    setActionMenuQuote(null);
                    if (target) handleStatusChange(target, 'DRAFT');
                  }}
                  style={styles.dropdownItem}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <AppIcon name="refresh-outline" size={15} color="#475569" />
                    <Text style={styles.dropdownItemText}>Draft</Text>
                  </View>
                </Pressable>
              ) : null}
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal
        visible={Boolean(pendingDeleteQuote)}
        transparent
        animationType="fade"
        onRequestClose={() => setPendingDeleteQuote(null)}
      >
        <View style={styles.confirmBackdrop}>
          <View style={styles.confirmCard}>
            <Text style={styles.confirmTitle}>Remove Quotation</Text>
            <Text style={styles.confirmSub}>
              {pendingDeleteQuote
                ? `Quotation ${pendingDeleteQuote.quoteNo} for "${pendingDeleteQuote.projectName}" will be permanently removed from your records.`
                : ''}
            </Text>
            <View style={styles.confirmActions}>
              <Pressable
                onPress={async () => {
                  const target = pendingDeleteQuote;
                  setPendingDeleteQuote(null);
                  if (target) await handleDelete(target.id);
                }}
                style={[styles.confirmPrimaryBtn, { backgroundColor: '#DC2626' }]}
              >
                <Text style={styles.confirmPrimaryText}>Delete Quotation</Text>
              </Pressable>
              <Pressable
                onPress={() => setPendingDeleteQuote(null)}
                style={styles.confirmCancelBtn}
              >
                <Text style={styles.confirmCancelText}>Cancel</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        visible={Boolean(pendingSyncConfirm)}
        transparent
        animationType="fade"
        onRequestClose={() => setPendingSyncConfirm(null)}
      >
        <View style={styles.confirmBackdrop}>
          <View style={styles.confirmCard}>
            <Text style={styles.confirmTitle}>Update Linked Site?</Text>
            <Text style={styles.confirmSub}>
              This quotation is already converted to a Work Site. Do you also want to update the linked Site details (name, client, contract amount, items)?
            </Text>
            <View style={styles.confirmActions}>
              <Pressable
                onPress={async () => {
                  if (!pendingSyncConfirm) return;
                  const { existing, payload, linkedSiteId } = pendingSyncConfirm;
                  setPendingSyncConfirm(null);
                  await commitSaveQuotation(existing, payload, linkedSiteId);
                }}
                style={styles.confirmPrimaryBtn}
              >
                <Text style={styles.confirmPrimaryText}>Update Both (Quotation + Site)</Text>
              </Pressable>
              <Pressable
                onPress={async () => {
                  if (!pendingSyncConfirm) return;
                  const { existing, payload } = pendingSyncConfirm;
                  setPendingSyncConfirm(null);
                  await commitSaveQuotation(existing, payload, null);
                }}
                style={styles.confirmSecondaryBtn}
              >
                <Text style={styles.confirmSecondaryText}>Update Quotation Only</Text>
              </Pressable>
              <Pressable
                onPress={() => setPendingSyncConfirm(null)}
                style={styles.confirmCancelBtn}
              >
                <Text style={styles.confirmCancelText}>Cancel</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {calTarget ? (
        <CalendarPickerModal
          visible={Boolean(calTarget)}
          title={calTarget === 'VALID_UNTIL' ? 'Valid Until Date' : 'Select Quotation Date'}
          selectedDate={calTarget === 'VALID_UNTIL' ? (validUntil || date) : date}
          allowClear={calTarget === 'VALID_UNTIL'}
          onSelect={(d) => {
            if (calTarget === 'VALID_UNTIL') {
              setValidUntil(d);
            } else {
              setDate(d);
            }
            setCalTarget(null);
          }}
          onClose={() => setCalTarget(null)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  pageWrapper: { flex: 1, backgroundColor: '#F8FAFC' },
  root: { flex: 1 },
  scroll: { padding: 14, paddingBottom: 36 },
  container: { maxWidth: 720, width: '100%', alignSelf: 'center', gap: 12 },

  navAddBtn: {
    backgroundColor: '#1E3A8A',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 9,
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : {}),
  },
  navAddBtnText: { fontSize: 12, fontWeight: '700', color: '#FFFFFF' },

  formCard: { padding: 14, gap: 12, borderRadius: 16, borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: '#FFFFFF' },
  twoColRow: { flexDirection: 'row', gap: 10 },
  flexCol: { flex: 1, minWidth: 0, gap: 5 },
  fieldGroup: { gap: 5 },
  fieldLabel: { fontSize: 12, fontWeight: '700', color: '#334155' },
  req: { color: '#DC2626', fontWeight: '800' },
  inputBox: {
    height: 40,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 10,
    justifyContent: 'center',
  },
  notesInputBox: {
    minHeight: 78,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  notesTextInput: {
    minHeight: 60,
    lineHeight: 19,
  },
  discountBox: {
    height: 40,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
    paddingLeft: 10,
    paddingRight: 5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  discToggleWrap: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: 7,
    padding: 2,
    gap: 2,
  },
  discToggleBtn: {
    width: 26,
    height: 26,
    borderRadius: 5,
    alignItems: 'center',
    justifyContent: 'center',
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : {}),
  },
  discToggleBtnActive: {
    backgroundColor: '#1E3A8A',
  },
  discToggleText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
  },
  discToggleTextActive: {
    color: '#FFFFFF',
  },
  selectBox: {
    height: 40,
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
  selectText: { fontSize: 13.5, fontWeight: '600', color: '#0F172A' },
  textInput: {
    fontSize: 13,
    fontWeight: '600',
    color: '#0F172A',
    padding: 0,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },

  scopeBtn: {
    flex: 1,
    height: 36,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : {}),
  },
  scopeBtnActive: { backgroundColor: '#1E3A8A', borderColor: '#1E3A8A' },
  scopeBtnText: { fontSize: 12.5, fontWeight: '600', color: '#475569' },
  scopeBtnTextActive: { color: '#FFFFFF', fontWeight: '700' },

  itemsHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 2 },
  itemsHeaderActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  cancelEditPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 99,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : {}),
  },
  cancelEditPillText: { fontSize: 11.5, fontWeight: '700', color: '#475569' },
  addItemBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 99,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : {}),
  },
  addItemBtnText: { fontSize: 11.5, fontWeight: '700', color: '#1D4ED8' },
  itemBox: {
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
  invoiceRowInput: {
    width: '100%',
    minWidth: 0,
    fontSize: 11,
    fontWeight: '600',
    color: '#0F172A',
    padding: 0,
    margin: 0,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
  invoiceAmountInput: {
    fontWeight: '800',
    color: '#1D4ED8',
  },
  itemDiscRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingTop: 2,
  },
  itemDiscToggleWrap: {
    flexDirection: 'row',
    backgroundColor: '#E2E8F0',
    borderRadius: 6,
    padding: 2,
    gap: 2,
  },
  itemDiscToggleBtn: {
    width: 22,
    height: 22,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : {}),
  },
  itemDiscToggleBtnActive: { backgroundColor: '#1E3A8A' },
  itemDiscToggleText: { fontSize: 10.5, fontWeight: '700', color: '#475569' },
  itemDiscToggleTextActive: { color: '#FFFFFF' },
  itemNetPreview: { fontSize: 11, fontWeight: '800', color: '#15803D' },
  invoiceUnitBtn: {
    height: 33,
    width: '100%',
    minWidth: 0,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 7,
    paddingHorizontal: 5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 2,
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer', boxSizing: 'border-box' } as any) : {}),
  },
  invoiceUnitText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#0F172A',
    flex: 1,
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
  dropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    gap: 8,
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : {}),
  },
  dropdownItemSelected: { backgroundColor: '#EFF6FF' },
  dropdownItemText: { fontSize: 12.5, fontWeight: '600', color: '#0F172A' },
  dropdownItemTextSelected: { color: '#1D4ED8', fontWeight: '700' },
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
  committedHeadText: { fontSize: 10, fontWeight: '700', color: '#64748B', minWidth: 0 },
  committedItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 7,
  },
  committedItemRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  committedCellName: { minWidth: 0, fontSize: 11.5, fontWeight: '700', color: '#0F172A' },
  committedCellMuted: { minWidth: 0, fontSize: 11, fontWeight: '600', color: '#475569' },
  committedItemAmt: { minWidth: 0, fontSize: 11.5, fontWeight: '800', color: '#1D4ED8' },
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
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : {}),
  },
  committedDeleteBtn: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#FEE2E2',
    borderWidth: 1,
    borderColor: '#FECACA',
    alignItems: 'center',
    justifyContent: 'center',
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : {}),
  },

  totalBar: {
    backgroundColor: '#EFF6FF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingHorizontal: 13,
    paddingVertical: 10,
    gap: 5,
  },
  totalRowLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  totalSubLabel: { fontSize: 12, fontWeight: '600', color: '#475569' },
  totalSubVal: { fontSize: 12.5, fontWeight: '700', color: '#334155' },
  totalDiscLabel: { fontSize: 12, fontWeight: '700', color: '#15803D' },
  totalDiscVal: { fontSize: 12.5, fontWeight: '800', color: '#15803D' },
  totalDivider: {
    height: 1,
    backgroundColor: '#BFDBFE',
    marginVertical: 2,
  },
  totalGrandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  totalLabel: { fontSize: 13.5, fontWeight: '800', color: '#1E3A8A' },
  totalVal: { fontSize: 18, fontWeight: '900', color: '#1E3A8A' },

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

  emptyCard: { padding: 30, alignItems: 'center', gap: 8, borderRadius: 16, borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: '#FFFFFF' },
  emptyTitle: { fontSize: 15, fontWeight: '800', color: '#334155' },
  emptySub: { fontSize: 12.5, color: '#64748B', textAlign: 'center' },

  quoteCard: { padding: 13, gap: 8, borderRadius: 14, borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: '#FFFFFF' },
  quoteCardHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 },
  quoteTopMetaLeft: { flexDirection: 'row', alignItems: 'center', gap: 7, flexWrap: 'wrap' },
  quoteRightCol: { alignItems: 'flex-end', gap: 5, flexShrink: 0 },
  quoteNoPill: {
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 1.5,
  },
  quoteNoPillText: { fontSize: 11, fontWeight: '700', color: '#334155' },
  quoteDate: { fontSize: 11.5, fontWeight: '600', color: '#64748B', flexShrink: 0 },
  statusPill: { borderRadius: 99, paddingHorizontal: 9, paddingVertical: 2.5, flexShrink: 0 },
  statusText: { fontSize: 11, fontWeight: '700' },
  quoteTitle: { fontSize: 15.5, fontWeight: '800', color: '#0F172A' },
  quoteClient: { fontSize: 12.5, color: '#64748B' },
  quoteDivider: { height: 1, backgroundColor: '#F1F5F9', marginVertical: 1 },
  quoteAmt: { fontSize: 16.5, fontWeight: '900', color: '#1E3A8A', flexShrink: 0 },

  quoteActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    flexWrap: 'wrap',
  },
  quoteActionsLeft: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8 },
  quoteActionsRight: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 },
  pdfBtn: {
    width: 32,
    height: 32,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : {}),
  },
  convertBtn: {
    width: '100%',
    height: 32,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 11,
    borderRadius: 8,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : {}),
  },
  convertBtnText: { fontSize: 11.5, fontWeight: '700', color: '#047857' },
  convertedBadge: {
    minWidth: 145,
    height: 32,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  convertedBadgeText: { fontSize: 11.5, fontWeight: '700', color: '#047857' },
  cancelledBadge: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  cancelledBadgeText: { fontSize: 12, fontWeight: '700', color: '#DC2626' },
  pendingMiniBtn: {
    paddingHorizontal: 8,
    height: 32,
    borderRadius: 8,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    alignItems: 'center',
    justifyContent: 'center',
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : {}),
  },
  pendingMiniText: { fontSize: 11, fontWeight: '700', color: '#B45309' },
  cancelMiniBtn: {
    paddingHorizontal: 8,
    height: 32,
    borderRadius: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    alignItems: 'center',
    justifyContent: 'center',
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : {}),
  },
  cancelMiniText: { fontSize: 11, fontWeight: '700', color: '#DC2626' },
  iconActionBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : {}),
  },
  confirmBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  confirmCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 18,
    gap: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  confirmTitle: { fontSize: 16, fontWeight: '800', color: '#0F172A' },
  confirmSub: { fontSize: 13, color: '#475569', lineHeight: 19 },
  confirmActions: { gap: 8, marginTop: 4 },
  confirmPrimaryBtn: {
    height: 42,
    borderRadius: 10,
    backgroundColor: '#1E3A8A',
    alignItems: 'center',
    justifyContent: 'center',
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : {}),
  },
  confirmPrimaryText: { fontSize: 13, fontWeight: '800', color: '#FFFFFF' },
  confirmSecondaryBtn: {
    height: 40,
    borderRadius: 10,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    alignItems: 'center',
    justifyContent: 'center',
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : {}),
  },
  confirmSecondaryText: { fontSize: 13, fontWeight: '700', color: '#1D4ED8' },
  confirmCancelBtn: {
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : {}),
  },
  confirmCancelText: { fontSize: 13, fontWeight: '600', color: '#64748B' },
});
