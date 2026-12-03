import type {
  ActivityEvent,
  ComputedDoseStatus,
  DailyAdherencePoint,
  DayBucket,
  DoseLogEntry,
  Medication,
  MedicationFormInput,
  PillboxState,
  ReminderSettings,
  ReminderTone,
  ScheduledDoseItem,
  SmartAlert,
  StockHealth,
  StockProjection,
} from '../types/pillbox';

export function getDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function parseTimeToMinutes(time: string): number {
  const [hStr, mStr] = time.split(':');
  const hours = Number.parseInt(hStr ?? '0', 10);
  const minutes = Number.parseInt(mStr ?? '0', 10);
  if (Number.isNaN(hours) || Number.isNaN(minutes)) {
    return 0;
  }
  return Math.max(0, Math.min(23, hours)) * 60 + Math.max(0, Math.min(59, minutes));
}

export function formatMinutesToTime(totalMinutes: number): string {
  const normalized = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function getDayBucket(minutes: number): DayBucket {
  if (minutes < 12 * 60) return 'morning';
  if (minutes < 15 * 60) return 'midday';
  if (minutes < 20 * 60) return 'afternoon';
  return 'night';
}

export function getDayBucketLabel(bucket: DayBucket): string {
  switch (bucket) {
    case 'morning':
      return 'Mañana';
    case 'midday':
      return 'Mediodía';
    case 'afternoon':
      return 'Tarde';
    case 'night':
      return 'Noche';
  }
}

export function getPatientGreeting(hour: number, patientName: string): string {
  const cleanName = patientName.trim() || 'Hola';
  if (hour >= 5 && hour < 12) return `Buenos días, ${cleanName}`;
  if (hour >= 12 && hour < 20) return `Buenas tardes, ${cleanName}`;
  return `Buenas noches, ${cleanName}`;
}

export function formatFriendlyDate(date: Date): string {
  const formatted = new Intl.DateTimeFormat('es-ES', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(date);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

export function buildDailySchedule(
  medications: Medication[],
  doseLogs: DoseLogEntry[],
  dateKey: string,
  nowMinutes: number,
  settings: ReminderSettings
): ScheduledDoseItem[] {
  const logIndex = new Map<string, DoseLogEntry>();
  for (const log of doseLogs) {
    if (log.dateKey === dateKey) {
      logIndex.set(`${log.medicationId}::${log.scheduleId}`, log);
    }
  }

  const items: ScheduledDoseItem[] = [];

  for (const medication of medications) {
    if (!medication.active) continue;
    for (const slot of medication.schedules) {
      const key = `${medication.id}::${slot.id}`;
      const scheduledMinutes = parseTimeToMinutes(slot.time);
      const minutesDelta = nowMinutes - scheduledMinutes;
      const log = logIndex.get(key);

      let status: ComputedDoseStatus = 'upcoming';
      let snoozedUntilLabel: string | undefined;

      if (log?.status === 'taken') {
        status = 'taken';
      } else if (log?.status === 'skipped') {
        status = 'skipped';
      } else if (log?.status === 'snoozed' && typeof log.snoozedUntilMinutes === 'number') {
        if (nowMinutes < log.snoozedUntilMinutes) {
          status = 'snoozed';
          snoozedUntilLabel = formatMinutesToTime(log.snoozedUntilMinutes);
        } else {
          // Snooze window elapsed -> becomes active due again (or overdue if past escalation)
          status = minutesDelta >= settings.escalationMinutes ? 'overdue' : 'due';
        }
      } else {
        if (minutesDelta >= settings.escalationMinutes) {
          status = 'overdue';
        } else if (minutesDelta >= -settings.preReminderMinutes) {
          status = 'due';
        } else {
          status = 'upcoming';
        }
      }

      items.push({
        key,
        medication,
        slot,
        scheduledMinutes,
        bucket: getDayBucket(scheduledMinutes),
        status,
        log,
        minutesDelta,
        snoozedUntilLabel,
      });
    }
  }

  return items.sort((a, b) => {
    if (a.scheduledMinutes !== b.scheduledMinutes) {
      return a.scheduledMinutes - b.scheduledMinutes;
    }
    return a.medication.name.localeCompare(b.medication.name, 'es');
  });
}

export function getFocalDose(items: ScheduledDoseItem[]): ScheduledDoseItem | null {
  const dueNow = items.find((item) => item.status === 'due');
  if (dueNow) return dueNow;

  const overdue = items.find((item) => item.status === 'overdue');
  if (overdue) return overdue;

  const snoozed = items.find((item) => item.status === 'snoozed');
  if (snoozed) return snoozed;

  const upcoming = items.find((item) => item.status === 'upcoming');
  if (upcoming) return upcoming;

  return null;
}

export function buildFriendlyReminderCopy(
  item: ScheduledDoseItem,
  tone: ReminderTone,
  patientName: string
): { eyebrow: string; headline: string; helper: string } {
  const name = patientName.trim() || 'amigo';
  const cueText = item.slot.cue.trim();

  if (item.status === 'due') {
    return tone === 'warm'
      ? {
          eyebrow: 'Ahora toca',
          headline: `Es momento de tu ${item.medication.name}`,
          helper: cueText
            ? 'Tómala con calma y confírmala aquí cuando termines.'
            : 'Tómala con un vaso de agua y confírmala con el botón de abajo.',
        }
      : {
          eyebrow: 'Toma actual',
          headline: `${item.medication.name} · ${item.slot.time}`,
          helper: 'Confirma cuando hayas tomado esta dosis.',
        };
  }

  if (item.status === 'overdue') {
    return tone === 'warm'
      ? {
          eyebrow: 'Recordatorio amable',
          headline: `${name}, aún tienes pendiente ${item.medication.name}`,
          helper: `Estaba prevista para las ${item.slot.time}. Sin prisas, puedes tomarla ahora y confirmarla aquí.`,
        }
      : {
          eyebrow: 'Pendiente',
          headline: `${item.medication.name} (${item.slot.time})`,
          helper: 'Toma pendiente de confirmación.',
        };
  }

  if (item.status === 'snoozed') {
    const resumeTime = item.snoozedUntilLabel ?? item.slot.time;
    return tone === 'warm'
      ? {
          eyebrow: 'Pospuesta con calma',
          headline: `Te volveré a avisar a las ${resumeTime}`,
          helper: `Si ya tomaste ${item.medication.name}, puedes confirmarla en cualquier momento.`,
        }
      : {
          eyebrow: `Recordatorio a las ${resumeTime}`,
          headline: `${item.medication.name}`,
          helper: 'Pospuesta temporalmente.',
        };
  }

  // Upcoming
  return tone === 'warm'
    ? {
        eyebrow: `Próxima toma · ${item.slot.time}`,
        headline: `Luego toca ${item.medication.name}`,
        helper: 'Te avisaremos suavemente cuando llegue la hora.',
      }
    : {
        eyebrow: `Siguiente · ${item.slot.time}`,
        headline: `${item.medication.name}`,
        helper: 'Programada para más tarde.',
      };
}

export function calculateStockProjection(
  medication: Medication,
  referenceDate: Date = new Date()
): StockProjection {
  const activeSlots = medication.active ? medication.schedules.length : 0;
  const dailyConsumption = Math.max(0, activeSlots * medication.unitsPerDose);

  if (dailyConsumption === 0) {
    return {
      medicationId: medication.id,
      dailyConsumption: 0,
      daysRemaining: Number.POSITIVE_INFINITY,
      health: medication.stock <= 0 ? 'critical' : 'ok',
      depletionDateLabel: 'Sin consumo diario',
    };
  }

  const daysRemaining = Math.floor(medication.stock / dailyConsumption);
  let health: StockHealth = 'ok';
  if (medication.stock <= 0 || daysRemaining <= 3) {
    health = 'critical';
  } else if (daysRemaining <= medication.lowStockDays) {
    health = 'low';
  }

  const depletionDate = new Date(referenceDate);
  depletionDate.setDate(depletionDate.getDate() + daysRemaining);
  const depletionDateLabel =
    medication.stock <= 0
      ? 'Agotado'
      : new Intl.DateTimeFormat('es-ES', {
          day: 'numeric',
          month: 'short',
        }).format(depletionDate);

  return {
    medicationId: medication.id,
    dailyConsumption,
    daysRemaining,
    health,
    depletionDateLabel,
  };
}

export function computeSmartAlerts(
  medications: Medication[],
  todaySchedule: ScheduledDoseItem[],
  patientName: string,
  referenceDate: Date = new Date()
): SmartAlert[] {
  const alerts: SmartAlert[] = [];
  const cleanPatient = patientName.trim() || 'El paciente';

  // 1. Overdue dose escalations
  for (const item of todaySchedule) {
    if (item.status === 'overdue') {
      alerts.push({
        id: `overdue-${item.key}`,
        category: 'overdue',
        severity: 'critical',
        medicationId: item.medication.id,
        scheduleId: item.slot.id,
        title: `Toma pendiente: ${item.medication.name}`,
        description: `Programada para las ${item.slot.time} (${item.minutesDelta} min sin confirmar por ${cleanPatient}).`,
        actionLabel: 'Enviar recordatorio',
      });
    }
  }

  // 2. Stock depletion alerts
  for (const med of medications) {
    if (!med.active) continue;
    const projection = calculateStockProjection(med, referenceDate);
    if (projection.health === 'critical') {
      const daysCopy =
        med.stock <= 0
          ? 'Sin existencias disponibles.'
          : `Quedan ${med.stock} ${med.unitName} (${projection.daysRemaining} ${
              projection.daysRemaining === 1 ? 'día' : 'días'
            } de tratamiento · agota ${projection.depletionDateLabel}).`;
      alerts.push({
        id: `stock-${med.id}`,
        category: 'stock',
        severity: 'critical',
        medicationId: med.id,
        title: `Botiquín crítico: ${med.name} ${med.strength}`,
        description: daysCopy,
        actionLabel: 'Reponer botiquín',
      });
    } else if (projection.health === 'low') {
      alerts.push({
        id: `stock-${med.id}`,
        category: 'stock',
        severity: 'warning',
        medicationId: med.id,
        title: `Botiquín bajo: ${med.name} ${med.strength}`,
        description: `Quedan ${med.stock} ${med.unitName} (${projection.daysRemaining} días · agota ${projection.depletionDateLabel}).`,
        actionLabel: 'Reponer botiquín',
      });
    }
  }

  // 3. Snoozed dose informational notice
  for (const item of todaySchedule) {
    if (item.status === 'snoozed') {
      alerts.push({
        id: `snoozed-${item.key}`,
        category: 'snoozed',
        severity: 'info',
        medicationId: item.medication.id,
        scheduleId: item.slot.id,
        title: `Toma pospuesta: ${item.medication.name}`,
        description: `${cleanPatient} pidió un nuevo recordatorio a las ${item.snoozedUntilLabel}.`,
        actionLabel: 'Confirmar toma',
      });
    }
  }

  const weight: Record<SmartAlert['severity'], number> = {
    critical: 0,
    warning: 1,
    info: 2,
  };

  return alerts.sort((a, b) => weight[a.severity] - weight[b.severity]);
}

export function markDoseTaken(
  state: PillboxState,
  medicationId: string,
  scheduleId: string,
  dateKey: string,
  actor: 'patient' | 'caregiver',
  now: Date = new Date()
): PillboxState {
  const medication = state.medications.find((m) => m.id === medicationId);
  if (!medication) return state;

  const slot = medication.schedules.find((s) => s.id === scheduleId);
  if (!slot) return state;

  const existing = state.doseLogs.find(
    (l) => l.dateKey === dateKey && l.medicationId === medicationId && l.scheduleId === scheduleId
  );

  // Avoid double-deducting if already taken
  if (existing?.status === 'taken') {
    return state;
  }

  const actualDeducted = Math.min(medication.stock, medication.unitsPerDose);

  const nextMedications = state.medications.map((m) =>
    m.id === medicationId
      ? { ...m, stock: Math.max(0, m.stock - actualDeducted) }
      : m
  );

  const nextLog: DoseLogEntry = {
    id: existing?.id ?? `log-${dateKey}-${medicationId}-${scheduleId}`,
    dateKey,
    medicationId,
    scheduleId,
    scheduledTime: slot.time,
    status: 'taken',
    actedAt: now.toISOString(),
    actedBy: actor,
    deductedUnits: actualDeducted,
  };

  const nextLogs = existing
    ? state.doseLogs.map((l) => (l.id === existing.id ? nextLog : l))
    : [nextLog, ...state.doseLogs];

  const event: ActivityEvent = {
    id: `evt-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: now.toISOString(),
    type: 'taken',
    medicationId,
    medicationName: `${medication.name} ${medication.strength}`.trim(),
    detail:
      actor === 'patient'
        ? `Confirmada por ${state.profile.patientName} (toma de las ${slot.time})`
        : `Registrada por ${state.profile.caregiverName} (toma de las ${slot.time})`,
    actor,
  };

  return {
    ...state,
    medications: nextMedications,
    doseLogs: nextLogs,
    activity: [event, ...state.activity].slice(0, 80),
  };
}

export function undoDoseAction(
  state: PillboxState,
  medicationId: string,
  scheduleId: string,
  dateKey: string
): PillboxState {
  const existing = state.doseLogs.find(
    (l) => l.dateKey === dateKey && l.medicationId === medicationId && l.scheduleId === scheduleId
  );
  if (!existing) return state;

  const shouldRestoreStock = existing.status === 'taken';
  const nextMedications = shouldRestoreStock
    ? state.medications.map((m) =>
        m.id === medicationId
          ? { ...m, stock: m.stock + (existing.deductedUnits ?? m.unitsPerDose) }
          : m
      )
    : state.medications;

  const nextLogs = state.doseLogs.filter((l) => l.id !== existing.id);

  return {
    ...state,
    medications: nextMedications,
    doseLogs: nextLogs,
  };
}

export function snoozeDose(
  state: PillboxState,
  medicationId: string,
  scheduleId: string,
  dateKey: string,
  nowMinutes: number,
  snoozeMinutes: number,
  now: Date = new Date()
): PillboxState {
  const medication = state.medications.find((m) => m.id === medicationId);
  if (!medication) return state;
  const slot = medication.schedules.find((s) => s.id === scheduleId);
  if (!slot) return state;

  const snoozedUntilMinutes = Math.min(23 * 60 + 59, nowMinutes + snoozeMinutes);
  const existing = state.doseLogs.find(
    (l) => l.dateKey === dateKey && l.medicationId === medicationId && l.scheduleId === scheduleId
  );

  // If previously taken, restore stock before changing to snoozed
  const nextMedications =
    existing?.status === 'taken'
      ? state.medications.map((m) =>
          m.id === medicationId ? { ...m, stock: m.stock + m.unitsPerDose } : m
        )
      : state.medications;

  const nextLog: DoseLogEntry = {
    id: existing?.id ?? `log-${dateKey}-${medicationId}-${scheduleId}`,
    dateKey,
    medicationId,
    scheduleId,
    scheduledTime: slot.time,
    status: 'snoozed',
    actedAt: now.toISOString(),
    actedBy: 'patient',
    snoozedUntilMinutes,
  };

  const nextLogs = existing
    ? state.doseLogs.map((l) => (l.id === existing.id ? nextLog : l))
    : [nextLog, ...state.doseLogs];

  const event: ActivityEvent = {
    id: `evt-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: now.toISOString(),
    type: 'snoozed',
    medicationId,
    medicationName: `${medication.name} ${medication.strength}`.trim(),
    detail: `Pospuesta ${snoozeMinutes} min (nuevo aviso a las ${formatMinutesToTime(
      snoozedUntilMinutes
    )})`,
    actor: 'patient',
  };

  return {
    ...state,
    medications: nextMedications,
    doseLogs: nextLogs,
    activity: [event, ...state.activity].slice(0, 80),
  };
}

export function markDoseSkipped(
  state: PillboxState,
  medicationId: string,
  scheduleId: string,
  dateKey: string,
  now: Date = new Date()
): PillboxState {
  const medication = state.medications.find((m) => m.id === medicationId);
  if (!medication) return state;
  const slot = medication.schedules.find((s) => s.id === scheduleId);
  if (!slot) return state;

  const existing = state.doseLogs.find(
    (l) => l.dateKey === dateKey && l.medicationId === medicationId && l.scheduleId === scheduleId
  );

  const nextMedications =
    existing?.status === 'taken'
      ? state.medications.map((m) =>
          m.id === medicationId ? { ...m, stock: m.stock + m.unitsPerDose } : m
        )
      : state.medications;

  const nextLog: DoseLogEntry = {
    id: existing?.id ?? `log-${dateKey}-${medicationId}-${scheduleId}`,
    dateKey,
    medicationId,
    scheduleId,
    scheduledTime: slot.time,
    status: 'skipped',
    actedAt: now.toISOString(),
    actedBy: 'caregiver',
  };

  const nextLogs = existing
    ? state.doseLogs.map((l) => (l.id === existing.id ? nextLog : l))
    : [nextLog, ...state.doseLogs];

  const event: ActivityEvent = {
    id: `evt-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: now.toISOString(),
    type: 'skipped',
    medicationId,
    medicationName: `${medication.name} ${medication.strength}`.trim(),
    detail: `Toma de las ${slot.time} marcada como omitida por ${state.profile.caregiverName}`,
    actor: 'caregiver',
  };

  return {
    ...state,
    medications: nextMedications,
    doseLogs: nextLogs,
    activity: [event, ...state.activity].slice(0, 80),
  };
}

export function restockMedication(
  state: PillboxState,
  medicationId: string,
  addedUnits: number,
  now: Date = new Date()
): PillboxState {
  if (!Number.isFinite(addedUnits) || addedUnits <= 0) return state;
  const amount = Math.round(addedUnits);
  const medication = state.medications.find((m) => m.id === medicationId);
  if (!medication) return state;

  const nextStock = medication.stock + amount;
  const nextMedications = state.medications.map((m) =>
    m.id === medicationId ? { ...m, stock: nextStock } : m
  );

  const event: ActivityEvent = {
    id: `evt-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: now.toISOString(),
    type: 'restock',
    medicationId,
    medicationName: `${medication.name} ${medication.strength}`.trim(),
    detail: `Reposición de +${amount} ${medication.unitName} (botiquín total: ${nextStock})`,
    actor: 'caregiver',
  };

  return {
    ...state,
    medications: nextMedications,
    activity: [event, ...state.activity].slice(0, 80),
  };
}

export function computeAdherenceStats(
  medications: Medication[],
  doseLogs: DoseLogEntry[],
  referenceDate: Date = new Date()
): { overallRate: number; days: DailyAdherencePoint[] } {
  const activeSlots = medications
    .filter((m) => m.active)
    .flatMap((m) => m.schedules.map((s) => parseTimeToMinutes(s.time)));
  const dailyExpected = activeSlots.length;
  const nowMinutes = referenceDate.getHours() * 60 + referenceDate.getMinutes();

  const days: DailyAdherencePoint[] = [];
  let sumTaken = 0;
  let sumTotal = 0;

  for (let offset = 6; offset >= 0; offset--) {
    const d = new Date(referenceDate);
    d.setDate(d.getDate() - offset);
    const key = getDateKey(d);
    const dayLogs = doseLogs.filter((l) => l.dateKey === key);
    const taken = dayLogs.filter((l) => l.status === 'taken').length;

    let total: number;
    if (offset === 0) {
      // Today: only count doses already elapsed or already acted on so upcoming evening doses don't penalize morning adherence
      const elapsedToday = activeSlots.filter((mins) => mins <= nowMinutes).length;
      const actedToday = dayLogs.filter(
        (l) => l.status === 'taken' || l.status === 'skipped'
      ).length;
      total = Math.max(elapsedToday, actedToday);
    } else {
      // Past days: respect historical log count so adding a new medication today never penalizes past days
      const completedHistory = dayLogs.filter(
        (l) => l.status === 'taken' || l.status === 'skipped'
      ).length;
      total = completedHistory > 0 ? completedHistory : dailyExpected;
    }

    const rate = total > 0 ? Math.round((taken / total) * 100) : 100;

    sumTaken += taken;
    sumTotal += total;

    const rawLabel = new Intl.DateTimeFormat('es-ES', { weekday: 'short' }).format(d);
    const dayLabel =
      offset === 0 ? 'Hoy' : rawLabel.charAt(0).toUpperCase() + rawLabel.slice(1, 3);

    days.push({
      dateKey: key,
      dayLabel,
      taken,
      total,
      rate,
    });
  }

  const overallRate = sumTotal > 0 ? Math.round((sumTaken / sumTotal) * 100) : 100;
  return { overallRate, days };
}

export interface MedicationValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}

export function validateMedicationForm(input: MedicationFormInput): MedicationValidationResult {
  const errors: Record<string, string> = {};

  if (!input.name.trim()) {
    errors.name = 'Ingresa el nombre del medicamento.';
  }
  if (!input.dosageLabel.trim()) {
    errors.dosageLabel = 'Indica la dosis visible para el paciente (ej. 1 pastilla).';
  }
  if (!Number.isFinite(input.unitsPerDose) || input.unitsPerDose < 1) {
    errors.unitsPerDose = 'Las unidades por toma deben ser al menos 1.';
  }
  if (!Number.isFinite(input.stock) || input.stock < 0) {
    errors.stock = 'La cantidad inicial en el botiquín no puede ser negativa.';
  }
  if (!Number.isFinite(input.lowStockDays) || input.lowStockDays < 1) {
    errors.lowStockDays = 'El aviso de botiquín bajo debe ser de al menos 1 día.';
  }
  if (!input.schedules || input.schedules.length === 0) {
    errors.schedules = 'Agrega al menos un horario diario.';
  } else {
    const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;
    const hasInvalidTime = input.schedules.some((slot) => !timeRegex.test(slot.time));
    if (hasInvalidTime) {
      errors.schedules = 'Todos los horarios deben tener un formato válido (HH:MM).';
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}
