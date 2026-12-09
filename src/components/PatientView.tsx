import { Bell, Check, Clock, Link2, RotateCcw, Shield, Sun, Volume2, X } from 'lucide-react';
import type {
  ProfileSettings,
  ReminderSettings,
  ScheduledDoseItem,
} from '../types/pillbox';
import {
  buildFriendlyReminderCopy,
  formatFriendlyDate,
  getFocalDose,
  getPatientGreeting,
} from '../utils/pillboxEngine';
import { formatTimeForSpeech, speakFriendlyText } from '../services/nativeBridge';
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
  onDismissUndo: () => void;
  onDismissBanner: () => void;
  onSwitchToCaregiver?: () => void;
  onOpenQuickConnect?: () => void;
}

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
  onDismissUndo,
  onDismissBanner,
  onSwitchToCaregiver,
  onOpenQuickConnect,
}: PatientViewProps) {
  const focalDose = getFocalDose(schedule);
  const takenCount = schedule.filter((item) => item.status === 'taken').length;
  const totalCount = schedule.length;

  const greeting = getPatientGreeting(now.getHours(), profile.patientName);
  const dateLabel = formatFriendlyDate(now);
  const clockLabel = new Intl.DateTimeFormat('es-ES', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(now);

  const focalCopy = focalDose
    ? buildFriendlyReminderCopy(focalDose, reminderSettings.tone, profile.patientName)
    : null;

  const reminderMatchesFocal = Boolean(
    activeReminderBanner &&
      focalDose &&
      activeReminderBanner.medicationId === focalDose.medication.id &&
      activeReminderBanner.scheduleId === focalDose.slot.id
  );

  const showStandaloneReminderBanner = Boolean(activeReminderBanner && !reminderMatchesFocal);

  const pendingItems = schedule.filter(
    (item) => item.status !== 'taken' && item.status !== 'skipped'
  );
  const finishedItems = schedule.filter(
    (item) => item.status === 'taken' || item.status === 'skipped'
  );

  const focalIsActionableNow =
    focalDose?.status === 'due' || focalDose?.status === 'overdue';
  const focalIsSnoozed = focalDose?.status === 'snoozed';
  const focalIsUpcoming = focalDose?.status === 'upcoming';

  const focalCardToneClass = reminderMatchesFocal
    ? 'border-teal-600 bg-white ring-2 ring-teal-600/20'
    : focalDose?.status === 'overdue'
      ? 'border-amber-400 bg-white'
      : focalDose?.status === 'due'
        ? 'border-teal-600/50 bg-white'
        : focalDose?.status === 'snoozed'
          ? 'border-amber-300 bg-white'
          : 'border-slate-200 bg-white';

  const focalEyebrowToneClass =
    focalDose?.status === 'overdue'
      ? 'text-amber-900 bg-amber-100'
      : focalDose?.status === 'snoozed'
        ? 'text-amber-900 bg-amber-50'
        : focalDose?.status === 'due'
          ? 'text-teal-900 bg-teal-50'
          : 'text-slate-800 bg-slate-100';

  const handleSpeakFocal = () => {
    if (!focalDose || !focalCopy) return;
    const name = profile.patientName.trim() || 'Margarita';
    const spokenTime = formatTimeForSpeech(focalDose.slot.time);
    const cueClause = focalDose.slot.cue ? `, ${focalDose.slot.cue.toLowerCase()}` : '';

    let script: string;
    if (focalDose.status === 'due') {
      script = `Hola ${name}. Con mucha calma, ya es momento de tu ${focalDose.medication.name}, de ${spokenTime}. Toca ${focalDose.medication.dosageLabel}${cueClause}. Tómala con un vaso de agua y cuando termines, solo toca el botón verde.`;
    } else if (focalDose.status === 'overdue') {
      script = `Hola ${name}, sin prisas. Todavía tienes pendiente tu ${focalDose.medication.name}, programada para ${spokenTime}. Toca ${focalDose.medication.dosageLabel}${cueClause}. Puedes tomarla tranquilamente ahora.`;
    } else if (focalDose.status === 'snoozed') {
      const resumeSpoken = focalDose.snoozedUntilLabel
        ? formatTimeForSpeech(focalDose.snoozedUntilLabel)
        : spokenTime;
      script = `Hola ${name}. Tu ${focalDose.medication.name} está pausada un ratito. Te volveré a avisar con suavidad a ${resumeSpoken}. Si ya la tomaste, puedes confirmarla ahora.`;
    } else {
      script = `Hola ${name}. Tu próxima medicina será ${focalDose.medication.name}, a ${spokenTime}. Toca ${focalDose.medication.dosageLabel}${cueClause}. Aún falta un poco, descansa tranquila que yo te aviso.`;
    }

    speakFriendlyText(script, reminderSettings.soundEnabled);
  };

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#F6F8F7] text-slate-900">
      {/* Minimal top bar: calm brand + discreet caregiver access */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-md pt-safe">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-4 px-4 sm:h-16 sm:px-6 lg:px-8">
          <span className="font-display text-lg font-bold tracking-tight text-teal-800 whitespace-nowrap">
            CalmaDosis
          </span>

          {(onOpenQuickConnect || onSwitchToCaregiver) && (
            <div className="flex items-center gap-1.5 shrink-0">
              {onOpenQuickConnect && (
                <button
                  type="button"
                  onClick={onOpenQuickConnect}
                  aria-label="Conectar este equipo con un código o QR"
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50/70 px-3 py-2 text-xs font-semibold text-teal-900 transition-colors hover:bg-teal-100 whitespace-nowrap shrink-0 cursor-pointer sm:text-sm"
                >
                  <Link2 className="h-5 w-5 text-teal-700" strokeWidth={2.4} aria-hidden="true" />
                  <span className="hidden sm:inline">Conectar con código</span>
                  <span className="sm:hidden">Conectar</span>
                </button>
              )}
              {onSwitchToCaregiver && (
                <button
                  type="button"
                  onClick={onSwitchToCaregiver}
                  aria-label="Abrir modo cuidador"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Shield className="h-5 w-5 text-teal-700" strokeWidth={2.4} aria-hidden="true" />
                  <span>Cuidador</span>
                </button>
              )}
            </div>
          )}
        </div>
      </header>

      <main
        id="inicio-paciente"
        className={`mx-auto max-w-5xl px-4 pt-5 sm:px-6 sm:pt-8 lg:px-8 ${
          lastUndoable ? 'pb-32' : 'pb-12'
        } pb-safe`}
      >
        {/* Compact, high-contrast greeting so the focal dose fits above the fold on mobile */}
        <div className="mb-5 sm:mb-7">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            {greeting}
          </h1>
          <p className="mt-1 text-base font-medium text-slate-700">
            {dateLabel} ·{' '}
            <span className="font-mono font-semibold tabular-nums text-slate-900">
              {clockLabel}
            </span>
          </p>
        </div>

        {/* Standalone caregiver reminder banner (only when it targets a dose different from the focal card) */}
        {showStandaloneReminderBanner && activeReminderBanner && (
          <section
            aria-label="Aviso de tu cuidador"
            className="mb-6 rounded-3xl border-2 border-teal-600 bg-teal-50 p-5 sm:p-6"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 text-lg font-bold text-teal-900">
                <Bell className="h-7 w-7 text-teal-800 shrink-0" strokeWidth={2.5} aria-hidden="true" />
                <span>
                  Aviso de {profile.caregiverName} ·{' '}
                  <span className="font-mono tabular-nums">{activeReminderBanner.time}</span>
                </span>
              </div>
              <button
                type="button"
                onClick={onDismissBanner}
                aria-label="Cerrar aviso"
                className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-teal-900 hover:bg-teal-100 cursor-pointer"
              >
                <X className="h-6 w-6" strokeWidth={2.6} aria-hidden="true" />
              </button>
            </div>

            <h2 className="mt-2 text-2xl font-bold text-slate-900">
              {activeReminderBanner.medicationName}
            </h2>
            <p className="mt-1 text-lg font-medium text-slate-800">
              {activeReminderBanner.dosageLabel}
              {activeReminderBanner.cue ? ` · ${activeReminderBanner.cue}` : ''}
            </p>

            <div className="mt-5 flex flex-col gap-3 sm:flex-row">
              <button
                type="button"
                onClick={() => {
                  onTakeDose(activeReminderBanner.medicationId, activeReminderBanner.scheduleId);
                  onDismissBanner();
                }}
                className="inline-flex min-h-[56px] flex-1 items-center justify-center gap-2.5 rounded-2xl bg-teal-700 px-6 py-3.5 text-lg font-bold text-white transition-colors hover:bg-teal-800 cursor-pointer"
              >
                <Check className="h-8 w-8" strokeWidth={2.9} aria-hidden="true" />
                <span>Ya la tomé</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onSnoozeDose(activeReminderBanner.medicationId, activeReminderBanner.scheduleId);
                  onDismissBanner();
                }}
                className="inline-flex min-h-[56px] items-center justify-center gap-2.5 rounded-2xl border-2 border-teal-300 bg-white px-5 py-3.5 text-lg font-semibold text-teal-950 transition-colors hover:bg-teal-100 cursor-pointer"
              >
                <Clock className="h-6 w-6" strokeWidth={2.5} aria-hidden="true" />
                <span>En {reminderSettings.snoozeMinutes} min</span>
              </button>
            </div>
          </section>
        )}

        {/* Main 2-column layout on desktop, focused single column on mobile */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start lg:gap-8">
          {/* Primary Focal Dose Card */}
          <div className="lg:col-span-7">
            {focalDose && focalCopy ? (
              <section
                aria-label="Toma principal"
                data-testid="patient-focal-card"
                className={`rounded-3xl border-2 p-5 sm:p-8 ${focalCardToneClass}`}
              >
                {reminderMatchesFocal && (
                  <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl bg-teal-700 px-4 py-3 text-white">
                    <span className="flex items-center gap-2.5 text-base font-semibold">
                      <Bell className="h-6 w-6 shrink-0" strokeWidth={2.5} aria-hidden="true" />
                      <span>Aviso de {profile.caregiverName}</span>
                    </span>
                    <button
                      type="button"
                      onClick={onDismissBanner}
                      aria-label="Ocultar aviso del cuidador"
                      className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-white/95 hover:bg-teal-800 cursor-pointer"
                    >
                      <X className="h-6 w-6" strokeWidth={2.6} aria-hidden="true" />
                    </button>
                  </div>
                )}

                {/* Status + single clear clock + Listen button */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span
                      className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-base font-bold ${focalEyebrowToneClass}`}
                    >
                      {focalDose.status === 'due' ? (
                        <Bell className="h-5 w-5 shrink-0" strokeWidth={2.5} aria-hidden="true" />
                      ) : (
                        <Clock className="h-5 w-5 shrink-0" strokeWidth={2.5} aria-hidden="true" />
                      )}
                      <span>{focalCopy.eyebrow}</span>
                    </span>
                    <span className="font-mono text-2xl font-bold tabular-nums text-slate-900">
                      {focalDose.slot.time}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={handleSpeakFocal}
                    aria-label={`Escuchar indicación de ${focalDose.medication.name}`}
                    className="inline-flex min-h-[52px] items-center gap-2.5 rounded-2xl border-2 border-teal-200 bg-teal-50 px-4 py-2.5 text-base font-bold text-teal-950 transition-colors hover:bg-teal-100 cursor-pointer"
                  >
                    <Volume2 className="h-7 w-7 text-teal-800" strokeWidth={2.4} aria-hidden="true" />
                    <span>Escuchar</span>
                  </button>
                </div>

                {/* Side-by-side Pill Visual + Medicine identity (extra large & crisp for seniors) */}
                <div className="mt-5 flex items-center gap-4 sm:mt-6 sm:gap-6">
                  <PillVisual
                    shape={focalDose.medication.shape}
                    color={focalDose.medication.color}
                    size="xl"
                  />
                  <div className="min-w-0 flex-1">
                    <h2 className="break-words text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
                      {focalDose.medication.name}
                    </h2>
                    <p className="mt-1.5 text-xl font-bold text-teal-900">
                      {focalDose.medication.dosageLabel}
                    </p>
                    {focalDose.slot.cue && (
                      <p className="mt-1 text-lg font-medium text-slate-700">
                        {focalDose.slot.cue}
                      </p>
                    )}
                  </div>
                </div>

                {focalCopy.helper && (
                  <p className="mt-4 text-lg leading-relaxed text-slate-700">
                    {focalCopy.helper}
                  </p>
                )}

                {/* Context-safe, large touch-target actions */}
                <div className="mt-6 flex flex-col gap-4 sm:mt-7">
                  {focalIsActionableNow && (
                    <>
                      <button
                        type="button"
                        onClick={() => onTakeDose(focalDose.medication.id, focalDose.slot.id)}
                        aria-label={`Confirmar toma de ${focalDose.medication.name}, ${focalDose.medication.dosageLabel}, programada a las ${focalDose.slot.time}`}
                        className="inline-flex min-h-[64px] w-full items-center justify-center gap-3 rounded-2xl bg-teal-700 px-6 py-4 text-xl font-bold text-white transition-colors hover:bg-teal-800 active:scale-[0.99] cursor-pointer"
                      >
                        <Check className="h-8 w-8" strokeWidth={3} aria-hidden="true" />
                        <span>Ya la tomé</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onSnoozeDose(focalDose.medication.id, focalDose.slot.id)}
                        aria-label={`Posponer ${focalDose.medication.name} por ${reminderSettings.snoozeMinutes} minutos`}
                        className="inline-flex min-h-[58px] w-full items-center justify-center gap-3 rounded-2xl border-2 border-slate-300 bg-white px-6 py-3.5 text-lg font-semibold text-slate-800 transition-colors hover:border-slate-400 hover:bg-slate-50 cursor-pointer"
                      >
                        <Clock className="h-7 w-7 text-slate-700" strokeWidth={2.4} aria-hidden="true" />
                        <span>Recordarme en {reminderSettings.snoozeMinutes} min</span>
                      </button>
                    </>
                  )}

                  {focalIsSnoozed && (
                    <button
                      type="button"
                      onClick={() => onTakeDose(focalDose.medication.id, focalDose.slot.id)}
                      aria-label={`Confirmar toma de ${focalDose.medication.name}, ${focalDose.medication.dosageLabel}`}
                      className="inline-flex min-h-[64px] w-full items-center justify-center gap-3 rounded-2xl bg-teal-700 px-6 py-4 text-xl font-bold text-white transition-colors hover:bg-teal-800 active:scale-[0.99] cursor-pointer"
                    >
                      <Check className="h-8 w-8" strokeWidth={3} aria-hidden="true" />
                      <span>Ya la tomé</span>
                    </button>
                  )}

                  {focalIsUpcoming && (
                    <button
                      type="button"
                      onClick={() => onTakeDose(focalDose.medication.id, focalDose.slot.id)}
                      aria-label={`Confirmar anticipadamente ${focalDose.medication.name} programada a las ${focalDose.slot.time}`}
                      className="inline-flex min-h-[58px] w-full items-center justify-center gap-3 rounded-2xl border-2 border-slate-300 bg-slate-50 px-6 py-3.5 text-lg font-semibold text-slate-800 transition-colors hover:border-teal-600 hover:bg-teal-50 hover:text-teal-950 cursor-pointer"
                    >
                      <Check className="h-7 w-7 text-teal-800" strokeWidth={2.7} aria-hidden="true" />
                      <span>Ya la tomé antes</span>
                    </button>
                  )}
                </div>
              </section>
            ) : (
              <section
                aria-label="Resumen del día completado"
                data-testid="patient-all-done"
                className="rounded-3xl border border-emerald-200 bg-white p-6 sm:p-9"
              >
                <div className="flex h-20 w-20 items-center justify-center rounded-3xl border-2 border-emerald-200 bg-emerald-50 text-emerald-700">
                  <Sun className="h-12 w-12" strokeWidth={2.2} aria-hidden="true" />
                </div>
                <h2 className="mt-5 text-3xl font-bold tracking-tight text-slate-900">
                  {totalCount === 0 ? 'Sin tomas programadas hoy' : 'Todo listo por hoy'}
                </h2>
                <p className="mt-3 text-lg leading-relaxed text-slate-700">
                  {totalCount === 0
                    ? 'Cuando tu cuidador agregue tus medicamentos, aparecerán aquí.'
                    : `Muy bien, ${profile.patientName}. Ya completaste todas tus tomas de hoy.`}
                </p>
              </section>
            )}
          </div>

          {/* Clean daily list — only essential patient info: time, pill visual, name, dosage/cue, clear status */}
          <section
            aria-label="Tus tomas de hoy"
            className="rounded-3xl border border-slate-200 bg-white p-5 sm:p-7 lg:col-span-5"
          >
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="text-xl font-bold text-slate-900">Tus tomas de hoy</h2>
              {totalCount > 0 && (
                <span
                  data-testid="patient-progress-text"
                  className="font-mono text-base font-bold tabular-nums text-teal-800 whitespace-nowrap"
                >
                  {takenCount} de {totalCount} listas
                </span>
              )}
            </div>

            {schedule.length === 0 ? (
              <p className="mt-4 text-base text-slate-700">
                Aún no hay horarios configurados para hoy.
              </p>
            ) : (
              <div className="mt-4 space-y-5">
                {pendingItems.length > 0 && (
                  <ul className="divide-y divide-slate-200/80">
                    {pendingItems.map((item) => {
                      const isFocal = focalDose?.key === item.key;
                      const isDueOrOverdue =
                        item.status === 'due' || item.status === 'overdue';
                      const isSnoozed = item.status === 'snoozed';

                      return (
                        <li
                          key={item.key}
                          className="flex items-center justify-between gap-3 py-4 first:pt-1 last:pb-1"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-4">
                            <PillVisual
                              shape={item.medication.shape}
                              color={item.medication.color}
                              size="md"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-baseline gap-x-2">
                                <span className="font-mono text-lg font-bold tabular-nums text-slate-900">
                                  {item.slot.time}
                                </span>
                                <p className="break-words text-lg font-bold text-slate-900">
                                  {item.medication.name}
                                </p>
                              </div>
                              <p className="mt-0.5 text-base text-slate-700">
                                {item.medication.dosageLabel}
                                {item.slot.cue ? ` · ${item.slot.cue}` : ''}
                              </p>
                            </div>
                          </div>

                          <div className="shrink-0">
                            {isFocal ? (
                              <span
                                className={`inline-flex items-center rounded-xl px-3 py-1.5 text-sm font-bold whitespace-nowrap ${
                                  isSnoozed
                                    ? 'bg-amber-100 text-amber-900'
                                    : isDueOrOverdue
                                      ? 'bg-teal-100 text-teal-900'
                                      : 'bg-slate-100 text-slate-800'
                                }`}
                              >
                                {isSnoozed
                                  ? `Aviso ${item.snoozedUntilLabel}`
                                  : isDueOrOverdue
                                    ? 'Ahora'
                                    : 'Siguiente'}
                              </span>
                            ) : isSnoozed ? (
                              <span className="inline-flex items-center rounded-xl bg-amber-50 px-3 py-1.5 text-sm font-semibold text-amber-900 whitespace-nowrap">
                                Aviso {item.snoozedUntilLabel}
                              </span>
                            ) : isDueOrOverdue ? (
                              <button
                                type="button"
                                onClick={() => onTakeDose(item.medication.id, item.slot.id)}
                                aria-label={`Confirmar toma de ${item.medication.name} de las ${item.slot.time}`}
                                className="inline-flex min-h-[50px] items-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-base font-bold text-white transition-colors hover:bg-teal-800 whitespace-nowrap cursor-pointer"
                              >
                                <Check className="h-6 w-6" strokeWidth={2.8} aria-hidden="true" />
                                <span>Tomar</span>
                              </button>
                            ) : (
                              <span className="text-base font-medium text-slate-600 whitespace-nowrap">
                                Más tarde
                              </span>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}

                {finishedItems.length > 0 && (
                  <div className={pendingItems.length > 0 ? 'border-t border-slate-200 pt-4' : ''}>
                    <h3 className="text-base font-bold text-slate-700">Ya completadas</h3>
                    <ul className="mt-2 divide-y divide-slate-100">
                      {finishedItems.map((item) => {
                        const isTaken = item.status === 'taken';
                        return (
                          <li
                            key={item.key}
                            className="flex items-center justify-between gap-3 py-3.5 first:pt-2 last:pb-0"
                          >
                            <div className="flex min-w-0 flex-1 items-center gap-4">
                              <PillVisual
                                shape={item.medication.shape}
                                color={item.medication.color}
                                size="md"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-baseline gap-x-2">
                                  <span className="font-mono text-base font-semibold tabular-nums text-slate-700">
                                    {item.slot.time}
                                  </span>
                                  <p className="break-words text-lg font-semibold text-slate-800">
                                    {item.medication.name}
                                  </p>
                                </div>
                                <p className="mt-0.5 text-base text-slate-600">
                                  {item.medication.dosageLabel}
                                </p>
                              </div>
                            </div>

                            <div className="shrink-0">
                              {isTaken ? (
                                <span className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3.5 py-2 text-base font-bold text-emerald-800 whitespace-nowrap">
                                  <Check className="h-6 w-6" strokeWidth={2.8} aria-hidden="true" />
                                  <span>Lista</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center rounded-xl bg-slate-100 px-3 py-1.5 text-base font-medium text-slate-700 whitespace-nowrap">
                                  Omitida
                                </span>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </main>

      {/* Fixed bottom confirmation + Undo bar — always visible on mobile right where the thumb is */}
      {lastUndoable && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-x-0 bottom-0 z-40 px-4 pb-4 pb-safe pointer-events-none"
        >
          <div className="pointer-events-auto mx-auto flex max-w-lg items-center justify-between gap-3 rounded-2xl bg-slate-900 px-4 py-3.5 text-white shadow-xl">
            <div className="flex min-w-0 items-center gap-3">
              <Check className="h-7 w-7 shrink-0 text-emerald-400" strokeWidth={2.8} aria-hidden="true" />
              <span className="truncate text-base font-semibold">
                Listo: {lastUndoable.medicationName}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onUndoLastTake}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-white px-4 py-2 text-base font-bold text-slate-900 transition-colors hover:bg-slate-100 whitespace-nowrap cursor-pointer"
              >
                <RotateCcw className="h-6 w-6" strokeWidth={2.5} aria-hidden="true" />
                <span>Deshacer</span>
              </button>
              <button
                type="button"
                onClick={onDismissUndo}
                aria-label="Cerrar confirmación"
                className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X className="h-6 w-6" strokeWidth={2.5} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
