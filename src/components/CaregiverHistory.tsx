import { useEffect, useMemo, useState } from 'react';
import { Check, Eye, FileText, Link2, Lock, Printer, RotateCcw, Share2 } from 'lucide-react';
import type {
  ActivityEvent,
  DailyAdherencePoint,
  HistoryEventType,
  PillboxState,
  ProfileSettings,
  SyncStatusSnapshot,
} from '../types/pillbox';
import { formatRelativeSyncTime } from '../utils/pairingUtils';
import {
  buildClinicalReportData,
  formatClinicalReportText,
  openPrintableClinicalReport,
} from '../utils/reportExporter';

interface CaregiverHistoryProps {
  adherenceDays: DailyAdherencePoint[];
  overallRate: number;
  activity: ActivityEvent[];
  profile: ProfileSettings;
  fullState: PillboxState;
  syncStatus: SyncStatusSnapshot;
  readOnly?: boolean;
  onOpenPairing: () => void;
  onUpdateProfile: (profile: ProfileSettings) => void;
  onResetDemoData: () => void;
}

type ActivityFilter = 'all' | 'taken' | 'restock' | 'other';

function formatEventTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('es-ES', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

function getEventTypeLabel(type: HistoryEventType): { label: string; colorClass: string } {
  switch (type) {
    case 'taken':
      return { label: 'Toma confirmada', colorClass: 'text-emerald-700' };
    case 'restock':
      return { label: 'Reposición', colorClass: 'text-teal-800' };
    case 'snoozed':
      return { label: 'Pospuesta', colorClass: 'text-amber-700' };
    case 'skipped':
      return { label: 'Omitida', colorClass: 'text-slate-500' };
    case 'reminder_sent':
      return { label: 'Aviso enviado', colorClass: 'text-sky-700' };
    case 'alarm_dismissed':
      return { label: 'Alarma silenciada', colorClass: 'text-rose-700' };
    case 'stock_adjusted':
      return { label: 'Conteo físico', colorClass: 'text-teal-800' };
  }
}

export function CaregiverHistory({
  adherenceDays,
  overallRate,
  activity,
  profile,
  fullState,
  syncStatus,
  readOnly = false,
  onOpenPairing,
  onUpdateProfile,
  onResetDemoData,
}: CaregiverHistoryProps) {
  const [filter, setFilter] = useState<ActivityFilter>('all');
  const [reportRange, setReportRange] = useState<7 | 30>(7);
  const [copiedReport, setCopiedReport] = useState(false);
  const [patientName, setPatientName] = useState(profile.patientName);
  const [caregiverName, setCaregiverName] = useState(profile.caregiverName);
  const [caregiverPin, setCaregiverPin] = useState(profile.caregiverPin);
  const [savedFeedback, setSavedFeedback] = useState(false);
  const [pinError, setPinError] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    setPatientName(profile.patientName);
    setCaregiverName(profile.caregiverName);
    setCaregiverPin(profile.caregiverPin);
    setPinError('');
  }, [profile]);

  const filteredActivity = useMemo(() => {
    return activity.filter((evt) => {
      if (filter === 'all') return true;
      if (filter === 'taken') return evt.type === 'taken';
      if (filter === 'restock') return evt.type === 'restock' || evt.type === 'stock_adjusted';
      return (
        evt.type === 'snoozed' ||
        evt.type === 'skipped' ||
        evt.type === 'reminder_sent' ||
        evt.type === 'alarm_dismissed'
      );
    });
  }, [activity, filter]);

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedPin = caregiverPin.trim();
    if (cleanedPin && !/^\d{4}$/.test(cleanedPin)) {
      setPinError('El PIN debe tener exactamente 4 números o dejarse vacío.');
      return;
    }
    setPinError('');
    onUpdateProfile({
      patientName: patientName.trim() || 'Margarita',
      caregiverName: caregiverName.trim() || 'Sofía',
      caregiverPin: cleanedPin,
    });
    setSavedFeedback(true);
    window.setTimeout(() => setSavedFeedback(false), 2500);
  };

  const handlePrintReport = () => {
    const report = buildClinicalReportData(fullState, reportRange, new Date());
    openPrintableClinicalReport(report);
  };

  const handleShareReport = async () => {
    const report = buildClinicalReportData(fullState, reportRange, new Date());
    const text = formatClinicalReportText(report);
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `Reporte CalmaDosis (${reportRange} días) — ${profile.patientName}`,
          text,
        });
        return;
      } catch {
        // Fallback to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopiedReport(true);
      window.setTimeout(() => setCopiedReport(false), 2500);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="space-y-8">
      {/* 7-day Adherence Chart + Shared Medical Report Export */}
      <section aria-label="Adherencia últimos 7 días" className="rounded-2xl border border-slate-200 bg-white p-6 space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900">Adherencia de los últimos 7 días</h2>
            <p className="mt-0.5 text-sm text-slate-500">
              Porcentaje de tomas confirmadas frente a las programadas cada día.
            </p>
          </div>
          <p className="font-mono text-2xl font-bold tabular-nums text-teal-800">{overallRate}%</p>
        </div>

        <div className="grid grid-cols-7 gap-2 sm:gap-4 items-end h-40">
          {adherenceDays.map((day) => {
            const barHeight = Math.max(8, Math.round((day.rate / 100) * 100));
            return (
              <div key={day.dateKey} className="flex h-full flex-col items-center justify-end gap-2">
                <span className="font-mono text-xs font-medium tabular-nums text-slate-600">
                  {day.rate}%
                </span>
                <div className="flex h-24 w-full max-w-[44px] items-end rounded-xl bg-slate-100 p-1">
                  <div
                    className={`w-full rounded-lg transition-transform duration-300 ${
                      day.rate >= 90
                        ? 'bg-teal-600'
                        : day.rate >= 70
                          ? 'bg-amber-500'
                          : 'bg-rose-500'
                    }`}
                    style={{ height: `${barHeight}%` }}
                  />
                </div>
                <div className="text-center">
                  <p className="text-xs font-semibold text-slate-800">{day.dayLabel}</p>
                  <p className="font-mono text-[11px] tabular-nums text-slate-500">
                    {day.taken}/{day.total}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        {/* Shareable Clinical Report Bar */}
        <div className="flex flex-col gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <FileText className="h-4 w-4 text-teal-700 shrink-0" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-slate-900">Reporte compartido para consulta médica</p>
              <p className="text-xs text-slate-500">
                Incluye adherencia, pauta actual, dosis omitidas, interacciones y botiquín.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex rounded-xl bg-slate-100 p-1">
              {([7, 30] as const).map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => setReportRange(days)}
                  className={`min-h-[34px] rounded-lg px-2.5 py-1 font-mono text-xs font-semibold cursor-pointer ${
                    reportRange === days ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  {days}d
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handlePrintReport}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              <span>PDF / Imprimir</span>
            </button>
            <button
              type="button"
              onClick={handleShareReport}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
            >
              {copiedReport ? (
                <>
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Resumen copiado</span>
                </>
              ) : (
                <>
                  <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Compartir resumen</span>
                </>
              )}
            </button>
          </div>
        </div>
      </section>

      {/* Two-column lower grid: Activity Log + Profile/PIN Settings */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Activity Log */}
        <section
          aria-label="Registro de actividad"
          className="rounded-2xl border border-slate-200 bg-white lg:col-span-7"
        >
          <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-base font-bold text-slate-900">Registro reciente</h2>
            <div className="inline-flex items-center gap-1 rounded-xl bg-slate-100 p-1 self-start">
              {(
                [
                  { id: 'all', label: 'Todo' },
                  { id: 'taken', label: 'Tomas' },
                  { id: 'restock', label: 'Botiquín' },
                  { id: 'other', label: 'Avisos' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`min-h-[32px] rounded-lg px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    filter === tab.id
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {filteredActivity.length === 0 ? (
            <p className="px-5 py-8 text-sm text-slate-500">
              No hay registros en esta categoría todavía.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {filteredActivity.slice(0, 14).map((evt) => {
                const meta = getEventTypeLabel(evt.type);
                return (
                  <li key={evt.id} className="px-5 py-3.5">
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <span className={`font-semibold ${meta.colorClass}`}>{meta.label}</span>
                      <span className="font-mono tabular-nums text-slate-500">
                        {formatEventTime(evt.timestamp)}
                      </span>
                    </div>
                    <p className="mt-1 text-sm font-semibold text-slate-900">{evt.medicationName}</p>
                    <p className="mt-0.5 text-xs text-slate-600">{evt.detail}</p>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Profile, Device Pairing & Caregiver PIN Settings */}
        <div className="space-y-6 lg:col-span-5 self-start">
          <section
            aria-label="Vinculación y sincronización"
            className="rounded-2xl border border-teal-200 bg-teal-50/50 p-5"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Vinculación segura y estado en vivo
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  {readOnly
                    ? `Conectado en tiempo real al pastillero de ${profile.patientName} en modo observador (solo lectura).`
                    : `Conecta el teléfono de ${profile.patientName}, otros cuidadores o familiares observadores con un código temporal de 6 dígitos.`}
                </p>
              </div>
              <span className="font-mono text-xs font-semibold tabular-nums text-teal-900 whitespace-nowrap">
                {syncStatus.linkedDevicesCount}{' '}
                {syncStatus.linkedDevicesCount === 1 ? 'equipo' : 'equipos'}
              </span>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs font-medium text-slate-700">
                Última actualización: {formatRelativeSyncTime(syncStatus.lastSyncedAt)}
              </span>
              <button
                type="button"
                onClick={onOpenPairing}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-teal-800 whitespace-nowrap cursor-pointer"
              >
                <Link2 className="h-4 w-4" aria-hidden="true" />
                <span>{readOnly ? 'Ver estado y vínculo' : 'Gestionar vinculación'}</span>
              </button>
            </div>
          </section>

          {readOnly ? (
            <section
              aria-label="Resumen del pastillero"
              className="rounded-2xl border border-slate-200 bg-white p-6 space-y-3"
            >
              <div className="flex items-center gap-2 text-slate-900">
                <Eye className="h-4 w-4 text-sky-700" aria-hidden="true" />
                <h2 className="text-base font-bold">Acceso de observador</h2>
              </div>
              <p className="text-sm text-slate-600">
                Puedes consultar el avance diario, alertas, botiquín e historial en tiempo real sin
                riesgo de alterar la pauta médica.
              </p>
              <dl className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/60 text-sm">
                <div className="flex items-center justify-between px-3.5 py-2.5">
                  <dt className="text-slate-500">Paciente</dt>
                  <dd className="font-semibold text-slate-900">{profile.patientName}</dd>
                </div>
                <div className="flex items-center justify-between px-3.5 py-2.5">
                  <dt className="text-slate-500">Cuidador responsable</dt>
                  <dd className="font-semibold text-slate-900">{profile.caregiverName}</dd>
                </div>
                <div className="flex items-center justify-between px-3.5 py-2.5">
                  <dt className="text-slate-500">Permisos</dt>
                  <dd className="font-semibold text-sky-800">Solo lectura</dd>
                </div>
              </dl>
            </section>
          ) : (
            <section
              aria-label="Perfil y seguridad"
              className="rounded-2xl border border-slate-200 bg-white p-6"
            >
            <h2 className="text-base font-bold text-slate-900">Perfil y protección</h2>
            <p className="mt-1 text-sm text-slate-500">
              Personaliza los nombres y, si lo deseas, añade un PIN para evitar cambios accidentales en el panel.
            </p>

            <form onSubmit={handleSaveProfile} className="mt-5 space-y-4">
              <div>
                <label htmlFor="profile-patient" className="block text-sm font-medium text-slate-700">
                  Nombre del paciente
                </label>
                <input
                  id="profile-patient"
                  type="text"
                  value={patientName}
                  onChange={(e) => setPatientName(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900"
                />
              </div>

              <div>
                <label htmlFor="profile-caregiver" className="block text-sm font-medium text-slate-700">
                  Nombre del cuidador
                </label>
                <input
                  id="profile-caregiver"
                  type="text"
                  value={caregiverName}
                  onChange={(e) => setCaregiverName(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900"
                />
              </div>

              <div>
                <label htmlFor="profile-pin" className="flex items-center gap-1.5 text-sm font-medium text-slate-700">
                  <Lock className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                  <span>PIN del Modo Cuidador (opcional, 4 dígitos)</span>
                </label>
                <input
                  id="profile-pin"
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  value={caregiverPin}
                  onChange={(e) => {
                    setCaregiverPin(e.target.value.replace(/\D/g, '').slice(0, 4));
                    setPinError('');
                  }}
                  placeholder="Sin PIN"
                  className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-sm tracking-widest text-slate-900 placeholder:tracking-normal placeholder:font-sans"
                />
                {pinError && (
                  <p role="alert" className="mt-1 text-xs font-medium text-rose-700">
                    {pinError}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between gap-3 pt-2">
                <button
                  type="submit"
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-teal-700 px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-teal-800 whitespace-nowrap cursor-pointer"
                >
                  {savedFeedback ? (
                    <>
                      <Check className="h-4 w-4" aria-hidden="true" />
                      <span>Guardado</span>
                    </>
                  ) : (
                    <span>Guardar perfil</span>
                  )}
                </button>

                {confirmReset ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onResetDemoData();
                        setConfirmReset(false);
                      }}
                      className="min-h-[42px] rounded-xl bg-rose-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-800 whitespace-nowrap cursor-pointer"
                    >
                      Confirmar
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmReset(false)}
                      className="min-h-[42px] rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                    >
                      Cancelar
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmReset(true)}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Restablecer ejemplo</span>
                  </button>
                )}
              </div>
            </form>
          </section>
          )}
        </div>
      </div>
    </div>
  );
}
