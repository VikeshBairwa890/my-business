import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { Snapshot } from '../types';

export interface BusinessProfileData {
  contractorName: string;
  firmName: string;
  phone: string;
  email: string;
  state: string;
  city: string;
  address: string;
  gstin: string;
  pan: string;
  logo?: string;
  upiId?: string;
  bankName?: string;
  accountNumber?: string;
  ifscCode?: string;
}

export const PROFILE_STORAGE_KEY = 'thekabook_contractor_profile_v3';
export const BANK_STORAGE_KEY = 'thekabook_bank_accounts_v1';

async function readStorageItem(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    if (typeof localStorage !== 'undefined') {
      return localStorage.getItem(key);
    }
    return null;
  }
  return await SecureStore.getItemAsync(key);
}

async function writeStorageItem(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value);
    }
  } else {
    await SecureStore.setItemAsync(key, value);
  }
}

async function removeStorageItem(key: string): Promise<void> {
  if (Platform.OS === 'web') {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(key);
    }
  } else {
    await SecureStore.deleteItemAsync(key);
  }
}

/**
 * Retrieves the latest business and firm profile stored on device.
 * Used dynamically across PDF statements, reports, vouchers, and bills.
 */
export async function getBusinessProfile(): Promise<BusinessProfileData | null> {
  try {
    const storedStr =
      (await readStorageItem(PROFILE_STORAGE_KEY)) ||
      (Platform.OS === 'web' ? await readStorageItem('thekabook_contractor_profile_v2') : null);
    if (storedStr) {
      return JSON.parse(storedStr) as BusinessProfileData;
    }
  } catch { }
  return null;
}

/**
 * Persists the business and firm profile securely to device storage.
 */
export async function saveBusinessProfileData(data: BusinessProfileData): Promise<void> {
  try {
    await writeStorageItem(PROFILE_STORAGE_KEY, JSON.stringify(data));
  } catch { }
}

/**
 * Persists bank accounts list to device storage so UPI & bank helpers stay offline-ready.
 */
export async function saveBankAccountsStorage(accounts: unknown[]): Promise<void> {
  try {
    await writeStorageItem(BANK_STORAGE_KEY, JSON.stringify(accounts));
  } catch { }
}

/**
 * Syncs authoritative cloud snapshot profile & bank accounts down to local device storage.
 */
export async function syncCloudProfileAndBanksToDevice(snap: Snapshot | null): Promise<void> {
  if (!snap) return;
  try {
    const existing = await getBusinessProfile();
    const org = snap.organization || ({} as Snapshot['organization']);
    const usr = snap.user || ({} as Snapshot['user']);
    const primaryBank = Array.isArray(snap.bankAccounts)
      ? snap.bankAccounts.find((b) => b.isPrimary || b.is_primary) || snap.bankAccounts[0]
      : undefined;

    const merged: BusinessProfileData = {
      contractorName: usr.name || existing?.contractorName || '',
      firmName: org.name || existing?.firmName || '',
      phone: org.phone || usr.phone || existing?.phone || '',
      email: usr.email || existing?.email || '',
      state: org.state || existing?.state || 'Delhi NCR',
      city: org.city ?? existing?.city ?? '',
      address: org.address ?? existing?.address ?? '',
      gstin: org.gstin ?? existing?.gstin ?? '',
      pan: org.pan ?? existing?.pan ?? '',
      logo: org.logo ?? existing?.logo ?? '',
      upiId: primaryBank ? String(primaryBank.upiId ?? primaryBank.upi_id ?? '') : existing?.upiId,
      bankName: primaryBank ? String(primaryBank.bankName ?? primaryBank.bank_name ?? '') : existing?.bankName,
      accountNumber: primaryBank ? String(primaryBank.accountNumber ?? primaryBank.account_number ?? '') : existing?.accountNumber,
      ifscCode: primaryBank ? String(primaryBank.ifscCode ?? primaryBank.ifsc_code ?? '') : existing?.ifscCode,
    };
    await saveBusinessProfileData(merged);

    if (Array.isArray(snap.bankAccounts)) {
      await saveBankAccountsStorage(snap.bankAccounts);
    }
  } catch { }
}

/**
 * Clears cached profile, avatar, and bank storage on logout/login so another account starts clean.
 */
export async function clearProfileAndBanksCache(): Promise<void> {
  try {
    await Promise.all([
      removeStorageItem(PROFILE_STORAGE_KEY),
      removeStorageItem('thekabook_contractor_profile_v2'),
      removeStorageItem(BANK_STORAGE_KEY),
      removeStorageItem('thekabook_contractor_avatar'),
      removeStorageItem('contractor_avatar'),
      removeStorageItem('thekabook_user_avatar'),
    ]);
  } catch { }
}
