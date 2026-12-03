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
  },
  { timestamps: true }
);

medicationSchema.index({ accountId: 1, clientId: 1 }, { unique: true });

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
      enum: ['taken', 'skipped', 'snoozed', 'restock', 'reminder_sent'],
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
      patientName: { type: String, default: 'Elena' },
      caregiverName: { type: String, default: 'Sofía' },
      caregiverPin: { type: String, default: '' },
    },
    reminderSettings: {
      tone: { type: String, enum: ['warm', 'brief'], default: 'warm' },
      snoozeMinutes: { type: Number, default: 15 },
      escalationMinutes: { type: Number, default: 45 },
      soundEnabled: { type: Boolean, default: true },
      preReminderMinutes: { type: Number, default: 25 },
    },
  },
  { timestamps: true }
);

const pairingCodeSchema = new Schema(
  {
    code: { type: String, required: true, unique: true, index: true },
    accountId: { type: String, required: true, index: true },
    targetRole: { type: String, enum: ['patient', 'caregiver'], required: true },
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
    role: { type: String, enum: ['patient', 'caregiver'], required: true },
    deviceLabel: { type: String, required: true, trim: true },
    tokenHash: { type: String, required: true, unique: true, index: true },
    pairedAt: { type: String, required: true },
    lastSeenAt: { type: String, required: true },
    revokedAt: { type: String, default: null },
  },
  { timestamps: true }
);

linkedDeviceSchema.index({ accountId: 1, deviceId: 1 }, { unique: true });

const deviceTokenSchema = new Schema(
  {
    accountId: { type: String, required: true, index: true },
    token: { type: String, required: true },
    platform: { type: String, enum: ['android', 'web'], required: true },
    role: { type: String, enum: ['patient', 'caregiver'], required: true },
  },
  { timestamps: true }
);

deviceTokenSchema.index({ accountId: 1, token: 1 }, { unique: true });

export type MedicationDoc = InferSchemaType<typeof medicationSchema>;
export type DoseLogDoc = InferSchemaType<typeof doseLogSchema>;
export type ActivityEventDoc = InferSchemaType<typeof activityEventSchema>;
export type PillboxAccountDoc = InferSchemaType<typeof pillboxAccountSchema>;
export type PairingCodeDoc = InferSchemaType<typeof pairingCodeSchema>;
export type LinkedDeviceDoc = InferSchemaType<typeof linkedDeviceSchema>;
export type DeviceTokenDoc = InferSchemaType<typeof deviceTokenSchema>;

export const MedicationModel =
  mongoose.models.Medication || mongoose.model('Medication', medicationSchema);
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
export const DeviceTokenModel =
  mongoose.models.DeviceToken || mongoose.model('DeviceToken', deviceTokenSchema);
