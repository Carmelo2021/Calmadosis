import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPairingShareUrl,
  extractPairingCodeFromSearch,
  formatCountdown,
  formatPairingCode,
  formatRelativeSyncTime,
  isValidPairingCode,
  mergePillboxStates,
  normalizePairingCode,
} from './pairingUtils';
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
