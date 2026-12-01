import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { Snapshot } from '../types';
import { money } from '../finance';
import { today } from '../forms';
import {
  computePartySummary,
  daysBetween,
  formatShortDate,
  PartySummary,
} from '../pages/Khata/khataUtils';

export type NotificationType =
  | 'khata'
  | 'payment'
  | 'haziri'
  | 'site'
  | 'wage'
  | 'bill'
  | 'alert'
  | 'info'
  | 'system';

export interface NotificationItem {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  timeAgo: string;
  timestamp: number;
  read: boolean;
  actionTab?: string;
  targetId?: string;
  amount?: number;
  khataSummary?: PartySummary;
}

export interface CustomNotificationRecord {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  timestamp: number;
  read: boolean;
  actionTab?: string;
  targetId?: string;
  amount?: number;
}

export const NOTIFICATIONS_READ_KEY = 'thekabook_read_notifications_v1';

function getScopedReadKey(scopeId?: string | null): string {
  const clean = scopeId ? String(scopeId).trim() : '';
  return clean ? `${NOTIFICATIONS_READ_KEY}_${clean}` : NOTIFICATIONS_READ_KEY;
}

export async function readStoredJson<T>(storageKey: string, fallback: T): Promise<T> {
  try {
    let raw: string | null = null;
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') {
        raw = localStorage.getItem(storageKey);
      }
    } else {
      raw = await SecureStore.getItemAsync(storageKey);
    }
    if (raw) {
      return JSON.parse(raw) as T;
    }
  } catch { }
  return fallback;
}

export async function writeStoredJson(storageKey: string, value: unknown): Promise<void> {
  try {
    const jsonStr = JSON.stringify(value);
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(storageKey, jsonStr);
      }
    } else {
      await SecureStore.setItemAsync(storageKey, jsonStr);
    }
  } catch { }
}

/**
 * Retrieve set of read notification IDs from local device storage (scoped per org/user)
 */
export async function getReadNotificationIds(scopeId?: string | null): Promise<Set<string>> {
  const arr = await readStoredJson<unknown>(getScopedReadKey(scopeId), []);
  return Array.isArray(arr) ? new Set(arr.map(String)) : new Set();
}

/**
 * Persist set of read notification IDs to device storage (scoped per org/user)
 */
export async function saveReadNotificationIds(
  ids: Set<string> | string[],
  scopeId?: string | null
): Promise<void> {
  await writeStoredJson(getScopedReadKey(scopeId), Array.from(ids).slice(-200));
}

/**
 * Clear persisted read notification IDs for a given scope
 */
export async function clearReadNotificationIds(scopeId?: string | null): Promise<void> {
  await writeStoredJson(getScopedReadKey(scopeId), []);
}

function parseIsoTimeMs(raw?: unknown): number | null {
  if (!raw) return null;
  if (raw instanceof Date) {
    const ms = raw.getTime();
    return Number.isNaN(ms) ? null : ms;
  }
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  const ms = Date.parse(String(raw));
  return Number.isNaN(ms) ? null : ms;
}

/**
 * Combine a YYYY-MM-DD business date with an exact creation/update timestamp's time-of-day
 * so newer dates sort above older dates and same-day records sort strictly newest-first.
 */
function buildSortTimestamp(dateStr?: string | null, createdAtRaw?: unknown, fallbackHour = 12): number {
  const cleanYmd = dateStr ? String(dateStr).slice(0, 10) : '';
  const dayBase = cleanYmd ? new Date(`${cleanYmd}T00:00:00`).getTime() : NaN;
  const exactMs = parseIsoTimeMs(createdAtRaw);

  if (!Number.isNaN(dayBase)) {
    if (exactMs !== null) {
      const d = new Date(exactMs);
      const exactYmd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if (exactYmd === cleanYmd) {
        return exactMs;
      }
      const timeOfDayMs =
        ((d.getHours() * 60 + d.getMinutes()) * 60 + d.getSeconds()) * 1000 + d.getMilliseconds();
      return dayBase + timeOfDayMs;
    }
    return dayBase + fallbackHour * 60 * 60 * 1000;
  }

  return exactMs ?? 0;
}

function formatRelativeLabel(cleanDate: string, todayStr: string, exactMs: number | null): string {
  if (!cleanDate) return 'Recent';
  if (cleanDate === todayStr) {
    if (exactMs !== null) {
      const diffMs = Date.now() - exactMs;
      if (diffMs >= 0 && diffMs < 60 * 1000) return 'Just now';
      if (diffMs >= 60 * 1000 && diffMs < 60 * 60 * 1000) return `${Math.floor(diffMs / (60 * 1000))}m ago`;
      if (diffMs >= 60 * 60 * 1000 && diffMs < 24 * 60 * 60 * 1000) return `${Math.floor(diffMs / (60 * 60 * 1000))}h ago`;
    }
    return 'Today';
  }
  const diffDays = daysBetween(cleanDate, todayStr);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays > 1 && diffDays <= 7) return `${diffDays}d ago`;
  return formatShortDate(cleanDate);
}

function formatEntryTimeAgo(dateStr?: string, todayStr = today(), createdAtRaw?: unknown): string {
  if (!dateStr) return 'Recent';
  return formatRelativeLabel(String(dateStr).slice(0, 10), todayStr, parseIsoTimeMs(createdAtRaw));
}

export function formatTimestampAgo(timestampMs: number, todayStr = today()): string {
  if (!timestampMs || !Number.isFinite(timestampMs)) return 'Recent';
  const d = new Date(timestampMs);
  const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return formatRelativeLabel(ymd, todayStr, timestampMs);
}

function getEntryTimestampSource(entry: Snapshot['entries'][number]) {
  return entry.createdAt ?? entry.created_at ?? entry.updatedAt ?? entry.updated_at;
}

function getLatestEntriesByKind(
  entries: Snapshot['entries'] = [],
  kind: string,
  limit: number
) {
  return entries
    .filter((e) => e.kind === kind && !e.is_void && !e.voided_at && !e.voidedAt)
    .map((entry) => ({
      entry,
      ts: buildSortTimestamp(entry.date, getEntryTimestampSource(entry), 12),
    }))
    .sort((a, b) => b.ts - a.ts)
    .slice(0, limit);
}

/**
 * Generate contextual notification items from snapshot data + custom notifications, sorted newest-first
 */
export function generateNotificationItems(
  data?: Snapshot | null,
  readIds: Set<string> = new Set(),
  customNotifications: CustomNotificationRecord[] = []
): NotificationItem[] {
  const list: NotificationItem[] = [];
  const todayStr = today();

  // 0. Custom notifications sent via NotificationService
  customNotifications.forEach((n) => {
    list.push({
      id: n.id,
      type: n.type || 'info',
      title: n.title,
      message: n.message,
      timeAgo: formatTimestampAgo(n.timestamp, todayStr),
      timestamp: n.timestamp,
      read: Boolean(n.read) || readIds.has(n.id),
      actionTab: n.actionTab,
      targetId: n.targetId,
      amount: n.amount,
    });
  });

  // 1. Khata Book Due Date Payment Reminders (Due Today or Overdue)
  const khataParties = data?.khataParties ?? [];
  const khataEntries = data?.khataEntries ?? [];
  const dueKhata = khataParties
    .map((p) => computePartySummary(p, khataEntries))
    .filter((s) => s.balance > 0 && s.reminderDate && s.reminderDate <= todayStr);

  dueKhata.forEach((s) => {
    const overdueDays = daysBetween(s.reminderDate, todayStr);
    const isDueToday = overdueDays <= 0;
    const id = `khata-due-${s.party.id}-${s.reminderDate}`;
    const updatedRaw = s.party.updatedAt ?? s.party.updated_at ?? s.party.createdAt ?? s.party.created_at;
    list.push({
      id,
      type: 'khata',
      title: isDueToday
        ? `Due Today: ${s.party.name} • ${money(s.balance)}`
        : `Overdue (${overdueDays}d): ${s.party.name} • ${money(s.balance)}`,
      message: 'Payment reminder due • Tap to view Khata ledger',
      timeAgo: isDueToday ? 'Today' : formatShortDate(s.reminderDate),
      timestamp: buildSortTimestamp(s.reminderDate, updatedRaw, 8),
      read: readIds.has(id),
      actionTab: 'khata',
      targetId: s.party.id,
      amount: s.balance,
      khataSummary: s,
    });
  });

  // 2. Recent Client Payments Received (sorted strictly by latest date + creation time)
  getLatestEntriesByKind(data?.entries, 'RECEIPT', 3).forEach(({ entry, ts }) => {
    const site = data?.sites.find((s) => s.id === entry.site_id);
    const siteName = site?.name || 'Work Site';
    const id = `entry-${entry.id}`;
    list.push({
      id,
      type: 'payment',
      title: `Payment Received: ${money(entry.amount || 0)}`,
      message: `Client payment received for ${siteName}. Added to hisaab ledger.`,
      timeAgo: formatEntryTimeAgo(entry.date, todayStr, getEntryTimestampSource(entry)),
      timestamp: ts,
      read: readIds.has(id),
      actionTab: 'ledger',
      targetId: entry.id,
      amount: entry.amount,
    });
  });

  // 3. Daily Haziri / Attendance Reminder
  const workerCount = data?.workers?.length || 0;
  const todayAttendances = (data?.attendance || []).filter(
    (a) => String(a.date || '').slice(0, 10) === todayStr
  );
  const haziriDoneToday = todayAttendances.length > 0;
  const haziriLatestTs = haziriDoneToday
    ? Math.max(
      ...todayAttendances.map((a) =>
        buildSortTimestamp(todayStr, a.updatedAt ?? a.updated_at ?? a.createdAt ?? a.created_at, 9)
      )
    )
    : buildSortTimestamp(todayStr, null, 0);
  const haziriId = `haziri-daily-${todayStr}`;
  list.push({
    id: haziriId,
    type: 'haziri',
    title: 'Daily Haziri Reminder',
    message: haziriDoneToday
      ? `Today's haziri has been marked for active workers.`
      : workerCount > 0
        ? `Don't forget to mark attendance for today's ${workerCount} active workers.`
        : 'Add your team members and mark daily haziri to track attendance.',
    timeAgo: 'Today',
    timestamp: haziriLatestTs,
    read: haziriDoneToday || readIds.has(haziriId),
    actionTab: 'attendance',
  });

  // 5. Latest Active Site Status Alert
  const activeSites = (data?.sites || [])
    .filter((s) => s.status !== 'COMPLETED')
    .map((site) => {
      const createdRaw = site.createdAt ?? site.created_at ?? site.updatedAt ?? site.updated_at;
      const siteDateStr = createdRaw ? String(createdRaw).slice(0, 10) : String(site.start_date || '').slice(0, 10);
      return {
        site,
        siteDateStr,
        createdRaw,
        ts: parseIsoTimeMs(createdRaw) ?? buildSortTimestamp(site.start_date, null, 9),
      };
    })
    .sort((a, b) => b.ts - a.ts);

  if (activeSites.length > 0) {
    const { site: firstSite, siteDateStr, createdRaw, ts } = activeSites[0];
    const siteAlertId = `site-alert-${firstSite.id}`;
    list.push({
      id: siteAlertId,
      type: 'site',
      title: `Site Active: ${firstSite.name}`,
      message: 'Review client progress, material invoices and upcoming contractor margins.',
      timeAgo: siteDateStr ? formatEntryTimeAgo(siteDateStr, todayStr, createdRaw) : 'Active',
      timestamp: ts,
      read: readIds.has(siteAlertId) || true,
      actionTab: 'sites',
      targetId: firstSite.id,
    });
  }

  // 6. System & Cloud Sync Notification (always pinned at the bottom)
  list.push({
    id: 'system-cloud-sync',
    type: 'system',
    title: '100% Cloud Ledger Protected',
    message: 'All your work sites, attendance registers and billing records are securely backed up.',
    timeAgo: 'Secure',
    timestamp: 0,
    read: true,
    actionTab: 'profile',
  });

  // Sort strictly latest-first so the newest notification always appears at the top
  return list.sort((a, b) => b.timestamp - a.timestamp);
}

/**
 * Compute the count of unread notifications
 */
export function getUnreadNotificationCount(
  data?: Snapshot | null,
  readIds: Set<string> = new Set(),
  customNotifications: CustomNotificationRecord[] = []
): number {
  const items = generateNotificationItems(data, readIds, customNotifications);
  return items.filter((n) => !n.read && !readIds.has(n.id)).length;
}
