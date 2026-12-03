import {
  Bell,
  ClipboardList,
  History,
  LayoutDashboard,
  Link2,
  Package,
} from 'lucide-react';
import type {
  ActivityEvent,
  CaregiverSection,
  DailyAdherencePoint,
  Medication,
  ProfileSettings,
  ReminderSettings,
  ScheduledDoseItem,
  SmartAlert,
  SyncStatusSnapshot,
} from '../types/pillbox';
import { formatRelativeSyncTime } from '../utils/pairingUtils';
import { CaregiverHistory } from './CaregiverHistory';
import { CaregiverOverview } from './CaregiverOverview';
import { CaregiverReminders } from './CaregiverReminders';
import { CaregiverStock } from './CaregiverStock';
import { PatientAvatar } from './PatientAvatar';

interface CaregiverViewProps {
  activeSection: CaregiverSection;
  onSelectSection: (section: CaregiverSection) => void;
  profile: ProfileSettings;
  medications: Medication[];
  todaySchedule: ScheduledDoseItem[];
  alerts: SmartAlert[];
  adherenceDays: DailyAdherencePoint[];
  overallAdherenceRate: number;
  activity: ActivityEvent[];
  reminderSettings: ReminderSettings;
  syncStatus: SyncStatusSnapshot;
  feedbackBanner: string | null;
  onSwitchToPatient: () => void;
  onOpenPairing: () => void;
  onAddMedication: () => void;
  onEditMedication: (medication: Medication) => void;
  onDeleteMedication: (medicationId: string) => void;
  onOpenRestock: (medication: Medication) => void;
  onTakeDoseAsCaregiver: (medicationId: string, scheduleId: string) => void;
  onSkipDose: (medicationId: string, scheduleId: string) => void;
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
  profile,
  medications,
  todaySchedule,
  alerts,
  adherenceDays,
  overallAdherenceRate,
  activity,
  reminderSettings,
  syncStatus,
  feedbackBanner,
  onSwitchToPatient,
  onOpenPairing,
  onAddMedication,
  onEditMedication,
  onDeleteMedication,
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
  const currentMeta = NAV_ITEMS.find((n) => n.id === activeSection) ?? NAV_ITEMS[0];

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
                  Cuidador: {profile.caregiverName}
                </p>
              </div>
            </div>
          </div>

          <nav aria-label="Secciones del panel de cuidador" className="flex-1 space-y-1 p-3">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeSection === item.id;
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
              <span>Vincular dispositivos</span>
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
                <span className="hidden text-sm text-slate-400 lg:inline">Panel del Cuidador</span>
                <span className="text-slate-300" aria-hidden="true">
                  /
                </span>
                <h1 className="truncate text-sm font-bold text-slate-900 sm:text-base">
                  {currentMeta.label}
                </h1>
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
                </button>
                <button
                  type="button"
                  onClick={onSwitchToPatient}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:border-teal-300 hover:bg-teal-50 hover:text-teal-900 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ClipboardList className="h-4 w-4 text-teal-700" aria-hidden="true" />
                  <span className="hidden sm:inline">Vista Paciente</span>
                  <span className="sm:hidden">Paciente</span>
                </button>
              </div>
            </div>
          </header>

          <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
            {feedbackBanner && (
              <div
                role="status"
                className="mb-6 rounded-2xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm font-medium text-teal-900"
              >
                {feedbackBanner}
              </div>
            )}

            {activeSection === 'overview' && (
              <CaregiverOverview
                patientName={profile.patientName}
                todaySchedule={todaySchedule}
                medications={medications}
                alerts={alerts}
                adherenceRate={overallAdherenceRate}
                onOpenRestock={onOpenRestock}
                onTakeDoseAsCaregiver={onTakeDoseAsCaregiver}
                onSkipDose={onSkipDose}
                onUndoDose={onUndoDose}
                onSendFriendlyReminder={onSendFriendlyReminder}
                onGoToStock={() => onSelectSection('stock')}
              />
            )}

            {activeSection === 'stock' && (
              <CaregiverStock
                medications={medications}
                onAddMedication={onAddMedication}
                onEditMedication={onEditMedication}
                onDeleteMedication={onDeleteMedication}
                onOpenRestock={onOpenRestock}
              />
            )}

            {activeSection === 'reminders' && (
              <CaregiverReminders
                patientName={profile.patientName}
                settings={reminderSettings}
                sampleDose={todaySchedule[0] ?? null}
                onUpdateSettings={onUpdateReminderSettings}
                onTestFriendlyReminder={onTestFriendlyReminder}
              />
            )}

            {activeSection === 'history' && (
              <CaregiverHistory
                adherenceDays={adherenceDays}
                overallRate={overallAdherenceRate}
                activity={activity}
                profile={profile}
                syncStatus={syncStatus}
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
        aria-label="Navegación móvil de cuidador"
        className="fixed right-0 bottom-0 left-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md pb-safe lg:hidden"
      >
        <div className="grid h-14 grid-cols-4 items-center">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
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
