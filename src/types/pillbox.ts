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

export type MedicationFrequencyType =
  | 'daily'
  | 'specific_days'
  | 'every_n_days'
  | 'interval'
  | 'prn';

export type RefillStatus = 'none' | 'ordered';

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
  // Complex scheduling (defaults to 'daily' when omitted)
  frequencyType?: MedicationFrequencyType;
  daysOfWeek?: number[]; // 0 (Dom) .. 6 (Sáb) for 'specific_days'
  intervalDays?: number; // e.g. 2 for alternate days ('every_n_days')
  intervalHours?: number; // e.g. 6, 8, 12 for 'interval'
  startDateKey?: string; // YYYY-MM-DD anchor for 'every_n_days'
  maxDailyUnits?: number; // Safety cap for 'prn'
  // Inventory & refills
  expirationDate?: string; // YYYY-MM-DD
  batchNumber?: string;
  refillStatus?: RefillStatus;
  refillOrderedAt?: string | null;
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
  skipReason?: string; // Optional reason when marked skipped
  alarmDismissedAt?: string; // ISO timestamp if patient silenced alarm without taking
}

export type HistoryEventType =
  | 'taken'
  | 'skipped'
  | 'snoozed'
  | 'restock'
  | 'reminder_sent'
  | 'alarm_dismissed'
  | 'stock_adjusted';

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
  criticalAlertsEnabled?: boolean; // Bypass silent/DND + repeat follow-up alarms
  repeatAlarmMinutes?: number; // 10 | 15 repeat interval while unconfirmed
  notifyObserversOnMissed?: boolean; // Escalate to observers if unresolved after caregiver window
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

export type SmartAlertCategory = 'stock' | 'overdue' | 'snoozed' | 'expiry' | 'alarm_dismissed';

export interface SmartAlert {
  id: string;
  category: SmartAlertCategory;
  severity: SmartAlertSeverity;
  medicationId: string;
  scheduleId?: string;
  title: string;
  description: string;
  actionLabel: string;
  escalateToObservers?: boolean;
}

export type InteractionSeverity = 'high' | 'moderate' | 'food';

export interface DrugInteractionWarning {
  id: string;
  severity: InteractionSeverity;
  medications: string[];
  title: string;
  description: string;
  recommendation: string;
}

export interface PharmacyRefillItem {
  medication: Medication;
  daysRemaining: number;
  depletionDateLabel: string;
  reason: 'critical_stock' | 'low_stock' | 'expired' | 'expiring_soon';
  suggestedOrderUnits: number;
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
  frequencyType?: MedicationFrequencyType;
  daysOfWeek?: number[];
  intervalDays?: number;
  intervalHours?: number;
  startDateKey?: string;
  maxDailyUnits?: number;
  expirationDate?: string;
  batchNumber?: string;
}

export interface PillboxState {
  medications: Medication[];
  doseLogs: DoseLogEntry[];
  activity: ActivityEvent[];
  reminderSettings: ReminderSettings;
  profile: ProfileSettings;
}

export type PairingRole = 'patient' | 'caregiver' | 'observer';

export type DevicePlatform = 'android' | 'web';

export type SessionScope = 'persistent' | 'session';

export interface LinkedDeviceInfo {
  deviceId: string;
  role: PairingRole;
  deviceLabel: string;
  platform?: DevicePlatform;
  sessionScope?: SessionScope;
  expiresAt?: string | null;
  pairedAt: string;
  lastSeenAt: string;
  isCurrentDevice?: boolean;
}

export interface PairingSession {
  accountId: string;
  deviceId: string;
  linkToken: string;
  role: PairingRole;
  deviceLabel: string;
  platform?: DevicePlatform;
  sessionScope?: SessionScope;
  expiresAt?: string | null;
  linkedAt: string;
  mode: 'remote' | 'local-demo';
}

export interface PairingCodeChallenge {
  code: string; // 6 digits without dash, e.g. "482917"
  targetRole: PairingRole;
  expiresAt: string; // ISO timestamp
  accountId: string;
  mode: 'remote' | 'local-demo';
}

export interface PendingPairingRequest {
  requestId: string;
  accountId: string | null;
  requestedRole: PairingRole;
  deviceLabel: string;
  platform: DevicePlatform;
  sessionScope: SessionScope;
  origin: 'code' | 'web-qr';
  createdAt: string;
  expiresAt: string;
}

export interface ActivePairingRequestTicket {
  requestId: string;
  requestSecret: string;
  requestedRole: PairingRole;
  deviceLabel: string;
  platform: DevicePlatform;
  sessionScope: SessionScope;
  origin: 'code' | 'web-qr';
  expiresAt: string;
  mode: 'remote' | 'local-demo';
}

export type SyncConnectionState =
  | 'live'
  | 'syncing'
  | 'local'
  | 'offline'
  | 'error'
  | 'revoked';

export interface SyncStatusSnapshot {
  connection: SyncConnectionState;
  revision: number;
  lastSyncedAt: string | null;
  pendingChanges: boolean;
  linkedDevicesCount: number;
  errorMessage?: string;
}
