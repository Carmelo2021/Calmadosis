import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Link2,
  RefreshCw,
  Share2,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserCheck,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  LinkedDeviceInfo,
  PairingCodeChallenge,
  PairingRole,
  PairingSession,
  SyncStatusSnapshot,
} from '../types/pillbox';
import {
  buildPairingShareUrl,
  formatCountdown,
  formatPairingCode,
  formatRelativeSyncTime,
  isValidPairingCode,
  normalizePairingCode,
} from '../utils/pairingUtils';

interface PairingModalProps {
  open: boolean;
  initialTab?: 'generate' | 'claim';
  initialCode?: string | null;
  patientName: string;
  caregiverName: string;
  session: PairingSession | null;
  devices: LinkedDeviceInfo[];
  syncStatus: SyncStatusSnapshot;
  hasRemoteBackend: boolean;
  onClose: () => void;
  onGenerateCode: (targetRole: PairingRole) => Promise<PairingCodeChallenge>;
  onClaimCode: (code: string, deviceLabel: string) => Promise<void>;
  onRevokeDevice: (deviceId: string) => Promise<void>;
  onSyncNow: () => Promise<void>;
}

export function PairingModal({
  open,
  initialTab = 'generate',
  initialCode = null,
  patientName,
  caregiverName,
  session,
  devices,
  syncStatus,
  hasRemoteBackend,
  onClose,
  onGenerateCode,
  onClaimCode,
  onRevokeDevice,
  onSyncNow,
}: PairingModalProps) {
  const [tab, setTab] = useState<'generate' | 'claim'>(initialCode ? 'claim' : initialTab);
  const [targetRole, setTargetRole] = useState<PairingRole>('patient');
  const [challenge, setChallenge] = useState<PairingCodeChallenge | null>(null);
  const [codeInput, setCodeInput] = useState(initialCode ? formatPairingCode(initialCode) : '');
  const [deviceLabel, setDeviceLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [syncingNow, setSyncingNow] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [copiedType, setCopiedType] = useState<'code' | 'link' | null>(null);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!open) return;
    setTab(initialCode ? 'claim' : initialTab);
    if (initialCode) {
      setCodeInput(formatPairingCode(initialCode));
    }
    setError('');
    setSuccessMsg('');
    setConfirmRevokeId(null);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, initialTab, initialCode, onClose]);

  // Live 1-second tick for pairing code countdown & relative sync time
  useEffect(() => {
    if (!open) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [open]);

  if (!open) return null;

  const isDirectLinkFlow = Boolean(initialCode);
  const countdown = challenge ? formatCountdown(challenge.expiresAt, nowMs) : null;
  const codeExpired = challenge
    ? new Date(challenge.expiresAt).getTime() <= nowMs
    : false;

  const shareUrl =
    challenge && typeof window !== 'undefined'
      ? buildPairingShareUrl(window.location.origin, window.location.pathname, challenge.code)
      : '';

  const handleGenerate = async () => {
    setBusy(true);
    setError('');
    setSuccessMsg('');
    try {
      const next = await onGenerateCode(targetRole);
      setChallenge(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo generar el código.');
    } finally {
      setBusy(false);
    }
  };

  const handleCopyCode = async () => {
    if (!challenge) return;
    try {
      await navigator.clipboard.writeText(formatPairingCode(challenge.code));
      setCopiedType('code');
      window.setTimeout(() => setCopiedType(null), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleShareLink = async () => {
    if (!challenge || !shareUrl) return;
    const text = `Conecta tu CalmaDosis al pastillero de ${patientName} con el código ${formatPairingCode(
      challenge.code
    )} (válido por 10 minutos):`;

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'Vincular CalmaDosis',
          text,
          url: shareUrl,
        });
        return;
      } catch {
        // Fallback to clipboard copy if user cancelled or share unavailable
      }
    }

    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedType('link');
      window.setTimeout(() => setCopiedType(null), 2500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleSubmitClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = normalizePairingCode(codeInput);
    if (!isValidPairingCode(clean)) {
      setError('Ingresa los 6 números del código.');
      return;
    }

    setBusy(true);
    setError('');
    setSuccessMsg('');
    try {
      await onClaimCode(clean, deviceLabel.trim());
      setSuccessMsg('¡Dispositivo vinculado correctamente! Ya está sincronizado.');
      setCodeInput('');
      setDeviceLabel('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar la vinculación.');
    } finally {
      setBusy(false);
    }
  };

  const handleSyncNow = async () => {
    setSyncingNow(true);
    try {
      await onSyncNow();
    } finally {
      setSyncingNow(false);
    }
  };

  const statusMeta = (() => {
    switch (syncStatus.connection) {
      case 'live':
        return {
          label: 'En vivo · Sincronización automática',
          badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
          dotClass: 'bg-emerald-500',
          icon: Wifi,
        };
      case 'syncing':
        return {
          label: 'Sincronizando cambios...',
          badgeClass: 'bg-teal-50 text-teal-900 border-teal-200',
          dotClass: 'bg-teal-600',
          icon: RefreshCw,
        };
      case 'offline':
        return {
          label: syncStatus.pendingChanges
            ? 'Sin conexión · Cambios en cola segura'
            : 'Sin conexión · Modo local',
          badgeClass: 'bg-amber-50 text-amber-900 border-amber-200',
          dotClass: 'bg-amber-500',
          icon: WifiOff,
        };
      case 'revoked':
        return {
          label: 'Dispositivo desvinculado',
          badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
          dotClass: 'bg-rose-600',
          icon: WifiOff,
        };
      case 'error':
        return {
          label: 'Reconectando con el servidor...',
          badgeClass: 'bg-amber-50 text-amber-900 border-amber-200',
          dotClass: 'bg-amber-500',
          icon: WifiOff,
        };
      default:
        return {
          label: hasRemoteBackend
            ? 'Listo para sincronizar'
            : 'Modo local (sincroniza entre pestañas)',
          badgeClass: 'bg-slate-100 text-slate-800 border-slate-200',
          dotClass: 'bg-teal-600',
          icon: Wifi,
        };
    }
  })();

  const StatusIcon = statusMeta.icon;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pairing-modal-title"
    >
      <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-3xl border border-slate-200 bg-white pb-safe">
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-5 py-4 sm:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-800">
              <Link2 className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 id="pairing-modal-title" className="truncate text-lg font-bold text-slate-900">
                {isDirectLinkFlow ? 'Conectar tu CalmaDosis' : 'Vincular paciente y cuidador'}
              </h2>
              <p className="truncate text-xs text-slate-500">
                Pastillero de {patientName} · Cuidador: {caregiverName}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ventana de vinculación"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-5 p-5 sm:p-6">
          {/* Live sync status banner (hidden during ultra-simple 1-tap direct link flow) */}
          {!isDirectLinkFlow && (
            <div className={`rounded-2xl border p-4 ${statusMeta.badgeClass}`}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span
                    className={`h-2.5 w-2.5 shrink-0 rounded-full ${statusMeta.dotClass}`}
                    aria-hidden="true"
                  />
                  <div>
                    <p className="flex items-center gap-1.5 text-sm font-semibold">
                      <StatusIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{statusMeta.label}</span>
                    </p>
                    <p className="mt-0.5 text-xs opacity-85">
                      Última actualización: {formatRelativeSyncTime(syncStatus.lastSyncedAt, nowMs)}
                      {session ? ` · Cuenta ${session.accountId.slice(0, 12)}` : ''}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleSyncNow}
                  disabled={syncingNow}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-current/20 bg-white/80 px-3.5 py-1.5 text-xs font-semibold transition-colors hover:bg-white cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${syncingNow ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>Actualizar ahora</span>
                </button>
              </div>

              {!hasRemoteBackend && (
                <p className="mt-2.5 border-t border-slate-200/80 pt-2.5 text-xs text-slate-600">
                  Para sincronizar entre dos teléfonos distintos en tiempo real, configura{' '}
                  <code className="font-mono font-semibold text-slate-800">VITE_API_URL</code> con
                  tu servidor de CalmaDosis. Mientras tanto puedes probar todo el flujo aquí mismo
                  entre dos pestañas.
                </p>
              )}
            </div>
          )}

          {/* Mode Tabs (hidden in 1-tap direct link flow so patient sees zero distractions) */}
          {!isDirectLinkFlow && (
            <div
              role="tablist"
              aria-label="Opciones de vinculación"
              className="grid grid-cols-2 gap-1.5 rounded-2xl bg-slate-100 p-1.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'generate'}
                onClick={() => {
                  setTab('generate');
                  setError('');
                  setSuccessMsg('');
                }}
                className={`min-h-[44px] rounded-xl px-3 py-2 text-sm font-semibold transition-colors cursor-pointer ${
                  tab === 'generate'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Generar código
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'claim'}
                onClick={() => {
                  setTab('claim');
                  setError('');
                  setSuccessMsg('');
                }}
                className={`min-h-[44px] rounded-xl px-3 py-2 text-sm font-semibold transition-colors cursor-pointer ${
                  tab === 'claim'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Ingresar código
              </button>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800"
            >
              {error}
            </div>
          )}

          {successMsg && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900"
            >
              <Check className="h-5 w-5 shrink-0 text-emerald-700" aria-hidden="true" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* TAB 1: GENERATE SECURE 6-DIGIT CODE */}
          {tab === 'generate' && !isDirectLinkFlow && (
            <div className="space-y-4">
              <div>
                <span className="block text-sm font-semibold text-slate-800">
                  1. ¿Qué teléfono vas a vincular?
                </span>
                <div className="mt-2 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => {
                      setTargetRole('patient');
                      setChallenge(null);
                    }}
                    className={`flex min-h-[56px] items-center gap-3 rounded-2xl border-2 px-4 py-3 text-left transition-colors cursor-pointer ${
                      targetRole === 'patient'
                        ? 'border-teal-600 bg-teal-50/70 text-teal-950'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Smartphone className="h-5 w-5 shrink-0 text-teal-700" aria-hidden="true" />
                    <div>
                      <p className="text-sm font-bold">Teléfono de {patientName}</p>
                      <p className="text-xs text-slate-600">Se abrirá en Vista Paciente</p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setTargetRole('caregiver');
                      setChallenge(null);
                    }}
                    className={`flex min-h-[56px] items-center gap-3 rounded-2xl border-2 px-4 py-3 text-left transition-colors cursor-pointer ${
                      targetRole === 'caregiver'
                        ? 'border-teal-600 bg-teal-50/70 text-teal-950'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <UserCheck className="h-5 w-5 shrink-0 text-teal-700" aria-hidden="true" />
                    <div>
                      <p className="text-sm font-bold">Otro cuidador</p>
                      <p className="text-xs text-slate-600">Seguimiento compartido en vivo</p>
                    </div>
                  </button>
                </div>
              </div>

              {!challenge || codeExpired ? (
                <button
                  type="button"
                  onClick={handleGenerate}
                  disabled={busy}
                  className="inline-flex min-h-[56px] w-full items-center justify-center gap-2 rounded-2xl bg-teal-700 px-5 py-3.5 text-base font-bold text-white transition-colors hover:bg-teal-800 cursor-pointer disabled:opacity-60"
                >
                  <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                  <span>
                    {busy
                      ? 'Generando código...'
                      : codeExpired
                        ? 'El código caducó · Generar uno nuevo'
                        : 'Generar código seguro de 6 dígitos'}
                  </span>
                </button>
              ) : (
                <div className="rounded-3xl border-2 border-teal-200 bg-teal-50/60 p-5 text-center">
                  <p className="text-xs font-semibold uppercase tracking-wider text-teal-900">
                    Código de un solo uso · Caduca en{' '}
                    <span className="font-mono tabular-nums">{countdown}</span>
                  </p>
                  <p
                    data-testid="pairing-generated-code"
                    className="mt-3 font-mono text-4xl font-extrabold tracking-[0.2em] text-slate-900 tabular-nums sm:text-5xl"
                  >
                    {formatPairingCode(challenge.code)}
                  </p>
                  <p className="mt-2 text-sm text-slate-700">
                    Compártelo o ábrelo en el otro teléfono para vincular sin contraseñas.
                  </p>

                  <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={handleCopyCode}
                      className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-teal-300 bg-white px-4 py-2.5 text-sm font-semibold text-teal-950 transition-colors hover:bg-teal-100 cursor-pointer"
                    >
                      {copiedType === 'code' ? (
                        <>
                          <Check className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                          <span>Código copiado</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-4 w-4" aria-hidden="true" />
                          <span>Copiar código</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={handleShareLink}
                      className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-teal-800 cursor-pointer"
                    >
                      {copiedType === 'link' ? (
                        <>
                          <Check className="h-4 w-4" aria-hidden="true" />
                          <span>Enlace copiado</span>
                        </>
                      ) : (
                        <>
                          <Share2 className="h-4 w-4" aria-hidden="true" />
                          <span>Compartir enlace directo</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}

              <p className="flex items-start gap-2 text-xs text-slate-600">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />
                <span>
                  Cada dispositivo recibe su propia llave segura. Si cambian de teléfono, puedes
                  revocar el acceso con un solo toque sin afectar a los demás.
                </span>
              </p>
            </div>
          )}

          {/* TAB 2: ENTER 6-DIGIT CODE (ALSO USED FOR 1-TAP SENIOR DIRECT LINK FLOW) */}
          {(tab === 'claim' || isDirectLinkFlow) && (
            <form onSubmit={handleSubmitClaim} className="space-y-4">
              {isDirectLinkFlow && (
                <p className="text-base leading-relaxed text-slate-700">
                  Tu cuidador te compartió este código para mantener tus medicamentos sincronizados
                  en este celular. Solo confirma abajo:
                </p>
              )}

              <div>
                <label
                  htmlFor="pairing-code-input"
                  className="block text-base font-semibold text-slate-900"
                >
                  Código de 6 dígitos
                </label>
                <input
                  id="pairing-code-input"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={7}
                  value={codeInput}
                  onChange={(e) => {
                    setCodeInput(formatPairingCode(e.target.value));
                    setError('');
                  }}
                  placeholder="000-000"
                  className="mt-2 w-full rounded-2xl border-2 border-slate-300 bg-white px-4 py-4 text-center font-mono text-3xl font-bold tracking-[0.25em] text-slate-900 placeholder:text-slate-300"
                />
              </div>

              {!isDirectLinkFlow && (
                <div>
                  <label
                    htmlFor="pairing-device-label"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Nombre de este teléfono (opcional)
                  </label>
                  <input
                    id="pairing-device-label"
                    type="text"
                    maxLength={50}
                    value={deviceLabel}
                    onChange={(e) => setDeviceLabel(e.target.value)}
                    placeholder={`Ej. Celular de ${patientName}`}
                    className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={busy || !isValidPairingCode(codeInput)}
                className="inline-flex min-h-[60px] w-full items-center justify-center gap-2 rounded-2xl bg-teal-700 px-6 py-4 text-lg font-bold text-white transition-colors hover:bg-teal-800 cursor-pointer disabled:opacity-50"
              >
                <Link2 className="h-5 w-5" aria-hidden="true" />
                <span>{busy ? 'Conectando...' : 'Conectar ahora'}</span>
              </button>
            </form>
          )}

          {/* Linked Devices Security List */}
          {!isDirectLinkFlow && (
            <section className="border-t border-slate-200 pt-5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">
                  Dispositivos vinculados ({devices.length})
                </h3>
                <span className="text-xs text-slate-500">Acceso revocable en 1 toque</span>
              </div>

              {devices.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">
                  Todavía no hay teléfonos vinculados. Genera un código de 6 dígitos para conectar
                  el teléfono de {patientName}.
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-slate-50/50">
                  {devices.map((device) => {
                    const isConfirming = confirmRevokeId === device.deviceId;
                    return (
                      <li
                        key={device.deviceId}
                        className="flex items-center justify-between gap-3 px-4 py-3"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-slate-900">
                            {device.deviceLabel}
                            {device.isCurrentDevice && (
                              <span className="ml-2 rounded-md bg-teal-100 px-2 py-0.5 text-[11px] font-bold text-teal-900">
                                Este dispositivo
                              </span>
                            )}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-600">
                            {device.role === 'patient' ? 'Paciente' : 'Cuidador'} · Activo{' '}
                            {formatRelativeSyncTime(device.lastSeenAt, nowMs).toLowerCase()}
                          </p>
                        </div>

                        {isConfirming ? (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={async () => {
                                await onRevokeDevice(device.deviceId);
                                setConfirmRevokeId(null);
                              }}
                              className="min-h-[38px] rounded-xl bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-800 cursor-pointer"
                            >
                              Revocar
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmRevokeId(null)}
                              className="min-h-[38px] rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                            >
                              No
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmRevokeId(device.deviceId)}
                            aria-label={`Desvincular ${device.deviceLabel}`}
                            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Desvincular</span>
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
