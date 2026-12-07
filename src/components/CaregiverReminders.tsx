import { BellRing, Volume2, VolumeX } from 'lucide-react';
import type { ReminderSettings, ReminderTone, ScheduledDoseItem } from '../types/pillbox';
import { buildFriendlyReminderCopy } from '../utils/pillboxEngine';
import { PillVisual } from './PillVisual';

interface CaregiverRemindersProps {
  patientName: string;
  settings: ReminderSettings;
  sampleDose: ScheduledDoseItem | null;
  onUpdateSettings: (next: ReminderSettings) => void;
  onTestFriendlyReminder: () => void;
}

const SNOOZE_OPTIONS = [10, 15, 30];
const ESCALATION_OPTIONS = [30, 45, 60];
const PRE_WINDOW_OPTIONS = [15, 25, 40];

export function CaregiverReminders({
  patientName,
  settings,
  sampleDose,
  onUpdateSettings,
  onTestFriendlyReminder,
}: CaregiverRemindersProps) {
  const previewItem: ScheduledDoseItem = sampleDose ?? {
    key: 'preview',
    medication: {
      id: 'preview',
      name: 'Losartán',
      strength: '50 mg',
      dosageLabel: '1 pastilla',
      unitsPerDose: 1,
      unitName: 'pastillas',
      shape: 'round',
      color: 'teal',
      stock: 15,
      lowStockDays: 7,
      schedules: [{ id: 's', time: '08:30', cue: 'Con el desayuno' }],
      caregiverNotes: '',
      active: true,
    },
    slot: { id: 's', time: '08:30', cue: 'Con el desayuno' },
    scheduledMinutes: 510,
    bucket: 'morning',
    status: 'due',
    minutesDelta: 0,
  };

  const previewCopy = buildFriendlyReminderCopy(
    { ...previewItem, status: 'due' },
    settings.tone,
    patientName
  );

  const setTone = (tone: ReminderTone) => onUpdateSettings({ ...settings, tone });

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
      {/* Left: Configuration Controls */}
      <div className="space-y-6 lg:col-span-7">
        <section className="rounded-2xl border border-slate-200 bg-white p-6">
          <h2 className="text-base font-bold text-slate-900">Tono de los avisos al paciente</h2>
          <p className="mt-1 text-sm text-slate-500">
            Adapta el lenguaje para que sea claro, cercano y sin generar ansiedad.
          </p>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setTone('warm')}
              className={`rounded-2xl border p-4 text-left transition-colors cursor-pointer ${
                settings.tone === 'warm'
                  ? 'border-teal-600 bg-teal-50/70'
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <p className="text-sm font-semibold text-slate-900">Cálido y cercano</p>
              <p className="mt-1 text-xs text-slate-600">
                Usa el nombre de {patientName} y mensajes tranquilos acompañados de la rutina diaria.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setTone('brief')}
              className={`rounded-2xl border p-4 text-left transition-colors cursor-pointer ${
                settings.tone === 'brief'
                  ? 'border-teal-600 bg-teal-50/70'
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <p className="text-sm font-semibold text-slate-900">Breve y directo</p>
              <p className="mt-1 text-xs text-slate-600">
                Frases cortas centradas solo en el medicamento, la hora y la indicación principal.
              </p>
            </button>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-6 space-y-6">
          <div>
            <h2 className="text-base font-bold text-slate-900">Reglas inteligentes de aviso</h2>
            <p className="mt-1 text-sm text-slate-500">
              Controla cuándo se muestra la toma como activa, cuánto dura una posposición y cuándo te alertamos.
            </p>
          </div>

          <div className="space-y-5 divide-y divide-slate-100">
            {/* Snooze Duration */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-semibold text-slate-900">Posposición rápida</p>
                <p className="text-xs text-slate-500">
                  Tiempo del botón "Recordarme más tarde" en la vista de {patientName}.
                </p>
              </div>
              <div className="inline-flex items-center gap-1 rounded-xl bg-slate-100 p-1 self-start">
                {SNOOZE_OPTIONS.map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => onUpdateSettings({ ...settings, snoozeMinutes: mins })}
                    className={`min-h-[36px] rounded-lg px-3 py-1.5 font-mono text-xs font-semibold tabular-nums transition-colors whitespace-nowrap cursor-pointer ${
                      settings.snoozeMinutes === mins
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {mins} min
                  </button>
                ))}
              </div>
            </div>

            {/* Caregiver Escalation */}
            <div className="flex flex-col gap-3 pt-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-semibold text-slate-900">Aviso al cuidador si no confirma</p>
                <p className="text-xs text-slate-500">
                  Genera una alerta prioritaria tras superar este margen desde la hora prevista.
                </p>
              </div>
              <div className="inline-flex items-center gap-1 rounded-xl bg-slate-100 p-1 self-start">
                {ESCALATION_OPTIONS.map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => onUpdateSettings({ ...settings, escalationMinutes: mins })}
                    className={`min-h-[36px] rounded-lg px-3 py-1.5 font-mono text-xs font-semibold tabular-nums transition-colors whitespace-nowrap cursor-pointer ${
                      settings.escalationMinutes === mins
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {mins} min
                  </button>
                ))}
              </div>
            </div>

            {/* Anticipation window */}
            <div className="flex flex-col gap-3 pt-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-semibold text-slate-900">Ventana previa amable</p>
                <p className="text-xs text-slate-500">
                  Minutos antes de la hora en los que la toma pasa a estado "Ahora toca".
                </p>
              </div>
              <div className="inline-flex items-center gap-1 rounded-xl bg-slate-100 p-1 self-start">
                {PRE_WINDOW_OPTIONS.map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => onUpdateSettings({ ...settings, preReminderMinutes: mins })}
                    className={`min-h-[36px] rounded-lg px-3 py-1.5 font-mono text-xs font-semibold tabular-nums transition-colors whitespace-nowrap cursor-pointer ${
                      settings.preReminderMinutes === mins
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {mins} min
                  </button>
                ))}
              </div>
            </div>

            {/* Sound Toggle */}
            <div className="flex items-center justify-between gap-4 pt-5">
              <div className="flex items-center gap-3">
                {settings.soundEnabled ? (
                  <Volume2 className="h-5 w-5 text-teal-700" aria-hidden="true" />
                ) : (
                  <VolumeX className="h-5 w-5 text-slate-400" aria-hidden="true" />
                )}
                <div>
                  <p className="text-sm font-semibold text-slate-900">Sonido suave de campana</p>
                  <p className="text-xs text-slate-500">
                    Reproduce un tono armónico breve y tranquilo al activar un recordatorio.
                  </p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.soundEnabled}
                onClick={() =>
                  onUpdateSettings({ ...settings, soundEnabled: !settings.soundEnabled })
                }
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                  settings.soundEnabled ? 'bg-teal-700' : 'bg-slate-300'
                }`}
              >
                <span className="sr-only">Activar sonido suave de recordatorio</span>
                <span
                  className={`inline-block h-5 w-5 rounded-full bg-white transition-transform ${
                    settings.soundEnabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {/* Critical Alerts (bypass silent/DND + repeat follow-up) */}
            <div className="flex items-center justify-between gap-4 pt-5">
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  Alertas críticas insistentes (Android)
                </p>
                <p className="text-xs text-slate-500">
                  Usa el canal de máxima prioridad y repite el aviso si {patientName} olvida o
                  cierra la primera notificación sin confirmar.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.criticalAlertsEnabled !== false}
                onClick={() =>
                  onUpdateSettings({
                    ...settings,
                    criticalAlertsEnabled: !(settings.criticalAlertsEnabled !== false),
                  })
                }
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                  settings.criticalAlertsEnabled !== false ? 'bg-teal-700' : 'bg-slate-300'
                }`}
              >
                <span className="sr-only">Activar alertas críticas insistentes</span>
                <span
                  className={`inline-block h-5 w-5 rounded-full bg-white transition-transform ${
                    settings.criticalAlertsEnabled !== false ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {settings.criticalAlertsEnabled !== false && (
              <div className="flex flex-col gap-3 pt-5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    Repetir alerta si no confirma
                  </p>
                  <p className="text-xs text-slate-500">
                    Envía avisos de respaldo automáticos tras este intervalo mientras siga pendiente.
                  </p>
                </div>
                <div className="inline-flex items-center gap-1 rounded-xl bg-slate-100 p-1 self-start">
                  {[10, 15, 20].map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => onUpdateSettings({ ...settings, repeatAlarmMinutes: mins })}
                      className={`min-h-[36px] rounded-lg px-3 py-1.5 font-mono text-xs font-semibold tabular-nums transition-colors whitespace-nowrap cursor-pointer ${
                        (settings.repeatAlarmMinutes ?? 10) === mins
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {mins} min
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Escalate to Observers */}
            <div className="flex items-center justify-between gap-4 pt-5">
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  Escalar a observadores si persiste atraso
                </p>
                <p className="text-xs text-slate-500">
                  Marca la alerta para familiares observadores si pasan 15 min adicionales o si la
                  alarma fue silenciada sin confirmar.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.notifyObserversOnMissed !== false}
                onClick={() =>
                  onUpdateSettings({
                    ...settings,
                    notifyObserversOnMissed: !(settings.notifyObserversOnMissed !== false),
                  })
                }
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                  settings.notifyObserversOnMissed !== false ? 'bg-teal-700' : 'bg-slate-300'
                }`}
              >
                <span className="sr-only">Escalar alertas a observadores</span>
                <span
                  className={`inline-block h-5 w-5 rounded-full bg-white transition-transform ${
                    settings.notifyObserversOnMissed !== false ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* Right: Live Patient Preview & Test Trigger */}
      <div className="lg:col-span-5">
        <section className="rounded-2xl border border-slate-200 bg-white p-6">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-base font-bold text-slate-900">Vista previa para {patientName}</h2>
            <span className="text-xs text-slate-500">Sin datos técnicos</span>
          </div>

          <div className="mt-5 rounded-2xl bg-[#F6F8F7] p-5">
            <div className="flex items-center justify-between text-xs font-medium text-teal-800">
              <span>{previewCopy.eyebrow}</span>
              <span className="font-mono tabular-nums text-slate-800">{previewItem.slot.time}</span>
            </div>

            <div className="mt-4 flex items-center gap-3.5">
              <PillVisual
                shape={previewItem.medication.shape}
                color={previewItem.medication.color}
                size="md"
              />
              <div>
                <p className="font-display text-lg font-bold text-slate-900">
                  {previewCopy.headline}
                </p>
                <p className="text-sm text-slate-600">
                  {previewItem.medication.dosageLabel} · {previewItem.slot.cue}
                </p>
              </div>
            </div>

            <p className="mt-3 text-sm leading-relaxed text-slate-600">{previewCopy.helper}</p>

            <div className="mt-5 flex flex-wrap gap-2">
              <span className="inline-flex items-center rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white">
                Ya la tomé
              </span>
              <span className="inline-flex items-center rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700">
                Recordarme en {settings.snoozeMinutes} min
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onTestFriendlyReminder}
            className="mt-5 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-teal-200 bg-teal-50 px-4 py-2.5 text-sm font-semibold text-teal-900 transition-colors hover:bg-teal-100 whitespace-nowrap cursor-pointer"
          >
            <BellRing className="h-4 w-4" aria-hidden="true" />
            <span>Probar aviso amigable en Vista Paciente</span>
          </button>
        </section>
      </div>
    </div>
  );
}
