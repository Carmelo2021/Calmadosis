import 'dotenv/config';
import cors from 'cors';
import express from 'express';
import { connectToMongo } from './db';
import {
  ActivityEventModel,
  DeviceTokenModel,
  DoseLogModel,
  MedicationModel,
  PillboxAccountModel,
} from './models';
import type { PillboxState } from '../src/types/pillbox';
import { createSeedState } from '../src/data/seedData';

const app = express();
const PORT = Number(process.env.PORT ?? 4000);
const DEFAULT_ACCOUNT_ID = 'default-family';

const allowedOrigins = (
  process.env.CORS_ORIGINS ??
  'http://localhost:3000,http://localhost,capacitor://localhost,https://localhost'
)
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin) || allowedOrigins.includes('*')) {
        callback(null, true);
      } else {
        callback(new Error(`Origen no permitido por CORS: ${origin}`));
      }
    },
  })
);
app.use(express.json({ limit: '1mb' }));

function getAccountId(req: express.Request): string {
  const headerId = req.header('x-account-id')?.trim();
  const queryId = typeof req.query.accountId === 'string' ? req.query.accountId.trim() : '';
  return headerId || queryId || DEFAULT_ACCOUNT_ID;
}

async function ensureSeededAccount(accountId: string): Promise<void> {
  const existing = await PillboxAccountModel.findOne({ accountId }).lean();
  if (existing) return;

  const seed = createSeedState(new Date());
  await PillboxAccountModel.create({
    accountId,
    profile: seed.profile,
    reminderSettings: seed.reminderSettings,
  });

  if (seed.medications.length > 0) {
    await MedicationModel.insertMany(
      seed.medications.map((m) => ({
        accountId,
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
      }))
    );
  }

  if (seed.doseLogs.length > 0) {
    await DoseLogModel.insertMany(
      seed.doseLogs.map((l) => ({
        accountId,
        clientId: l.id,
        dateKey: l.dateKey,
        medicationId: l.medicationId,
        scheduleId: l.scheduleId,
        scheduledTime: l.scheduledTime,
        status: l.status,
        actedAt: l.actedAt,
        actedBy: l.actedBy,
        snoozedUntilMinutes: l.snoozedUntilMinutes,
        deductedUnits: l.deductedUnits,
      }))
    );
  }

  if (seed.activity.length > 0) {
    await ActivityEventModel.insertMany(
      seed.activity.map((e) => ({
        accountId,
        clientId: e.id,
        timestamp: e.timestamp,
        type: e.type,
        medicationId: e.medicationId,
        medicationName: e.medicationName,
        detail: e.detail,
        actor: e.actor,
      }))
    );
  }
}

async function loadAccountState(accountId: string): Promise<PillboxState> {
  await ensureSeededAccount(accountId);

  const [account, medications, doseLogs, activity] = await Promise.all([
    PillboxAccountModel.findOne({ accountId }).lean<{
      profile?: PillboxState['profile'];
      reminderSettings?: PillboxState['reminderSettings'];
    }>(),
    MedicationModel.find({ accountId }).sort({ createdAt: 1 }).lean(),
    DoseLogModel.find({ accountId }).sort({ actedAt: -1 }).limit(500).lean(),
    ActivityEventModel.find({ accountId }).sort({ timestamp: -1 }).limit(80).lean(),
  ]);

  return {
    medications: medications.map((m) => ({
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
      schedules: m.schedules ?? [],
      caregiverNotes: m.caregiverNotes ?? '',
      active: m.active ?? true,
    })),
    doseLogs: doseLogs.map((l) => ({
      id: l.clientId,
      dateKey: l.dateKey,
      medicationId: l.medicationId,
      scheduleId: l.scheduleId,
      scheduledTime: l.scheduledTime,
      status: l.status,
      actedAt: l.actedAt,
      actedBy: l.actedBy,
      snoozedUntilMinutes: l.snoozedUntilMinutes ?? undefined,
      deductedUnits: l.deductedUnits ?? undefined,
    })),
    activity: activity.map((e) => ({
      id: e.clientId,
      timestamp: e.timestamp,
      type: e.type,
      medicationId: e.medicationId,
      medicationName: e.medicationName,
      detail: e.detail,
      actor: e.actor,
    })),
    reminderSettings: account?.reminderSettings ?? createSeedState().reminderSettings,
    profile: account?.profile ?? createSeedState().profile,
  };
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'calmadosis-api', timestamp: new Date().toISOString() });
});

// Get full synchronized pillbox state (used on app launch & pull-to-refresh on Android/Web)
app.get('/api/state', async (req, res) => {
  try {
    const accountId = getAccountId(req);
    const state = await loadAccountState(accountId);
    res.json(state);
  } catch (err) {
    console.error('[GET /api/state]', err);
    res.status(500).json({ error: 'No se pudo cargar el estado desde MongoDB Atlas.' });
  }
});

// Full state upsert (supports offline-first sync from Android/Web)
app.put('/api/state', async (req, res) => {
  try {
    const accountId = getAccountId(req);
    const body = req.body as PillboxState;

    if (!body || !Array.isArray(body.medications) || !body.profile || !body.reminderSettings) {
      res.status(400).json({ error: 'Payload de estado inválido.' });
      return;
    }

    await PillboxAccountModel.findOneAndUpdate(
      { accountId },
      {
        $set: {
          profile: body.profile,
          reminderSettings: body.reminderSettings,
        },
      },
      { upsert: true, new: true }
    );

    // Sync medications
    const incomingMedIds = body.medications.map((m) => m.id);
    await MedicationModel.deleteMany({ accountId, clientId: { $nin: incomingMedIds } });
    if (body.medications.length > 0) {
      await MedicationModel.bulkWrite(
        body.medications.map((m) => ({
          updateOne: {
            filter: { accountId, clientId: m.id },
            update: {
              $set: {
                accountId,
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
              },
            },
            upsert: true,
          },
        }))
      );
    }

    // Sync dose logs (idempotent by accountId + dateKey + medicationId + scheduleId)
    const incomingLogIds = (body.doseLogs ?? []).map((l) => l.id);
    await DoseLogModel.deleteMany({ accountId, clientId: { $nin: incomingLogIds } });
    if (body.doseLogs && body.doseLogs.length > 0) {
      await DoseLogModel.bulkWrite(
        body.doseLogs.map((l) => ({
          updateOne: {
            filter: {
              accountId,
              dateKey: l.dateKey,
              medicationId: l.medicationId,
              scheduleId: l.scheduleId,
            },
            update: {
              $set: {
                accountId,
                clientId: l.id,
                dateKey: l.dateKey,
                medicationId: l.medicationId,
                scheduleId: l.scheduleId,
                scheduledTime: l.scheduledTime,
                status: l.status,
                actedAt: l.actedAt,
                actedBy: l.actedBy,
                snoozedUntilMinutes: l.snoozedUntilMinutes,
                deductedUnits: l.deductedUnits,
              },
            },
            upsert: true,
          },
        }))
      );
    }

    // Sync recent activity
    const recentActivity = (body.activity ?? []).slice(0, 80);
    const incomingEventIds = recentActivity.map((e) => e.id);
    await ActivityEventModel.deleteMany({ accountId, clientId: { $nin: incomingEventIds } });
    if (recentActivity.length > 0) {
      await ActivityEventModel.bulkWrite(
        recentActivity.map((e) => ({
          updateOne: {
            filter: { accountId, clientId: e.id },
            update: {
              $set: {
                accountId,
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

    res.json({ ok: true, syncedAt: new Date().toISOString() });
  } catch (err) {
    console.error('[PUT /api/state]', err);
    res.status(500).json({ error: 'No se pudo sincronizar el estado con MongoDB Atlas.' });
  }
});

// Register Android FCM / Web push token for caregiver escalation notifications
app.post('/api/devices', async (req, res) => {
  try {
    const accountId = getAccountId(req);
    const { token, platform, role } = req.body as {
      token?: string;
      platform?: 'android' | 'web';
      role?: 'patient' | 'caregiver';
    };

    if (!token || !platform || !role) {
      res.status(400).json({ error: 'Faltan campos requeridos: token, platform, role.' });
      return;
    }

    await DeviceTokenModel.findOneAndUpdate(
      { accountId, token },
      { $set: { accountId, token, platform, role } },
      { upsert: true, new: true }
    );

    res.json({ ok: true });
  } catch (err) {
    console.error('[POST /api/devices]', err);
    res.status(500).json({ error: 'No se pudo registrar el dispositivo.' });
  }
});

async function start(): Promise<void> {
  await connectToMongo();
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[CalmaDosis API] Escuchando en http://0.0.0.0:${PORT}`);
  });
}

start().catch((err) => {
  console.error('[CalmaDosis API] Error al iniciar:', err);
  process.exit(1);
});
