import type {
  ActivityEvent,
  DevicePlatform,
  DoseLogEntry,
  PairingRole,
  PillboxState,
  SessionScope,
} from '../types/pillbox';

export interface RolePermissions {
  canEditPillbox: boolean;
  canRecordDose: boolean;
  canManageDevices: boolean;
  isReadOnly: boolean;
}

export function isValidPairingRole(raw: unknown): raw is PairingRole {
  return raw === 'patient' || raw === 'caregiver' || raw === 'observer';
}

export function getPairingRoleLabel(role: PairingRole): string {
  switch (role) {
    case 'patient':
      return 'Paciente';
    case 'caregiver':
      return 'Cuidador';
    case 'observer':
      return 'Observador';
  }
}

export function getDefaultDeviceLabel(role: PairingRole): string {
  switch (role) {
    case 'patient':
      return 'Teléfono del paciente';
    case 'observer':
      return 'Dispositivo observador';
    case 'caregiver':
      return 'Dispositivo del cuidador';
  }
}

export function getRolePermissions(role: PairingRole | null | undefined): RolePermissions {
  if (role === 'observer') {
    return {
      canEditPillbox: false,
      canRecordDose: false,
      canManageDevices: false,
      isReadOnly: true,
    };
  }
  if (role === 'patient') {
    return {
      canEditPillbox: false,
      canRecordDose: true,
      canManageDevices: false,
      isReadOnly: false,
    };
  }
  // 'caregiver' or unpaired local mode
  return {
    canEditPillbox: true,
    canRecordDose: true,
    canManageDevices: true,
    isReadOnly: false,
  };
}

export function canAccessCaregiverView(
  isNativeMobile: boolean,
  role: PairingRole | null | undefined
): boolean {
  if (isNativeMobile) return false;
  if (role === 'patient') return false;
  return true;
}

export function normalizePairingCode(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 6);
}

export function isValidPairingCode(raw: string): boolean {
  return normalizePairingCode(raw).length === 6;
}

export function formatPairingCode(raw: string): string {
  const digits = normalizePairingCode(raw);
  if (digits.length <= 3) return digits;
  return `${digits.slice(0, 3)}-${digits.slice(3)}`;
}

export function getSessionScopeLabel(scope: SessionScope | undefined): string {
  return scope === 'session' ? 'Solo esta sesión' : 'Permanente';
}

export function detectDeviceLabelFromUserAgent(
  userAgent: string,
  isNativeAndroid = false
): string {
  if (isNativeAndroid) return 'App Android';
  const ua = userAgent || '';
  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /OPR\//i.test(ua)
      ? 'Opera'
      : /Firefox\//i.test(ua)
        ? 'Firefox'
        : /Chrome\//i.test(ua) && !/Chromium/i.test(ua)
          ? 'Chrome'
          : /Safari\//i.test(ua) && !/Chrome/i.test(ua)
            ? 'Safari'
            : 'Navegador';

  const os = /Android/i.test(ua)
    ? 'Android'
    : /iPhone|iPad|iPod/i.test(ua)
      ? 'iOS'
      : /Windows/i.test(ua)
        ? 'Windows'
        : /Macintosh|Mac OS X/i.test(ua)
          ? 'Mac'
          : /Linux/i.test(ua)
            ? 'Linux'
            : 'PC';

  return `${browser} en ${os}`;
}

export function detectDevicePlatform(isNativeAndroid = false): DevicePlatform {
  return isNativeAndroid ? 'android' : 'web';
}

export function buildPairingShareUrl(origin: string, pathname: string, code: string): string {
  const cleanCode = normalizePairingCode(code);
  const base = `${origin.replace(/\/+$/, '')}${pathname || '/'}`;
  return `${base}?vincular=${cleanCode}`;
}

export function extractPairingCodeFromSearch(search: string): string | null {
  try {
    const params = new URLSearchParams(search);
    const raw = params.get('vincular') ?? params.get('code');
    if (!raw) return null;
    const clean = normalizePairingCode(raw);
    return clean.length === 6 ? clean : null;
  } catch {
    return null;
  }
}

export function buildPairingApprovalUrl(
  origin: string,
  pathname: string,
  requestId: string
): string {
  const cleanId = requestId.trim();
  const base = `${origin.replace(/\/+$/, '')}${pathname || '/'}`;
  return `${base}?aprobar=${encodeURIComponent(cleanId)}`;
}

export function extractApprovalRequestIdFromSearch(search: string): string | null {
  try {
    const params = new URLSearchParams(search);
    const raw = params.get('aprobar') ?? params.get('approve');
    if (!raw) return null;
    const clean = raw.trim();
    return /^req-[a-zA-Z0-9_-]{6,64}$/.test(clean) ? clean : null;
  } catch {
    return null;
  }
}

export function formatCountdown(expiresAtIso: string, nowMs: number = Date.now()): string {
  const target = new Date(expiresAtIso).getTime();
  if (Number.isNaN(target)) return '00:00';
  const remainingSec = Math.max(0, Math.floor((target - nowMs) / 1000));
  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatRelativeSyncTime(iso: string | null, nowMs: number = Date.now()): string {
  if (!iso) return 'Sin sincronizar';
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return 'Sin sincronizar';

  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 15) return 'Ahora mismo';
  if (diffSec < 60) return `Hace ${diffSec} s`;

  const diffMin = Math.floor(diffSec / 60);
  if (diffMin === 1) return 'Hace 1 min';
  if (diffMin < 60) return `Hace ${diffMin} min`;

  const diffHours = Math.floor(diffMin / 60);
  if (diffHours === 1) return 'Hace 1 h';
  return `Hace ${diffHours} h`;
}

/**
 * Conflict-safe merge when two devices edit state concurrently (e.g. patient confirms a dose
 * while caregiver updates settings offline). Keeps newest dose logs by `actedAt` and merges
 * activity streams without losing patient confirmations.
 */
export function mergePillboxStates(remote: PillboxState, local: PillboxState): PillboxState {
  // Merge dose logs by (dateKey, medicationId, scheduleId), preferring the newest actedAt
  const logMap = new Map<string, DoseLogEntry>();
  const keyOf = (l: DoseLogEntry) => `${l.dateKey}::${l.medicationId}::${l.scheduleId}`;

  for (const log of remote.doseLogs) {
    logMap.set(keyOf(log), log);
  }
  for (const log of local.doseLogs) {
    const k = keyOf(log);
    const existing = logMap.get(k);
    if (!existing || log.actedAt > existing.actedAt) {
      logMap.set(k, log);
    }
  }

  // Reconcile stock if local had newly taken doses not yet present in remote
  const remoteTakenKeys = new Set(
    remote.doseLogs.filter((l) => l.status === 'taken').map(keyOf)
  );
  const localOnlyDeductions = new Map<string, number>();
  for (const log of local.doseLogs) {
    if (log.status === 'taken' && !remoteTakenKeys.has(keyOf(log))) {
      const units = log.deductedUnits ?? 1;
      localOnlyDeductions.set(
        log.medicationId,
        (localOnlyDeductions.get(log.medicationId) ?? 0) + units
      );
    }
  }

  // Merge medications: keep remote as baseline, preserve any newly added local meds, and apply local-only dose deductions
  const medById = new Map(remote.medications.map((m) => [m.id, { ...m }]));
  for (const localMed of local.medications) {
    if (!medById.has(localMed.id)) {
      medById.set(localMed.id, { ...localMed });
    }
  }
  for (const [medId, deducted] of localOnlyDeductions.entries()) {
    const med = medById.get(medId);
    if (med) {
      med.stock = Math.max(0, med.stock - deducted);
    }
  }

  // Merge activity events by id, newest first (cap 80)
  const eventMap = new Map<string, ActivityEvent>();
  for (const evt of [...remote.activity, ...local.activity]) {
    eventMap.set(evt.id, evt);
  }
  const mergedActivity = Array.from(eventMap.values())
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    .slice(0, 80);

  return {
    medications: Array.from(medById.values()),
    doseLogs: Array.from(logMap.values()).sort((a, b) => b.actedAt.localeCompare(a.actedAt)),
    activity: mergedActivity,
    reminderSettings: remote.reminderSettings,
    profile: remote.profile,
  };
}
