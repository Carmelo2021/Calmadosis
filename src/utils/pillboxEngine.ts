import type {
  ActivityEvent,
  ComputedDoseStatus,
  DailyAdherencePoint,
  DayBucket,
  DoseLogEntry,
  Medication,
  MedicationFormInput,
  MedicationScheduleSlot,
  PharmacyRefillItem,
  PillboxState,
  RefillStatus,
  ReminderSettings,
  ReminderTone,
  ScheduledDoseItem,
  SmartAlert,
  StockHealth,
  StockProjection,
} from '../types/pillbox';

const WEEKDAY_SHORT_ES = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

export function parseDateKey(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map((n) => Number.parseInt(n, 10));
  return new Date(y || 2026, (m || 1) - 1, d || 1, 12, 0, 0);
}

export function diffDaysBetweenKeys(startKey: string, endKey: string): number {
  const a = parseDateKey(startKey);
  const b = parseDateKey(endKey);
  const msPerDay = 24 * 60 * 60 * 1000;
  return Math.round((b.getTime() - a.getTime()) / msPerDay);
}

/**
 * Generates evenly spaced HH:MM slots for 'interval' frequency (e.g. every 6, 8, or 12 hours).
 */
export function generateIntervalSchedules(
  startTime: string,
  intervalHours: number,
  cue = ''
): MedicationScheduleSlot[] {
  const safeHours = Math.max(4, Math.min(24, Math.round(intervalHours || 8)));
  const startMins = parseTimeToMinutes(startTime);
  const count = Math.max(1, Math.floor(24 / safeHours));
  const slots: MedicationScheduleSlot[] = [];
  for (let i = 0; i < count; i++) {
    const mins = (startMins + i * safeHours * 60) % 1440;
    slots.push({
      id: `slot-int-${i}-${mins}`,
      time: formatMinutesToTime(mins),
      cue,
    });
  }
  return slots.sort((a, b) => parseTimeToMinutes(a.time) - parseTimeToMinutes(b.time));
}

export function isMedicationScheduledOnDate(medication: Medication, dateKey: string): boolean {
  if (!medication.active) return false;
  const freq = medication.frequencyType ?? 'daily';
  if (freq === 'prn') return false;
  if (freq === 'daily' || freq === 'interval') return true;
  if (freq === 'specific_days') {
    const days = medication.daysOfWeek ?? [];
    if (days.length === 0) return true;
    const dow = parseDateKey(dateKey).getDay();
    return days.includes(dow);
  }
  if (freq === 'every_n_days') {
    const step = Math.max(2, Math.round(medication.intervalDays ?? 2));
    const anchor = medication.startDateKey ?? dateKey;
    const diff = diffDaysBetweenKeys(anchor, dateKey);
    return diff >= 0 && diff % step === 0;
  }
  return true;
}

export function formatFrequencySummary(medication: Medication): string {
  const freq = medication.frequencyType ?? 'daily';
  switch (freq) {
    case 'daily':
      return 'Todos los días';
    case 'interval':
      return `Cada ${medication.intervalHours ?? 8} horas`;
    case 'every_n_days': {
      const days = medication.intervalDays ?? 2;
      return days === 2 ? 'Días alternos (cada 2 días)' : `Cada ${days} días`;
    }
    case 'specific_days': {
      const days = (medication.daysOfWeek ?? [])
        .filter((d) => d >= 0 && d <= 6)
        .sort((a, b) => a - b);
      if (days.length === 0) return 'Días específicos';
      return days.map((d) => WEEKDAY_SHORT_ES[d]).join(', ');
    }
    case 'prn':
      return medication.maxDailyUnits
        ? `Según necesidad (máx. ${medication.maxDailyUnits}/día)`
        : 'Según necesidad (PRN)';
  }
}

export function getExpirationStatus(
  expirationDate: string | undefined,
  referenceDate: Date = new Date()
): { status: 'none' | 'expired' | 'expiring_soon' | 'ok'; daysUntilExpiry: number | null } {
  if (!expirationDate || !/^\d{4}-\d{2}-\d{2}$/.test(expirationDate)) {
    return { status: 'none', daysUntilExpiry: null };
  }
  const todayKey = getDateKey(referenceDate);
  const days = diffDaysBetweenKeys(todayKey, expirationDate);
  if (days < 0) return { status: 'expired', daysUntilExpiry: days };
  if (days <= 30) return { status: 'expiring_soon', daysUntilExpiry: days };
  return { status: 'ok', daysUntilExpiry: days };
}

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
    if (!isMedicationScheduledOnDate(medication, dateKey)) continue;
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
          helper: cueText ? '' : 'Tómala con un vaso de agua.',
        }
      : {
          eyebrow: 'Ahora toca',
          headline: item.medication.name,
          helper: '',
        };
  }

  if (item.status === 'overdue') {
    return tone === 'warm'
      ? {
          eyebrow: 'Pendiente de hoy',
          headline: `${name}, aún tienes pendiente ${item.medication.name}`,
          helper: `Era a las ${item.slot.time}. Sin prisas, puedes tomarla ahora.`,
        }
      : {
          eyebrow: 'Pendiente',
          headline: item.medication.name,
          helper: `Programada a las ${item.slot.time}.`,
        };
  }

  if (item.status === 'snoozed') {
    const resumeTime = item.snoozedUntilLabel ?? item.slot.time;
    return tone === 'warm'
      ? {
          eyebrow: `Nuevo aviso · ${resumeTime}`,
          headline: `Te avisaremos a las ${resumeTime}`,
          helper: `Si ya tomaste ${item.medication.name}, confírmala aquí.`,
        }
      : {
          eyebrow: `Aviso · ${resumeTime}`,
          headline: item.medication.name,
          helper: 'Pospuesta temporalmente.',
        };
  }

  // Upcoming
  return tone === 'warm'
    ? {
        eyebrow: 'Próxima toma',
        headline: `Luego toca ${item.medication.name}`,
        helper: 'Aún no es la hora. Te avisaremos cuando toque.',
      }
    : {
        eyebrow: 'Próxima toma',
        headline: item.medication.name,
        helper: 'Programada para más tarde.',
      };
}

export function calculateStockProjection(
  medication: Medication,
  referenceDate: Date = new Date()
): StockProjection {
  const freq = medication.frequencyType ?? 'daily';
  if (!medication.active || freq === 'prn') {
    return {
      medicationId: medication.id,
      dailyConsumption: 0,
      daysRemaining: Number.POSITIVE_INFINITY,
      health: medication.stock <= 0 ? 'critical' : 'ok',
      depletionDateLabel: freq === 'prn' ? 'Según necesidad' : 'Pausado',
    };
  }

  const slotsPerScheduledDay = medication.schedules.length;
  let frequencyFactor = 1;
  if (freq === 'specific_days') {
    const daysCount = Math.max(1, (medication.daysOfWeek ?? []).length);
    frequencyFactor = daysCount / 7;
  } else if (freq === 'every_n_days') {
    frequencyFactor = 1 / Math.max(2, medication.intervalDays ?? 2);
  }

  const rawDaily = Math.max(0, slotsPerScheduledDay * medication.unitsPerDose * frequencyFactor);
  const dailyConsumption = Math.round(rawDaily * 100) / 100;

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
  referenceDate: Date = new Date(),
  reminderSettings?: ReminderSettings,
  recentActivity: ActivityEvent[] = []
): SmartAlert[] {
  const alerts: SmartAlert[] = [];
  const cleanPatient = patientName.trim() || 'El paciente';
  const todayKey = getDateKey(referenceDate);
  const escalationThreshold = reminderSettings?.escalationMinutes ?? 45;
  const observerEscalationMinutes = escalationThreshold + 15;
  const notifyObservers = reminderSettings?.notifyObserversOnMissed !== false;

  // 0. Immediate escalation if patient silenced/dismissed an alarm without taking the dose
  const dismissedTodayByMed = new Set(
    recentActivity
      .filter((e) => e.type === 'alarm_dismissed' && e.timestamp.slice(0, 10) === todayKey)
      .map((e) => e.medicationId)
  );

  for (const item of todaySchedule) {
    if (
      item.status !== 'taken' &&
      item.status !== 'skipped' &&
      (Boolean(item.log?.alarmDismissedAt) ||
        (dismissedTodayByMed.has(item.medication.id) &&
          (item.status === 'due' || item.status === 'overdue')))
    ) {
      alerts.push({
        id: `alarm-dismissed-${item.key}`,
        category: 'alarm_dismissed',
        severity: 'critical',
        medicationId: item.medication.id,
        scheduleId: item.slot.id,
        title: `Alarma silenciada sin confirmar: ${item.medication.name}`,
        description: `${cleanPatient} descartó o silenció el aviso de las ${item.slot.time} sin registrar la toma. Conviene verificar por llamada o recordatorio.`,
        actionLabel: 'Enviar recordatorio',
        escalateToObservers: notifyObservers,
      });
    }
  }

  // 1. Overdue / forgotten dose escalations
  for (const item of todaySchedule) {
    if (item.status === 'overdue') {
      const shouldEscalateObservers =
        notifyObservers && item.minutesDelta >= observerEscalationMinutes;
      alerts.push({
        id: `overdue-${item.key}`,
        category: 'overdue',
        severity: 'critical',
        medicationId: item.medication.id,
        scheduleId: item.slot.id,
        title: `Toma pendiente: ${item.medication.name}`,
        description: `Programada para las ${item.slot.time} (${item.minutesDelta} min sin confirmar por ${cleanPatient})${
          shouldEscalateObservers ? ' · Escalado también a observadores.' : '.'
        }`,
        actionLabel: 'Enviar recordatorio',
        escalateToObservers: shouldEscalateObservers,
      });
    }
  }

  // 2. Expiration / caducity alerts
  for (const med of medications) {
    if (!med.active) continue;
    const exp = getExpirationStatus(med.expirationDate, referenceDate);
    if (exp.status === 'expired') {
      alerts.push({
        id: `expiry-${med.id}`,
        category: 'expiry',
        severity: 'critical',
        medicationId: med.id,
        title: `Medicamento caducado: ${med.name} ${med.strength}`,
        description: `Venció el ${med.expirationDate}${
          med.batchNumber ? ` (Lote ${med.batchNumber})` : ''
        }. Retirar y reemplazar antes de administrar.`,
        actionLabel: 'Reponer botiquín',
      });
    } else if (exp.status === 'expiring_soon') {
      alerts.push({
        id: `expiry-${med.id}`,
        category: 'expiry',
        severity: 'warning',
        medicationId: med.id,
        title: `Próximo a vencer: ${med.name} ${med.strength}`,
        description: `Vence en ${exp.daysUntilExpiry} días (${med.expirationDate}). Planifica su reposición.`,
        actionLabel: 'Reponer botiquín',
      });
    }
  }

  // 3. Stock depletion alerts
  for (const med of medications) {
    if (!med.active) continue;
    const projection = calculateStockProjection(med, referenceDate);
    const orderedSuffix = med.refillStatus === 'ordered' ? ' · Pedido en farmacia.' : '';
    if (projection.health === 'critical') {
      const daysCopy =
        med.stock <= 0
          ? `Sin existencias disponibles.${orderedSuffix}`
          : `Quedan ${med.stock} ${med.unitName} (${projection.daysRemaining} ${
              projection.daysRemaining === 1 ? 'día' : 'días'
            } de tratamiento · agota ${projection.depletionDateLabel}).${orderedSuffix}`;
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
        description: `Quedan ${med.stock} ${med.unitName} (${projection.daysRemaining} días · agota ${projection.depletionDateLabel}).${orderedSuffix}`,
        actionLabel: 'Reponer botiquín',
      });
    }
  }

  // 4. Snoozed dose informational notice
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

  // If previously taken, restore exact deducted stock before changing to snoozed
  const nextMedications =
    existing?.status === 'taken'
      ? state.medications.map((m) =>
          m.id === medicationId
            ? { ...m, stock: m.stock + (existing.deductedUnits ?? m.unitsPerDose) }
            : m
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
  now: Date = new Date(),
  skipReason?: string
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
          m.id === medicationId
            ? { ...m, stock: m.stock + (existing.deductedUnits ?? m.unitsPerDose) }
            : m
        )
      : state.medications;

  const cleanedReason = skipReason?.trim() || undefined;
  const nextLog: DoseLogEntry = {
    id: existing?.id ?? `log-${dateKey}-${medicationId}-${scheduleId}`,
    dateKey,
    medicationId,
    scheduleId,
    scheduledTime: slot.time,
    status: 'skipped',
    actedAt: now.toISOString(),
    actedBy: 'caregiver',
    skipReason: cleanedReason,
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
    detail: `Toma de las ${slot.time} marcada como omitida por ${state.profile.caregiverName}${
      cleanedReason ? ` (${cleanedReason})` : ''
    }`,
    actor: 'caregiver',
  };

  return {
    ...state,
    medications: nextMedications,
    doseLogs: nextLogs,
    activity: [event, ...state.activity].slice(0, 80),
  };
}

/**
 * Records when the patient silences/dismisses an active alarm without confirming the dose.
 * Critically: NEVER marks the dose as taken and leaves it pending so caregiver escalation fires.
 */
export function markAlarmDismissed(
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
  if (existing?.status === 'taken' || existing?.status === 'skipped') {
    return state;
  }

  const event: ActivityEvent = {
    id: `evt-dismiss-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: now.toISOString(),
    type: 'alarm_dismissed',
    medicationId,
    medicationName: `${medication.name} ${medication.strength}`.trim(),
    detail: `${state.profile.patientName} silenció o cerró el aviso de las ${slot.time} sin confirmar la toma`,
    actor: 'patient',
  };

  return {
    ...state,
    activity: [event, ...state.activity].slice(0, 80),
  };
}

/**
 * Records an as-needed (PRN) dose while enforcing optional maxDailyUnits safety cap.
 */
export function recordPrnDose(
  state: PillboxState,
  medicationId: string,
  dateKey: string,
  actor: 'patient' | 'caregiver',
  now: Date = new Date()
): { state: PillboxState; blockedByCap: boolean; takenUnitsToday: number } {
  const medication = state.medications.find((m) => m.id === medicationId);
  if (!medication || !medication.active) {
    return { state, blockedByCap: false, takenUnitsToday: 0 };
  }

  const takenUnitsToday = state.doseLogs
    .filter((l) => l.dateKey === dateKey && l.medicationId === medicationId && l.status === 'taken')
    .reduce((sum, l) => sum + (l.deductedUnits ?? medication.unitsPerDose), 0);

  if (
    typeof medication.maxDailyUnits === 'number' &&
    medication.maxDailyUnits > 0 &&
    takenUnitsToday + medication.unitsPerDose > medication.maxDailyUnits
  ) {
    return { state, blockedByCap: true, takenUnitsToday };
  }

  const actualDeducted = Math.min(medication.stock, medication.unitsPerDose);
  const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(
    2,
    '0'
  )}`;
  const scheduleId = `prn-${now.getTime()}`;

  const nextMedications = state.medications.map((m) =>
    m.id === medicationId ? { ...m, stock: Math.max(0, m.stock - actualDeducted) } : m
  );

  const nextLog: DoseLogEntry = {
    id: `log-${dateKey}-${medicationId}-${scheduleId}`,
    dateKey,
    medicationId,
    scheduleId,
    scheduledTime: timeStr,
    status: 'taken',
    actedAt: now.toISOString(),
    actedBy: actor,
    deductedUnits: actualDeducted,
  };

  const event: ActivityEvent = {
    id: `evt-prn-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: now.toISOString(),
    type: 'taken',
    medicationId,
    medicationName: `${medication.name} ${medication.strength}`.trim(),
    detail: `Toma según necesidad (PRN) registrada a las ${timeStr} (${medication.dosageLabel})`,
    actor,
  };

  return {
    state: {
      ...state,
      medications: nextMedications,
      doseLogs: [nextLog, ...state.doseLogs],
      activity: [event, ...state.activity].slice(0, 80),
    },
    blockedByCap: false,
    takenUnitsToday: takenUnitsToday + medication.unitsPerDose,
  };
}

export function restockMedication(
  state: PillboxState,
  medicationId: string,
  addedUnits: number,
  now: Date = new Date(),
  meta?: { expirationDate?: string; batchNumber?: string }
): PillboxState {
  if (!Number.isFinite(addedUnits) || addedUnits <= 0) return state;
  const amount = Math.round(addedUnits);
  const medication = state.medications.find((m) => m.id === medicationId);
  if (!medication) return state;

  const nextStock = medication.stock + amount;
  const nextMedications = state.medications.map((m) =>
    m.id === medicationId
      ? {
          ...m,
          stock: nextStock,
          refillStatus: 'none' as RefillStatus,
          refillOrderedAt: null,
          expirationDate: meta?.expirationDate !== undefined ? meta.expirationDate : m.expirationDate,
          batchNumber: meta?.batchNumber !== undefined ? meta.batchNumber : m.batchNumber,
        }
      : m
  );

  const event: ActivityEvent = {
    id: `evt-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: now.toISOString(),
    type: 'restock',
    medicationId,
    medicationName: `${medication.name} ${medication.strength}`.trim(),
    detail: `Reposición de +${amount} ${medication.unitName} (botiquín total: ${nextStock})${
      meta?.expirationDate ? ` · Vence ${meta.expirationDate}` : ''
    }`,
    actor: 'caregiver',
  };

  return {
    ...state,
    medications: nextMedications,
    activity: [event, ...state.activity].slice(0, 80),
  };
}

export function adjustMedicationStockExact(
  state: PillboxState,
  medicationId: string,
  exactStock: number,
  now: Date = new Date()
): PillboxState {
  if (!Number.isFinite(exactStock) || exactStock < 0) return state;
  const target = Math.round(exactStock);
  const medication = state.medications.find((m) => m.id === medicationId);
  if (!medication || medication.stock === target) return state;

  const diff = target - medication.stock;
  const nextMedications = state.medications.map((m) =>
    m.id === medicationId ? { ...m, stock: target } : m
  );

  const event: ActivityEvent = {
    id: `evt-adj-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: now.toISOString(),
    type: 'stock_adjusted',
    medicationId,
    medicationName: `${medication.name} ${medication.strength}`.trim(),
    detail: `Conteo físico ajustado a ${target} ${medication.unitName} (${
      diff > 0 ? `+${diff}` : String(diff)
    })`,
    actor: 'caregiver',
  };

  return {
    ...state,
    medications: nextMedications,
    activity: [event, ...state.activity].slice(0, 80),
  };
}

export function setMedicationRefillStatus(
  state: PillboxState,
  medicationId: string,
  refillStatus: RefillStatus,
  now: Date = new Date()
): PillboxState {
  return {
    ...state,
    medications: state.medications.map((m) =>
      m.id === medicationId
        ? {
            ...m,
            refillStatus,
            refillOrderedAt: refillStatus === 'ordered' ? now.toISOString() : null,
          }
        : m
    ),
  };
}

export function toggleMedicationActive(state: PillboxState, medicationId: string): PillboxState {
  return {
    ...state,
    medications: state.medications.map((m) =>
      m.id === medicationId ? { ...m, active: !m.active } : m
    ),
  };
}

export function buildPharmacyRefillList(
  medications: Medication[],
  referenceDate: Date = new Date()
): PharmacyRefillItem[] {
  const items: PharmacyRefillItem[] = [];
  for (const med of medications) {
    if (!med.active) continue;
    const proj = calculateStockProjection(med, referenceDate);
    const exp = getExpirationStatus(med.expirationDate, referenceDate);

    let reason: PharmacyRefillItem['reason'] | null = null;
    if (exp.status === 'expired') reason = 'expired';
    else if (proj.health === 'critical') reason = 'critical_stock';
    else if (proj.health === 'low') reason = 'low_stock';
    else if (exp.status === 'expiring_soon') reason = 'expiring_soon';

    if (!reason) continue;
    const suggested =
      proj.dailyConsumption > 0 ? Math.max(15, Math.ceil(proj.dailyConsumption * 30)) : 30;
    items.push({
      medication: med,
      daysRemaining: proj.daysRemaining,
      depletionDateLabel: proj.depletionDateLabel,
      reason,
      suggestedOrderUnits: suggested,
    });
  }
  return items;
}

export function formatPharmacyRefillWhatsApp(
  items: PharmacyRefillItem[],
  patientName: string
): string {
  if (items.length === 0) {
    return `Botiquín de ${patientName}: todo al día, sin reposiciones pendientes.`;
  }
  const lines = [
    `*Lista de farmacia — ${patientName}*`,
    ...items.map((item) => {
      const m = item.medication;
      const reasonTag =
        item.reason === 'expired'
          ? 'CADUCADO'
          : item.reason === 'expiring_soon'
            ? `vence ${m.expirationDate}`
            : item.reason === 'critical_stock'
              ? `quedan ${m.stock} ${m.unitName} (${item.daysRemaining} d)`
              : `quedan ${m.stock} ${m.unitName}`;
      return `• ${m.name} ${m.strength} — pedir aprox. ${item.suggestedOrderUnits} ${m.unitName} (${reasonTag})`;
    }),
  ];
  return lines.join('\n');
}

export function computeAdherenceStatsForRange(
  medications: Medication[],
  doseLogs: DoseLogEntry[],
  rangeDays: number,
  referenceDate: Date = new Date()
): { overallRate: number; days: DailyAdherencePoint[] } {
  const nowMinutes = referenceDate.getHours() * 60 + referenceDate.getMinutes();
  const prnIds = new Set(
    medications.filter((m) => (m.frequencyType ?? 'daily') === 'prn').map((m) => m.id)
  );

  const days: DailyAdherencePoint[] = [];
  let sumTaken = 0;
  let sumTotal = 0;

  for (let offset = rangeDays - 1; offset >= 0; offset--) {
    const d = new Date(referenceDate);
    d.setDate(d.getDate() - offset);
    const key = getDateKey(d);
    const scheduledSlotsOnDay = medications
      .filter((m) => isMedicationScheduledOnDate(m, key))
      .flatMap((m) => m.schedules.map((s) => parseTimeToMinutes(s.time)));
    const dailyExpected = scheduledSlotsOnDay.length;

    const dayLogs = doseLogs.filter((l) => l.dateKey === key && !prnIds.has(l.medicationId));
    const taken = dayLogs.filter((l) => l.status === 'taken').length;

    let total: number;
    if (offset === 0) {
      const elapsedToday = scheduledSlotsOnDay.filter((mins) => mins <= nowMinutes).length;
      const actedToday = dayLogs.filter(
        (l) => l.status === 'taken' || l.status === 'skipped'
      ).length;
      total = Math.max(elapsedToday, actedToday);
    } else {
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

export function computeAdherenceStats(
  medications: Medication[],
  doseLogs: DoseLogEntry[],
  referenceDate: Date = new Date()
): { overallRate: number; days: DailyAdherencePoint[] } {
  return computeAdherenceStatsForRange(medications, doseLogs, 7, referenceDate);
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
  const freq = input.frequencyType ?? 'daily';
  if (freq === 'specific_days' && (!input.daysOfWeek || input.daysOfWeek.length === 0)) {
    errors.daysOfWeek = 'Selecciona al menos un día de la semana.';
  }
  if (freq === 'every_n_days' && (!input.intervalDays || input.intervalDays < 2)) {
    errors.intervalDays = 'El intervalo debe ser de al menos cada 2 días.';
  }
  if (freq !== 'prn') {
    if (!input.schedules || input.schedules.length === 0) {
      errors.schedules = 'Agrega al menos un horario.';
    } else {
      const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;
      const hasInvalidTime = input.schedules.some((slot) => !timeRegex.test(slot.time));
      if (hasInvalidTime) {
        errors.schedules = 'Todos los horarios deben tener un formato válido (HH:MM).';
      }
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}
