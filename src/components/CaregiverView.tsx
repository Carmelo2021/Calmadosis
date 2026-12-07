import { useState } from 'react';
import {
  Bell,
  Check,
  ClipboardList,
  Eye,
  History,
  LayoutDashboard,
  Link2,
  Monitor,
  Package,
  ShieldAlert,
  Smartphone,
  X,
} from 'lucide-react';
import type {
  ActivityEvent,
  CaregiverSection,
  DailyAdherencePoint,
  DoseLogEntry,
  Medication,
  PairingRole,
  PendingPairingRequest,
  PillboxState,
  ProfileSettings,
  RefillStatus,
  ReminderSettings,
  ScheduledDoseItem,
  SmartAlert,
  SyncStatusSnapshot,
} from '../types/pillbox';
import {
  formatRelativeSyncTime,
  getPairingRoleLabel,
  getSessionScopeLabel,
} from '../utils/pairingUtils';
import { CaregiverHistory } from './CaregiverHistory';
import { CaregiverOverview } from './CaregiverOverview';
import { CaregiverReminders } from './CaregiverReminders';
import { CaregiverStock } from './CaregiverStock';
import { PatientAvatar } from './PatientAvatar';

interface CaregiverViewProps {
  activeSection: CaregiverSection;
  onSelectSection: (section: CaregiverSection) => void;
  isObserver?: boolean;
  profile: ProfileSettings;
  medications: Medication[];
  doseLogs: DoseLogEntry[];
  fullState: PillboxState;
  todaySchedule: ScheduledDoseItem[];
  alerts: SmartAlert[];
  adherenceDays: DailyAdherencePoint[];
  overallAdherenceRate: number;
  activity: ActivityEvent[];
  reminderSettings: ReminderSettings;
  syncStatus: SyncStatusSnapshot;
  pendingRequests: PendingPairingRequest[];
  feedbackBanner: string | null;
  onSwitchToPatient: () => void;
  onOpenPairing: () => void;
  onApprovePairingRequest: (requestId: string, role: PairingRole) => Promise<void>;
  onRejectPairingRequest: (requestId: string) => Promise<void>;
  onAddMedication: () => void;
  onEditMedication: (medication: Medication) => void;
  onDeleteMedication: (medicationId: string) => void;
  onToggleMedicationActive: (medicationId: string) => void;
  onToggleRefillStatus: (medicationId: string, nextStatus: RefillStatus) => void;
  onOpenRestock: (medication: Medication) => void;
  onTakeDoseAsCaregiver: (medicationId: string, scheduleId: string) => void;
  onSkipDose: (medicationId: string, scheduleId: string, reason?: string) => void;
  onUndoDose: (medicationId: string, scheduleId: string) => void;
  onSendFriendlyReminder: (item: ScheduledDoseItem) => void;
  onUpdateReminderSettings: (settings: ReminderSettings) => void;
  onTestFriendlyReminder: () => void;
  onUpdateProfile: (profile: ProfileSettings) => void;
  onResetDemoData: () => void;
}

const NAV_ITEMS: { id: CaregiverSection; label: string; shortLabel: string; icon: typeof LayoutDashboard }[] = [
  { id: 'overview', label: 'Resumen', shortLabel: 'Resumen', icon: LayoutDashboard },
  { id: 'stock', label: 'Botiquín', shortLabel: 'Botiquín', icon: Package },
  { id: 'reminders', label: 'Recordatorios', shortLabel: 'Avisos', icon: Bell },
  { id: 'history', label: 'Historial y Perfil', shortLabel: 'Historial', icon: History },
];

export function CaregiverView({
  activeSection,
  onSelectSection,
  isObserver = false,
  profile,
  medications,
  doseLogs,
  fullState,
  todaySchedule,
  alerts,
  adherenceDays,
  overallAdherenceRate,
  activity,
  reminderSettings,
  syncStatus,
  pendingRequests,
  feedbackBanner,
  onSwitchToPatient,
  onOpenPairing,
  onApprovePairingRequest,
  onRejectPairingRequest,
  onAddMedication,
  onEditMedication,
  onDeleteMedication,
  onToggleMedicationActive,
  onToggleRefillStatus,
  onOpenRestock,
  onTakeDoseAsCaregiver,
  onSkipDose,
  onUndoDose,
  onSendFriendlyReminder,
  onUpdateReminderSettings,
  onTestFriendlyReminder,
  onUpdateProfile,
  onResetDemoData,
}: CaregiverViewProps) {
  const [roleOverrides, setRoleOverrides] = useState<Record<string, PairingRole>>({});
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null);

  const visibleNavItems = isObserver
    ? NAV_ITEMS.filter((n) => n.id !== 'reminders')
    : NAV_ITEMS;
  const effectiveSection: CaregiverSection =
    isObserver && activeSection === 'reminders' ? 'overview' : activeSection;
  const currentMeta =
    visibleNavItems.find((n) => n.id === effectiveSection) ?? visibleNavItems[0];

  const criticalCount = alerts.filter((a) => a.severity === 'critical').length;

  const syncDotClass =
    syncStatus.connection === 'live'
      ? 'bg-emerald-500'
      : syncStatus.connection === 'syncing'
        ? 'bg-teal-500 animate-pulse'
        : syncStatus.connection === 'offline' || syncStatus.connection === 'error'
          ? 'bg-amber-500'
          : syncStatus.connection === 'revoked'
            ? 'bg-rose-500'
            : 'bg-teal-600';

  const syncShortLabel =
    syncStatus.connection === 'live'
      ? 'En vivo'
      : syncStatus.connection === 'syncing'
        ? 'Sincronizando'
        : syncStatus.connection === 'offline'
          ? 'Sin red'
          : syncStatus.connection === 'revoked'
            ? 'Revocado'
            : syncStatus.linkedDevicesCount > 0
              ? `Vinculado (${syncStatus.linkedDevicesCount})`
              : 'Vincular';

  return (
    <div className="min-h-screen bg-[#F6F8F7] text-slate-900 pb-20 lg:pb-0">
      <div className="flex min-h-screen">
        {/* Desktop Sidebar */}
        <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-slate-200 bg-white lg:flex">
          <div className="flex h-16 items-center px-6 border-b border-slate-200">
            <span className="font-display text-lg font-bold tracking-tight text-teal-800 whitespace-nowrap">
              CalmaDosis
            </span>
          </div>

          {/* Patient context summary */}
          <div className="border-b border-slate-100 px-5 py-4">
            <div className="flex items-center gap-3">
              <PatientAvatar name={profile.patientName} size="sm" />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-900">
                  {profile.patientName}
                </p>
                <p className="truncate text-xs text-slate-500">
                  {isObserver
                    ? 'Observador · Solo lectura'
                    : `Cuidador: ${profile.caregiverName}`}
                </p>
              </div>
            </div>
          </div>

          <nav
            aria-label={
              isObserver
                ? 'Secciones del modo observador'
                : 'Secciones del panel de cuidador'
            }
            className="flex-1 space-y-1 p-3"
          >
            {visibleNavItems.map((item) => {
              const Icon = item.icon;
              const isActive = effectiveSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectSection(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex min-h-[44px] w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'bg-teal-50 text-teal-900 font-semibold'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon
                      className={`h-4 w-4 ${isActive ? 'text-teal-700' : 'text-slate-400'}`}
                      aria-hidden="true"
                    />
                    <span>{item.label}</span>
                  </span>
                  {item.id === 'overview' && criticalCount > 0 && (
                    <span className="font-mono text-xs font-semibold tabular-nums text-rose-700">
                      {criticalCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="border-t border-slate-100 px-5 py-4 space-y-2.5 text-xs text-slate-600">
            <div className="flex items-center gap-2 font-medium text-slate-800">
              <span className={`h-2 w-2 shrink-0 rounded-full ${syncDotClass}`} aria-hidden="true" />
              <span>{syncShortLabel}</span>
              <span className="text-slate-400">·</span>
              <span className="truncate text-slate-500">
                {formatRelativeSyncTime(syncStatus.lastSyncedAt)}
              </span>
            </div>
            <button
              type="button"
              onClick={onOpenPairing}
              className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50/70 px-3 py-1.5 text-xs font-semibold text-teal-900 transition-colors hover:bg-teal-100 cursor-pointer"
            >
              <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isObserver ? 'Estado y vínculo' : 'Vincular dispositivos'}</span>
            </button>
          </div>
        </aside>

        {/* Main Workspace */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Top Bar */}
          <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md pt-safe">
            <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-6 px-4 sm:px-6 lg:h-16 lg:px-8">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-display text-base font-bold text-teal-800 lg:hidden whitespace-nowrap">
                  CalmaDosis
                </span>
                <span className="hidden text-sm text-slate-400 lg:inline">
                  {isObserver ? 'Modo Observador' : 'Panel del Cuidador'}
                </span>
                <span className="text-slate-300" aria-hidden="true">
                  /
                </span>
                <h1 className="truncate text-sm font-bold text-slate-900 sm:text-base">
                  {isObserver && effectiveSection === 'history' ? 'Historial' : currentMeta.label}
                </h1>
                {isObserver && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold text-sky-900 whitespace-nowrap">
                    <Eye className="h-3 w-3" aria-hidden="true" />
                    <span>Solo lectura</span>
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onOpenPairing}
                  aria-label="Abrir vinculación y estado de sincronización"
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-teal-200 bg-teal-50/70 px-3 py-2 text-xs font-semibold text-teal-950 transition-colors hover:bg-teal-100 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span className={`h-2 w-2 rounded-full ${syncDotClass}`} aria-hidden="true" />
                  <Link2 className="h-3.5 w-3.5 text-teal-800" aria-hidden="true" />
                  <span>{syncShortLabel}</span>
                  {!isObserver && pendingRequests.length > 0 && (
                    <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-500 px-1.5 font-mono text-[11px] font-bold text-white tabular-nums">
                      {pendingRequests.length}
                    </span>
                  )}
                </button>
                {!isObserver && (
                  <button
                    type="button"
                    onClick={onSwitchToPatient}
                    className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:border-teal-300 hover:bg-teal-50 hover:text-teal-900 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <ClipboardList className="h-4 w-4 text-teal-700" aria-hidden="true" />
                    <span className="hidden sm:inline">Vista Paciente</span>
                    <span className="sm:hidden">Paciente</span>
                  </button>
                )}
              </div>
            </div>
          </header>

          <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
            {isObserver && (
              <div
                role="status"
                className="mb-6 flex items-center gap-2.5 rounded-2xl border border-sky-200 bg-sky-50/80 px-4 py-3 text-sm text-sky-950"
              >
                <Eye className="h-4 w-4 shrink-0 text-sky-700" aria-hidden="true" />
                <span>
                  Sigues el pastillero de <strong>{profile.patientName}</strong> en modo observador
                  (solo lectura en tiempo real). Solo el cuidador ({profile.caregiverName}) puede
                  modificar medicamentos, botiquín o tomas.
                </span>
              </div>
            )}

            {!isObserver && pendingRequests.length > 0 && (
              <section
                aria-label="Solicitudes de vinculación pendientes de aprobación"
                className="mb-6 space-y-3"
              >
                {pendingRequests.map((req) => {
                  const selectedRole = roleOverrides[req.requestId] ?? req.requestedRole;
                  const isBusy = busyRequestId === req.requestId;
                  return (
                    <div
                      key={req.requestId}
                      role="alert"
                      className="rounded-2xl border-2 border-amber-300 bg-amber-50/90 p-4 shadow-2xs"
                    >
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
                            <ShieldAlert className="h-5 w-5" aria-hidden="true" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-900">
                              Confirmar nuevo dispositivo (verificación en 2 pasos)
                            </p>
                            <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-700">
                              {req.platform === 'android' ? (
                                <Smartphone className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                              ) : (
                                <Monitor className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                              )}
                              <strong className="font-semibold text-slate-900">
                                {req.deviceLabel}
                              </strong>
                              <span aria-hidden="true">·</span>
                              <span>{getSessionScopeLabel(req.sessionScope)}</span>
                              <span aria-hidden="true">·</span>
                              <span>
                                Solicita acceso como {getPairingRoleLabel(req.requestedRole)}
                              </span>
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <label className="sr-only" htmlFor={`approve-role-${req.requestId}`}>
                            Rol asignado para {req.deviceLabel}
                          </label>
                          <select
                            id={`approve-role-${req.requestId}`}
                            value={selectedRole}
                            disabled={isBusy}
                            onChange={(e) =>
                              setRoleOverrides((prev) => ({
                                ...prev,
                                [req.requestId]: e.target.value as PairingRole,
                              }))
                            }
                            className="min-h-[40px] rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900"
                          >
                            <option value="patient">Paciente</option>
                            <option value="caregiver">Cuidador</option>
                            <option value="observer">Observador (solo lectura)</option>
                          </select>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setBusyRequestId(req.requestId);
                              try {
                                await onApprovePairingRequest(req.requestId, selectedRole);
                              } finally {
                                setBusyRequestId(null);
                              }
                            }}
                            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-teal-800 cursor-pointer disabled:opacity-60"
                          >
                            <Check className="h-4 w-4" aria-hidden="true" />
                            <span>Aprobar</span>
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setBusyRequestId(req.requestId);
                              try {
                                await onRejectPairingRequest(req.requestId);
                              } finally {
                                setBusyRequestId(null);
                              }
                            }}
                            className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-rose-200 bg-white px-3 py-2 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-50 cursor-pointer disabled:opacity-60"
                          >
                            <X className="h-4 w-4" aria-hidden="true" />
                            <span>Rechazar</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </section>
            )}

            {feedbackBanner && (
              <div
                role="status"
                className="mb-6 rounded-2xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm font-medium text-teal-900"
              >
                {feedbackBanner}
              </div>
            )}

            {effectiveSection === 'overview' && (
              <CaregiverOverview
                patientName={profile.patientName}
                todaySchedule={todaySchedule}
                medications={medications}
                doseLogs={doseLogs}
                reminderSettings={reminderSettings}
                alerts={alerts}
                adherenceRate={overallAdherenceRate}
                readOnly={isObserver}
                onOpenRestock={onOpenRestock}
                onTakeDoseAsCaregiver={onTakeDoseAsCaregiver}
                onSkipDose={onSkipDose}
                onUndoDose={onUndoDose}
                onSendFriendlyReminder={onSendFriendlyReminder}
                onGoToStock={() => onSelectSection('stock')}
              />
            )}

            {effectiveSection === 'stock' && (
              <CaregiverStock
                patientName={profile.patientName}
                medications={medications}
                readOnly={isObserver}
                onAddMedication={onAddMedication}
                onEditMedication={onEditMedication}
                onDeleteMedication={onDeleteMedication}
                onToggleActive={onToggleMedicationActive}
                onToggleRefillStatus={onToggleRefillStatus}
                onOpenRestock={onOpenRestock}
              />
            )}

            {effectiveSection === 'reminders' && !isObserver && (
              <CaregiverReminders
                patientName={profile.patientName}
                settings={reminderSettings}
                sampleDose={todaySchedule[0] ?? null}
                onUpdateSettings={onUpdateReminderSettings}
                onTestFriendlyReminder={onTestFriendlyReminder}
              />
            )}

            {effectiveSection === 'history' && (
              <CaregiverHistory
                adherenceDays={adherenceDays}
                overallRate={overallAdherenceRate}
                activity={activity}
                profile={profile}
                fullState={fullState}
                syncStatus={syncStatus}
                readOnly={isObserver}
                onOpenPairing={onOpenPairing}
                onUpdateProfile={onUpdateProfile}
                onResetDemoData={onResetDemoData}
              />
            )}
          </main>
        </div>
      </div>

      {/* Mobile Bottom Tab Bar (56px height -> well under 15% cap on 844px mobile viewport) */}
      <nav
        aria-label={isObserver ? 'Navegación móvil de observador' : 'Navegación móvil de cuidador'}
        className="fixed right-0 bottom-0 left-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md pb-safe lg:hidden"
      >
        <div
          className={`grid h-14 items-center ${
            visibleNavItems.length === 3 ? 'grid-cols-3' : 'grid-cols-4'
          }`}
        >
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const isActive = effectiveSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectSection(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`flex h-full flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
                  isActive ? 'text-teal-800 font-semibold' : 'text-slate-500'
                }`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span>{item.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
