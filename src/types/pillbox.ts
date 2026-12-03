export type ViewMode = 'patient' | 'caregiver';

export type CaregiverSection = 'overview' | 'stock' | 'reminders' | 'history';

export type PillShape = 'round' | 'capsule' | 'oval' | 'drops';

export type PillColor = 'teal' | 'sky' | 'amber' | 'rose' | 'slate' | 'emerald';

export type DayBucket = 'morning' | 'midday' | 'afternoon' | 'night';

export type ReminderTone = 'warm' | 'brief';

export interface MedicationScheduleSlot {
  id: string;
  time: string; // HH:MM (24h)
  cue: string; // Friendly patient cue e.g. "Con el desayuno"
}

export interface Medication {
  id: string;
  name: string;
  strength: string; // e.g. "50 mg"
  dosageLabel: string; // Patient-friendly label e.g. "1 pastilla"
  unitsPerDose: number; // Number of pills/units deducted per dose
  unitName: string; // e.g. "pastillas", "cápsulas", "gotas"
  shape: PillShape;
  color: PillColor;
  stock: number;
  lowStockDays: number; // Alert threshold in days remaining
  schedules: MedicationScheduleSlot[];
  caregiverNotes: string; // Only visible in Caregiver view
  active: boolean;
}

export type DoseActionStatus = 'taken' | 'skipped' | 'snoozed';

export interface DoseLogEntry {
  id: string;
  dateKey: string; // YYYY-MM-DD
  medicationId: string;
  scheduleId: string;
  scheduledTime: string; // HH:MM
  status: DoseActionStatus;
  actedAt: string; // ISO timestamp
  actedBy: 'patient' | 'caregiver';
  snoozedUntilMinutes?: number; // Minutes since midnight when snooze ends
  deductedUnits?: number; // Actual stock units deducted when marked taken
}

export type HistoryEventType = 'taken' | 'skipped' | 'snoozed' | 'restock' | 'reminder_sent';

export interface ActivityEvent {
  id: string;
  timestamp: string; // ISO string
  type: HistoryEventType;
  medicationId: string;
  medicationName: string;
  detail: string;
  actor: 'patient' | 'caregiver' | 'system';
}

export interface ReminderSettings {
  tone: ReminderTone;
  snoozeMinutes: number; // 10 | 15 | 30
  escalationMinutes: number; // 30 | 45 | 60
  soundEnabled: boolean;
  preReminderMinutes: number; // Window before scheduled time where dose becomes "due"
}

export interface ProfileSettings {
  patientName: string;
  caregiverName: string;
  caregiverPin: string; // Empty string = unlocked
}

export type ComputedDoseStatus =
  | 'taken'
  | 'skipped'
  | 'due'
  | 'overdue'
  | 'snoozed'
  | 'upcoming';

export interface ScheduledDoseItem {
  key: string; // `${medication.id}::${slot.id}`
  medication: Medication;
  slot: MedicationScheduleSlot;
  scheduledMinutes: number;
  bucket: DayBucket;
  status: ComputedDoseStatus;
  log?: DoseLogEntry;
  minutesDelta: number; // nowMinutes - scheduledMinutes
  snoozedUntilLabel?: string;
}

export type StockHealth = 'critical' | 'low' | 'ok';

export interface StockProjection {
  medicationId: string;
  dailyConsumption: number;
  daysRemaining: number; // Infinity if dailyConsumption === 0
  health: StockHealth;
  depletionDateLabel: string;
}

export type SmartAlertSeverity = 'critical' | 'warning' | 'info';

export type SmartAlertCategory = 'stock' | 'overdue' | 'snoozed';

export interface SmartAlert {
  id: string;
  category: SmartAlertCategory;
  severity: SmartAlertSeverity;
  medicationId: string;
  scheduleId?: string;
  title: string;
  description: string;
  actionLabel: string;
}

export interface DailyAdherencePoint {
  dateKey: string;
  dayLabel: string;
  taken: number;
  total: number;
  rate: number; // 0-100
}

export interface MedicationFormInput {
  name: string;
  strength: string;
  dosageLabel: string;
  unitsPerDose: number;
  unitName: string;
  shape: PillShape;
  color: PillColor;
  stock: number;
  lowStockDays: number;
  schedules: MedicationScheduleSlot[];
  caregiverNotes: string;
}

export interface PillboxState {
  medications: Medication[];
  doseLogs: DoseLogEntry[];
  activity: ActivityEvent[];
  reminderSettings: ReminderSettings;
  profile: ProfileSettings;
}
