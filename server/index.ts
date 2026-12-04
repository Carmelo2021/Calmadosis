import 'dotenv/config';
import crypto from 'node:crypto';
import cors from 'cors';
import express from 'express';
import { connectToMongo } from './db';
import {
  ActivityEventModel,
  DeviceTokenModel,
  DoseLogModel,
  LinkedDeviceModel,
  MedicationModel,
  PairingCodeModel,
  PillboxAccountModel,
} from './models';
import type { PairingRole, PillboxState } from '../src/types/pillbox';
import { createSeedState } from '../src/data/seedData';

const app = express();
const PORT = Number(process.env.PORT) || 4000;
const DEFAULT_ACCOUNT_ID = 'default-family';
const PAIRING_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_CLAIM_ATTEMPTS_PER_IP = 10;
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
  eventName: 'state_updated' | 'device_linked' | 'device_revoked',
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
    }>();

    if (!device || device.revokedAt) {
      res.status(401).json({
        error: 'Este dispositivo fue desvinculado o el acceso ya no es válido.',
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
  const linkedCount = await LinkedDeviceModel.countDocuments({
    accountId: requestedAccountId,
    revokedAt: null,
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
    res.json({
      changed: true,
      ...snapshot,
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

    const {
      targetRole = 'patient',
      creatorLabel = 'Dispositivo del cuidador',
      creatorRole = 'caregiver',
      initialState,
    } = req.body as {
      targetRole?: PairingRole;
      creatorLabel?: string;
      creatorRole?: PairingRole;
      initialState?: PillboxState;
    };

    const safeTargetRole: PairingRole = targetRole === 'caregiver' ? 'caregiver' : 'patient';
    const safeCreatorRole: PairingRole = creatorRole === 'patient' ? 'patient' : 'caregiver';

    let accountId = auth.accountId;
    let creatorDeviceId = auth.deviceId;
    let creatorSession:
      | {
          accountId: string;
          deviceId: string;
          linkToken: string;
          role: PairingRole;
          deviceLabel: string;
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

// Claim a 6-digit pairing code and receive a revocable device Bearer token + synced state
app.post('/api/pairing/claim', async (req, res) => {
  try {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    if (!checkClaimRateLimit(clientIp)) {
      res.status(429).json({
        error: 'Demasiados intentos. Espera unos minutos antes de volver a intentarlo.',
      });
      return;
    }

    const { code: rawCode, deviceLabel } = req.body as {
      code?: string;
      deviceLabel?: string;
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

    const deviceId = `dev-${crypto.randomBytes(6).toString('hex')}`;
    const linkToken = generateLinkToken();
    const nowIso = now.toISOString();
    const fallbackLabel =
      record.targetRole === 'patient' ? 'Teléfono del paciente' : 'Dispositivo del cuidador';
    const safeLabel = String(deviceLabel ?? '').trim().slice(0, 60) || fallbackLabel;

    await LinkedDeviceModel.create({
      accountId: record.accountId,
      deviceId,
      role: record.targetRole,
      deviceLabel: safeLabel,
      tokenHash: hashToken(linkToken),
      pairedAt: nowIso,
      lastSeenAt: nowIso,
    });

    const snapshot = await loadAccountSnapshot(record.accountId);

    broadcastAccountEvent(
      record.accountId,
      'device_linked',
      {
        deviceId,
        role: record.targetRole,
        deviceLabel: safeLabel,
        pairedAt: nowIso,
      },
      deviceId
    );

    res.json({
      session: {
        accountId: record.accountId,
        deviceId,
        linkToken,
        role: record.targetRole,
        deviceLabel: safeLabel,
        linkedAt: nowIso,
      },
      ...snapshot,
    });
  } catch (err) {
    console.error('[POST /api/pairing/claim]', err);
    res.status(500).json({ error: 'No se pudo completar la vinculación.' });
  }
});

// List active linked devices for this family pillbox
app.get('/api/pairing/devices', async (req, res) => {
  try {
    const auth = await authorizeAccountRequest(req, res);
    if (!auth) return;

    const devices = await LinkedDeviceModel.find({
      accountId: auth.accountId,
      revokedAt: null,
    })
      .sort({ pairedAt: 1 })
      .lean<
        Array<{
          deviceId: string;
          role: PairingRole;
          deviceLabel: string;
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
      role?: 'patient' | 'caregiver';
    };

    if (!token || !platform || !role) {
      res.status(400).json({ error: 'Faltan campos requeridos: token, platform, role.' });
      return;
    }

    await DeviceTokenModel.findOneAndUpdate(
      { accountId: auth.accountId, token },
      { $set: { accountId: auth.accountId, token, platform, role } },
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
