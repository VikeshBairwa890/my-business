// @ts-ignore
import * as Finance from '../../../shared/finance.js';

export const money: (amount: number | bigint) => string = Finance.money;
export const paise: (text: string) => number = Finance.paise;
export const wages: (units: number, overtimeMinutes: number, dailyRate: number, overtimeRate: number) => number = Finance.wages;
export const siteSummary: (site: any, attendance: any[], entries: any[]) => any = Finance.siteSummary;
export const workerSummary: (worker: any, attendance: any[], entries: any[]) => any = Finance.workerSummary;
export const reportText: (data: any, siteId?: string) => string = Finance.reportText;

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
