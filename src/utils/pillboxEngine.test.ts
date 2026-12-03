import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDailySchedule,
  buildFriendlyReminderCopy,
  calculateStockProjection,
  computeAdherenceStats,
  computeSmartAlerts,
  getFocalDose,
  markDoseSkipped,
  markDoseTaken,
  restockMedication,
  snoozeDose,
  undoDoseAction,
  validateMedicationForm,
} from './pillboxEngine';
import type { Medication, PillboxState, ReminderSettings } from '../types/pillbox';

const baseSettings: ReminderSettings = {
  tone: 'warm',
  snoozeMinutes: 15,
  escalationMinutes: 45,
  soundEnabled: true,
  preReminderMinutes: 20,
};

const sampleMeds: Medication[] = [
  {
    id: 'med-1',
    name: 'Losartán',
    strength: '50 mg',
    dosageLabel: '1 pastilla',
    unitsPerDose: 1,
    unitName: 'pastillas',
    shape: 'round',
    color: 'teal',
    stock: 3,
    lowStockDays: 7,
    schedules: [{ id: 's1', time: '09:00', cue: 'Con el desayuno' }],
    caregiverNotes: 'Tomar en ayunas o desayuno',
    active: true,
  },
  {
    id: 'med-2',
    name: 'Metformina',
    strength: '850 mg',
    dosageLabel: '1 pastilla',
    unitsPerDose: 1,
    unitName: 'pastillas',
    shape: 'oval',
    color: 'sky',
    stock: 20,
    lowStockDays: 7,
    schedules: [
      { id: 's2a', time: '13:30', cue: 'Con el almuerzo' },
      { id: 's2b', time: '21:00', cue: 'Con la cena' },
    ],
    caregiverNotes: 'Siempre con comida',
    active: true,
  },
];

const baseState: PillboxState = {
  medications: sampleMeds,
  doseLogs: [],
  activity: [],
  reminderSettings: baseSettings,
  profile: {
    patientName: 'Elena',
    caregiverName: 'Sofía',
    caregiverPin: '',
  },
};

test('buildDailySchedule classifies overdue, due, and upcoming doses accurately', () => {
  // 13:20 = 800 min -> 09:00 is overdue (260 min late), 13:30 is due (-10 min), 21:00 is upcoming
  const schedule = buildDailySchedule(sampleMeds, [], '2026-11-28', 13 * 60 + 20, baseSettings);
  assert.equal(schedule.length, 3);
  assert.equal(schedule[0].status, 'overdue');
  assert.equal(schedule[1].status, 'due');
  assert.equal(schedule[2].status, 'upcoming');

  // Focal dose prioritizes active "due" over overdue or upcoming
  const focal = getFocalDose(schedule);
  assert.equal(focal?.slot.id, 's2a');
});

test('markDoseTaken deducts stock once and undoDoseAction restores exact stock', () => {
  const afterTake = markDoseTaken(baseState, 'med-1', 's1', '2026-11-28', 'patient');
  assert.equal(afterTake.medications[0].stock, 2);
  assert.equal(afterTake.doseLogs.length, 1);
  assert.equal(afterTake.doseLogs[0].status, 'taken');

  // Calling markDoseTaken again does not double-deduct
  const afterDuplicate = markDoseTaken(afterTake, 'med-1', 's1', '2026-11-28', 'patient');
  assert.equal(afterDuplicate.medications[0].stock, 2);

  // Undoing restores stock and removes log
  const afterUndo = undoDoseAction(afterDuplicate, 'med-1', 's1', '2026-11-28');
  assert.equal(afterUndo.medications[0].stock, 3);
  assert.equal(afterUndo.doseLogs.length, 0);
});

test('snoozeDose defers dose and becomes due again once snooze expires', () => {
  const snoozedState = snoozeDose(baseState, 'med-2', 's2a', '2026-11-28', 13 * 60 + 30, 15);
  const duringSnooze = buildDailySchedule(
    snoozedState.medications,
    snoozedState.doseLogs,
    '2026-11-28',
    13 * 60 + 40,
    baseSettings
  );
  const itemDuring = duringSnooze.find((i) => i.slot.id === 's2a');
  assert.equal(itemDuring?.status, 'snoozed');
  assert.equal(itemDuring?.snoozedUntilLabel, '13:45');

  const afterSnooze = buildDailySchedule(
    snoozedState.medications,
    snoozedState.doseLogs,
    '2026-11-28',
    13 * 60 + 46,
    baseSettings
  );
  const itemAfter = afterSnooze.find((i) => i.slot.id === 's2a');
  assert.equal(itemAfter?.status, 'due');
});

test('calculateStockProjection and restockMedication compute runway accurately', () => {
  const projBefore = calculateStockProjection(sampleMeds[0], new Date(2026, 10, 28));
  assert.equal(projBefore.dailyConsumption, 1);
  assert.equal(projBefore.daysRemaining, 3);
  assert.equal(projBefore.health, 'critical');

  const restocked = restockMedication(baseState, 'med-1', 30);
  assert.equal(restocked.medications[0].stock, 33);
  const projAfter = calculateStockProjection(restocked.medications[0], new Date(2026, 10, 28));
  assert.equal(projAfter.daysRemaining, 33);
  assert.equal(projAfter.health, 'ok');
});

test('computeSmartAlerts prioritizes critical overdue and low stock alerts', () => {
  const schedule = buildDailySchedule(sampleMeds, [], '2026-11-28', 10 * 60, baseSettings);
  const alerts = computeSmartAlerts(sampleMeds, schedule, 'Elena', new Date(2026, 10, 28));
  assert.ok(alerts.some((a) => a.category === 'overdue' && a.severity === 'critical'));
  assert.ok(alerts.some((a) => a.category === 'stock' && a.medicationId === 'med-1'));
});

test('buildFriendlyReminderCopy adapts copy to warm vs brief tone', () => {
  const schedule = buildDailySchedule(sampleMeds, [], '2026-11-28', 13 * 60 + 25, baseSettings);
  const dueItem = schedule.find((i) => i.slot.id === 's2a')!;
  const warmCopy = buildFriendlyReminderCopy(dueItem, 'warm', 'Elena');
  const briefCopy = buildFriendlyReminderCopy(dueItem, 'brief', 'Elena');
  assert.equal(warmCopy.eyebrow, 'Ahora toca');
  assert.notEqual(warmCopy.headline, briefCopy.headline);
});

test('computeAdherenceStats respects historical totals and does not penalize future doses today', () => {
  // Reference at 08:15 (before 09:00, 13:30, 21:00) with 1 taken early today + 1 taken yesterday
  const ref = new Date(2026, 10, 28, 8, 15, 0);
  const logs = [
    {
      id: 'l-today',
      dateKey: '2026-11-28',
      medicationId: 'med-1',
      scheduleId: 's1',
      scheduledTime: '09:00',
      status: 'taken' as const,
      actedAt: ref.toISOString(),
      actedBy: 'patient' as const,
    },
    {
      id: 'l-yest',
      dateKey: '2026-11-27',
      medicationId: 'med-1',
      scheduleId: 's1',
      scheduledTime: '09:00',
      status: 'taken' as const,
      actedAt: ref.toISOString(),
      actedBy: 'patient' as const,
    },
  ];
  const stats = computeAdherenceStats(sampleMeds, logs, ref);
  assert.equal(stats.days.length, 7);
  assert.equal(stats.days[6].dayLabel, 'Hoy');
  assert.equal(stats.days[6].rate, 100);
  assert.equal(stats.days[5].rate, 100);
});

test('validateMedicationForm rejects invalid inputs and accepts complete inputs', () => {
  const invalid = validateMedicationForm({
    name: '',
    strength: '',
    dosageLabel: '',
    unitsPerDose: 0,
    unitName: 'pastillas',
    shape: 'round',
    color: 'teal',
    stock: -5,
    lowStockDays: 0,
    schedules: [],
    caregiverNotes: '',
  });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.name);
  assert.ok(invalid.errors.dosageLabel);
  assert.ok(invalid.errors.stock);
  assert.ok(invalid.errors.schedules);

  const valid = validateMedicationForm({
    name: 'Magnesio',
    strength: '400 mg',
    dosageLabel: '1 cápsula',
    unitsPerDose: 1,
    unitName: 'cápsulas',
    shape: 'capsule',
    color: 'emerald',
    stock: 20,
    lowStockDays: 5,
    schedules: [{ id: 'x1', time: '20:30', cue: 'Con la cena' }],
    caregiverNotes: '',
  });
  assert.equal(valid.valid, true);
});

test('undo, snooze, and skip never create phantom stock when dose was taken at 0 stock', () => {
  const zeroStockState: PillboxState = {
    ...baseState,
    medications: [{ ...sampleMeds[0], stock: 0 }],
  };

  const afterTake = markDoseTaken(zeroStockState, 'med-1', 's1', '2026-11-28', 'patient');
  assert.equal(afterTake.medications[0].stock, 0);
  assert.equal(afterTake.doseLogs[0].deductedUnits, 0);

  const afterUndo = undoDoseAction(afterTake, 'med-1', 's1', '2026-11-28');
  assert.equal(afterUndo.medications[0].stock, 0);

  const afterSnooze = snoozeDose(afterTake, 'med-1', 's1', '2026-11-28', 9 * 60, 15);
  assert.equal(afterSnooze.medications[0].stock, 0);

  const afterSkip = markDoseSkipped(afterTake, 'med-1', 's1', '2026-11-28');
  assert.equal(afterSkip.medications[0].stock, 0);
});

test('upcoming reminder copy keeps eyebrow clean without duplicating clock time', () => {
  const schedule = buildDailySchedule(sampleMeds, [], '2026-11-28', 8 * 60, baseSettings);
  const upcomingItem = schedule.find((i) => i.slot.id === 's2b')!;
  const warmCopy = buildFriendlyReminderCopy(upcomingItem, 'warm', 'Elena');
  assert.equal(warmCopy.eyebrow, 'Próxima toma');
  assert.equal(warmCopy.eyebrow.includes('21:00'), false);
});
