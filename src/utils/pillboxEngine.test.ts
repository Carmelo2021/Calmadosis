import test from 'node:test';
import assert from 'node:assert/strict';
import {
  adjustMedicationStockExact,
  buildDailySchedule,
  buildFriendlyReminderCopy,
  buildPharmacyRefillList,
  calculateStockProjection,
  computeAdherenceStats,
  computeSmartAlerts,
  formatPharmacyRefillWhatsApp,
  generateIntervalSchedules,
  getFocalDose,
  isMedicationScheduledOnDate,
  markAlarmDismissed,
  markDoseSkipped,
  markDoseTaken,
  recordPrnDose,
  restockMedication,
  setMedicationRefillStatus,
  snoozeDose,
  toggleMedicationActive,
  undoDoseAction,
  validateMedicationForm,
} from './pillboxEngine';
import { detectMedicationInteractions } from './interactionsEngine';
import {
  buildClinicalReportData,
  buildPrintableClinicalReportHtml,
  formatClinicalReportText,
} from './reportExporter';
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

test('CASE 1 — patient forgets medication: escalates due -> overdue caregiver alert -> observer escalation -> late take deducts once', () => {
  const settings: ReminderSettings = {
    ...baseSettings,
    escalationMinutes: 45,
    notifyObserversOnMissed: true,
  };
  const dateKey = '2026-11-28';

  // 09:05 (+5 min): due, not overdue yet
  const at0905 = buildDailySchedule(sampleMeds, [], dateKey, 9 * 60 + 5, settings);
  assert.equal(at0905.find((i) => i.slot.id === 's1')?.status, 'due');
  const alerts0905 = computeSmartAlerts(
    sampleMeds,
    at0905,
    'Elena',
    new Date(2026, 10, 28, 9, 5),
    settings
  );
  assert.equal(alerts0905.some((a) => a.category === 'overdue'), false);

  // 09:50 (+50 min > 45 min): overdue critical caregiver alert, not yet observer-escalated (< 60 min)
  const at0950 = buildDailySchedule(sampleMeds, [], dateKey, 9 * 60 + 50, settings);
  assert.equal(at0950.find((i) => i.slot.id === 's1')?.status, 'overdue');
  const alerts0950 = computeSmartAlerts(
    sampleMeds,
    at0950,
    'Elena',
    new Date(2026, 10, 28, 9, 50),
    settings
  );
  const overdueCaregiver = alerts0950.find((a) => a.category === 'overdue' && a.scheduleId === 's1');
  assert.ok(overdueCaregiver);
  assert.equal(overdueCaregiver.severity, 'critical');
  assert.equal(overdueCaregiver.escalateToObservers, false);

  // 10:05 (+65 min >= 45 + 15): escalates to observers as well
  const at1005 = buildDailySchedule(sampleMeds, [], dateKey, 10 * 60 + 5, settings);
  const alerts1005 = computeSmartAlerts(
    sampleMeds,
    at1005,
    'Elena',
    new Date(2026, 10, 28, 10, 5),
    settings
  );
  const overdueObservers = alerts1005.find((a) => a.category === 'overdue' && a.scheduleId === 's1');
  assert.equal(overdueObservers?.escalateToObservers, true);

  // Patient finally takes late dose: stock deducts once and overdue alert clears
  const afterLateTake = markDoseTaken(
    baseState,
    'med-1',
    's1',
    dateKey,
    'patient',
    new Date(2026, 10, 28, 10, 10)
  );
  assert.equal(afterLateTake.medications[0].stock, 2);
  const afterSchedule = buildDailySchedule(
    afterLateTake.medications,
    afterLateTake.doseLogs,
    dateKey,
    10 * 60 + 10,
    settings
  );
  const afterAlerts = computeSmartAlerts(
    afterLateTake.medications,
    afterSchedule,
    'Elena',
    new Date(2026, 10, 28, 10, 10),
    settings,
    afterLateTake.activity
  );
  assert.equal(afterAlerts.some((a) => a.category === 'overdue' && a.scheduleId === 's1'), false);
});

test('CASE 2 — patient silences/disables alarm without taking: dose stays pending, stock untouched, immediate critical escalation fires', () => {
  const dateKey = '2026-11-28';
  const at0902 = new Date(2026, 10, 28, 9, 2);
  const settings: ReminderSettings = {
    ...baseSettings,
    escalationMinutes: 45,
    notifyObserversOnMissed: true,
  };

  // Patient dismisses active alarm at 09:02 without pressing "Ya la tomé"
  const afterDismiss = markAlarmDismissed(baseState, 'med-1', 's1', dateKey, at0902);

  // Stock MUST NOT be deducted and no 'taken' log created
  assert.equal(afterDismiss.medications[0].stock, 3);
  assert.equal(afterDismiss.doseLogs.length, 0);
  assert.ok(afterDismiss.activity.some((e) => e.type === 'alarm_dismissed' && e.medicationId === 'med-1'));

  // Dose remains 'due' and immediately triggers critical 'alarm_dismissed' alert (even before 45 min!)
  const schedule = buildDailySchedule(
    afterDismiss.medications,
    afterDismiss.doseLogs,
    dateKey,
    9 * 60 + 2,
    settings
  );
  assert.equal(schedule.find((i) => i.slot.id === 's1')?.status, 'due');

  const alerts = computeSmartAlerts(
    afterDismiss.medications,
    schedule,
    'Elena',
    at0902,
    settings,
    afterDismiss.activity
  );
  const dismissedAlert = alerts.find((a) => a.category === 'alarm_dismissed' && a.scheduleId === 's1');
  assert.ok(dismissedAlert);
  assert.equal(dismissedAlert.severity, 'critical');
  assert.equal(dismissedAlert.escalateToObservers, true);

  // Once caregiver verifies and confirms the dose, the alarm_dismissed alert clears
  const resolved = markDoseTaken(afterDismiss, 'med-1', 's1', dateKey, 'caregiver', new Date(2026, 10, 28, 9, 10));
  const resolvedSchedule = buildDailySchedule(
    resolved.medications,
    resolved.doseLogs,
    dateKey,
    9 * 60 + 10,
    settings
  );
  const resolvedAlerts = computeSmartAlerts(
    resolved.medications,
    resolvedSchedule,
    'Elena',
    new Date(2026, 10, 28, 9, 10),
    settings,
    resolved.activity
  );
  assert.equal(resolvedAlerts.some((a) => a.category === 'alarm_dismissed'), false);
});

test('complex schedules (specific_days, every_n_days, interval, prn cap) and stock projection work accurately', () => {
  // Monday=1, Wednesday=3, Friday=5 (2026-12-07 is Monday, 2026-12-08 is Tuesday)
  const monWedFri: Medication = {
    ...sampleMeds[0],
    id: 'med-mwf',
    frequencyType: 'specific_days',
    daysOfWeek: [1, 3, 5],
    stock: 9,
  };
  assert.equal(isMedicationScheduledOnDate(monWedFri, '2026-12-07'), true);
  assert.equal(isMedicationScheduledOnDate(monWedFri, '2026-12-08'), false);
  const mwfProj = calculateStockProjection(monWedFri);
  assert.ok(mwfProj.dailyConsumption > 0.4 && mwfProj.dailyConsumption < 0.45);
  assert.equal(mwfProj.daysRemaining, 20);

  // Every 2 days anchored at 2026-12-01
  const altDays: Medication = {
    ...sampleMeds[0],
    id: 'med-alt',
    frequencyType: 'every_n_days',
    intervalDays: 2,
    startDateKey: '2026-12-01',
    stock: 10,
  };
  assert.equal(isMedicationScheduledOnDate(altDays, '2026-12-01'), true);
  assert.equal(isMedicationScheduledOnDate(altDays, '2026-12-02'), false);
  assert.equal(isMedicationScheduledOnDate(altDays, '2026-12-03'), true);

  // Interval generator every 8 hours
  const slots8h = generateIntervalSchedules('08:00', 8, 'Con agua');
  assert.deepEqual(
    slots8h.map((s) => s.time),
    ['00:00', '08:00', '16:00']
  );

  // PRN safety daily cap
  const prnMed: Medication = {
    ...sampleMeds[0],
    id: 'med-prn',
    name: 'Paracetamol',
    frequencyType: 'prn',
    schedules: [],
    maxDailyUnits: 2,
    stock: 10,
  };
  const prnState: PillboxState = { ...baseState, medications: [prnMed] };
  const first = recordPrnDose(prnState, 'med-prn', '2026-12-07', 'patient');
  assert.equal(first.blockedByCap, false);
  assert.equal(first.state.medications[0].stock, 9);

  const second = recordPrnDose(first.state, 'med-prn', '2026-12-07', 'patient');
  assert.equal(second.blockedByCap, false);
  assert.equal(second.state.medications[0].stock, 8);

  // 3rd attempt blocked by maxDailyUnits=2
  const third = recordPrnDose(second.state, 'med-prn', '2026-12-07', 'patient');
  assert.equal(third.blockedByCap, true);
  assert.equal(third.state.medications[0].stock, 8);
});

test('refills, expiration alerts, exact physical count, pause, interactions, and clinical report work end-to-end', () => {
  const refDate = new Date(2026, 11, 7, 10, 0);
  const expiredMed: Medication = {
    ...sampleMeds[0],
    name: 'Losartán',
    expirationDate: '2026-12-01',
    batchNumber: 'L-01',
  };
  const nsaidMed: Medication = {
    ...sampleMeds[1],
    name: 'Ibuprofeno',
    strength: '400 mg',
  };
  const statinMed: Medication = {
    ...sampleMeds[1],
    id: 'med-statin',
    name: 'Atorvastatina',
    strength: '20 mg',
  };

  let state: PillboxState = {
    ...baseState,
    medications: [expiredMed, nsaidMed, statinMed],
  };

  // Expiry alert + pharmacy list
  const refillList = buildPharmacyRefillList(state.medications, refDate);
  assert.ok(refillList.some((r) => r.medication.id === 'med-1' && r.reason === 'expired'));
  const waText = formatPharmacyRefillWhatsApp(refillList, 'Elena');
  assert.ok(waText.includes('CADUCADO'));

  // Mark ordered -> restock clears ordered & updates expiration
  state = setMedicationRefillStatus(state, 'med-1', 'ordered', refDate);
  assert.equal(state.medications[0].refillStatus, 'ordered');
  state = restockMedication(state, 'med-1', 30, refDate, { expirationDate: '2027-12-01' });
  assert.equal(state.medications[0].refillStatus, 'none');
  assert.equal(state.medications[0].expirationDate, '2027-12-01');

  // Exact physical count adjustment
  state = adjustMedicationStockExact(state, 'med-1', 28, refDate);
  assert.equal(state.medications[0].stock, 28);
  assert.ok(state.activity.some((e) => e.type === 'stock_adjusted'));

  // Interactions (Losartán + Ibuprofeno high, Atorvastatina food caution)
  const interactions = detectMedicationInteractions(state.medications);
  assert.ok(interactions.some((w) => w.severity === 'high' && w.medications.includes('Losartán')));
  assert.ok(interactions.some((w) => w.severity === 'food' && w.medications.includes('Atorvastatina')));

  // Skip with reason + report generation
  state = markDoseSkipped(state, 'med-1', 's1', '2026-12-07', refDate, 'Malestar');
  const report = buildClinicalReportData(state, 7, refDate);
  assert.equal(report.skippedCount, 1);
  assert.equal(report.missedOrSkippedLogs[0].reason, 'Malestar');
  assert.ok(formatClinicalReportText(report).includes('Malestar'));
  assert.ok(buildPrintableClinicalReportHtml(report).includes('Reporte CalmaDosis'));

  // Pause medication removes it from schedule without deleting
  state = toggleMedicationActive(state, 'med-1');
  assert.equal(state.medications[0].active, false);
  assert.equal(isMedicationScheduledOnDate(state.medications[0], '2026-12-07'), false);
});
