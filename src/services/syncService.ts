import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { STORAGE_KEY } from '../data/seedData';
import type {
  LinkedDeviceInfo,
  PairingCodeChallenge,
  PairingRole,
  PairingSession,
  PillboxState,
} from '../types/pillbox';
import { mergePillboxStates, normalizePairingCode } from '../utils/pairingUtils';

const PENDING_SYNC_KEY = 'calmadosis_pending_sync_v1';
const PAIRING_SESSION_KEY = 'calmadosis_pairing_session_v1';
const REVISION_KEY = 'calmadosis_revision_v1';
const LOCAL_DEMO_PAIRING_KEY = 'calmadosis_demo_pairing_registry_v1';
const SYNC_CHANNEL_NAME = 'calmadosis_sync_v1';
const PAIRING_TTL_MS = 10 * 60 * 1000;

const API_BASE_URL =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/+$/, '') ?? '';

export type SyncStatus = 'local' | 'syncing' | 'synced' | 'offline';

export interface RemoteSnapshotResult {
  changed: boolean;
  state?: PillboxState;
  revision: number;
  updatedAt: string;
  revoked?: boolean;
}

export interface PushStateResult {
  ok: boolean;
  revision?: number;
  syncedAt?: string;
  mergedState?: PillboxState;
  revoked?: boolean;
}

export interface ClaimCodeResult {
  session: PairingSession;
  state: PillboxState;
  revision: number;
  updatedAt: string;
}

interface LocalDemoRegistry {
  accountId: string;
  devices: LinkedDeviceInfo[];
  activeCode?: {
    code: string;
    targetRole: PairingRole;
    expiresAt: string;
    usedAt: string | null;
  };
}

export function hasRemoteBackend(): boolean {
  return API_BASE_URL.length > 0;
}

export function getStoredRevision(): number {
  try {
    const raw = window.localStorage.getItem(REVISION_KEY);
    const parsed = raw ? Number.parseInt(raw, 10) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

export function setStoredRevision(revision: number): void {
  if (!Number.isFinite(revision) || revision <= 0) return;
  try {
    window.localStorage.setItem(REVISION_KEY, String(revision));
  } catch {
    // Ignore storage quota issues
  }
}

export function loadPairingSession(): PairingSession | null {
  try {
    const raw = window.localStorage.getItem(PAIRING_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PairingSession>;
    if (!parsed || !parsed.accountId || !parsed.deviceId || !parsed.linkToken || !parsed.role) {
      return null;
    }
    return parsed as PairingSession;
  } catch {
    return null;
  }
}

export async function loadNativePairingSession(): Promise<PairingSession | null> {
  if (!Capacitor.isNativePlatform()) return loadPairingSession();
  try {
    const { value } = await Preferences.get({ key: PAIRING_SESSION_KEY });
    if (!value) return loadPairingSession();
    const parsed = JSON.parse(value) as PairingSession;
    savePairingSessionLocal(parsed);
    return parsed;
  } catch {
    return loadPairingSession();
  }
}

function savePairingSessionLocal(session: PairingSession | null): void {
  try {
    if (session) {
      window.localStorage.setItem(PAIRING_SESSION_KEY, JSON.stringify(session));
    } else {
      window.localStorage.removeItem(PAIRING_SESSION_KEY);
    }
  } catch {
    // Ignore
  }
}

export async function savePairingSession(session: PairingSession | null): Promise<void> {
  savePairingSessionLocal(session);
  if (!Capacitor.isNativePlatform()) return;
  try {
    if (session) {
      await Preferences.set({ key: PAIRING_SESSION_KEY, value: JSON.stringify(session) });
    } else {
      await Preferences.remove({ key: PAIRING_SESSION_KEY });
    }
  } catch {
    // Ignore native storage errors
  }
}

function buildAuthHeaders(session: PairingSession | null, extra?: Record<string, string>): HeadersInit {
  const headers: Record<string, string> = {
    'x-account-id': session?.accountId ?? 'default-family',
    ...extra,
  };
  if (session?.linkToken && session.mode === 'remote') {
    headers.Authorization = `Bearer ${session.linkToken}`;
  }
  return headers;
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

export function broadcastLocalTabSync(state: PillboxState, sourceDeviceId?: string): void {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return;
  try {
    const channel = new BroadcastChannel(SYNC_CHANNEL_NAME);
    channel.postMessage({
      type: 'state_updated',
      state,
      sourceDeviceId: sourceDeviceId ?? null,
      updatedAt: new Date().toISOString(),
    });
    channel.close();
  } catch {
    // Ignore BroadcastChannel errors
  }
}

export async function fetchRemoteSnapshot(
  sinceRevision?: number
): Promise<RemoteSnapshotResult | null> {
  if (!hasRemoteBackend()) return null;
  const session = loadPairingSession();
  const query =
    typeof sinceRevision === 'number' && sinceRevision > 0
      ? `?sinceRevision=${sinceRevision}`
      : '';

  try {
    const res = await fetch(`${API_BASE_URL}/api/state${query}`, {
      headers: buildAuthHeaders(session),
    });

    if (res.status === 401) {
      return {
        changed: false,
        revision: getStoredRevision(),
        updatedAt: new Date().toISOString(),
        revoked: true,
      };
    }

    if (!res.ok) return null;

    const payload = (await res.json()) as
      | { changed: false; revision: number; updatedAt: string }
      | { changed?: true; state: PillboxState; revision: number; updatedAt: string }
      | PillboxState;

    if ('changed' in payload && payload.changed === false) {
      setStoredRevision(payload.revision);
      return {
        changed: false,
        revision: payload.revision,
        updatedAt: payload.updatedAt,
      };
    }

    if ('state' in payload && payload.state) {
      setStoredRevision(payload.revision);
      return {
        changed: true,
        state: payload.state,
        revision: payload.revision,
        updatedAt: payload.updatedAt,
      };
    }

    // Backward compatibility with legacy raw PillboxState payload
    return {
      changed: true,
      state: payload as PillboxState,
      revision: Math.max(1, getStoredRevision()),
      updatedAt: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export async function fetchRemoteState(): Promise<PillboxState | null> {
  const snapshot = await fetchRemoteSnapshot();
  return snapshot?.state ?? null;
}

export async function pushRemoteState(
  state: PillboxState,
  baseRevision?: number
): Promise<PushStateResult> {
  if (!hasRemoteBackend()) return { ok: false };
  const session = loadPairingSession();
  const expectedRev = baseRevision ?? getStoredRevision();

  try {
    const res = await fetch(`${API_BASE_URL}/api/state`, {
      method: 'PUT',
      headers: buildAuthHeaders(session, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        state,
        baseRevision: expectedRev > 0 ? expectedRev : undefined,
      }),
    });

    if (res.status === 401) {
      return { ok: false, revoked: true };
    }

    // Conflict resolution: merge newer remote changes with local state and retry once
    if (res.status === 409) {
      const conflictBody = (await res.json()) as {
        state?: PillboxState;
        revision?: number;
        updatedAt?: string;
      };
      if (conflictBody.state) {
        const merged = mergePillboxStates(conflictBody.state, state);
        const retryRes = await fetch(`${API_BASE_URL}/api/state`, {
          method: 'PUT',
          headers: buildAuthHeaders(session, { 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            state: merged,
            baseRevision: conflictBody.revision,
          }),
        });
        if (retryRes.ok) {
          const retryJson = (await retryRes.json()) as { revision?: number; syncedAt?: string };
          if (retryJson.revision) setStoredRevision(retryJson.revision);
          clearPendingSync();
          return {
            ok: true,
            revision: retryJson.revision,
            syncedAt: retryJson.syncedAt ?? new Date().toISOString(),
            mergedState: merged,
          };
        }
      }
      markPendingSync();
      return { ok: false };
    }

    if (res.ok) {
      const json = (await res.json()) as { revision?: number; syncedAt?: string };
      if (json.revision) setStoredRevision(json.revision);
      clearPendingSync();
      return {
        ok: true,
        revision: json.revision,
        syncedAt: json.syncedAt ?? new Date().toISOString(),
      };
    }

    markPendingSync();
    return { ok: false };
  } catch {
    markPendingSync();
    return { ok: false };
  }
}

/**
 * Opens an authenticated Server-Sent Events stream (using fetch + ReadableStream so
 * Bearer tokens stay in headers, never in URLs) with automatic exponential backoff.
 */
export function subscribeToRemoteEvents(handlers: {
  onStateUpdated: (revision: number, updatedAt: string) => void;
  onDeviceListChanged: () => void;
  onDeviceRevoked: (deviceId: string) => void;
  onConnectionChange: (connected: boolean) => void;
}): () => void {
  if (!hasRemoteBackend()) {
    return () => {};
  }

  let closed = false;
  let retryDelayMs = 2_000;
  let retryTimer: number | null = null;
  let controller: AbortController | null = null;

  const connect = async () => {
    if (closed) return;
    const session = loadPairingSession();
    controller = new AbortController();

    try {
      const res = await fetch(`${API_BASE_URL}/api/events`, {
        headers: buildAuthHeaders(session, { Accept: 'text/event-stream' }),
        signal: controller.signal,
      });

      if (res.status === 401) {
        handlers.onConnectionChange(false);
        if (session?.deviceId) {
          handlers.onDeviceRevoked(session.deviceId);
        }
        return;
      }

      if (!res.ok || !res.body) {
        throw new Error(`SSE status ${res.status}`);
      }

      retryDelayMs = 2_000;
      handlers.onConnectionChange(true);

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (!closed) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split('\n\n');
        buffer = frames.pop() ?? '';

        for (const frame of frames) {
          const lines = frame.split('\n');
          let eventName = 'message';
          let dataStr = '';
          for (const line of lines) {
            if (line.startsWith('event:')) {
              eventName = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
              dataStr += line.slice(5).trim();
            }
          }
          if (!dataStr) continue;

          try {
            const data = JSON.parse(dataStr) as Record<string, unknown>;
            if (eventName === 'state_updated') {
              const rev = Number(data.revision ?? 0);
              const updatedAt = String(data.updatedAt ?? new Date().toISOString());
              handlers.onStateUpdated(rev, updatedAt);
            } else if (eventName === 'device_linked') {
              handlers.onDeviceListChanged();
            } else if (eventName === 'device_revoked') {
              const revokedId = String(data.deviceId ?? '');
              handlers.onDeviceListChanged();
              if (session?.deviceId && revokedId === session.deviceId) {
                handlers.onDeviceRevoked(revokedId);
                return;
              }
            }
          } catch {
            // Ignore malformed frame
          }
        }
      }
    } catch {
      // Connection interrupted; reconnect below unless closed
    }

    if (!closed) {
      handlers.onConnectionChange(false);
      retryTimer = window.setTimeout(() => {
        void connect();
      }, retryDelayMs);
      retryDelayMs = Math.min(30_000, retryDelayMs * 2);
    }
  };

  void connect();

  return () => {
    closed = true;
    controller?.abort();
    if (retryTimer) {
      window.clearTimeout(retryTimer);
    }
  };
}

export function subscribeToLocalTabUpdates(
  onRemoteTabState: (state: PillboxState) => void,
  currentDeviceId?: string
): () => void {
  if (typeof window === 'undefined') return () => {};

  const handleStorage = (e: StorageEvent) => {
    if (e.key !== STORAGE_KEY || !e.newValue) return;
    try {
      const parsed = JSON.parse(e.newValue) as PillboxState;
      if (parsed && Array.isArray(parsed.medications)) {
        onRemoteTabState(parsed);
      }
    } catch {
      // Ignore
    }
  };
  window.addEventListener('storage', handleStorage);

  let channel: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      channel = new BroadcastChannel(SYNC_CHANNEL_NAME);
      channel.onmessage = (event: MessageEvent) => {
        const msg = event.data as {
          type?: string;
          state?: PillboxState;
          sourceDeviceId?: string | null;
        };
        if (
          msg?.type === 'state_updated' &&
          msg.state &&
          (!currentDeviceId || msg.sourceDeviceId !== currentDeviceId)
        ) {
          onRemoteTabState(msg.state);
        }
      };
    } catch {
      channel = null;
    }
  }

  return () => {
    window.removeEventListener('storage', handleStorage);
    channel?.close();
  };
}

// ---------- Secure Pairing Flows (Remote API + Local Multi-Tab Demo fallback) ----------

function generateLocalSixDigitCode(): string {
  const array = new Uint32Array(1);
  if (typeof crypto !== 'undefined' && 'getRandomValues' in crypto) {
    crypto.getRandomValues(array);
    return String(100000 + (array[0] % 900000));
  }
  return String(Math.floor(100000 + Math.random() * 900000));
}

function generateLocalId(prefix: string): string {
  const bytes = new Uint8Array(6);
  if (typeof crypto !== 'undefined' && 'getRandomValues' in crypto) {
    crypto.getRandomValues(bytes);
    return `${prefix}-${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
  }
  return `${prefix}-${Date.now().toString(36)}`;
}

function loadDemoRegistry(): LocalDemoRegistry | null {
  try {
    const raw = window.localStorage.getItem(LOCAL_DEMO_PAIRING_KEY);
    return raw ? (JSON.parse(raw) as LocalDemoRegistry) : null;
  } catch {
    return null;
  }
}

function saveDemoRegistry(reg: LocalDemoRegistry): void {
  try {
    window.localStorage.setItem(LOCAL_DEMO_PAIRING_KEY, JSON.stringify(reg));
  } catch {
    // Ignore
  }
}

export async function createPairingCode(params: {
  targetRole: PairingRole;
  creatorLabel: string;
  creatorRole: PairingRole;
  initialState: PillboxState;
}): Promise<{ challenge: PairingCodeChallenge; creatorSession?: PairingSession }> {
  const existingSession = loadPairingSession();

  if (hasRemoteBackend()) {
    const res = await fetch(`${API_BASE_URL}/api/pairing/codes`, {
      method: 'POST',
      headers: buildAuthHeaders(existingSession, { 'Content-Type': 'application/json' }),
      body: JSON.stringify(params),
    });
    const body = (await res.json()) as {
      error?: string;
      code?: string;
      targetRole?: PairingRole;
      expiresAt?: string;
      accountId?: string;
      creatorSession?: Omit<PairingSession, 'mode'>;
    };
    if (!res.ok || !body.code || !body.expiresAt || !body.accountId) {
      throw new Error(body.error ?? 'No se pudo generar el código de vinculación.');
    }

    let savedCreatorSession: PairingSession | undefined;
    if (body.creatorSession) {
      savedCreatorSession = { ...body.creatorSession, mode: 'remote' };
      await savePairingSession(savedCreatorSession);
    }

    return {
      challenge: {
        code: body.code,
        targetRole: body.targetRole ?? params.targetRole,
        expiresAt: body.expiresAt,
        accountId: body.accountId,
        mode: 'remote',
      },
      creatorSession: savedCreatorSession,
    };
  }

  // Local multi-tab demo mode (works without backend configured yet)
  const nowIso = new Date().toISOString();
  let registry = loadDemoRegistry();
  let creatorSession: PairingSession | undefined;

  if (!registry || !existingSession) {
    const accountId = existingSession?.accountId ?? generateLocalId('fam-local');
    const deviceId = existingSession?.deviceId ?? generateLocalId('dev');
    creatorSession = {
      accountId,
      deviceId,
      linkToken: generateLocalId('tok'),
      role: params.creatorRole,
      deviceLabel: params.creatorLabel.trim() || 'Dispositivo principal',
      linkedAt: nowIso,
      mode: 'local-demo',
    };
    await savePairingSession(creatorSession);

    registry = {
      accountId,
      devices: [
        {
          deviceId: creatorSession.deviceId,
          role: creatorSession.role,
          deviceLabel: creatorSession.deviceLabel,
          pairedAt: nowIso,
          lastSeenAt: nowIso,
        },
      ],
    };
  }

  const code = generateLocalSixDigitCode();
  const expiresAt = new Date(Date.now() + PAIRING_TTL_MS).toISOString();
  registry.activeCode = {
    code,
    targetRole: params.targetRole,
    expiresAt,
    usedAt: null,
  };
  saveDemoRegistry(registry);

  return {
    challenge: {
      code,
      targetRole: params.targetRole,
      expiresAt,
      accountId: registry.accountId,
      mode: 'local-demo',
    },
    creatorSession,
  };
}

export async function claimPairingCode(params: {
  code: string;
  deviceLabel: string;
  fallbackState: PillboxState;
}): Promise<ClaimCodeResult> {
  const cleanCode = normalizePairingCode(params.code);
  if (cleanCode.length !== 6) {
    throw new Error('Ingresa los 6 dígitos del código de vinculación.');
  }

  if (hasRemoteBackend()) {
    const res = await fetch(`${API_BASE_URL}/api/pairing/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: cleanCode,
        deviceLabel: params.deviceLabel,
      }),
    });
    const body = (await res.json()) as {
      error?: string;
      session?: Omit<PairingSession, 'mode'>;
      state?: PillboxState;
      revision?: number;
      updatedAt?: string;
    };
    if (!res.ok || !body.session || !body.state) {
      throw new Error(body.error ?? 'Código inválido o caducado. Solicita uno nuevo.');
    }

    const session: PairingSession = { ...body.session, mode: 'remote' };
    await savePairingSession(session);
    if (body.revision) setStoredRevision(body.revision);

    return {
      session,
      state: body.state,
      revision: body.revision ?? 1,
      updatedAt: body.updatedAt ?? new Date().toISOString(),
    };
  }

  // Local multi-tab demo mode
  const registry = loadDemoRegistry();
  const active = registry?.activeCode;
  if (
    !registry ||
    !active ||
    active.code !== cleanCode ||
    active.usedAt ||
    new Date(active.expiresAt).getTime() <= Date.now()
  ) {
    throw new Error(
      'Código inválido, usado o caducado. Genera un código nuevo de 6 dígitos desde el otro dispositivo.'
    );
  }

  const nowIso = new Date().toISOString();
  active.usedAt = nowIso;

  const deviceId = generateLocalId('dev');
  const label =
    params.deviceLabel.trim() ||
    (active.targetRole === 'patient' ? 'Teléfono del paciente' : 'Dispositivo del cuidador');

  const session: PairingSession = {
    accountId: registry.accountId,
    deviceId,
    linkToken: generateLocalId('tok'),
    role: active.targetRole,
    deviceLabel: label,
    linkedAt: nowIso,
    mode: 'local-demo',
  };

  registry.devices.push({
    deviceId,
    role: active.targetRole,
    deviceLabel: label,
    pairedAt: nowIso,
    lastSeenAt: nowIso,
  });
  saveDemoRegistry(registry);
  await savePairingSession(session);

  return {
    session,
    state: params.fallbackState,
    revision: Math.max(1, getStoredRevision()),
    updatedAt: nowIso,
  };
}

export async function listLinkedDevices(): Promise<LinkedDeviceInfo[]> {
  const session = loadPairingSession();

  if (hasRemoteBackend()) {
    if (!session) return [];
    try {
      const res = await fetch(`${API_BASE_URL}/api/pairing/devices`, {
        headers: buildAuthHeaders(session),
      });
      if (!res.ok) return [];
      const body = (await res.json()) as { devices?: LinkedDeviceInfo[] };
      return body.devices ?? [];
    } catch {
      return [];
    }
  }

  const registry = loadDemoRegistry();
  if (!registry) return [];
  return registry.devices.map((d) => ({
    ...d,
    isCurrentDevice: session?.deviceId === d.deviceId,
  }));
}

export async function revokeLinkedDevice(deviceId: string): Promise<boolean> {
  const session = loadPairingSession();

  if (hasRemoteBackend()) {
    try {
      const res = await fetch(
        `${API_BASE_URL}/api/pairing/devices/${encodeURIComponent(deviceId)}`,
        {
          method: 'DELETE',
          headers: buildAuthHeaders(session),
        }
      );
      if (res.ok && session?.deviceId === deviceId) {
        await savePairingSession(null);
      }
      return res.ok;
    } catch {
      return false;
    }
  }

  const registry = loadDemoRegistry();
  if (!registry) return false;
  registry.devices = registry.devices.filter((d) => d.deviceId !== deviceId);
  saveDemoRegistry(registry);
  if (session?.deviceId === deviceId) {
    await savePairingSession(null);
  }
  return true;
}

function markPendingSync(): void {
  try {
    window.localStorage.setItem(PENDING_SYNC_KEY, '1');
  } catch {
    // Ignore
  }
}

function clearPendingSync(): void {
  try {
    window.localStorage.removeItem(PENDING_SYNC_KEY);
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
