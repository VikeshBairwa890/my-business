import { useEffect, useState } from 'react';
import { showToast } from '../context/ToastContext';
import {
  CustomNotificationRecord,
  NotificationType,
  readStoredJson,
  writeStoredJson,
} from '../storage/notificationStorage';

export type { NotificationType, CustomNotificationRecord };

export interface SendNotificationInput {
  /** Optional unique ID. Reuse an ID to update/deduplicate an existing notification. */
  id?: string;
  /** Short notification title shown in the notification list. */
  title: string;
  /** Notification description / body text. */
  message: string;
  /** Category for icon & color styling (defaults to 'info'). */
  type?: NotificationType;
  /** Optional tab/page key to open when tapped (e.g. 'sites', 'ledger', 'team', 'khata', 'attendance'). */
  actionTab?: string;
  /** Optional entity ID (siteId, workerId, partyId, etc.) passed to the destination tab. */
  targetId?: string;
  /** Optional INR amount associated with this alert. */
  amount?: number;
  /** Optional custom epoch ms timestamp (defaults to Date.now()). */
  timestamp?: number;
  /** Whether to create it already marked as read (defaults to false). */
  read?: boolean;
  /** Also show a quick in-app banner toast immediately when sent (defaults to false). */
  toast?: boolean;
}

const CUSTOM_NOTIFICATIONS_KEY = 'thekabook_custom_notifications_v1';
const MAX_CUSTOM_NOTIFICATIONS = 50;

type Listener = () => void;

let activeScopeId = '';
let memoryStore: CustomNotificationRecord[] = [];
let hydrated = false;
let hydratingPromise: Promise<CustomNotificationRecord[]> | null = null;
const listeners = new Set<Listener>();

function getScopedStorageKey(): string {
  return activeScopeId ? `${CUSTOM_NOTIFICATIONS_KEY}_${activeScopeId}` : CUSTOM_NOTIFICATIONS_KEY;
}

function emitChange() {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch { }
  });
}

function createNotificationId(): string {
  return `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeStore(items: CustomNotificationRecord[]): CustomNotificationRecord[] {
  const deduped = new Map<string, CustomNotificationRecord>();
  items.forEach((item) => {
    if (item && item.id && item.title) {
      deduped.set(item.id, item);
    }
  });
  return Array.from(deduped.values())
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, MAX_CUSTOM_NOTIFICATIONS);
}

async function persistStore() {
  await writeStoredJson(getScopedStorageKey(), memoryStore);
}

/**
 * Common Notification Service — call from any screen, modal, or helper
 * to push notifications into the app's Notification Center and bell badge.
 */
export const NotificationService = {
  /**
   * Scope persisted notifications to the currently signed-in org/user.
   */
  async setScope(scopeId?: string | null): Promise<CustomNotificationRecord[]> {
    const clean = scopeId ? String(scopeId).trim() : '';
    if (clean === activeScopeId && hydrated) {
      return memoryStore;
    }
    activeScopeId = clean;
    memoryStore = [];
    hydrated = false;
    hydratingPromise = null;
    emitChange();
    if (!clean) {
      hydrated = true;
      return memoryStore;
    }
    return this.hydrate();
  },

  /**
   * Load persisted custom notifications once from device storage.
   */
  async hydrate(): Promise<CustomNotificationRecord[]> {
    if (hydrated) return memoryStore;
    const scopeAtStart = activeScopeId;
    if (!hydratingPromise) {
      hydratingPromise = readStoredJson<CustomNotificationRecord[]>(getScopedStorageKey(), [])
        .then((stored) => {
          if (scopeAtStart !== activeScopeId) return memoryStore;
          const valid = Array.isArray(stored) ? stored : [];
          memoryStore = normalizeStore([...memoryStore, ...valid]);
          hydrated = true;
          emitChange();
          return memoryStore;
        })
        .catch(() => {
          hydrated = true;
          return memoryStore;
        });
    }
    return hydratingPromise;
  },

  /**
   * Send a notification to the Notifications Bar & update the unread bell count.
   */
  send(input: SendNotificationInput): CustomNotificationRecord {
    const title = String(input.title || '').trim();
    const message = String(input.message || '').trim();

    const record: CustomNotificationRecord = {
      id: input.id ? String(input.id) : createNotificationId(),
      type: input.type || 'info',
      title: title || 'Notification',
      message,
      timestamp: typeof input.timestamp === 'number' ? input.timestamp : Date.now(),
      read: Boolean(input.read),
      actionTab: input.actionTab,
      targetId: input.targetId,
      amount: input.amount,
    };

    memoryStore = normalizeStore([record, ...memoryStore]);
    emitChange();
    void persistStore();

    if (input.toast) {
      const toastType = record.type === 'alert' ? 'w' : record.type === 'info' ? 'i' : 's';
      showToast(record.title, toastType);
    }

    return record;
  },

  /**
   * Return current custom notifications (newest-first).
   */
  getAll(): CustomNotificationRecord[] {
    return memoryStore;
  },

  /**
   * Mark a specific custom notification as read.
   */
  markAsRead(id: string): void {
    let changed = false;
    memoryStore = memoryStore.map((item) => {
      if (item.id === id && !item.read) {
        changed = true;
        return { ...item, read: true };
      }
      return item;
    });
    if (changed) {
      emitChange();
      void persistStore();
    }
  },

  /**
   * Mark all custom notifications as read.
   */
  markAllAsRead(): void {
    const hasUnread = memoryStore.some((item) => !item.read);
    if (!hasUnread) return;
    memoryStore = memoryStore.map((item) => (item.read ? item : { ...item, read: true }));
    emitChange();
    void persistStore();
  },

  /**
   * Remove a single custom notification by ID.
   */
  remove(id: string): void {
    const next = memoryStore.filter((item) => item.id !== id);
    if (next.length !== memoryStore.length) {
      memoryStore = next;
      emitChange();
      void persistStore();
    }
  },

  /**
   * Clear all custom notifications.
   */
  clearAll(): void {
    if (memoryStore.length === 0) return;
    memoryStore = [];
    emitChange();
    void persistStore();
  },

  /**
   * Subscribe to notification store changes. Returns an unsubscribe function.
   */
  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

/**
 * Simple shorthand function to send a notification from anywhere in the app.
 */
export function sendNotification(
  inputOrTitle: SendNotificationInput | string,
  message?: string,
  options?: Omit<SendNotificationInput, 'title' | 'message'>
): CustomNotificationRecord {
  if (typeof inputOrTitle === 'string') {
    return NotificationService.send({
      title: inputOrTitle,
      message: message || '',
      ...options,
    });
  }
  return NotificationService.send(inputOrTitle);
}

/**
 * React hook that stays automatically in sync with NotificationService updates.
 */
export function useCustomNotifications(): CustomNotificationRecord[] {
  const [items, setItems] = useState<CustomNotificationRecord[]>(() => NotificationService.getAll());

  useEffect(() => {
    void NotificationService.hydrate();
    setItems(NotificationService.getAll());
    return NotificationService.subscribe(() => {
      setItems([...NotificationService.getAll()]);
    });
  }, []);

  return items;
}
