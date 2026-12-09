import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  Check,
  Clock,
  Copy,
  Eye,
  Link2,
  Loader2,
  Monitor,
  QrCode,
  RefreshCw,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserCheck,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  ActivePairingRequestTicket,
  LinkedDeviceInfo,
  PairingCodeChallenge,
  PairingRole,
  PairingSession,
  PendingPairingRequest,
  SessionScope,
  SyncStatusSnapshot,
} from '../types/pillbox';
import {
  buildPairingApprovalUrl,
  buildPairingShareUrl,
  formatCountdown,
  formatPairingCode,
  formatRelativeSyncTime,
  getPairingRoleLabel,
  getSessionScopeLabel,
  isValidPairingCode,
  normalizePairingCode,
} from '../utils/pairingUtils';
import { getCurrentDeviceAutoLabel } from '../services/syncService';
import { QrCodeBox } from './QrCodeBox';

type ModalTab = 'generate' | 'claim' | 'web-qr';

interface PairingModalProps {
  open: boolean;
  initialTab?: ModalTab;
  initialCode?: string | null;
  incomingApprovalRequest?: PendingPairingRequest | null;
  isObserver?: boolean;
  patientOnly?: boolean;
  patientName: string;
  caregiverName: string;
  session: PairingSession | null;
  devices: LinkedDeviceInfo[];
  pendingRequests: PendingPairingRequest[];
  activeTicket: ActivePairingRequestTicket | null;
  ticketNotice: string | null;
  syncStatus: SyncStatusSnapshot;
  hasRemoteBackend: boolean;
  onClose: () => void;
  onGenerateCode: (targetRole: PairingRole) => Promise<PairingCodeChallenge>;
  onClaimCode: (code: string, deviceLabel: string, sessionScope: SessionScope) => Promise<void>;
  onStartWebQrSession: (
    requestedRole: PairingRole,
    deviceLabel: string,
    sessionScope: SessionScope
  ) => Promise<void>;
  onCancelActiveTicket: () => void;
  onApproveRequest: (requestId: string, role: PairingRole) => Promise<void>;
  onRejectRequest: (requestId: string) => Promise<void>;
  onRevokeDevice: (deviceId: string) => Promise<void>;
  onSyncNow: () => Promise<void>;
}

export function PairingModal({
  open,
  initialTab = 'generate',
  initialCode = null,
  incomingApprovalRequest = null,
  isObserver = false,
  patientOnly = false,
  patientName,
  caregiverName,
  session,
  devices,
  pendingRequests,
  activeTicket,
  ticketNotice,
  syncStatus,
  hasRemoteBackend,
  onClose,
  onGenerateCode,
  onClaimCode,
  onStartWebQrSession,
  onCancelActiveTicket,
  onApproveRequest,
  onRejectRequest,
  onRevokeDevice,
  onSyncNow,
}: PairingModalProps) {
  const isNative = Capacitor.isNativePlatform();
  const [tab, setTab] = useState<ModalTab>(
    patientOnly || initialCode || isObserver ? 'claim' : initialTab
  );
  const [targetRole, setTargetRole] = useState<PairingRole>('patient');
  const [webQrRole, setWebQrRole] = useState<PairingRole>('observer');
  const [sessionScope, setSessionScope] = useState<SessionScope>(
    isNative ? 'persistent' : 'persistent'
  );
  const [webQrSessionScope, setWebQrSessionScope] = useState<SessionScope>('session');
  const [challenge, setChallenge] = useState<PairingCodeChallenge | null>(null);
  const [codeInput, setCodeInput] = useState(initialCode ? formatPairingCode(initialCode) : '');
  const [deviceLabel, setDeviceLabel] = useState(() => getCurrentDeviceAutoLabel());
  const [roleOverrides, setRoleOverrides] = useState<Record<string, PairingRole>>({});
  const [busy, setBusy] = useState(false);
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null);
  const [syncingNow, setSyncingNow] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [copiedType, setCopiedType] = useState<'code' | 'link' | 'qr-link' | null>(null);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!open) return;
    setTab(patientOnly || initialCode || isObserver ? 'claim' : initialTab);
    if (initialCode) {
      setCodeInput(formatPairingCode(initialCode));
    }
    setDeviceLabel((prev) => prev || getCurrentDeviceAutoLabel());
    setError('');
    setSuccessMsg('');
    setConfirmRevokeId(null);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, initialTab, initialCode, isObserver, patientOnly, onClose]);

  useEffect(() => {
    if (!open) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [open]);

  if (!open) return null;

  const isDirectLinkFlow = Boolean(initialCode);
  const isScannedApprovalFlow = !patientOnly && Boolean(incomingApprovalRequest);
  const countdown = challenge ? formatCountdown(challenge.expiresAt, nowMs) : null;
  const codeExpired = challenge ? new Date(challenge.expiresAt).getTime() <= nowMs : false;
  const ticketCountdown = activeTicket ? formatCountdown(activeTicket.expiresAt, nowMs) : null;
  const ticketExpired = activeTicket
    ? new Date(activeTicket.expiresAt).getTime() <= nowMs
    : false;

  const shareUrl =
    challenge && typeof window !== 'undefined'
      ? buildPairingShareUrl(window.location.origin, window.location.pathname, challenge.code)
      : '';

  const webQrApprovalUrl =
    activeTicket && activeTicket.origin === 'web-qr' && typeof window !== 'undefined'
      ? buildPairingApprovalUrl(
          window.location.origin,
          window.location.pathname,
          activeTicket.requestId
        )
      : '';

  // Combine incoming scanned request (if any) with list of pending requests without duplicates
  const allPendingRequests: PendingPairingRequest[] = incomingApprovalRequest
    ? [
        incomingApprovalRequest,
        ...pendingRequests.filter((r) => r.requestId !== incomingApprovalRequest.requestId),
      ]
    : pendingRequests;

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
    const roleHint =
      challenge.targetRole === 'observer'
        ? 'como observador (solo lectura)'
        : challenge.targetRole === 'caregiver'
          ? 'como cuidador'
          : 'en Vista Paciente';
    const text = `Conecta tu CalmaDosis al pastillero de ${patientName} ${roleHint} con el código ${formatPairingCode(
      challenge.code
    )} (requiere aprobación del cuidador):`;

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'Vincular CalmaDosis',
          text,
          url: shareUrl,
        });
        return;
      } catch {
        // Fallback to clipboard copy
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

  const handleCopyWebQrLink = async () => {
    if (!webQrApprovalUrl) return;
    try {
      await navigator.clipboard.writeText(webQrApprovalUrl);
      setCopiedType('qr-link');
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
      await onClaimCode(clean, deviceLabel.trim(), isNative ? 'persistent' : sessionScope);
      setCodeInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo enviar la solicitud.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateWebQr = async () => {
    setBusy(true);
    setError('');
    setSuccessMsg('');
    try {
      await onStartWebQrSession(
        webQrRole,
        deviceLabel.trim() || getCurrentDeviceAutoLabel(),
        webQrSessionScope
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo generar el QR de acceso.');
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
  const showWebQrTab =
    !patientOnly && !isNative && !isObserver && !isDirectLinkFlow && !isScannedApprovalFlow;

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
                {isScannedApprovalFlow
                  ? 'Aprobar dispositivo'
                  : patientOnly || isDirectLinkFlow
                    ? 'Conectar tu CalmaDosis'
                    : isObserver
                      ? 'Estado y vínculo (Observador)'
                      : 'Vincular dispositivos'}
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
          {/* Live sync status banner */}
          {!patientOnly && !isDirectLinkFlow && !isScannedApprovalFlow && (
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
                      {session
                        ? ` · ${getPairingRoleLabel(session.role)} (${getSessionScopeLabel(
                            session.sessionScope
                          )})`
                        : ''}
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
                  Para sincronizar entre equipos distintos en tiempo real, configura{' '}
                  <code className="font-mono font-semibold text-slate-800">VITE_API_URL</code>. En
                  modo local puedes probar la aprobación en 2 pasos y el QR entre dos pestañas.
                </p>
              )}
            </div>
          )}

          {/* Pending 2-step approval requests (shown prominently for caregivers) */}
          {!patientOnly && !isObserver && allPendingRequests.length > 0 && (
            <section
              aria-label="Solicitudes pendientes de aprobación"
              className="space-y-3 rounded-2xl border-2 border-amber-300 bg-amber-50/80 p-4"
            >
              <div className="flex items-center gap-2 text-amber-950">
                <ShieldAlert className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                <h3 className="text-sm font-bold">
                  Esperando tu aprobación ({allPendingRequests.length})
                </h3>
              </div>

              <div className="space-y-2.5">
                {allPendingRequests.map((req) => {
                  const selectedRole = roleOverrides[req.requestId] ?? req.requestedRole;
                  const isBusy = busyRequestId === req.requestId;
                  const reqCountdown = formatCountdown(req.expiresAt, nowMs);
                  return (
                    <div
                      key={req.requestId}
                      className="rounded-xl border border-amber-200 bg-white p-3.5 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                            {req.platform === 'android' ? (
                              <Smartphone className="h-4 w-4 text-slate-500" aria-hidden="true" />
                            ) : (
                              <Monitor className="h-4 w-4 text-slate-500" aria-hidden="true" />
                            )}
                            <span className="truncate">{req.deviceLabel}</span>
                          </p>
                          <p className="mt-0.5 text-xs text-slate-600">
                            {req.origin === 'web-qr' ? 'QR desde PC' : 'Código de 6 dígitos'} ·{' '}
                            {getSessionScopeLabel(req.sessionScope)} · Caduca en{' '}
                            <span className="font-mono tabular-nums">{reqCountdown}</span>
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <label
                          htmlFor={`modal-approve-role-${req.requestId}`}
                          className="text-xs font-medium text-slate-600"
                        >
                          Rol:
                        </label>
                        <select
                          id={`modal-approve-role-${req.requestId}`}
                          value={selectedRole}
                          disabled={isBusy}
                          onChange={(e) =>
                            setRoleOverrides((prev) => ({
                              ...prev,
                              [req.requestId]: e.target.value as PairingRole,
                            }))
                          }
                          className="min-h-[38px] flex-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900"
                        >
                          <option value="patient">Paciente</option>
                          <option value="caregiver">Cuidador (control total)</option>
                          <option value="observer">Observador (solo lectura)</option>
                        </select>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={async () => {
                            setBusyRequestId(req.requestId);
                            setError('');
                            try {
                              await onApproveRequest(req.requestId, selectedRole);
                              setSuccessMsg(
                                `${req.deviceLabel} aprobado como ${getPairingRoleLabel(
                                  selectedRole
                                )}.`
                              );
                            } catch (err) {
                              setError(
                                err instanceof Error
                                  ? err.message
                                  : 'No se pudo aprobar el dispositivo.'
                              );
                            } finally {
                              setBusyRequestId(null);
                            }
                          }}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-teal-800 cursor-pointer disabled:opacity-60"
                        >
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Aprobar</span>
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={async () => {
                            setBusyRequestId(req.requestId);
                            try {
                              await onRejectRequest(req.requestId);
                            } finally {
                              setBusyRequestId(null);
                            }
                          }}
                          className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 cursor-pointer disabled:opacity-60"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Rechazar</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Mode Tabs */}
          {!patientOnly && !isDirectLinkFlow && !isObserver && !isScannedApprovalFlow && (
            <div
              role="tablist"
              aria-label="Opciones de vinculación"
              className={`grid gap-1.5 rounded-2xl bg-slate-100 p-1.5 ${
                showWebQrTab ? 'grid-cols-3' : 'grid-cols-2'
              }`}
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
                className={`min-h-[44px] rounded-xl px-2.5 py-2 text-xs font-semibold transition-colors cursor-pointer sm:text-sm ${
                  tab === 'generate'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Invitar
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
                className={`min-h-[44px] rounded-xl px-2.5 py-2 text-xs font-semibold transition-colors cursor-pointer sm:text-sm ${
                  tab === 'claim'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Ingresar código
              </button>
              {showWebQrTab && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'web-qr'}
                  onClick={() => {
                    setTab('web-qr');
                    setError('');
                    setSuccessMsg('');
                  }}
                  className={`inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl px-2.5 py-2 text-xs font-semibold transition-colors cursor-pointer sm:text-sm ${
                    tab === 'web-qr'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <QrCode className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>QR en PC</span>
                </button>
              )}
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

          {ticketNotice && !error && (
            <div
              role="alert"
              className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900"
            >
              {ticketNotice}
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

          {/* TAB 1: GENERATE 6-DIGIT CODE + INVITATION QR */}
          {tab === 'generate' &&
            !patientOnly &&
            !isDirectLinkFlow &&
            !isObserver &&
            !isScannedApprovalFlow && (
            <div className="space-y-4">
              <div>
                <span className="block text-sm font-semibold text-slate-800">
                  1. ¿Qué perfil vas a vincular?
                </span>
                <div className="mt-2 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <button
                    type="button"
                    onClick={() => {
                      setTargetRole('patient');
                      setChallenge(null);
                    }}
                    className={`flex min-h-[64px] items-start gap-2.5 rounded-2xl border-2 px-3.5 py-3 text-left transition-colors cursor-pointer ${
                      targetRole === 'patient'
                        ? 'border-teal-600 bg-teal-50/70 text-teal-950'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Smartphone className="mt-0.5 h-5 w-5 shrink-0 text-teal-700" aria-hidden="true" />
                    <div>
                      <p className="text-sm font-bold">Paciente ({patientName})</p>
                      <p className="text-xs text-slate-600">Vista simple para confirmar tomas</p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setTargetRole('caregiver');
                      setChallenge(null);
                    }}
                    className={`flex min-h-[64px] items-start gap-2.5 rounded-2xl border-2 px-3.5 py-3 text-left transition-colors cursor-pointer ${
                      targetRole === 'caregiver'
                        ? 'border-teal-600 bg-teal-50/70 text-teal-950'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <UserCheck className="mt-0.5 h-5 w-5 shrink-0 text-teal-700" aria-hidden="true" />
                    <div>
                      <p className="text-sm font-bold">Otro cuidador</p>
                      <p className="text-xs text-slate-600">Control total de pauta y botiquín</p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setTargetRole('observer');
                      setChallenge(null);
                    }}
                    className={`flex min-h-[64px] items-start gap-2.5 rounded-2xl border-2 px-3.5 py-3 text-left transition-colors cursor-pointer ${
                      targetRole === 'observer'
                        ? 'border-sky-600 bg-sky-50/70 text-sky-950'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Eye className="mt-0.5 h-5 w-5 shrink-0 text-sky-700" aria-hidden="true" />
                    <div>
                      <p className="text-sm font-bold">Observador</p>
                      <p className="text-xs text-slate-600">Solo lectura en vivo y alertas</p>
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
                      ? 'Generando invitación...'
                      : codeExpired
                        ? 'El código caducó · Generar uno nuevo'
                        : 'Generar código y QR seguro'}
                  </span>
                </button>
              ) : (
                <div className="rounded-3xl border-2 border-teal-200 bg-teal-50/60 p-5 text-center space-y-4">
                  <p className="text-xs font-semibold uppercase tracking-wider text-teal-900">
                    Invitación para {getPairingRoleLabel(challenge.targetRole)} · Caduca en{' '}
                    <span className="font-mono tabular-nums">{countdown}</span>
                  </p>

                  {shareUrl && (
                    <div className="flex justify-center">
                      <QrCodeBox
                        value={shareUrl}
                        label={`Código QR para vincular como ${getPairingRoleLabel(
                          challenge.targetRole
                        )}`}
                        size={168}
                      />
                    </div>
                  )}

                  <p
                    data-testid="pairing-generated-code"
                    className="font-mono text-4xl font-extrabold tracking-[0.2em] text-slate-900 tabular-nums sm:text-5xl"
                  >
                    {formatPairingCode(challenge.code)}
                  </p>
                  <p className="text-xs text-slate-700">
                    Escanea el QR, abre el enlace o escribe el código. Luego te pediremos confirmar
                    la solicitud aquí mismo (verificación en 2 pasos).
                  </p>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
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
                          <span>Compartir enlace</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}

              <p className="flex items-start gap-2 text-xs text-slate-600">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />
                <span>
                  Verificación en 2 pasos activa: ningún equipo recibe datos del pastillero hasta
                  que tú pulses <strong>Aprobar</strong>.
                </span>
              </p>
            </div>
          )}

          {/* TAB 2: ENTER 6-DIGIT CODE (AND STEP 2 WAITING VIEW) */}
          {(patientOnly || tab === 'claim' || isDirectLinkFlow) && !isScannedApprovalFlow && (
            <>
              {activeTicket && activeTicket.origin === 'code' && !ticketExpired ? (
                <div className="rounded-3xl border-2 border-teal-200 bg-teal-50/60 p-6 text-center space-y-4">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-teal-700 shadow-2xs">
                    <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-slate-900">
                      Esperando aprobación del cuidador
                    </h3>
                    <p className="mt-1 text-sm text-slate-700">
                      Pide a <strong>{caregiverName}</strong> que toque <strong>Aprobar</strong>{' '}
                      en su CalmaDosis para conectar <strong>{activeTicket.deviceLabel}</strong>.
                    </p>
                  </div>
                  <div className="inline-flex items-center gap-2 rounded-full border border-teal-200 bg-white px-4 py-1.5 text-xs font-semibold text-teal-900">
                    <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      Expira en <span className="font-mono tabular-nums">{ticketCountdown}</span> ·{' '}
                      {getSessionScopeLabel(activeTicket.sessionScope)}
                    </span>
                  </div>
                  <div>
                    <button
                      type="button"
                      onClick={onCancelActiveTicket}
                      className="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Cancelar solicitud
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSubmitClaim} className="space-y-4">
                  {(isDirectLinkFlow || patientOnly) && (
                    <p className="text-base leading-relaxed text-slate-700">
                      {isDirectLinkFlow
                        ? 'Tu cuidador te compartió este código para conectar este equipo al pastillero. Confirma abajo y luego tu cuidador aprobará el acceso:'
                        : 'Pide a tu cuidador el código de 6 dígitos para conectar este celular al pastillero:'}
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
                        Nombre de este dispositivo
                      </label>
                      <input
                        id="pairing-device-label"
                        type="text"
                        maxLength={50}
                        value={deviceLabel}
                        onChange={(e) => setDeviceLabel(e.target.value)}
                        placeholder={`Ej. ${getCurrentDeviceAutoLabel()}`}
                        className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400"
                      />
                    </div>
                  )}

                  {/* PC / Web session scope selector */}
                  {!isNative && (
                    <fieldset className="space-y-2">
                      <legend className="text-xs font-semibold text-slate-700">
                        Duración de la sesión en este navegador
                      </legend>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <button
                          type="button"
                          onClick={() => setSessionScope('persistent')}
                          className={`rounded-xl border-2 px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                            sessionScope === 'persistent'
                              ? 'border-teal-600 bg-teal-50/70 text-teal-950'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <p className="text-xs font-bold">Recordar este equipo</p>
                          <p className="mt-0.5 text-[11px] text-slate-600">
                            Ideal para tu PC o celular personal
                          </p>
                        </button>
                        <button
                          type="button"
                          onClick={() => setSessionScope('session')}
                          className={`rounded-xl border-2 px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                            sessionScope === 'session'
                              ? 'border-sky-600 bg-sky-50/70 text-sky-950'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <p className="text-xs font-bold">Solo esta sesión (PC compartida)</p>
                          <p className="mt-0.5 text-[11px] text-slate-600">
                            Se cierra al cerrar la pestaña (máx. 24 h)
                          </p>
                        </button>
                      </div>
                    </fieldset>
                  )}

                  <button
                    type="submit"
                    disabled={busy || !isValidPairingCode(codeInput)}
                    className="inline-flex min-h-[60px] w-full items-center justify-center gap-2 rounded-2xl bg-teal-700 px-6 py-4 text-lg font-bold text-white transition-colors hover:bg-teal-800 cursor-pointer disabled:opacity-50"
                  >
                    <Link2 className="h-5 w-5" aria-hidden="true" />
                    <span>{busy ? 'Enviando solicitud...' : 'Solicitar acceso'}</span>
                  </button>
                </form>
              )}
            </>
          )}

          {/* TAB 3: REVERSE QR FOR PC (WHATSAPP WEB STYLE) */}
          {tab === 'web-qr' && showWebQrTab && (
            <div className="space-y-4">
              {activeTicket && activeTicket.origin === 'web-qr' && !ticketExpired ? (
                <div className="rounded-3xl border-2 border-sky-200 bg-sky-50/60 p-5 text-center space-y-4">
                  <p className="text-xs font-semibold uppercase tracking-wider text-sky-900">
                    Escanea desde el celular del cuidador · Caduca en{' '}
                    <span className="font-mono tabular-nums">{ticketCountdown}</span>
                  </p>

                  {webQrApprovalUrl && (
                    <div className="flex justify-center">
                      <QrCodeBox
                        value={webQrApprovalUrl}
                        label="Código QR para autorizar esta PC desde el celular del cuidador"
                        size={196}
                      />
                    </div>
                  )}

                  <div className="space-y-1">
                    <p className="flex items-center justify-center gap-1.5 text-sm font-bold text-slate-900">
                      <Loader2 className="h-4 w-4 animate-spin text-sky-700" aria-hidden="true" />
                      <span>Esperando escaneo y aprobación...</span>
                    </p>
                    <p className="text-xs text-slate-600">
                      {activeTicket.deviceLabel} · {getPairingRoleLabel(activeTicket.requestedRole)}{' '}
                      · {getSessionScopeLabel(activeTicket.sessionScope)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopyWebQrLink}
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-sky-300 bg-white px-3.5 py-2 text-xs font-semibold text-sky-950 hover:bg-sky-100 cursor-pointer"
                    >
                      {copiedType === 'qr-link' ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                          <span>Enlace de aprobación copiado</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Copiar enlace de aprobación</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={onCancelActiveTicket}
                      className="inline-flex min-h-[42px] items-center rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <p className="text-sm text-slate-600">
                    Autoriza esta PC estilo <strong>WhatsApp Web</strong>: genera un QR aquí y
                    escanéalo desde el celular del cuidador para aprobar el acceso en 1 toque.
                  </p>

                  <div>
                    <span className="block text-xs font-semibold text-slate-700">
                      Perfil solicitado para esta PC
                    </span>
                    <div className="mt-1.5 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setWebQrRole('observer')}
                        className={`rounded-xl border-2 px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                          webQrRole === 'observer'
                            ? 'border-sky-600 bg-sky-50/70 text-sky-950'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <p className="text-xs font-bold">Observador</p>
                        <p className="mt-0.5 text-[11px] text-slate-600">Solo lectura en vivo</p>
                      </button>
                      <button
                        type="button"
                        onClick={() => setWebQrRole('caregiver')}
                        className={`rounded-xl border-2 px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                          webQrRole === 'caregiver'
                            ? 'border-teal-600 bg-teal-50/70 text-teal-950'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <p className="text-xs font-bold">Cuidador</p>
                        <p className="mt-0.5 text-[11px] text-slate-600">Control completo</p>
                      </button>
                    </div>
                  </div>

                  <div>
                    <span className="block text-xs font-semibold text-slate-700">
                      Seguridad en esta PC
                    </span>
                    <div className="mt-1.5 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setWebQrSessionScope('session')}
                        className={`rounded-xl border-2 px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                          webQrSessionScope === 'session'
                            ? 'border-sky-600 bg-sky-50/70 text-sky-950'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <p className="text-xs font-bold">Solo esta sesión</p>
                        <p className="mt-0.5 text-[11px] text-slate-600">
                          PC compartida · se borra al cerrar
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => setWebQrSessionScope('persistent')}
                        className={`rounded-xl border-2 px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                          webQrSessionScope === 'persistent'
                            ? 'border-teal-600 bg-teal-50/70 text-teal-950'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <p className="text-xs font-bold">Recordar esta PC</p>
                        <p className="mt-0.5 text-[11px] text-slate-600">
                          PC personal de uso diario
                        </p>
                      </button>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="web-qr-device-label"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Nombre visible para el cuidador
                    </label>
                    <input
                      id="web-qr-device-label"
                      type="text"
                      maxLength={50}
                      value={deviceLabel}
                      onChange={(e) => setDeviceLabel(e.target.value)}
                      className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={handleCreateWebQr}
                    disabled={busy}
                    className="inline-flex min-h-[54px] w-full items-center justify-center gap-2 rounded-2xl bg-slate-900 px-5 py-3 text-sm font-bold text-white transition-colors hover:bg-slate-800 cursor-pointer disabled:opacity-60"
                  >
                    <QrCode className="h-5 w-5" aria-hidden="true" />
                    <span>{busy ? 'Generando QR...' : 'Mostrar QR para escanear desde celular'}</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Linked Devices Security List */}
          {!patientOnly && !isDirectLinkFlow && !isScannedApprovalFlow && (
            <section className="border-t border-slate-200 pt-5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">
                  Dispositivos vinculados ({devices.length})
                </h3>
                <span className="text-xs text-slate-500">
                  {isObserver ? 'Solo el cuidador revoca otros equipos' : 'Acceso revocable en 1 toque'}
                </span>
              </div>

              {devices.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">
                  Todavía no hay equipos vinculados. Genera un código o QR para conectar el
                  teléfono de {patientName}, otro cuidador o un observador.
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-slate-50/50">
                  {devices.map((device) => {
                    const isConfirming = confirmRevokeId === device.deviceId;
                    const canRevoke = !isObserver || Boolean(device.isCurrentDevice);
                    const roleBadgeClass =
                      device.role === 'observer'
                        ? 'bg-sky-100 text-sky-900'
                        : device.role === 'caregiver'
                          ? 'bg-teal-100 text-teal-900'
                          : 'bg-slate-200 text-slate-800';
                    return (
                      <li
                        key={device.deviceId}
                        className="flex items-center justify-between gap-3 px-4 py-3"
                      >
                        <div className="min-w-0">
                          <p className="flex items-center gap-1.5 truncate text-sm font-semibold text-slate-900">
                            {device.platform === 'android' ? (
                              <Smartphone className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                            ) : (
                              <Monitor className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                            )}
                            <span className="truncate">{device.deviceLabel}</span>
                            {device.isCurrentDevice && (
                              <span className="rounded-md bg-teal-100 px-2 py-0.5 text-[11px] font-bold text-teal-900 shrink-0">
                                Este equipo
                              </span>
                            )}
                          </p>
                          <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
                            <span
                              className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${roleBadgeClass}`}
                            >
                              {getPairingRoleLabel(device.role)}
                            </span>
                            {device.sessionScope === 'session' && (
                              <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-900">
                                Solo esta sesión
                              </span>
                            )}
                            <span aria-hidden="true">·</span>
                            <span>
                              Activo {formatRelativeSyncTime(device.lastSeenAt, nowMs).toLowerCase()}
                            </span>
                          </p>
                        </div>

                        {canRevoke &&
                          (isConfirming ? (
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={async () => {
                                  await onRevokeDevice(device.deviceId);
                                  setConfirmRevokeId(null);
                                }}
                                className="min-h-[38px] rounded-xl bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-800 cursor-pointer"
                              >
                                {isObserver ? 'Salir' : 'Revocar'}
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
                              aria-label={
                                isObserver
                                  ? 'Desvincular este dispositivo observador'
                                  : `Desvincular ${device.deviceLabel}`
                              }
                              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{isObserver ? 'Salir' : 'Desvincular'}</span>
                            </button>
                          ))}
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
