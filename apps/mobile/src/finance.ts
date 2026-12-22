// @ts-ignore
import * as Finance from '../../../shared/finance.js';

export const money: (amount: number | bigint) => string = Finance.money;
export const paise: (text: string) => number = Finance.paise;
export const wages: (units: number, overtimeMinutes: number, dailyRate: number, overtimeRate: number) => number = Finance.wages;
export const reportText: (data: any, siteId?: string) => string = Finance.reportText;

export function siteSummary(site: any, attendance: any[] = [], entries: any[] = []) {
  const rows = (entries || []).filter(
    (e) => (e.site_id || e.siteId) === site.id && !e.voided_at && !e.voidedAt
  );
  const sum = (kind: string) =>
    rows.filter((e) => e.kind === kind).reduce((a, e) => a + Number(e.amount || 0), 0);
  const labour = (attendance || [])
    .filter((a) => (a.site_id || a.siteId) === site.id)
    .reduce((s, a) => s + Number(a.amount || 0), 0);
  const contract = Number(site.contract_amount || 0) + sum('EXTRA');
  const material = sum('MATERIAL');
  const expenses = sum('EXPENSE');
  const workerExpenses = rows
    .filter((e) => e.kind === 'EXPENSE' && (e.worker_id || e.workerId))
    .reduce((a, e) => a + Number(e.amount || 0), 0);
  const supplierExpenses = expenses - workerExpenses;
  const cost = labour + material + expenses;
  const received = sum('RECEIPT');
  const wagesPaid = sum('WAGE_PAYMENT');
  const suppliersPaid = sum('SUPPLIER_PAYMENT');
  const commissionPay = rows
    .filter((e) => e.kind === 'COMMISSION' && (e.commission_direction || e.commissionDirection) === 'PAY')
    .reduce((a, e) => a + Number(e.amount || 0), 0);
  const commissionReceive = rows
    .filter((e) => e.kind === 'COMMISSION' && (e.commission_direction || e.commissionDirection) !== 'PAY')
    .reduce((a, e) => a + Number(e.amount || 0), 0);
  const remaining = site.status === 'COMPLETED' ? 0 : Number(site.remaining_estimate || 0);
  return {
    contract,
    labour,
    material,
    expenses,
    cost: cost + commissionPay - commissionReceive,
    received,
    wagesPaid,
    suppliersPaid,
    commissionPay,
    commissionReceive,
    ownerBalance: contract - received,
    labourBalance: labour + workerExpenses - wagesPaid,
    supplierBalance: material + supplierExpenses - suppliersPaid,
    cash: received - wagesPaid - suppliersPaid,
    profit: contract - (cost + commissionPay - commissionReceive) - remaining,
    remaining,
    final: site.status === 'COMPLETED',
  };
}

export function supplierSummary(supplier: any, entries: any[] = []) {
  const sId = supplier?.id;
  const sNameKey = String(supplier?.name || '').trim().toLowerCase();
  const opening = Number(supplier?.opening_balance ?? supplier?.openingBalance ?? 0);

  let billed = 0;
  let paid = 0;
  let commissionPay = 0;
  let commissionReceive = 0;

  for (const e of entries || []) {
    if (e.voided_at || e.voidedAt) continue;
    const entrySupId = e.supplier_id || e.supplierId;
    const matchesById = Boolean(sId && entrySupId === sId);
    const matchesLegacy =
      !entrySupId &&
      Boolean(sNameKey) &&
      ['MATERIAL', 'SUPPLIER_PAYMENT'].includes(e.kind) &&
      String(e.party || '').trim().toLowerCase() === sNameKey;

    if (!matchesById && !matchesLegacy) continue;

    const amt = Number(e.amount || 0);
    if (e.kind === 'MATERIAL' || (e.kind === 'EXPENSE' && !(e.worker_id || e.workerId))) {
      billed += amt;
    } else if (e.kind === 'SUPPLIER_PAYMENT') {
      paid += amt;
    } else if (e.kind === 'COMMISSION') {
      const dir = String(e.commission_direction || e.commissionDirection || 'RECEIVE').toUpperCase();
      if (dir === 'PAY') commissionPay += amt;
      else commissionReceive += amt;
    }
  }

  const netCommission = commissionPay - commissionReceive;
  // Positive balance = Payable (To Pay to Supplier), Negative = Receivable (Advance / To Receive)
  // Commission is tracked separately in netCommission so bill balance stays pure.
  const balance = opening + billed - paid;

  return {
    opening,
    billed,
    paid,
    commissionPay,
    commissionReceive,
    netCommission,
    balance,
  };
}

export function workerSummary(worker: any, attendance: any[] = [], entries: any[] = []) {
  const attendanceEarned = (attendance || [])
    .filter((a) => (a.worker_id || a.workerId) === worker.id)
    .reduce((s, a) => s + Number(a.amount || 0), 0);
  const expenses = (entries || [])
    .filter(
      (e) =>
        (e.worker_id || e.workerId) === worker.id &&
        e.kind === 'EXPENSE' &&
        !e.voided_at &&
        !e.voidedAt
    )
    .reduce((s, e) => s + Number(e.amount || 0), 0);
  const earned = attendanceEarned + expenses;
  const paid = (entries || [])
    .filter(
      (e) =>
        (e.worker_id || e.workerId) === worker.id &&
        e.kind === 'WAGE_PAYMENT' &&
        !e.voided_at &&
        !e.voidedAt
    )
    .reduce((s, e) => s + Number(e.amount || 0), 0);
  return { earned, attendanceEarned, expenses, paid, balance: earned - paid };
}

/**
 * Sanitizes rupee amount input to digits with at most 2 decimal places (e.g. "100.55").
 */
export function sanitizeAmountInput(raw: string): string {
  const cleaned = String(raw || '').replace(/[^0-9.]/g, '');
  const dotIdx = cleaned.indexOf('.');
  if (dotIdx === -1) return cleaned.slice(0, 9);
  const whole = dotIdx === 0 ? '0' : cleaned.slice(0, dotIdx).slice(0, 9);
  const frac = cleaned
    .slice(dotIdx + 1)
    .replace(/\./g, '')
    .slice(0, 2);
  return `${whole}.${frac}`;
}

/**
 * Sorts ledger entries newest-first by date (YYYY-MM-DD), breaking same-day ties by creation timestamp.
 */
export function sortEntriesNewestFirst<T extends Record<string, any>>(entries: T[] = []): T[] {
  return [...entries].sort((a, b) => {
    const dateCmp = String(b?.date || '').slice(0, 10).localeCompare(String(a?.date || '').slice(0, 10));
    if (dateCmp !== 0) return dateCmp;
    const tsA = new Date(a?.createdAt || a?.created_at || a?.updatedAt || a?.updated_at || 0).getTime() || 0;
    const tsB = new Date(b?.createdAt || b?.created_at || b?.updatedAt || b?.updated_at || 0).getTime() || 0;
    return tsB - tsA;
  });
}

/**
 * Strips redundant Mode:/Ref: prefixes stored inside legacy description strings so narration stays clean.
 */
export function extractPaymentNarration(description?: string | null, fallback = 'Wage Payment'): string {
  const raw = String(description || '').trim();
  if (!raw) return fallback;
  const cleaned = raw
    .split(/\s*•\s*/)
    .filter((part) => {
      const p = part.trim();
      return p && !/^Mode:\s*/i.test(p) && !/^Ref:\s*/i.test(p);
    })
    .join(' • ')
    .trim();
  return cleaned || fallback;
}

/**
 * Formats multi-item material bill descriptions into clean, readable lines.
 */
export function formatReadableNarration(description?: string | null, fallback = 'Material Purchase'): string {
  const base = extractPaymentNarration(description, fallback);
  const segments = base.split(/\s*•\s*/).filter(Boolean);
  const firstSeg = segments[0] || base;
  const multiParts = firstSeg.split(/\s*(?:\+|,)\s*(?=[^()]*\([^()]*₹[\d,.]+\))/);

  if (multiParts.length <= 1) {
    return base;
  }

  const lines = multiParts.map((part, idx) => {
    const m = part.trim().match(/^(.+?)\s*\(([^)]+)\)$/);
    if (!m) return `${idx + 1}. ${part.trim()}`;
    const name = m[1].trim();
    const meta = m[2].trim();
    const amtMatch = meta.match(/₹([\d,.]+)\s*$/);
    const qtyMatch = meta.match(/^([\d.]+\s+[^\s@·=]+)/);
    const details = [qtyMatch?.[1], amtMatch ? `₹${amtMatch[1]}` : ''].filter(Boolean).join(' · ');
    return details ? `${idx + 1}. ${name} (${details})` : `${idx + 1}. ${name}`;
  });

  const notes = segments.slice(1).join(' • ').trim();
  if (notes) lines.push(`Note: ${notes}`);
  return lines.join('\n');
}

const MODE_VISUALS: Record<string, { icon: string; bg: string; color: string; border: string; label: string }> = {
  UPI: { icon: 'qr-code', bg: '#F5F3FF', color: '#7C3AED', border: '#DDD6FE', label: 'UPI' },
  BANK: { icon: 'business', bg: '#EFF6FF', color: '#1D4ED8', border: '#BFDBFE', label: 'BANK' },
  CHEQUE: { icon: 'receipt', bg: '#FFFBEB', color: '#B45309', border: '#FDE68A', label: 'CHEQUE' },
  ONLINE: { icon: 'globe', bg: '#ECFEFF', color: '#0E7490', border: '#A5F3FC', label: 'ONLINE' },
  CASH: { icon: 'cash', bg: '#F0FDF4', color: '#16A34A', border: '#BBF7D0', label: 'CASH' },
};

export function getPaymentModeVisual(mode?: string | null) {
  const key = String(mode || 'CASH').toUpperCase();
  return MODE_VISUALS[key] || MODE_VISUALS.CASH;
}

/**
 * Formats a COMMISSION entry's narration cleanly with its percentage/fixed rate (e.g. "5% Commission on cement").
 */
export function formatCommissionNarration(entry: any): string {
  const rawBase = extractPaymentNarration(entry?.description, '');
  const segs = rawBase
    .split(/\s*•\s*/)
    .map((s) => s.trim())
    .filter(
      (s) =>
        s.length > 0 &&
        !/^Qty:\s*/i.test(s) &&
        !/^@\s*₹/i.test(s) &&
        !/^Purchase from\s+/i.test(s)
    );
  const cleaned = segs.join(' • ');

  const cType = String(entry?.commission_type ?? entry?.commissionType ?? '').toUpperCase();
  const cRateRaw = Number(entry?.commission_rate ?? entry?.commissionRate ?? 0);
  const rateLabel = cType === 'PERCENT' && cRateRaw > 0
    ? `${cRateRaw}% Commission`
    : cType === 'FIXED'
      ? 'Fixed Commission'
      : 'Commission';

  if (!cleaned) return rateLabel;
  if (/^Commission\s+on\s+/i.test(cleaned)) {
    return cleaned.replace(/^Commission\s+on\s+/i, `${rateLabel} on `);
  }
  if (/^Commission\s*\(/i.test(cleaned)) {
    return cleaned.replace(/^Commission\s*/i, `${rateLabel} `);
  }
  if (cType === 'PERCENT' && cRateRaw > 0 && !cleaned.includes(`${cRateRaw}%`)) {
    return `${rateLabel} • ${cleaned}`;
  }
  return cleaned;
}

/**
 * Returns a new array sorted alphabetically (A -> Z) by `name`.
 */
export function sortByName<T = any>(items: T[] = []): T[] {
  return [...(items || [])].sort((a: any, b: any) =>
    String(a?.name || '').localeCompare(String(b?.name || ''))
  );
}
