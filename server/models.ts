import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const scheduleSlotSchema = new Schema(
  {
    id: { type: String, required: true },
    time: { type: String, required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
    cue: { type: String, default: '' },
  },
  { _id: false }
);

const medicationSchema = new Schema(
  {
    accountId: { type: String, required: true, index: true },
    clientId: { type: String, required: true },
    name: { type: String, required: true, trim: true },
    strength: { type: String, default: '', trim: true },
    dosageLabel: { type: String, required: true, trim: true },
    unitsPerDose: { type: Number, required: true, min: 1 },
    unitName: { type: String, default: 'pastillas', trim: true },
    shape: {
      type: String,
      enum: ['round', 'capsule', 'oval', 'drops'],
      default: 'round',
    },
    color: {
      type: String,
      enum: ['teal', 'sky', 'amber', 'rose', 'slate', 'emerald'],
      default: 'teal',
    },
    stock: { type: Number, required: true, min: 0 },
    lowStockDays: { type: Number, required: true, min: 1, default: 7 },
    schedules: { type: [scheduleSlotSchema], default: [] },
    caregiverNotes: { type: String, default: '' },
    active: { type: Boolean, default: true },
    frequencyType: {
      type: String,
      enum: ['daily', 'specific_days', 'every_n_days', 'interval', 'prn'],
      default: 'daily',
    },
    daysOfWeek: { type: [Number], default: undefined },
    intervalDays: { type: Number, default: undefined },
    intervalHours: { type: Number, default: undefined },
    startDateKey: { type: String, default: undefined },
    maxDailyUnits: { type: Number, default: undefined },
    expirationDate: { type: String, default: undefined },
    batchNumber: { type: String, default: undefined },
    refillStatus: { type: String, enum: ['none', 'ordered'], default: 'none' },
    refillOrderedAt: { type: String, default: null },
  },
  { timestamps: true }
);

medicationSchema.index({ accountId: 1, clientId: 1 }, { unique: true });
medicationSchema.index({ accountId: 1, active: 1, expirationDate: 1 });

// Normalized schedule slots collection for fast server-side reminder queries by time-of-day
const medicationScheduleSchema = new Schema(
  {
    accountId: { type: String, required: true, index: true },
    medicationId: { type: String, required: true, index: true },
    scheduleId: { type: String, required: true },
    medicationName: { type: String, required: true, trim: true },
    dosageLabel: { type: String, required: true, trim: true },
    time: { type: String, required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
    minutesFromMidnight: { type: Number, required: true, min: 0, max: 1439 },
    bucket: {
      type: String,
      enum: ['morning', 'midday', 'afternoon', 'night'],
      required: true,
    },
    cue: { type: String, default: '' },
    frequencyType: {
      type: String,
      enum: ['daily', 'specific_days', 'every_n_days', 'interval', 'prn'],
      default: 'daily',
    },
    daysOfWeek: { type: [Number], default: undefined },
    intervalDays: { type: Number, default: undefined },
    startDateKey: { type: String, default: undefined },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

medicationScheduleSchema.index(
  { accountId: 1, medicationId: 1, scheduleId: 1 },
  { unique: true }
);
medicationScheduleSchema.index({ accountId: 1, active: 1, minutesFromMidnight: 1 });

const refillOrderSchema = new Schema(
  {
    accountId: { type: String, required: true, index: true },
    orderId: { type: String, required: true },
    medicationId: { type: String, required: true, index: true },
    medicationName: { type: String, required: true, trim: true },
    unitName: { type: String, default: 'pastillas', trim: true },
    requestedUnits: { type: Number, required: true, min: 1 },
    receivedUnits: { type: Number, default: 0, min: 0 },
    status: {
      type: String,
      enum: ['pending', 'ordered', 'received', 'cancelled'],
      default: 'pending',
    },
    pharmacyName: { type: String, default: '', trim: true },
    expirationDate: { type: String, default: undefined },
    batchNumber: { type: String, default: undefined },
    orderedAt: { type: String, default: null },
    receivedAt: { type: String, default: null },
    notes: { type: String, default: '' },
  },
  { timestamps: true }
);

refillOrderSchema.index({ accountId: 1, orderId: 1 }, { unique: true });
refillOrderSchema.index({ accountId: 1, status: 1, createdAt: -1 });

const escalationAlertSchema = new Schema(
  {
    accountId: { type: String, required: true, index: true },
    alertKey: { type: String, required: true },
    category: {
      type: String,
      enum: ['overdue', 'alarm_dismissed', 'stock', 'expiry', 'interaction'],
      required: true,
    },
    severity: { type: String, enum: ['critical', 'warning', 'info'], required: true },
    medicationId: { type: String, required: true },
    scheduleId: { type: String, default: null },
    title: { type: String, required: true },
    description: { type: String, required: true },
    escalatedToObservers: { type: Boolean, default: false },
    status: {
      type: String,
      enum: ['open', 'acknowledged', 'resolved'],
      default: 'open',
    },
    triggeredAt: { type: String, required: true },
    resolvedAt: { type: String, default: null },
  },
  { timestamps: true }
);

escalationAlertSchema.index({ accountId: 1, alertKey: 1 }, { unique: true });
escalationAlertSchema.index({ accountId: 1, status: 1, severity: 1 });

const doseLogSchema = new Schema(
  {
    accountId: { type: String, required: true, index: true },
    clientId: { type: String, required: true },
    dateKey: { type: String, required: true }, // YYYY-MM-DD
    medicationId: { type: String, required: true },
    scheduleId: { type: String, required: true },
    scheduledTime: { type: String, required: true },
    status: { type: String, enum: ['taken', 'skipped', 'snoozed'], required: true },
    actedAt: { type: String, required: true },
    actedBy: { type: String, enum: ['patient', 'caregiver'], required: true },
    snoozedUntilMinutes: { type: Number },
    deductedUnits: { type: Number, min: 0 },
    skipReason: { type: String },
    alarmDismissedAt: { type: String },
  },
  { timestamps: true }
);

// Guarantees idempotency across offline retries from Android/Web clients
doseLogSchema.index(
  { accountId: 1, dateKey: 1, medicationId: 1, scheduleId: 1 },
  { unique: true }
);

const activityEventSchema = new Schema(
  {
    accountId: { type: String, required: true, index: true },
    clientId: { type: String, required: true },
    timestamp: { type: String, required: true },
    type: {
      type: String,
      enum: [
        'taken',
        'skipped',
        'snoozed',
        'restock',
        'reminder_sent',
        'alarm_dismissed',
        'stock_adjusted',
      ],
      required: true,
    },
    medicationId: { type: String, required: true },
    medicationName: { type: String, required: true },
    detail: { type: String, required: true },
    actor: { type: String, enum: ['patient', 'caregiver', 'system'], required: true },
  },
  { timestamps: true }
);

activityEventSchema.index({ accountId: 1, timestamp: -1 });

const pillboxAccountSchema = new Schema(
  {
    accountId: { type: String, required: true, unique: true, index: true },
    revision: { type: Number, default: 1, min: 1 },
    profile: {
      patientName: { type: String, default: 'Margarita' },
      caregiverName: { type: String, default: 'Sofía' },
      caregiverPin: { type: String, default: '' },
    },
    reminderSettings: {
      tone: { type: String, enum: ['warm', 'brief'], default: 'warm' },
      snoozeMinutes: { type: Number, default: 15 },
      escalationMinutes: { type: Number, default: 45 },
      soundEnabled: { type: Boolean, default: true },
      preReminderMinutes: { type: Number, default: 25 },
      criticalAlertsEnabled: { type: Boolean, default: true },
      repeatAlarmMinutes: { type: Number, default: 10 },
      notifyObserversOnMissed: { type: Boolean, default: true },
    },
  },
  { timestamps: true }
);

const pairingCodeSchema = new Schema(
  {
    code: { type: String, required: true, unique: true, index: true },
    accountId: { type: String, required: true, index: true },
    targetRole: { type: String, enum: ['patient', 'caregiver', 'observer'], required: true },
    createdByDeviceId: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
    attempts: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

// Automatically remove expired pairing codes via MongoDB TTL index
pairingCodeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const linkedDeviceSchema = new Schema(
  {
    accountId: { type: String, required: true, index: true },
    deviceId: { type: String, required: true },
    role: { type: String, enum: ['patient', 'caregiver', 'observer'], required: true },
    deviceLabel: { type: String, required: true, trim: true },
    platform: { type: String, enum: ['android', 'web'], default: 'web' },
    sessionScope: { type: String, enum: ['persistent', 'session'], default: 'persistent' },
    expiresAt: { type: Date, default: null },
    tokenHash: { type: String, required: true, unique: true, index: true },
    pairedAt: { type: String, required: true },
    lastSeenAt: { type: String, required: true },
    revokedAt: { type: String, default: null },
  },
  { timestamps: true }
);

linkedDeviceSchema.index({ accountId: 1, deviceId: 1 }, { unique: true });

const pairingRequestSchema = new Schema(
  {
    requestId: { type: String, required: true, unique: true, index: true },
    accountId: { type: String, default: null, index: true },
    code: { type: String, default: null },
    requestedRole: { type: String, enum: ['patient', 'caregiver', 'observer'], required: true },
    approvedRole: { type: String, enum: ['patient', 'caregiver', 'observer'], default: null },
    deviceLabel: { type: String, required: true, trim: true },
    platform: { type: String, enum: ['android', 'web'], default: 'web' },
    sessionScope: { type: String, enum: ['persistent', 'session'], default: 'persistent' },
    origin: { type: String, enum: ['code', 'web-qr'], default: 'code' },
    status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
    requestSecretHash: { type: String, required: true },
    issuedDeviceId: { type: String, default: null },
    issuedToken: { type: String, default: null },
    issuedExpiresAt: { type: Date, default: null },
    issuedLinkedAt: { type: String, default: null },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);

// Automatically expire pending/completed handshake requests via MongoDB TTL index
pairingRequestSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const deviceTokenSchema = new Schema(
  {
    accountId: { type: String, required: true, index: true },
    token: { type: String, required: true },
    platform: { type: String, enum: ['android', 'web'], required: true },
    role: { type: String, enum: ['patient', 'caregiver', 'observer'], required: true },
  },
  { timestamps: true }
);

deviceTokenSchema.index({ accountId: 1, token: 1 }, { unique: true });

export type MedicationDoc = InferSchemaType<typeof medicationSchema>;
export type MedicationScheduleDoc = InferSchemaType<typeof medicationScheduleSchema>;
export type RefillOrderDoc = InferSchemaType<typeof refillOrderSchema>;
export type EscalationAlertDoc = InferSchemaType<typeof escalationAlertSchema>;
export type DoseLogDoc = InferSchemaType<typeof doseLogSchema>;
export type ActivityEventDoc = InferSchemaType<typeof activityEventSchema>;
export type PillboxAccountDoc = InferSchemaType<typeof pillboxAccountSchema>;
export type PairingCodeDoc = InferSchemaType<typeof pairingCodeSchema>;
export type LinkedDeviceDoc = InferSchemaType<typeof linkedDeviceSchema>;
export type PairingRequestDoc = InferSchemaType<typeof pairingRequestSchema>;
export type DeviceTokenDoc = InferSchemaType<typeof deviceTokenSchema>;

export const MedicationModel =
  mongoose.models.Medication || mongoose.model('Medication', medicationSchema);
export const MedicationScheduleModel =
  mongoose.models.MedicationSchedule ||
  mongoose.model('MedicationSchedule', medicationScheduleSchema);
export const RefillOrderModel =
  mongoose.models.RefillOrder || mongoose.model('RefillOrder', refillOrderSchema);
export const EscalationAlertModel =
  mongoose.models.EscalationAlert || mongoose.model('EscalationAlert', escalationAlertSchema);
export const DoseLogModel =
  mongoose.models.DoseLog || mongoose.model('DoseLog', doseLogSchema);
export const ActivityEventModel =
  mongoose.models.ActivityEvent || mongoose.model('ActivityEvent', activityEventSchema);
export const PillboxAccountModel =
  mongoose.models.PillboxAccount || mongoose.model('PillboxAccount', pillboxAccountSchema);
export const PairingCodeModel =
  mongoose.models.PairingCode || mongoose.model('PairingCode', pairingCodeSchema);
export const LinkedDeviceModel =
  mongoose.models.LinkedDevice || mongoose.model('LinkedDevice', linkedDeviceSchema);
export const PairingRequestModel =
  mongoose.models.PairingRequest || mongoose.model('PairingRequest', pairingRequestSchema);
export const DeviceTokenModel =
  mongoose.models.DeviceToken || mongoose.model('DeviceToken', deviceTokenSchema);
