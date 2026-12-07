import type { ActivityEvent, DoseLogEntry, Medication, PillboxState } from '../types/pillbox';
import { getDateKey, parseTimeToMinutes } from '../utils/pillboxEngine';

export const STORAGE_KEY = 'calmadosis_state_v1';

export function createSeedState(now: Date = new Date()): PillboxState {
  const todayKey = getDateKey(now);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const medications: Medication[] = [
    {
      id: 'med-losartan',
      name: 'Losartán',
      strength: '50 mg',
      dosageLabel: '1 pastilla',
      unitsPerDose: 1,
      unitName: 'pastillas',
      shape: 'round',
      color: 'teal',
      stock: 3, // Critical stock (3 days left) -> surfaces clearly in Caregiver view
      lowStockDays: 7,
      schedules: [{ id: 'slot-losartan-am', time: '08:30', cue: 'Con el desayuno' }],
      caregiverNotes: 'Control de presión arterial. Comprar caja de 30 en farmacia esta semana.',
      active: true,
    },
    {
      id: 'med-metformina',
      name: 'Metformina',
      strength: '850 mg',
      dosageLabel: '1 pastilla',
      unitsPerDose: 1,
      unitName: 'pastillas',
      shape: 'oval',
      color: 'sky',
      stock: 12, // 6 days left (2/day) -> Low stock warning in Caregiver view
      lowStockDays: 7,
      schedules: [
        { id: 'slot-metformina-md', time: '13:30', cue: 'Con el almuerzo' },
        { id: 'slot-metformina-pm', time: '21:00', cue: 'Con la cena' },
      ],
      caregiverNotes: 'Tomar siempre acompañada de alimento para evitar malestar estomacal.',
      active: true,
    },
    {
      id: 'med-vitamina-d',
      name: 'Vitamina D3',
      strength: '1000 UI',
      dosageLabel: '1 cápsula',
      unitsPerDose: 1,
      unitName: 'cápsulas',
      shape: 'capsule',
      color: 'amber',
      stock: 26,
      lowStockDays: 7,
      schedules: [{ id: 'slot-vitd-tarde', time: '17:30', cue: 'Con un vaso de agua' }],
      caregiverNotes: 'Suplemento diario indicado por medicina interna.',
      active: true,
    },
    {
      id: 'med-atorvastatina',
      name: 'Atorvastatina',
      strength: '20 mg',
      dosageLabel: '1 pastilla',
      unitsPerDose: 1,
      unitName: 'pastillas',
      shape: 'round',
      color: 'rose',
      stock: 21,
      lowStockDays: 7,
      schedules: [{ id: 'slot-atorva-noche', time: '22:30', cue: 'Antes de dormir' }],
      caregiverNotes: 'Mejor absorción por la noche antes de acostarse.',
      active: true,
    },
  ];

  // Build 6 prior days of realistic adherence history
  const doseLogs: DoseLogEntry[] = [];
  const allSlots = medications.flatMap((med) =>
    med.schedules.map((slot) => ({ med, slot }))
  );

  for (let daysAgo = 6; daysAgo >= 1; daysAgo--) {
    const pastDate = new Date(now);
    pastDate.setDate(pastDate.getDate() - daysAgo);
    const pastKey = getDateKey(pastDate);

    allSlots.forEach(({ med, slot }, idx) => {
      // One realistic missed dose 3 days ago so adherence isn't a flat 100%
      const wasSkipped = daysAgo === 3 && idx === 3;
      const [h, m] = slot.time.split(':').map(Number);
      const actionDate = new Date(pastDate);
      actionDate.setHours(h, Math.min(59, m + 6), 0, 0);

      doseLogs.push({
        id: `seed-${pastKey}-${med.id}-${slot.id}`,
        dateKey: pastKey,
        medicationId: med.id,
        scheduleId: slot.id,
        scheduledTime: slot.time,
        status: wasSkipped ? 'skipped' : 'taken',
        actedAt: actionDate.toISOString(),
        actedBy: wasSkipped ? 'caregiver' : 'patient',
      });
    });
  }

  // For today, mark doses that happened more than 90 minutes ago as already taken,
  // leaving recent/current and upcoming doses ready to interact with.
  for (const { med, slot } of allSlots) {
    const slotMinutes = parseTimeToMinutes(slot.time);
    if (nowMinutes - slotMinutes > 90) {
      const actionDate = new Date(now);
      const [h, m] = slot.time.split(':').map(Number);
      actionDate.setHours(h, Math.min(59, m + 5), 0, 0);
      doseLogs.push({
        id: `seed-${todayKey}-${med.id}-${slot.id}`,
        dateKey: todayKey,
        medicationId: med.id,
        scheduleId: slot.id,
        scheduledTime: slot.time,
        status: 'taken',
        actedAt: actionDate.toISOString(),
        actedBy: 'patient',
      });
    }
  }

  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  yesterday.setHours(18, 15, 0, 0);

  const twoDaysAgo = new Date(now);
  twoDaysAgo.setDate(twoDaysAgo.getDate() - 2);
  twoDaysAgo.setHours(11, 20, 0, 0);

  const activity: ActivityEvent[] = [
    {
      id: 'seed-evt-1',
      timestamp: yesterday.toISOString(),
      type: 'taken',
      medicationId: 'med-atorvastatina',
      medicationName: 'Atorvastatina 20 mg',
      detail: 'Confirmada por Margarita (toma de las 22:30)',
      actor: 'patient',
    },
    {
      id: 'seed-evt-2',
      timestamp: twoDaysAgo.toISOString(),
      type: 'restock',
      medicationId: 'med-vitamina-d',
      medicationName: 'Vitamina D3 1000 UI',
      detail: 'Reposición de +30 cápsulas (botiquín total: 28)',
      actor: 'caregiver',
    },
  ];

  return {
    medications,
    doseLogs,
    activity,
    reminderSettings: {
      tone: 'warm',
      snoozeMinutes: 15,
      escalationMinutes: 45,
      soundEnabled: true,
      preReminderMinutes: 25,
    },
    profile: {
      patientName: 'Margarita',
      caregiverName: 'Sofía',
      caregiverPin: '',
    },
  };
}

export function loadPillboxState(): PillboxState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createSeedState();
    const parsed = JSON.parse(raw) as Partial<PillboxState>;
    if (!parsed || !Array.isArray(parsed.medications) || !parsed.reminderSettings || !parsed.profile) {
      return createSeedState();
    }
    const migratedProfile =
      parsed.profile.patientName === 'Elena'
        ? { ...parsed.profile, patientName: 'Margarita' }
        : parsed.profile;
    return {
      medications: parsed.medications,
      doseLogs: Array.isArray(parsed.doseLogs) ? parsed.doseLogs : [],
      activity: Array.isArray(parsed.activity) ? parsed.activity : [],
      reminderSettings: parsed.reminderSettings,
      profile: migratedProfile,
    };
  } catch {
    return createSeedState();
  }
}

export function savePillboxState(state: PillboxState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota issues
  }
}
