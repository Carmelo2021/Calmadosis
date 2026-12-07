import 'dotenv/config';
import mongoose from 'mongoose';
import { connectToMongo } from './db';
import {
  ActivityEventModel,
  DeviceTokenModel,
  DoseLogModel,
  EscalationAlertModel,
  LinkedDeviceModel,
  MedicationModel,
  MedicationScheduleModel,
  PairingCodeModel,
  PairingRequestModel,
  PillboxAccountModel,
  RefillOrderModel,
} from './models';
import { createSeedState } from '../src/data/seedData';
import {
  buildDailySchedule,
  buildPharmacyRefillList,
  computeSmartAlerts,
  getDateKey,
  getDayBucket,
  parseTimeToMinutes,
} from '../src/utils/pillboxEngine';

const DEFAULT_ACCOUNT_ID = 'default-family';

const ALL_MODELS = [
  PillboxAccountModel,
  MedicationModel,
  MedicationScheduleModel,
  DoseLogModel,
  ActivityEventModel,
  RefillOrderModel,
  EscalationAlertModel,
  PairingCodeModel,
  PairingRequestModel,
  LinkedDeviceModel,
  DeviceTokenModel,
];

async function initDatabase(): Promise<void> {
  await connectToMongo();

  console.log('\n[db:init] Creando colecciones y sincronizando índices en MongoDB Atlas...');
  for (const model of ALL_MODELS) {
    await model.createCollection().catch(() => {});
    await model.syncIndexes();
  }

  const now = new Date();
  const seed = createSeedState(now);
  const existingAccount = await PillboxAccountModel.findOne({ accountId: DEFAULT_ACCOUNT_ID }).lean<{
    profile?: { patientName?: string; caregiverName?: string; caregiverPin?: string };
  }>();

  if (!existingAccount) {
    console.log('[db:init] Sembrando cuenta inicial de Margarita (default-family)...');
    await PillboxAccountModel.create({
      accountId: DEFAULT_ACCOUNT_ID,
      revision: 1,
      profile: seed.profile,
      reminderSettings: {
        ...seed.reminderSettings,
        criticalAlertsEnabled: true,
        repeatAlarmMinutes: 10,
        notifyObserversOnMissed: true,
      },
    });
  } else if (existingAccount.profile?.patientName === 'Elena') {
    console.log('[db:init] Actualizando nombre de paciente Elena -> Margarita en default-family...');
    await PillboxAccountModel.updateOne(
      { accountId: DEFAULT_ACCOUNT_ID },
      { $set: { 'profile.patientName': 'Margarita' } }
    );
  }

  // Ensure medications exist for default-family
  const medCount = await MedicationModel.countDocuments({ accountId: DEFAULT_ACCOUNT_ID });
  if (medCount === 0) {
    await MedicationModel.bulkWrite(
      seed.medications.map((m) => ({
        updateOne: {
          filter: { accountId: DEFAULT_ACCOUNT_ID, clientId: m.id },
          update: {
            $set: {
              accountId: DEFAULT_ACCOUNT_ID,
              clientId: m.id,
              name: m.name,
              strength: m.strength,
              dosageLabel: m.dosageLabel,
              unitsPerDose: m.unitsPerDose,
              unitName: m.unitName,
              shape: m.shape,
              color: m.color,
              stock: m.stock,
              lowStockDays: m.lowStockDays,
              schedules: m.schedules,
              caregiverNotes: m.caregiverNotes,
              active: m.active,
              frequencyType: m.frequencyType ?? 'daily',
              refillStatus: m.refillStatus ?? 'none',
              refillOrderedAt: m.refillOrderedAt ?? null,
            },
          },
          upsert: true,
        },
      }))
    );
  }

  // Synchronize normalized MedicationScheduleModel from current medications in DB
  const dbMeds = await MedicationModel.find({ accountId: DEFAULT_ACCOUNT_ID }).lean<
    Array<{
      clientId: string;
      name: string;
      strength?: string;
      dosageLabel: string;
      unitsPerDose: number;
      unitName?: string;
      shape: 'round' | 'capsule' | 'oval' | 'drops';
      color: 'teal' | 'sky' | 'amber' | 'rose' | 'slate' | 'emerald';
      stock: number;
      lowStockDays: number;
      schedules?: Array<{ id: string; time: string; cue?: string }>;
      caregiverNotes?: string;
      active?: boolean;
      frequencyType?: 'daily' | 'specific_days' | 'every_n_days' | 'interval' | 'prn';
      daysOfWeek?: number[];
      intervalDays?: number;
      startDateKey?: string;
      expirationDate?: string;
      batchNumber?: string;
      refillStatus?: 'none' | 'ordered';
    }>
  >();

  const scheduleOps = dbMeds.flatMap((m) =>
    (m.schedules ?? []).map((slot) => {
      const minutesFromMidnight = parseTimeToMinutes(slot.time);
      return {
        updateOne: {
          filter: {
            accountId: DEFAULT_ACCOUNT_ID,
            medicationId: m.clientId,
            scheduleId: slot.id,
          },
          update: {
            $set: {
              accountId: DEFAULT_ACCOUNT_ID,
              medicationId: m.clientId,
              scheduleId: slot.id,
              medicationName: m.name,
              dosageLabel: m.dosageLabel,
              time: slot.time,
              minutesFromMidnight,
              bucket: getDayBucket(minutesFromMidnight),
              cue: slot.cue ?? '',
              frequencyType: m.frequencyType ?? 'daily',
              daysOfWeek: m.daysOfWeek,
              intervalDays: m.intervalDays,
              startDateKey: m.startDateKey,
              active: m.active ?? true,
            },
          },
          upsert: true,
        },
      };
    })
  );
  if (scheduleOps.length > 0) {
    await MedicationScheduleModel.bulkWrite(scheduleOps);
  }

  // Ensure initial dose logs & activity exist
  const logCount = await DoseLogModel.countDocuments({ accountId: DEFAULT_ACCOUNT_ID });
  if (logCount === 0 && seed.doseLogs.length > 0) {
    await DoseLogModel.bulkWrite(
      seed.doseLogs.map((l) => ({
        updateOne: {
          filter: {
            accountId: DEFAULT_ACCOUNT_ID,
            dateKey: l.dateKey,
            medicationId: l.medicationId,
            scheduleId: l.scheduleId,
          },
          update: {
            $set: {
              accountId: DEFAULT_ACCOUNT_ID,
              clientId: l.id,
              dateKey: l.dateKey,
              medicationId: l.medicationId,
              scheduleId: l.scheduleId,
              scheduledTime: l.scheduledTime,
              status: l.status,
              actedAt: l.actedAt,
              actedBy: l.actedBy,
            },
          },
          upsert: true,
        },
      }))
    );
  }

  const eventCount = await ActivityEventModel.countDocuments({ accountId: DEFAULT_ACCOUNT_ID });
  if (eventCount === 0 && seed.activity.length > 0) {
    await ActivityEventModel.bulkWrite(
      seed.activity.map((e) => ({
        updateOne: {
          filter: { accountId: DEFAULT_ACCOUNT_ID, clientId: e.id },
          update: {
            $set: {
              accountId: DEFAULT_ACCOUNT_ID,
              clientId: e.id,
              timestamp: e.timestamp,
              type: e.type,
              medicationId: e.medicationId,
              medicationName: e.medicationName,
              detail: e.detail,
              actor: e.actor,
            },
          },
          upsert: true,
        },
      }))
    );
  }

  // Materialize suggested refill orders & open smart alerts into RefillOrderModel and EscalationAlertModel
  const mappedMeds = dbMeds.map((m) => ({
    id: m.clientId,
    name: m.name,
    strength: m.strength ?? '',
    dosageLabel: m.dosageLabel,
    unitsPerDose: m.unitsPerDose,
    unitName: m.unitName ?? 'pastillas',
    shape: m.shape,
    color: m.color,
    stock: m.stock,
    lowStockDays: m.lowStockDays,
    schedules: (m.schedules ?? []).map((s) => ({ id: s.id, time: s.time, cue: s.cue ?? '' })),
    caregiverNotes: m.caregiverNotes ?? '',
    active: m.active ?? true,
    frequencyType: m.frequencyType ?? 'daily',
    daysOfWeek: m.daysOfWeek,
    intervalDays: m.intervalDays,
    startDateKey: m.startDateKey,
    expirationDate: m.expirationDate,
    batchNumber: m.batchNumber,
    refillStatus: m.refillStatus ?? 'none',
  }));

  const refillSuggestions = buildPharmacyRefillList(mappedMeds, now);
  if (refillSuggestions.length > 0) {
    await RefillOrderModel.bulkWrite(
      refillSuggestions.map((item) => ({
        updateOne: {
          filter: {
            accountId: DEFAULT_ACCOUNT_ID,
            orderId: `refill-${item.medication.id}`,
          },
          update: {
            $setOnInsert: {
              accountId: DEFAULT_ACCOUNT_ID,
              orderId: `refill-${item.medication.id}`,
              medicationId: item.medication.id,
              medicationName: `${item.medication.name} ${item.medication.strength}`.trim(),
              unitName: item.medication.unitName,
              requestedUnits: item.suggestedOrderUnits,
              receivedUnits: 0,
              status: item.medication.refillStatus === 'ordered' ? 'ordered' : 'pending',
              notes: `Cobertura actual: ${item.daysRemaining} días (${item.depletionDateLabel})`,
            },
          },
          upsert: true,
        },
      }))
    );
  }

  const todaySchedule = buildDailySchedule(
    mappedMeds,
    [],
    getDateKey(now),
    now.getHours() * 60 + now.getMinutes(),
    seed.reminderSettings
  );
  const smartAlerts = computeSmartAlerts(
    mappedMeds,
    todaySchedule,
    'Margarita',
    now,
    seed.reminderSettings
  ).filter((a) => a.category !== 'snoozed');

  if (smartAlerts.length > 0) {
    await EscalationAlertModel.bulkWrite(
      smartAlerts.map((a) => ({
        updateOne: {
          filter: { accountId: DEFAULT_ACCOUNT_ID, alertKey: a.id },
          update: {
            $set: {
              accountId: DEFAULT_ACCOUNT_ID,
              alertKey: a.id,
              category: a.category,
              severity: a.severity,
              medicationId: a.medicationId,
              scheduleId: a.scheduleId ?? null,
              title: a.title,
              description: a.description,
              escalatedToObservers: Boolean(a.escalateToObservers),
              status: 'open',
              triggeredAt: now.toISOString(),
            },
          },
          upsert: true,
        },
      }))
    );
  }

  // Print clean report of materialized collections, indexes and document counts
  console.log('\n[db:init] Resumen de colecciones en MongoDB Atlas:');
  for (const model of ALL_MODELS) {
    const colName = model.collection.collectionName;
    const count = await model.countDocuments();
    const indexes = await model.collection.indexes();
    console.log(`  - ${colName.padEnd(22)} | docs: ${String(count).padStart(3)} | índices: ${indexes.length}`);
  }

  await mongoose.disconnect();
  console.log('\n[db:init] Modelo de datos construido y sincronizado correctamente.');
}

initDatabase().catch((err) => {
  console.error('[db:init] Error al inicializar MongoDB Atlas:', err);
  process.exit(1);
});
