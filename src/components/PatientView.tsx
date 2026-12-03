import { Bell, Check, Clock, RotateCcw, Shield, Sun, Volume2 } from 'lucide-react';
import type {
  DayBucket,
  ProfileSettings,
  ReminderSettings,
  ScheduledDoseItem,
} from '../types/pillbox';
import {
  buildFriendlyReminderCopy,
  formatFriendlyDate,
  getDayBucketLabel,
  getFocalDose,
  getPatientGreeting,
} from '../utils/pillboxEngine';
import { speakFriendlyText } from '../services/nativeBridge';
import { PatientAvatar } from './PatientAvatar';
import { PillVisual } from './PillVisual';

interface PatientViewProps {
  now: Date;
  schedule: ScheduledDoseItem[];
  profile: ProfileSettings;
  reminderSettings: ReminderSettings;
  activeReminderBanner: {
    medicationId: string;
    scheduleId: string;
    medicationName: string;
    dosageLabel: string;
    cue: string;
    time: string;
  } | null;
  lastUndoable: {
    medicationId: string;
    scheduleId: string;
    medicationName: string;
  } | null;
  onTakeDose: (medicationId: string, scheduleId: string) => void;
  onSnoozeDose: (medicationId: string, scheduleId: string) => void;
  onUndoLastTake: () => void;
  onDismissBanner: () => void;
  onSwitchToCaregiver: () => void;
}

const BUCKET_ORDER: DayBucket[] = ['morning', 'midday', 'afternoon', 'night'];

export function PatientView({
  now,
  schedule,
  profile,
  reminderSettings,
  activeReminderBanner,
  lastUndoable,
  onTakeDose,
  onSnoozeDose,
  onUndoLastTake,
  onDismissBanner,
  onSwitchToCaregiver,
}: PatientViewProps) {
  const focalDose = getFocalDose(schedule);
  const takenCount = schedule.filter((item) => item.status === 'taken').length;
  const totalCount = schedule.length;
  const progressPercent = totalCount > 0 ? Math.round((takenCount / totalCount) * 100) : 100;

  const greeting = getPatientGreeting(now.getHours(), profile.patientName);
  const dateLabel = formatFriendlyDate(now);
  const clockLabel = new Intl.DateTimeFormat('es-ES', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(now);

  const groupedByBucket = BUCKET_ORDER.map((bucket) => ({
    bucket,
    label: getDayBucketLabel(bucket),
    items: schedule.filter((item) => item.bucket === bucket),
  })).filter((group) => group.items.length > 0);

  const focalCopy = focalDose
    ? buildFriendlyReminderCopy(focalDose, reminderSettings.tone, profile.patientName)
    : null;

  return (
    <div className="min-h-screen bg-[#F6F8F7] text-slate-900">
      {/* Clean 3-zone top bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-md pt-safe">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
          <a
            href="#inicio-paciente"
            onClick={(e) => e.preventDefault()}
            className="font-display text-lg font-bold tracking-tight text-teal-800 whitespace-nowrap shrink-0"
          >
            CalmaDosis
          </a>

          <div className="hidden sm:flex items-center gap-2 text-sm text-slate-500 whitespace-nowrap shrink-0">
            <span>{dateLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-slate-700">{clockLabel}</span>
          </div>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={onSwitchToCaregiver}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Shield className="h-4 w-4 text-teal-700" aria-hidden="true" />
              <span>Modo Cuidador</span>
            </button>
          </div>
        </div>
      </header>

      <main
        id="inicio-paciente"
        className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12"
      >
        {/* Friendly active reminder prompt (only shown when triggered by schedule or caregiver) */}
        {activeReminderBanner && (
          <section
            aria-label="Recordatorio amigable activo"
            className="mb-8 rounded-3xl border border-teal-200 bg-teal-50/80 p-5 sm:p-6"
          >
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-4">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-teal-700 text-white">
                  <Bell className="h-6 w-6" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-sm font-medium text-teal-800">
                    Recordatorio amable · {activeReminderBanner.time}
                  </p>
                  <h2 className="mt-0.5 text-xl font-bold text-slate-900">
                    {profile.patientName}, es hora de {activeReminderBanner.medicationName}
                  </h2>
                  <p className="mt-1 text-base text-slate-700">
                    {activeReminderBanner.dosageLabel}
                    {activeReminderBanner.cue ? ` · ${activeReminderBanner.cue}` : ''}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    onTakeDose(activeReminderBanner.medicationId, activeReminderBanner.scheduleId);
                    onDismissBanner();
                  }}
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-2xl bg-teal-700 px-6 py-3 text-base font-semibold text-white transition-colors hover:bg-teal-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Check className="h-5 w-5" aria-hidden="true" />
                  <span>Ya la tomé</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSnoozeDose(activeReminderBanner.medicationId, activeReminderBanner.scheduleId);
                    onDismissBanner();
                  }}
                  className="inline-flex min-h-[48px] items-center justify-center rounded-2xl border border-teal-200 bg-white px-5 py-3 text-base font-medium text-teal-900 transition-colors hover:bg-teal-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  En {reminderSettings.snoozeMinutes} min
                </button>
              </div>
            </div>
          </section>
        )}

        {/* Calm greeting header */}
        <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <PatientAvatar name={profile.patientName} size="lg" />
            <div>
              <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
                {greeting}
              </h1>
              <p className="mt-1 text-base text-slate-600 sm:hidden">
                {dateLabel} · <span className="font-mono tabular-nums">{clockLabel}</span>
              </p>
              <p className="mt-1 hidden text-base text-slate-600 sm:block">
                {totalCount === 0
                  ? 'No hay medicamentos programados para hoy.'
                  : takenCount === totalCount
                    ? 'Completaste todas tus tomas de hoy.'
                    : `Llevas ${takenCount} de ${totalCount} tomas listas hoy.`}
              </p>
            </div>
          </div>

          {lastUndoable && (
            <div
              role="status"
              className="flex items-center justify-between gap-4 rounded-2xl border border-emerald-200 bg-white px-4 py-3 text-sm text-slate-700"
            >
              <span>
                Registramos <strong className="font-semibold text-slate-900">{lastUndoable.medicationName}</strong>
              </span>
              <button
                type="button"
                onClick={onUndoLastTake}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm font-semibold text-teal-800 transition-colors hover:bg-teal-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>Deshacer</span>
              </button>
            </div>
          )}
        </div>

        {/* Main 2-column balanced layout on desktop, spacious 1-column on mobile */}
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
          {/* Left column: Single Dominant Focal Anchor */}
          <div className="lg:col-span-7 flex flex-col gap-6">
            {focalDose && focalCopy ? (
              <section
                aria-label="Toma principal"
                data-testid="patient-focal-card"
                className="rounded-3xl border border-slate-200 bg-white p-6 sm:p-10"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 text-base font-semibold text-teal-800">
                  <span>{focalCopy.eyebrow}</span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        speakFriendlyText(
                          `${profile.patientName}, ${focalCopy.headline}. ${focalDose.medication.dosageLabel}${
                            focalDose.slot.cue ? `, ${focalDose.slot.cue}` : ''
                          }. ${focalCopy.helper}`
                        )
                      }
                      aria-label={`Escuchar indicación de ${focalDose.medication.name}`}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50/70 px-3.5 py-2 text-sm font-semibold text-teal-900 transition-colors hover:bg-teal-100 cursor-pointer"
                    >
                      <Volume2 className="h-4 w-4 text-teal-800" aria-hidden="true" />
                      <span>Escuchar</span>
                    </button>
                    <span className="font-mono text-lg font-bold tabular-nums text-slate-900">
                      {focalDose.slot.time}
                    </span>
                  </div>
                </div>

                <div className="mt-6 flex flex-col gap-6 sm:flex-row sm:items-center">
                  <PillVisual
                    shape={focalDose.medication.shape}
                    color={focalDose.medication.color}
                    size="lg"
                  />
                  <div className="min-w-0">
                    <h2 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
                      {focalDose.medication.name}
                    </h2>
                    <p className="mt-2 text-lg font-semibold text-slate-800">
                      {focalDose.medication.dosageLabel}
                      {focalDose.slot.cue ? ` · ${focalDose.slot.cue}` : ''}
                    </p>
                    <p className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-1 text-sm font-semibold text-slate-800">
                      <span>
                        En tu botiquín quedan{' '}
                        <span className="font-mono tabular-nums text-teal-900">
                          {focalDose.medication.stock}
                        </span>{' '}
                        {focalDose.medication.unitName}
                      </span>
                    </p>
                  </div>
                </div>

                <p className="mt-6 text-lg leading-relaxed text-slate-700">
                  {focalCopy.helper}
                </p>

                <div className="mt-8 flex flex-col gap-4 sm:flex-row">
                  <button
                    type="button"
                    onClick={() => onTakeDose(focalDose.medication.id, focalDose.slot.id)}
                    aria-label={`Confirmar toma de ${focalDose.medication.name}, ${focalDose.medication.dosageLabel}, programada a las ${focalDose.slot.time}`}
                    className="inline-flex min-h-[60px] flex-1 items-center justify-center gap-3 rounded-2xl bg-teal-700 px-8 py-4 text-lg font-semibold text-white transition-colors hover:bg-teal-800 active:scale-[0.99] whitespace-nowrap cursor-pointer"
                  >
                    <Check className="h-6 w-6" aria-hidden="true" />
                    <span>Ya la tomé</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onSnoozeDose(focalDose.medication.id, focalDose.slot.id)}
                    aria-label={`Posponer ${focalDose.medication.name} por ${reminderSettings.snoozeMinutes} minutos`}
                    className="inline-flex min-h-[60px] items-center justify-center gap-2 rounded-2xl border border-slate-300 bg-slate-50 px-6 py-4 text-base font-semibold text-slate-800 transition-colors hover:border-slate-400 hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Clock className="h-5 w-5 text-slate-700" aria-hidden="true" />
                    <span>Recordarme en {reminderSettings.snoozeMinutes} min</span>
                  </button>
                </div>
              </section>
            ) : (
              <section
                aria-label="Resumen del día completado"
                data-testid="patient-all-done"
                className="rounded-3xl border border-slate-200 bg-white p-8 sm:p-10"
              >
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
                  <Sun className="h-8 w-8" aria-hidden="true" />
                </div>
                <h2 className="mt-6 text-3xl font-bold tracking-tight text-slate-900">
                  {totalCount === 0 ? 'Sin tomas programadas hoy' : 'Todo listo por hoy'}
                </h2>
                <p className="mt-3 max-w-lg text-lg leading-relaxed text-slate-600">
                  {totalCount === 0
                    ? 'Cuando tu cuidador agregue tus medicamentos, aparecerán aquí de forma sencilla.'
                    : `Muy bien, ${profile.patientName}. Ya confirmaste todas tus tomas del día. Descansa tranquila.`}
                </p>
              </section>
            )}

            {/* Simple daily progress strip — zero clinical jargon */}
            {totalCount > 0 && (
              <section
                aria-label="Progreso de hoy"
                className="rounded-3xl border border-slate-200 bg-white px-6 py-5"
              >
                <div className="flex items-center justify-between gap-4">
                  <span className="text-base font-medium text-slate-700">Tu avance de hoy</span>
                  <span
                    data-testid="patient-progress-text"
                    className="font-mono text-base font-semibold tabular-nums text-teal-800"
                  >
                    {takenCount} de {totalCount}
                  </span>
                </div>
                <div
                  className="mt-3 h-3 w-full overflow-hidden rounded-full bg-slate-100"
                  role="progressbar"
                  aria-valuenow={takenCount}
                  aria-valuemin={0}
                  aria-valuemax={totalCount}
                  aria-label="Tomas completadas hoy"
                >
                  <div
                    className="h-full rounded-full bg-teal-600 transition-transform duration-300 origin-left"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
              </section>
            )}
          </div>

          {/* Right column: Clean daily timeline — only time, pill visual, name, simple cue, and clear status */}
          <section
            aria-label="Tus tomas de hoy"
            className="lg:col-span-5 rounded-3xl border border-slate-200 bg-white p-6 sm:p-7"
          >
            <h2 className="text-xl font-bold text-slate-900">Tus tomas de hoy</h2>

            {groupedByBucket.length === 0 ? (
              <p className="mt-4 text-base text-slate-500">
                Aún no hay horarios configurados para hoy.
              </p>
            ) : (
              <div className="mt-5 space-y-5">
                {groupedByBucket.map((group) => (
                  <div key={group.bucket}>
                    <h3 className="text-xs font-semibold text-slate-500">{group.label}</h3>
                    <ul className="mt-2 divide-y divide-slate-100">
                      {group.items.map((item) => {
                        const isTaken = item.status === 'taken';
                        const isSkipped = item.status === 'skipped';
                        const isSnoozed = item.status === 'snoozed';
                        const isFocal = focalDose?.key === item.key;

                        return (
                          <li
                            key={item.key}
                            className={`flex items-center justify-between gap-4 py-3 first:pt-1.5 last:pb-1 ${
                              isTaken ? 'opacity-70' : ''
                            }`}
                          >
                            <div className="flex min-w-0 items-center gap-3.5">
                              <PillVisual
                                shape={item.medication.shape}
                                color={item.medication.color}
                                size="sm"
                              />
                              <div className="min-w-0">
                                <p
                                  className={`truncate text-base font-semibold ${
                                    isTaken ? 'text-slate-500 line-through' : 'text-slate-900'
                                  }`}
                                >
                                  {item.medication.name}
                                </p>
                                <p className="mt-0.5 flex items-center gap-1.5 text-sm text-slate-600 whitespace-nowrap">
                                  <span className="font-mono tabular-nums text-slate-800">
                                    {item.slot.time}
                                  </span>
                                  <span aria-hidden="true" className="text-slate-300">
                                    ·
                                  </span>
                                  <span>{item.medication.dosageLabel}</span>
                                </p>
                                {item.slot.cue && (
                                  <p className="truncate text-xs text-slate-600">{item.slot.cue}</p>
                                )}
                                <p className="mt-0.5 text-xs font-medium text-slate-700">
                                  Botiquín:{' '}
                                  <span className="font-mono tabular-nums text-slate-900">
                                    {item.medication.stock}
                                  </span>{' '}
                                  {item.medication.unitName}
                                </p>
                              </div>
                            </div>

                            <div className="shrink-0">
                              {isTaken ? (
                                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700 whitespace-nowrap">
                                  <Check className="h-4 w-4" aria-hidden="true" />
                                  <span>Tomada</span>
                                </span>
                              ) : isSkipped ? (
                                <span className="text-sm font-medium text-slate-500 whitespace-nowrap">
                                  Omitida
                                </span>
                              ) : isSnoozed ? (
                                <button
                                  type="button"
                                  onClick={() => onTakeDose(item.medication.id, item.slot.id)}
                                  aria-label={`Confirmar ${item.medication.name} de las ${item.slot.time}`}
                                  className="inline-flex min-h-[44px] items-center rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-sm font-semibold text-amber-800 transition-colors hover:bg-amber-100 whitespace-nowrap cursor-pointer"
                                >
                                  Aviso {item.snoozedUntilLabel}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => onTakeDose(item.medication.id, item.slot.id)}
                                  aria-label={`Marcar ${item.medication.name} de las ${item.slot.time} como tomada`}
                                  className={`inline-flex min-h-[44px] items-center rounded-xl px-4 py-2 text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                                    isFocal
                                      ? 'bg-teal-700 text-white hover:bg-teal-800'
                                      : 'border border-slate-200 bg-white text-slate-700 hover:border-teal-300 hover:text-teal-800'
                                  }`}
                                >
                                  Tomar
                                </button>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
