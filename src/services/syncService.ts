import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { STORAGE_KEY } from '../data/seedData';
import type { PillboxState } from '../types/pillbox';

const PENDING_SYNC_KEY = 'calmadosis_pending_sync_v1';
const API_BASE_URL = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/+$/, '') ?? '';

export type SyncStatus = 'local' | 'syncing' | 'synced' | 'offline';

export function hasRemoteBackend(): boolean {
  return API_BASE_URL.length > 0;
}

export async function saveNativeCache(state: PillboxState): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await Preferences.set({ key: STORAGE_KEY, value: JSON.stringify(state) });
  } catch {
    // Ignore native storage errors
  }
}

export async function loadNativeCache(): Promise<PillboxState | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    const { value } = await Preferences.get({ key: STORAGE_KEY });
    if (!value) return null;
    return JSON.parse(value) as PillboxState;
  } catch {
    return null;
  }
}

export async function fetchRemoteState(accountId = 'default-family'): Promise<PillboxState | null> {
  if (!hasRemoteBackend()) return null;
  try {
    const res = await fetch(`${API_BASE_URL}/api/state`, {
      headers: {
        'x-account-id': accountId,
      },
    });
    if (!res.ok) return null;
    return (await res.json()) as PillboxState;
  } catch {
    return null;
  }
}

export async function pushRemoteState(
  state: PillboxState,
  accountId = 'default-family'
): Promise<boolean> {
  if (!hasRemoteBackend()) return false;
  try {
    const res = await fetch(`${API_BASE_URL}/api/state`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'x-account-id': accountId,
      },
      body: JSON.stringify(state),
    });
    if (res.ok) {
      try {
        window.localStorage.removeItem(PENDING_SYNC_KEY);
      } catch {
        // Ignore
      }
      return true;
    }
    markPendingSync();
    return false;
  } catch {
    markPendingSync();
    return false;
  }
}

function markPendingSync(): void {
  try {
    window.localStorage.setItem(PENDING_SYNC_KEY, '1');
  } catch {
    // Ignore
  }
}

export function hasPendingSync(): boolean {
  try {
    return window.localStorage.getItem(PENDING_SYNC_KEY) === '1';
  } catch {
    return false;
  }
}
