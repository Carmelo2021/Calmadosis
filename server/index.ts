import 'dotenv/config';
import crypto from 'node:crypto';
import cors from 'cors';
import express from 'express';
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
import type {
  DevicePlatform,
  PairingRole,
  PillboxState,
  SessionScope,
} from '../src/types/pillbox';
import { createSeedState } from '../src/data/seedData';
import { getDefaultDeviceLabel, isValidPairingRole } from '../src/utils/pairingUtils';
import { getDayBucket, parseTimeToMinutes } from '../src/utils/pillboxEngine';

const app = express();
const PORT = Number(process.env.PORT) || 4000;
const DEFAULT_ACCOUNT_ID = 'default-family';
const PAIRING_TTL_MS = 10 * 60 * 1000; // 10 minutes
const HANDSHAKE_TTL_MS = 3 * 60 * 1000; // 3 minutes for caregiver approval
const TEMP_SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours for shared-PC temporary sessions
const MAX_CLAIM_ATTEMPTS_PER_IP = 12;
const CLAIM_RATE_WINDOW_MS = 10 * 60 * 1000;

const allowedOrigins = (
  process.env.CORS_ORIGINS ??
  'https://calmadosis.onrender.com,http://localhost:3000,http://localhost:3001,http://localhost:4500,http://127.0.0.1:3000,http://127.0.0.1:4500,http://localhost,capacitor://localhost,https://localhost'
)
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

function isOriginAllowed(origin: string): boolean {
  if (allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
    return true;
  }
  try {
    const { hostname } = new URL(origin);
    const host = hostname.toLowerCase();
    return allowedOrigins.some((entry) => {
      if (!entry.startsWith('.')) return false;
      const suffix = entry.toLowerCase();
      return host === suffix.slice(1) || host.endsWith(suffix);
    });
  } catch {
    return false;
  }
}

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || isOriginAllowed(origin)) {
        callback(null, true);
      } else {
        callback(new Error(`Origen no permitido por CORS: ${origin}`));
      }
    },
  })
);
app.use(express.json({ limit: '1mb' }));

// In-memory SSE subscriber registry keyed by accountId
interface SseSubscriber {
  res: express.Response;
  deviceId: string | null;
}

const sseClientsByAccount = new Map<string, Set<SseSubscriber>>();
const claimAttemptsByIp = new Map<string, { count: number; resetAt: number }>();

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function generateLinkToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

function generateSixDigitCode(): string {
  return String(crypto.randomInt(100000, 1000000));
}

function normalizePairingCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\D/g, '').slice(0, 6);
}

function getBearerToken(req: express.Request): string | null {
  const auth = req.header('authorization');
  if (!auth) return null;
  const match = auth.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

function getAccountId(req: express.Request): string {
  const headerId = req.header('x-account-id')?.trim();
  const queryId = typeof req.query.accountId === 'string' ? req.query.accountId.trim() : '';
  return headerId || queryId || DEFAULT_ACCOUNT_ID;
}

function broadcastAccountEvent(
  accountId: string,
  eventName:
    | 'state_updated'
    | 'device_linked'
    | 'device_revoked'
    | 'pairing_request_created'
    | 'pairing_requests_changed',
  payload: Record<string, unknown>,
  excludeDeviceId?: string | null
): void {
  const subs = sseClientsByAccount.get(accountId);
  if (!subs || subs.size === 0) return;

  const serialized = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const sub of subs) {
    if (excludeDeviceId && sub.deviceId && sub.deviceId === excludeDeviceId) {
      continue;
    }
    try {
      sub.res.write(serialized);
    } catch {
      subs.delete(sub);
    }
  }
}

function checkClaimRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = claimAttemptsByIp.get(ip);
  if (!entry || now > entry.resetAt) {
    claimAttemptsByIp.set(ip, { count: 1, resetAt: now + CLAIM_RATE_WINDOW_MS });
    return true;
  }
  entry.count += 1;
  return entry.count <= MAX_CLAIM_ATTEMPTS_PER_IP;
}

interface AuthContext {
  accountId: string;
  deviceId: string | null;
  role: PairingRole | null;
  isPairedAccount: boolean;
}

/**
 * Enforces valid non-revoked Bearer token whenever an account has linked devices.
 * Unlinked legacy/dev accounts remain accessible until paired.
 */
async function authorizeAccountRequest(
  req: express.Request,
  res: express.Response
): Promise<AuthContext | null> {
  const token = getBearerToken(req);
  const requestedAccountId = getAccountId(req);

  if (token) {
    const tokenHash = hashToken(token);
    const device = await LinkedDeviceModel.findOne({ tokenHash }).lean<{
      accountId: string;
      deviceId: string;
      role: PairingRole;
      revokedAt?: string | null;
      expiresAt?: Date | null;
    }>();

    const isExpired = Boolean(device?.expiresAt && new Date(device.expiresAt).getTime() <= Date.now());
    if (!device || device.revokedAt || isExpired) {
      res.status(401).json({
        error: isExpired
          ? 'La sesión temporal de este equipo caducó. Vuelve a vincularlo.'
          : 'Este dispositivo fue desvinculado o el acceso ya no es válido.',
        code: 'DEVICE_REVOKED',
      });
      return null;
    }

    // Touch lastSeenAt asynchronously (non-blocking)
    void LinkedDeviceModel.updateOne(
      { accountId: device.accountId, deviceId: device.deviceId },
      { $set: { lastSeenAt: new Date().toISOString() } }
    ).catch(() => {});

    return {
      accountId: device.accountId,
      deviceId: device.deviceId,
      role: device.role,
      isPairedAccount: true,
    };
  }

  // No token provided: allow only if the account has no active linked devices yet
  const now = new Date();
  const linkedCount = await LinkedDeviceModel.countDocuments({
    accountId: requestedAccountId,
    revokedAt: null,
    $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
  });

  if (linkedCount > 0) {
    res.status(401).json({
      error: 'Este pastillero está protegido por vinculación. Ingresa un código para conectar este dispositivo.',
      code: 'PAIRING_REQUIRED',
    });
    return null;
  }

  return {
    accountId: requestedAccountId,
    deviceId: null,
    role: null,
    isPairedAccount: false,
  };
}

async function persistFullState(
  accountId: string,
  body: PillboxState,
  incrementRevision: boolean
): Promise<{ revision: number; updatedAt: string }> {
  const updateDoc = incrementRevision
    ? {
        $set: {
          profile: body.profile,
          reminderSettings: body.reminderSettings,
        },
        $inc: { revision: 1 },
      }
    : {
        $set: {
          profile: body.profile,
          reminderSettings: body.reminderSettings,
        },
        $setOnInsert: { revision: 1 },
      };

  const account = await PillboxAccountModel.findOneAndUpdate({ accountId }, updateDoc, {
    upsert: true,
    new: true,
  }).lean<{ revision?: number; updatedAt?: Date }>();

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
              frequencyType: m.frequencyType ?? 'daily',
              daysOfWeek: m.daysOfWeek,
              intervalDays: m.intervalDays,
              intervalHours: m.intervalHours,
              startDateKey: m.startDateKey,
              maxDailyUnits: m.maxDailyUnits,
              expirationDate: m.expirationDate,
              batchNumber: m.batchNumber,
              refillStatus: m.refillStatus ?? 'none',
              refillOrderedAt: m.refillOrderedAt ?? null,
            },
          },
          upsert: true,
        },
      }))
    );
  }

  // Sync normalized medication schedules collection for fast server-side alarm queries
  const scheduleOps = body.medications.flatMap((m) =>
    (m.schedules ?? []).map((slot) => {
      const minutesFromMidnight = parseTimeToMinutes(slot.time);
      return {
        updateOne: {
          filter: { accountId, medicationId: m.id, scheduleId: slot.id },
          update: {
            $set: {
              accountId,
              medicationId: m.id,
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
              active: m.active,
            },
          },
          upsert: true,
        },
      };
    })
  );
  const validScheduleKeys = new Set(
    body.medications.flatMap((m) => (m.schedules ?? []).map((s) => `${m.id}::${s.id}`))
  );
  const existingSchedules = await MedicationScheduleModel.find({ accountId })
    .select({ medicationId: 1, scheduleId: 1 })
    .lean<Array<{ _id: unknown; medicationId: string; scheduleId: string }>>();
  const staleScheduleIds = existingSchedules
    .filter((s) => !validScheduleKeys.has(`${s.medicationId}::${s.scheduleId}`))
    .map((s) => s._id);
  if (staleScheduleIds.length > 0) {
    await MedicationScheduleModel.deleteMany({ _id: { $in: staleScheduleIds } });
  }
  if (scheduleOps.length > 0) {
    await MedicationScheduleModel.bulkWrite(scheduleOps);
  }

  // Keep RefillOrderModel & EscalationAlertModel referenced cleanly for API extensions
  void RefillOrderModel;
  void EscalationAlertModel;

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
              skipReason: l.skipReason,
              alarmDismissedAt: l.alarmDismissedAt,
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

  return {
    revision: account?.revision ?? 1,
    updatedAt: account?.updatedAt ? new Date(account.updatedAt).toISOString() : new Date().toISOString(),
  };
}

async function ensureSeededAccount(accountId: string): Promise<void> {
  const existing = await PillboxAccountModel.findOne({ accountId }).lean();
  if (existing) return;

  const seed = createSeedState(new Date());
  await persistFullState(accountId, seed, false);
}

async function loadAccountSnapshot(accountId: string): Promise<{
  state: PillboxState;
  revision: number;
  updatedAt: string;
}> {
  await ensureSeededAccount(accountId);

  const [account, medications, doseLogs, activity] = await Promise.all([
    PillboxAccountModel.findOne({ accountId }).lean<{
      revision?: number;
      updatedAt?: Date;
      profile?: PillboxState['profile'];
      reminderSettings?: PillboxState['reminderSettings'];
    }>(),
    MedicationModel.find({ accountId }).sort({ createdAt: 1 }).lean(),
    DoseLogModel.find({ accountId }).sort({ actedAt: -1 }).limit(500).lean(),
    ActivityEventModel.find({ accountId }).sort({ timestamp: -1 }).limit(80).lean(),
  ]);

  return {
    revision: account?.revision ?? 1,
    updatedAt: account?.updatedAt ? new Date(account.updatedAt).toISOString() : new Date().toISOString(),
    state: {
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
        frequencyType: m.frequencyType ?? 'daily',
        daysOfWeek: m.daysOfWeek ?? undefined,
        intervalDays: m.intervalDays ?? undefined,
        intervalHours: m.intervalHours ?? undefined,
        startDateKey: m.startDateKey ?? undefined,
        maxDailyUnits: m.maxDailyUnits ?? undefined,
        expirationDate: m.expirationDate ?? undefined,
        batchNumber: m.batchNumber ?? undefined,
        refillStatus: m.refillStatus ?? 'none',
        refillOrderedAt: m.refillOrderedAt ?? null,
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
        skipReason: l.skipReason ?? undefined,
        alarmDismissedAt: l.alarmDismissedAt ?? undefined,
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
    },
  };
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'calmadosis-api', timestamp: new Date().toISOString() });
});

// Get full synchronized pillbox state (supports lightweight ?sinceRevision=N check)
app.get('/api/state', async (req, res) => {
  try {
    const auth = await authorizeAccountRequest(req, res);
    if (!auth) return;

    const sinceRevisionRaw =
      typeof req.query.sinceRevision === 'string' ? Number.parseInt(req.query.sinceRevision, 10) : NaN;

    if (Number.isFinite(sinceRevisionRaw) && sinceRevisionRaw > 0) {
      const meta = await PillboxAccountModel.findOne({ accountId: auth.accountId }).lean<{
        revision?: number;
        updatedAt?: Date;
      }>();
      if (meta && (meta.revision ?? 1) <= sinceRevisionRaw) {
        res.json({
          changed: false,
          revision: meta.revision ?? 1,
          updatedAt: meta.updatedAt ? new Date(meta.updatedAt).toISOString() : new Date().toISOString(),
        });
        return;
      }
    }

    const snapshot = await loadAccountSnapshot(auth.accountId);
    const sanitizedState =
      auth.role === 'observer'
        ? {
            ...snapshot.state,
            profile: {
              ...snapshot.state.profile,
              caregiverPin: '',
            },
          }
        : snapshot.state;

    res.json({
      changed: true,
      revision: snapshot.revision,
      updatedAt: snapshot.updatedAt,
      state: sanitizedState,
    });
  } catch (err) {
    console.error('[GET /api/state]', err);
    res.status(500).json({ error: 'No se pudo cargar el estado desde MongoDB Atlas.' });
  }
});

// Full state upsert with optimistic concurrency check + real-time SSE broadcast
app.put('/api/state', async (req, res) => {
  try {
    const auth = await authorizeAccountRequest(req, res);
    if (!auth) return;

    if (auth.role === 'observer') {
      res.status(403).json({
        error: 'El rol observador es de solo lectura y no puede modificar el pastillero.',
        code: 'READ_ONLY_ROLE',
      });
      return;
    }

    const rawBody = req.body as
      | (PillboxState & { state?: PillboxState; baseRevision?: number })
      | { state: PillboxState; baseRevision?: number };
    const statePayload: PillboxState =
      'state' in rawBody && rawBody.state ? rawBody.state : (rawBody as PillboxState);
    const baseRevision =
      typeof rawBody?.baseRevision === 'number' ? rawBody.baseRevision : undefined;

    if (
      !statePayload ||
      !Array.isArray(statePayload.medications) ||
      !statePayload.profile ||
      !statePayload.reminderSettings
    ) {
      res.status(400).json({ error: 'Payload de estado inválido.' });
      return;
    }

    if (typeof baseRevision === 'number' && baseRevision > 0) {
      const currentAccount = await PillboxAccountModel.findOne({
        accountId: auth.accountId,
      }).lean<{ revision?: number }>();
      const serverRevision = currentAccount?.revision ?? 1;
      if (serverRevision > baseRevision) {
        const latest = await loadAccountSnapshot(auth.accountId);
        res.status(409).json({
          error: 'Hay cambios más recientes desde otro dispositivo.',
          code: 'REVISION_CONFLICT',
          ...latest,
        });
        return;
      }
    }

    const saved = await persistFullState(auth.accountId, statePayload, true);

    broadcastAccountEvent(
      auth.accountId,
      'state_updated',
      {
        revision: saved.revision,
        updatedAt: saved.updatedAt,
        actorDeviceId: auth.deviceId,
      },
      auth.deviceId
    );

    res.json({
      ok: true,
      revision: saved.revision,
      syncedAt: saved.updatedAt,
    });
  } catch (err) {
    console.error('[PUT /api/state]', err);
    res.status(500).json({ error: 'No se pudo sincronizar el estado con MongoDB Atlas.' });
  }
});

// Real-time Server-Sent Events stream so caregivers receive patient confirmations immediately
app.get('/api/events', async (req, res) => {
  try {
    const auth = await authorizeAccountRequest(req, res);
    if (!auth) return;

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const subscriber: SseSubscriber = { res, deviceId: auth.deviceId };
    let bucket = sseClientsByAccount.get(auth.accountId);
    if (!bucket) {
      bucket = new Set();
      sseClientsByAccount.set(auth.accountId, bucket);
    }
    bucket.add(subscriber);

    const meta = await PillboxAccountModel.findOne({ accountId: auth.accountId }).lean<{
      revision?: number;
      updatedAt?: Date;
    }>();
    res.write(
      `event: connected\ndata: ${JSON.stringify({
        accountId: auth.accountId,
        revision: meta?.revision ?? 1,
        updatedAt: meta?.updatedAt ? new Date(meta.updatedAt).toISOString() : new Date().toISOString(),
      })}\n\n`
    );

    const heartbeat = setInterval(() => {
      try {
        res.write(`: heartbeat ${Date.now()}\n\n`);
      } catch {
        clearInterval(heartbeat);
      }
    }, 25_000);

    req.on('close', () => {
      clearInterval(heartbeat);
      const set = sseClientsByAccount.get(auth.accountId);
      set?.delete(subscriber);
      if (set && set.size === 0) {
        sseClientsByAccount.delete(auth.accountId);
      }
    });
  } catch (err) {
    console.error('[GET /api/events]', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'No se pudo abrir la conexión en tiempo real.' });
    }
  }
});

// Create a short-lived single-use 6-digit pairing code
app.post('/api/pairing/codes', async (req, res) => {
  try {
    const auth = await authorizeAccountRequest(req, res);
    if (!auth) return;

    if (auth.isPairedAccount && auth.role !== 'caregiver') {
      res.status(403).json({
        error: 'Solo un cuidador puede generar códigos de vinculación.',
        code: 'FORBIDDEN_ROLE',
      });
      return;
    }

    const {
      targetRole = 'patient',
      creatorLabel = 'Dispositivo del cuidador',
      creatorRole = 'caregiver',
      creatorPlatform = 'web',
      initialState,
    } = req.body as {
      targetRole?: PairingRole;
      creatorLabel?: string;
      creatorRole?: PairingRole;
      creatorPlatform?: DevicePlatform;
      initialState?: PillboxState;
    };

    const safeTargetRole: PairingRole = isValidPairingRole(targetRole) ? targetRole : 'patient';
    const safeCreatorRole: PairingRole = creatorRole === 'patient' ? 'patient' : 'caregiver';
    const safeCreatorPlatform: DevicePlatform = creatorPlatform === 'android' ? 'android' : 'web';

    let accountId = auth.accountId;
    let creatorDeviceId = auth.deviceId;
    let creatorSession:
      | {
          accountId: string;
          deviceId: string;
          linkToken: string;
          role: PairingRole;
          deviceLabel: string;
          platform: DevicePlatform;
          sessionScope: SessionScope;
          expiresAt: string | null;
          linkedAt: string;
        }
      | undefined;

    // First-time pairing: provision a unique private family accountId + creator device token
    if (!auth.isPairedAccount) {
      accountId = `fam-${crypto.randomBytes(8).toString('hex')}`;
      creatorDeviceId = `dev-${crypto.randomBytes(6).toString('hex')}`;
      const creatorToken = generateLinkToken();
      const nowIso = new Date().toISOString();

      if (
        initialState &&
        Array.isArray(initialState.medications) &&
        initialState.profile &&
        initialState.reminderSettings
      ) {
        await persistFullState(accountId, initialState, false);
      } else {
        await ensureSeededAccount(accountId);
      }

      const safeLabel = String(creatorLabel).trim().slice(0, 60) || 'Dispositivo principal';
      await LinkedDeviceModel.create({
        accountId,
        deviceId: creatorDeviceId,
        role: safeCreatorRole,
        deviceLabel: safeLabel,
        platform: safeCreatorPlatform,
        sessionScope: 'persistent',
        expiresAt: null,
        tokenHash: hashToken(creatorToken),
        pairedAt: nowIso,
        lastSeenAt: nowIso,
      });

      creatorSession = {
        accountId,
        deviceId: creatorDeviceId,
        linkToken: creatorToken,
        role: safeCreatorRole,
        deviceLabel: safeLabel,
        platform: safeCreatorPlatform,
        sessionScope: 'persistent',
        expiresAt: null,
        linkedAt: nowIso,
      };
    }

    // Generate unique 6-digit code
    let code = generateSixDigitCode();
    for (let i = 0; i < 6; i++) {
      const exists = await PairingCodeModel.exists({ code });
      if (!exists) break;
      code = generateSixDigitCode();
    }

    const expiresAt = new Date(Date.now() + PAIRING_TTL_MS);
    await PairingCodeModel.create({
      code,
      accountId,
      targetRole: safeTargetRole,
      createdByDeviceId: creatorDeviceId ?? 'dev-primary',
      expiresAt,
      usedAt: null,
      attempts: 0,
    });

    res.json({
      code,
      targetRole: safeTargetRole,
      expiresAt: expiresAt.toISOString(),
      accountId,
      creatorSession,
    });
  } catch (err) {
    console.error('[POST /api/pairing/codes]', err);
    res.status(500).json({ error: 'No se pudo generar el código de vinculación.' });
  }
});

// Step 1 of 2-step handshake: claim a 6-digit pairing code and wait for caregiver approval
app.post('/api/pairing/claim', async (req, res) => {
  try {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    if (!checkClaimRateLimit(clientIp)) {
      res.status(429).json({
        error: 'Demasiados intentos. Espera unos minutos antes de volver a intentarlo.',
      });
      return;
    }

    const {
      code: rawCode,
      deviceLabel,
      platform = 'web',
      sessionScope = 'persistent',
    } = req.body as {
      code?: string;
      deviceLabel?: string;
      platform?: DevicePlatform;
      sessionScope?: SessionScope;
    };

    const code = normalizePairingCode(rawCode);
    if (code.length !== 6) {
      res.status(400).json({ error: 'El código debe tener exactamente 6 dígitos.' });
      return;
    }

    const now = new Date();
    const record = await PairingCodeModel.findOneAndUpdate(
      {
        code,
        usedAt: null,
        expiresAt: { $gt: now },
        attempts: { $lt: 5 },
      },
      { $set: { usedAt: now } },
      { new: true }
    ).lean<{
      accountId: string;
      targetRole: PairingRole;
    }>();

    if (!record) {
      await PairingCodeModel.updateOne({ code, usedAt: null }, { $inc: { attempts: 1 } }).catch(
        () => {}
      );
      res.status(404).json({
        error: 'Código inválido, usado o caducado. Pide un código nuevo de 6 dígitos.',
      });
      return;
    }

    const safePlatform: DevicePlatform = platform === 'android' ? 'android' : 'web';
    const safeScope: SessionScope =
      safePlatform === 'web' && sessionScope === 'session' ? 'session' : 'persistent';
    const fallbackLabel = getDefaultDeviceLabel(record.targetRole);
    const safeLabel = String(deviceLabel ?? '').trim().slice(0, 60) || fallbackLabel;

    const requestId = `req-${crypto.randomBytes(8).toString('hex')}`;
    const requestSecret = generateLinkToken();
    const expiresAt = new Date(Date.now() + HANDSHAKE_TTL_MS);

    await PairingRequestModel.create({
      requestId,
      accountId: record.accountId,
      code,
      requestedRole: record.targetRole,
      approvedRole: null,
      deviceLabel: safeLabel,
      platform: safePlatform,
      sessionScope: safeScope,
      origin: 'code',
      status: 'pending',
      requestSecretHash: hashToken(requestSecret),
      expiresAt,
    });

    broadcastAccountEvent(record.accountId, 'pairing_request_created', {
      requestId,
      requestedRole: record.targetRole,
      deviceLabel: safeLabel,
      platform: safePlatform,
      sessionScope: safeScope,
      origin: 'code',
      createdAt: now.toISOString(),
      expiresAt: expiresAt.toISOString(),
    });

    res.status(202).json({
      status: 'pending',
      request: {
        requestId,
        requestSecret,
        requestedRole: record.targetRole,
        deviceLabel: safeLabel,
        platform: safePlatform,
        sessionScope: safeScope,
        origin: 'code',
        expiresAt: expiresAt.toISOString(),
      },
    });
  } catch (err) {
    console.error('[POST /api/pairing/claim]', err);
    res.status(500).json({ error: 'No se pudo iniciar la solicitud de vinculación.' });
  }
});

// Reverse QR flow (WhatsApp Web style) for PC / web browsers waiting to be scanned by caregiver's phone
app.post('/api/pairing/web-session', async (req, res) => {
  try {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    if (!checkClaimRateLimit(clientIp)) {
      res.status(429).json({
        error: 'Demasiadas solicitudes. Espera unos minutos antes de generar otro QR.',
      });
      return;
    }

    const {
      deviceLabel,
      platform = 'web',
      sessionScope = 'session',
      requestedRole = 'observer',
    } = req.body as {
      deviceLabel?: string;
      platform?: DevicePlatform;
      sessionScope?: SessionScope;
      requestedRole?: PairingRole;
    };

    const safePlatform: DevicePlatform = platform === 'android' ? 'android' : 'web';
    const safeScope: SessionScope =
      safePlatform === 'web' && sessionScope === 'session' ? 'session' : 'persistent';
    const safeRole: PairingRole = isValidPairingRole(requestedRole) ? requestedRole : 'observer';
    const safeLabel = String(deviceLabel ?? '').trim().slice(0, 60) || 'Navegador en PC';

    const requestId = `req-${crypto.randomBytes(8).toString('hex')}`;
    const requestSecret = generateLinkToken();
    const expiresAt = new Date(Date.now() + HANDSHAKE_TTL_MS);

    await PairingRequestModel.create({
      requestId,
      accountId: null,
      code: null,
      requestedRole: safeRole,
      approvedRole: null,
      deviceLabel: safeLabel,
      platform: safePlatform,
      sessionScope: safeScope,
      origin: 'web-qr',
      status: 'pending',
      requestSecretHash: hashToken(requestSecret),
      expiresAt,
    });

    res.status(201).json({
      status: 'pending',
      request: {
        requestId,
        requestSecret,
        requestedRole: safeRole,
        deviceLabel: safeLabel,
        platform: safePlatform,
        sessionScope: safeScope,
        origin: 'web-qr',
        expiresAt: expiresAt.toISOString(),
      },
    });
  } catch (err) {
    console.error('[POST /api/pairing/web-session]', err);
    res.status(500).json({ error: 'No se pudo generar el código QR de acceso.' });
  }
});

// List pending 2-step approval requests for the caregiver's family account
app.get('/api/pairing/requests', async (req, res) => {
  try {
    const auth = await authorizeAccountRequest(req, res);
    if (!auth) return;

    if (auth.isPairedAccount && auth.role !== 'caregiver') {
      res.status(403).json({
        error: 'Solo un cuidador puede consultar las solicitudes de vinculación.',
        code: 'FORBIDDEN_ROLE',
      });
      return;
    }

    const now = new Date();
    const pending = await PairingRequestModel.find({
      accountId: auth.accountId,
      status: 'pending',
      expiresAt: { $gt: now },
    })
      .sort({ createdAt: -1 })
      .lean<
        Array<{
          requestId: string;
          accountId: string | null;
          requestedRole: PairingRole;
          deviceLabel: string;
          platform: DevicePlatform;
          sessionScope: SessionScope;
          origin: 'code' | 'web-qr';
          createdAt?: Date;
          expiresAt: Date;
        }>
      >();

    res.json({
      requests: pending.map((r) => ({
        requestId: r.requestId,
        accountId: r.accountId,
        requestedRole: r.requestedRole,
        deviceLabel: r.deviceLabel,
        platform: r.platform ?? 'web',
        sessionScope: r.sessionScope ?? 'persistent',
        origin: r.origin ?? 'code',
        createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : now.toISOString(),
        expiresAt: new Date(r.expiresAt).toISOString(),
      })),
    });
  } catch (err) {
    console.error('[GET /api/pairing/requests]', err);
    res.status(500).json({ error: 'No se pudieron consultar las solicitudes pendientes.' });
  }
});

// Poll handshake status (via x-request-secret) OR inspect a scanned web-QR request (caregiver Bearer)
app.get('/api/pairing/requests/:requestId', async (req, res) => {
  try {
    const requestId = String(req.params.requestId ?? '').trim();
    if (!requestId) {
      res.status(400).json({ error: 'Falta el identificador de la solicitud.' });
      return;
    }

    const requestSecret = req.header('x-request-secret')?.trim();

    if (requestSecret) {
      const record = await PairingRequestModel.findOne({ requestId }).lean<{
        requestId: string;
        accountId: string | null;
        requestedRole: PairingRole;
        approvedRole: PairingRole | null;
        deviceLabel: string;
        platform: DevicePlatform;
        sessionScope: SessionScope;
        status: 'pending' | 'approved' | 'rejected';
        requestSecretHash: string;
        issuedDeviceId: string | null;
        issuedToken: string | null;
        issuedExpiresAt: Date | null;
        issuedLinkedAt: string | null;
        expiresAt: Date;
      }>();

      if (!record || record.requestSecretHash !== hashToken(requestSecret)) {
        res.status(404).json({ status: 'expired', error: 'La solicitud caducó o no existe.' });
        return;
      }

      if (record.status === 'rejected') {
        res.json({ status: 'rejected' });
        return;
      }

      if (record.status === 'pending') {
        if (new Date(record.expiresAt).getTime() <= Date.now()) {
          res.status(404).json({ status: 'expired', error: 'La solicitud de aprobación caducó.' });
          return;
        }
        res.json({
          status: 'pending',
          expiresAt: new Date(record.expiresAt).toISOString(),
        });
        return;
      }

      // Approved: atomically consume issuedToken once so it can never be retrieved twice
      const consumed = await PairingRequestModel.findOneAndUpdate(
        { requestId, status: 'approved', issuedToken: { $ne: null } },
        { $set: { issuedToken: null } },
        { new: false }
      ).lean<{
        accountId: string;
        approvedRole: PairingRole;
        deviceLabel: string;
        platform: DevicePlatform;
        sessionScope: SessionScope;
        issuedDeviceId: string;
        issuedToken: string;
        issuedExpiresAt: Date | null;
        issuedLinkedAt: string;
      }>();

      if (!consumed || !consumed.issuedToken || !consumed.accountId) {
        res.status(410).json({
          status: 'expired',
          error: 'Esta aprobación ya fue recogida. Solicita un nuevo código si lo necesitas.',
        });
        return;
      }

      const snapshot = await loadAccountSnapshot(consumed.accountId);
      const sanitizedState =
        consumed.approvedRole === 'observer'
          ? {
              ...snapshot.state,
              profile: {
                ...snapshot.state.profile,
                caregiverPin: '',
              },
            }
          : snapshot.state;

      res.json({
        status: 'approved',
        session: {
          accountId: consumed.accountId,
          deviceId: consumed.issuedDeviceId,
          linkToken: consumed.issuedToken,
          role: consumed.approvedRole,
          deviceLabel: consumed.deviceLabel,
          platform: consumed.platform ?? 'web',
          sessionScope: consumed.sessionScope ?? 'persistent',
          expiresAt: consumed.issuedExpiresAt
            ? new Date(consumed.issuedExpiresAt).toISOString()
            : null,
          linkedAt: consumed.issuedLinkedAt,
        },
        revision: snapshot.revision,
        updatedAt: snapshot.updatedAt,
        state: sanitizedState,
      });
      return;
    }

    // Caregiver inspecting a scanned web-QR approval link (?aprobar=REQUEST_ID)
    const auth = await authorizeAccountRequest(req, res);
    if (!auth) return;
    if (auth.isPairedAccount && auth.role !== 'caregiver') {
      res.status(403).json({
        error: 'Solo un cuidador puede aprobar dispositivos.',
        code: 'FORBIDDEN_ROLE',
      });
      return;
    }

    const record = await PairingRequestModel.findOne({
      requestId,
      status: 'pending',
      expiresAt: { $gt: new Date() },
    }).lean<{
      requestId: string;
      accountId: string | null;
      requestedRole: PairingRole;
      deviceLabel: string;
      platform: DevicePlatform;
      sessionScope: SessionScope;
      origin: 'code' | 'web-qr';
      createdAt?: Date;
      expiresAt: Date;
    }>();

    if (!record || (record.accountId && record.accountId !== auth.accountId)) {
      res.status(404).json({ error: 'Solicitud no encontrada o ya caducada.' });
      return;
    }

    res.json({
      request: {
        requestId: record.requestId,
        accountId: record.accountId,
        requestedRole: record.requestedRole,
        deviceLabel: record.deviceLabel,
        platform: record.platform ?? 'web',
        sessionScope: record.sessionScope ?? 'persistent',
        origin: record.origin ?? 'web-qr',
        createdAt: record.createdAt ? new Date(record.createdAt).toISOString() : new Date().toISOString(),
        expiresAt: new Date(record.expiresAt).toISOString(),
      },
    });
  } catch (err) {
    console.error('[GET /api/pairing/requests/:requestId]', err);
    res.status(500).json({ error: 'No se pudo consultar el estado de la solicitud.' });
  }
});

// Step 2 of 2-step handshake: caregiver explicitly approves a pending device (can adjust role)
app.post('/api/pairing/requests/:requestId/approve', async (req, res) => {
  try {
    const auth = await authorizeAccountRequest(req, res);
    if (!auth) return;

    if (auth.isPairedAccount && auth.role !== 'caregiver') {
      res.status(403).json({
        error: 'Solo un cuidador puede aprobar solicitudes de vinculación.',
        code: 'FORBIDDEN_ROLE',
      });
      return;
    }

    const requestId = String(req.params.requestId ?? '').trim();
    const {
      role: overrideRole,
      creatorLabel = 'Dispositivo del cuidador',
      creatorPlatform = 'web',
      initialState,
    } = (req.body ?? {}) as {
      role?: PairingRole;
      creatorLabel?: string;
      creatorPlatform?: DevicePlatform;
      initialState?: PillboxState;
    };

    const now = new Date();
    const pending = await PairingRequestModel.findOne({
      requestId,
      status: 'pending',
      expiresAt: { $gt: now },
    }).lean<{
      requestId: string;
      accountId: string | null;
      requestedRole: PairingRole;
      deviceLabel: string;
      platform: DevicePlatform;
      sessionScope: SessionScope;
    }>();

    if (!pending) {
      res.status(404).json({ error: 'La solicitud ya fue procesada o caducó.' });
      return;
    }

    if (pending.accountId && pending.accountId !== auth.accountId) {
      res.status(403).json({ error: 'Esta solicitud pertenece a otro pastillero.' });
      return;
    }

    let accountId = pending.accountId ?? auth.accountId;
    let creatorSession:
      | {
          accountId: string;
          deviceId: string;
          linkToken: string;
          role: PairingRole;
          deviceLabel: string;
          platform: DevicePlatform;
          sessionScope: SessionScope;
          expiresAt: string | null;
          linkedAt: string;
        }
      | undefined;

    // If caregiver scans a web-QR before their phone had been provisioned as a paired account
    if (!auth.isPairedAccount && !pending.accountId) {
      accountId = `fam-${crypto.randomBytes(8).toString('hex')}`;
      const creatorDeviceId = `dev-${crypto.randomBytes(6).toString('hex')}`;
      const creatorToken = generateLinkToken();
      const nowIso = now.toISOString();
      const safeCreatorPlatform: DevicePlatform = creatorPlatform === 'android' ? 'android' : 'web';
      const safeCreatorLabel = String(creatorLabel).trim().slice(0, 60) || 'Dispositivo principal';

      if (
        initialState &&
        Array.isArray(initialState.medications) &&
        initialState.profile &&
        initialState.reminderSettings
      ) {
        await persistFullState(accountId, initialState, false);
      } else {
        await ensureSeededAccount(accountId);
      }

      await LinkedDeviceModel.create({
        accountId,
        deviceId: creatorDeviceId,
        role: 'caregiver',
        deviceLabel: safeCreatorLabel,
        platform: safeCreatorPlatform,
        sessionScope: 'persistent',
        expiresAt: null,
        tokenHash: hashToken(creatorToken),
        pairedAt: nowIso,
        lastSeenAt: nowIso,
      });

      creatorSession = {
        accountId,
        deviceId: creatorDeviceId,
        linkToken: creatorToken,
        role: 'caregiver',
        deviceLabel: safeCreatorLabel,
        platform: safeCreatorPlatform,
        sessionScope: 'persistent',
        expiresAt: null,
        linkedAt: nowIso,
      };
    }

    const approvedRole: PairingRole = isValidPairingRole(overrideRole)
      ? overrideRole
      : pending.requestedRole;
    const deviceId = `dev-${crypto.randomBytes(6).toString('hex')}`;
    const linkToken = generateLinkToken();
    const nowIso = now.toISOString();
    const deviceExpiresAt =
      pending.sessionScope === 'session' ? new Date(Date.now() + TEMP_SESSION_TTL_MS) : null;

    const updated = await PairingRequestModel.findOneAndUpdate(
      { requestId, status: 'pending', expiresAt: { $gt: now } },
      {
        $set: {
          accountId,
          status: 'approved',
          approvedRole,
          issuedDeviceId: deviceId,
          issuedToken: linkToken,
          issuedExpiresAt: deviceExpiresAt,
          issuedLinkedAt: nowIso,
          expiresAt: new Date(Date.now() + 2 * 60 * 1000), // Keep briefly for pickup
        },
      },
      { new: true }
    );

    if (!updated) {
      res.status(409).json({ error: 'La solicitud ya fue procesada.' });
      return;
    }

    await LinkedDeviceModel.create({
      accountId,
      deviceId,
      role: approvedRole,
      deviceLabel: pending.deviceLabel,
      platform: pending.platform ?? 'web',
      sessionScope: pending.sessionScope ?? 'persistent',
      expiresAt: deviceExpiresAt,
      tokenHash: hashToken(linkToken),
      pairedAt: nowIso,
      lastSeenAt: nowIso,
    });

    broadcastAccountEvent(accountId, 'device_linked', {
      deviceId,
      role: approvedRole,
      deviceLabel: pending.deviceLabel,
      pairedAt: nowIso,
    });
    broadcastAccountEvent(accountId, 'pairing_requests_changed', { requestId, status: 'approved' });

    res.json({
      ok: true,
      device: {
        deviceId,
        role: approvedRole,
        deviceLabel: pending.deviceLabel,
        platform: pending.platform ?? 'web',
        sessionScope: pending.sessionScope ?? 'persistent',
        expiresAt: deviceExpiresAt ? deviceExpiresAt.toISOString() : null,
        pairedAt: nowIso,
        lastSeenAt: nowIso,
      },
      creatorSession,
    });
  } catch (err) {
    console.error('[POST /api/pairing/requests/:requestId/approve]', err);
    res.status(500).json({ error: 'No se pudo aprobar el dispositivo.' });
  }
});

// Step 2 of 2-step handshake: caregiver rejects a pending device
app.post('/api/pairing/requests/:requestId/reject', async (req, res) => {
  try {
    const auth = await authorizeAccountRequest(req, res);
    if (!auth) return;

    if (auth.isPairedAccount && auth.role !== 'caregiver') {
      res.status(403).json({
        error: 'Solo un cuidador puede rechazar solicitudes de vinculación.',
        code: 'FORBIDDEN_ROLE',
      });
      return;
    }

    const requestId = String(req.params.requestId ?? '').trim();
    const updated = await PairingRequestModel.findOneAndUpdate(
      {
        requestId,
        status: 'pending',
        $or: [{ accountId: auth.accountId }, { accountId: null }],
      },
      { $set: { status: 'rejected', issuedToken: null } },
      { new: true }
    );

    if (!updated) {
      res.status(404).json({ error: 'Solicitud no encontrada o ya procesada.' });
      return;
    }

    broadcastAccountEvent(auth.accountId, 'pairing_requests_changed', {
      requestId,
      status: 'rejected',
    });

    res.json({ ok: true, requestId });
  } catch (err) {
    console.error('[POST /api/pairing/requests/:requestId/reject]', err);
    res.status(500).json({ error: 'No se pudo rechazar la solicitud.' });
  }
});

// List active linked devices for this family pillbox
app.get('/api/pairing/devices', async (req, res) => {
  try {
    const auth = await authorizeAccountRequest(req, res);
    if (!auth) return;

    const now = new Date();
    const devices = await LinkedDeviceModel.find({
      accountId: auth.accountId,
      revokedAt: null,
      $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
    })
      .sort({ pairedAt: 1 })
      .lean<
        Array<{
          deviceId: string;
          role: PairingRole;
          deviceLabel: string;
          platform?: DevicePlatform;
          sessionScope?: SessionScope;
          expiresAt?: Date | null;
          pairedAt: string;
          lastSeenAt: string;
        }>
      >();

    res.json({
      accountId: auth.accountId,
      devices: devices.map((d) => ({
        deviceId: d.deviceId,
        role: d.role,
        deviceLabel: d.deviceLabel,
        platform: d.platform ?? 'web',
        sessionScope: d.sessionScope ?? 'persistent',
        expiresAt: d.expiresAt ? new Date(d.expiresAt).toISOString() : null,
        pairedAt: d.pairedAt,
        lastSeenAt: d.lastSeenAt,
        isCurrentDevice: d.deviceId === auth.deviceId,
      })),
    });
  } catch (err) {
    console.error('[GET /api/pairing/devices]', err);
    res.status(500).json({ error: 'No se pudieron consultar los dispositivos vinculados.' });
  }
});

// Revoke a linked device immediately
app.delete('/api/pairing/devices/:deviceId', async (req, res) => {
  try {
    const auth = await authorizeAccountRequest(req, res);
    if (!auth) return;

    const targetDeviceId = String(req.params.deviceId ?? '').trim();
    if (!targetDeviceId) {
      res.status(400).json({ error: 'Falta el identificador del dispositivo.' });
      return;
    }

    if (auth.isPairedAccount && auth.role !== 'caregiver') {
      const isObserverLeavingSelf =
        auth.role === 'observer' && auth.deviceId !== null && targetDeviceId === auth.deviceId;
      if (!isObserverLeavingSelf) {
        res.status(403).json({
          error: 'Solo un cuidador puede desvincular otros dispositivos.',
          code: 'FORBIDDEN_ROLE',
        });
        return;
      }
    }

    const revokedAt = new Date().toISOString();
    const updated = await LinkedDeviceModel.findOneAndUpdate(
      { accountId: auth.accountId, deviceId: targetDeviceId, revokedAt: null },
      { $set: { revokedAt } },
      { new: true }
    );

    if (!updated) {
      res.status(404).json({ error: 'Dispositivo no encontrado o ya desvinculado.' });
      return;
    }

    broadcastAccountEvent(auth.accountId, 'device_revoked', {
      deviceId: targetDeviceId,
      revokedAt,
    });

    res.json({ ok: true, deviceId: targetDeviceId });
  } catch (err) {
    console.error('[DELETE /api/pairing/devices/:deviceId]', err);
    res.status(500).json({ error: 'No se pudo desvincular el dispositivo.' });
  }
});

// Register Android FCM / Web push token for caregiver escalation notifications
app.post('/api/devices', async (req, res) => {
  try {
    const auth = await authorizeAccountRequest(req, res);
    if (!auth) return;

    const { token, platform, role } = req.body as {
      token?: string;
      platform?: 'android' | 'web';
      role?: PairingRole;
    };

    const effectiveRole: PairingRole | undefined = auth.role ?? (isValidPairingRole(role) ? role : undefined);

    if (!token || !platform || !effectiveRole) {
      res.status(400).json({ error: 'Faltan campos requeridos: token, platform, role.' });
      return;
    }

    await DeviceTokenModel.findOneAndUpdate(
      { accountId: auth.accountId, token },
      { $set: { accountId: auth.accountId, token, platform, role: effectiveRole } },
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
