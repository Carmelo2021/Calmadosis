import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPairingApprovalUrl,
  buildPairingShareUrl,
  canAccessCaregiverView,
  detectDeviceLabelFromUserAgent,
  extractApprovalRequestIdFromSearch,
  extractPairingCodeFromSearch,
  formatCountdown,
  formatPairingCode,
  formatRelativeSyncTime,
  getDefaultDeviceLabel,
  getPairingRoleLabel,
  getRolePermissions,
  getSessionScopeLabel,
  isValidPairingCode,
  isValidPairingRole,
  mergePillboxStates,
  normalizePairingCode,
} from './pairingUtils';
import { buildQrSvgPath, generateQrMatrix } from './qrCode';
import { createSeedState } from '../data/seedData';
import { markDoseTaken } from './pillboxEngine';

test('normalizePairingCode and formatPairingCode sanitize user input safely', () => {
  assert.equal(normalizePairingCode('482-917'), '482917');
  assert.equal(normalizePairingCode(' 48 29-17abc99 '), '482917');
  assert.equal(formatPairingCode('482917'), '482-917');
  assert.equal(formatPairingCode('482'), '482');
  assert.equal(isValidPairingCode('482-917'), true);
  assert.equal(isValidPairingCode('482-91'), false);
});

test('buildPairingShareUrl and extractPairingCodeFromSearch roundtrip cleanly', () => {
  const url = buildPairingShareUrl('https://calmadosis.app/', '/', '482-917');
  assert.equal(url, 'https://calmadosis.app/?vincular=482917');
  const parsed = new URL(url);
  assert.equal(extractPairingCodeFromSearch(parsed.search), '482917');
  assert.equal(extractPairingCodeFromSearch('?vincular=123'), null);
  assert.equal(extractPairingCodeFromSearch('?code=654-321'), '654321');
});

test('formatCountdown and formatRelativeSyncTime format readable Spanish indicators', () => {
  const base = Date.UTC(2026, 11, 3, 12, 0, 0);
  const expires = new Date(base + (9 * 60 + 5) * 1000).toISOString();
  assert.equal(formatCountdown(expires, base), '09:05');
  assert.equal(formatCountdown(expires, base + 600_000), '00:00');

  assert.equal(formatRelativeSyncTime(new Date(base - 5_000).toISOString(), base), 'Ahora mismo');
  assert.equal(formatRelativeSyncTime(new Date(base - 120_000).toISOString(), base), 'Hace 2 min');
  assert.equal(formatRelativeSyncTime(null, base), 'Sin sincronizar');
});

test('mergePillboxStates preserves concurrent patient dose confirmation without losing stock deduction', () => {
  const ref = new Date(2026, 11, 3, 8, 30, 0);
  const initial = createSeedState(ref);

  // Caregiver edits caregiverNotes remotely
  const remoteState = {
    ...initial,
    medications: initial.medications.map((m) =>
      m.id === 'med-losartan' ? { ...m, caregiverNotes: 'Nota actualizada por cuidador' } : m
    ),
  };

  // Patient confirms Losartán locally while offline
  const localState = markDoseTaken(
    initial,
    'med-losartan',
    'slot-losartan-am',
    '2026-12-03',
    'patient',
    new Date(2026, 11, 3, 8, 32, 0)
  );

  const merged = mergePillboxStates(remoteState, localState);
  const losartan = merged.medications.find((m) => m.id === 'med-losartan')!;
  const takenLog = merged.doseLogs.find(
    (l) => l.dateKey === '2026-12-03' && l.medicationId === 'med-losartan'
  );

  // Keeps caregiver's note AND patient's dose confirmation + exact stock deduction
  assert.equal(losartan.caregiverNotes, 'Nota actualizada por cuidador');
  assert.equal(takenLog?.status, 'taken');
  assert.equal(losartan.stock, initial.medications[0].stock - 1);
  assert.ok(merged.activity.some((e) => e.type === 'taken' && e.medicationId === 'med-losartan'));
});

test('observer role validation, labels, and read-only RBAC permissions work accurately', () => {
  assert.equal(isValidPairingRole('observer'), true);
  assert.equal(isValidPairingRole('caregiver'), true);
  assert.equal(isValidPairingRole('patient'), true);
  assert.equal(isValidPairingRole('admin'), false);
  assert.equal(isValidPairingRole(null), false);

  assert.equal(getPairingRoleLabel('observer'), 'Observador');
  assert.equal(getPairingRoleLabel('caregiver'), 'Cuidador');
  assert.equal(getPairingRoleLabel('patient'), 'Paciente');
  assert.equal(getDefaultDeviceLabel('observer'), 'Dispositivo observador');

  const observerPerms = getRolePermissions('observer');
  assert.deepEqual(observerPerms, {
    canEditPillbox: false,
    canRecordDose: false,
    canManageDevices: false,
    isReadOnly: true,
  });

  const patientPerms = getRolePermissions('patient');
  assert.deepEqual(patientPerms, {
    canEditPillbox: false,
    canRecordDose: true,
    canManageDevices: false,
    isReadOnly: false,
  });

  const caregiverPerms = getRolePermissions('caregiver');
  assert.deepEqual(caregiverPerms, {
    canEditPillbox: true,
    canRecordDose: true,
    canManageDevices: true,
    isReadOnly: false,
  });
});

test('approval URL roundtrip, PC device detection, and session scope labels work cleanly', () => {
  const url = buildPairingApprovalUrl('https://calmadosis.onrender.com/', '/', 'req-abcdef123456');
  assert.equal(url, 'https://calmadosis.onrender.com/?aprobar=req-abcdef123456');
  const parsed = new URL(url);
  assert.equal(extractApprovalRequestIdFromSearch(parsed.search), 'req-abcdef123456');
  assert.equal(extractApprovalRequestIdFromSearch('?aprobar=invalid'), null);

  assert.equal(
    detectDeviceLabelFromUserAgent(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/128.0.0.0 Safari/537.36',
      false
    ),
    'Chrome en Windows'
  );
  assert.equal(
    detectDeviceLabelFromUserAgent(
      'Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0',
      false
    ),
    'Firefox en Linux'
  );
  assert.equal(
    detectDeviceLabelFromUserAgent('Mozilla/5.0', true),
    'App Android'
  );
  assert.equal(getSessionScopeLabel('session'), 'Solo esta sesión');
  assert.equal(getSessionScopeLabel('persistent'), 'Permanente');
});

test('ISO-18004 QR code encoder builds valid finder patterns, timing, and SVG path for pairing URLs', () => {
  const shareUrl = 'https://calmadosis.onrender.com/?vincular=482917';
  const qr = generateQrMatrix(shareUrl);
  assert.ok(qr.version >= 2 && qr.version <= 5);
  assert.equal(qr.size, 17 + qr.version * 4);

  // Verify 7x7 top-left finder pattern border and 3x3 dark center
  for (let i = 0; i < 7; i++) {
    assert.equal(qr.modules[0][i], true);
    assert.equal(qr.modules[6][i], true);
    assert.equal(qr.modules[i][0], true);
    assert.equal(qr.modules[i][6], true);
  }
  assert.equal(qr.modules[3][3], true);
  // White separator around top-left finder
  assert.equal(qr.modules[7][0], false);
  assert.equal(qr.modules[0][7], false);
  // Timing pattern alternation on row 6
  assert.equal(qr.modules[6][8], true);
  assert.equal(qr.modules[6][9], false);
  // Mandatory dark module at (4*version + 9, 8)
  assert.equal(qr.modules[4 * qr.version + 9][8], true);

  const svg = buildQrSvgPath('https://calmadosis.onrender.com/?aprobar=req-1234567890abcdef', 4);
  assert.ok(svg.viewBoxSize > qr.size);
  assert.ok(svg.path.startsWith('M') && svg.path.includes('h1v1h-1z'));
});

test('canAccessCaregiverView blocks native mobile apps and patient sessions while preserving web caregiver/observer access', () => {
  // Native mobile app: always blocked regardless of pairing role
  assert.equal(canAccessCaregiverView(true, null), false);
  assert.equal(canAccessCaregiverView(true, undefined), false);
  assert.equal(canAccessCaregiverView(true, 'patient'), false);
  assert.equal(canAccessCaregiverView(true, 'caregiver'), false);
  assert.equal(canAccessCaregiverView(true, 'observer'), false);

  // Web / PC: blocked for patient role, allowed for unpaired, caregiver, and observer
  assert.equal(canAccessCaregiverView(false, 'patient'), false);
  assert.equal(canAccessCaregiverView(false, null), true);
  assert.equal(canAccessCaregiverView(false, undefined), true);
  assert.equal(canAccessCaregiverView(false, 'caregiver'), true);
  assert.equal(canAccessCaregiverView(false, 'observer'), true);
});
