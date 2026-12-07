import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  Check,
  Clock,
  PackagePlus,
  RotateCcw,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import type {
  DoseLogEntry,
  Medication,
  ReminderSettings,
  ScheduledDoseItem,
  SmartAlert,
} from '../types/pillbox';
import { calculateStockProjection } from '../utils/pillboxEngine';
import { detectMedicationInteractions } from '../utils/interactionsEngine';
import { PillVisual } from './PillVisual';
import { PillboxVisualBoard } from './PillboxVisualBoard';

interface CaregiverOverviewProps {
  patientName: string;
  todaySchedule: ScheduledDoseItem[];
  medications: Medication[];
  doseLogs: DoseLogEntry[];
  reminderSettings: ReminderSettings;
  alerts: SmartAlert[];
  adherenceRate: number;
  readOnly?: boolean;
  onOpenRestock: (medication: Medication) => void;
  onTakeDoseAsCaregiver: (medicationId: string, scheduleId: string) => void;
  onSkipDose: (medicationId: string, scheduleId: string, reason?: string) => void;
  onUndoDose: (medicationId: string, scheduleId: string) => void;
  onSendFriendlyReminder: (item: ScheduledDoseItem) => void;
  onGoToStock: () => void;
}

const SKIP_REASONS = ['Olvido', 'Se acabó', 'Malestar', 'Indicación médica'];

export function CaregiverOverview({
  patientName,
  todaySchedule,
  medications,
  doseLogs,
  reminderSettings,
  alerts,
  adherenceRate,
  readOnly = false,
  onOpenRestock,
  onTakeDoseAsCaregiver,
  onSkipDose,
  onUndoDose,
  onSendFriendlyReminder,
  onGoToStock,
}: CaregiverOverviewProps) {
  const [scheduleView, setScheduleView] = useState<'list' | 'pillbox'>('list');
  const [skippingKey, setSkippingKey] = useState<string | null>(null);

  const interactions = useMemo(() => detectMedicationInteractions(medications), [medications]);
  const takenCount = todaySchedule.filter((i) => i.status === 'taken').length;
  const totalCount = todaySchedule.length;

  const lowStockCount = medications.filter((m) => {
    if (!m.active) return false;
    const proj = calculateStockProjection(m);
    return proj.health === 'critical' || proj.health === 'low';
  }).length;

  const nextPending = todaySchedule.find(
    (i) => i.status === 'due' || i.status === 'overdue' || i.status === 'upcoming' || i.status === 'snoozed'
  );

  const handleAlertAction = (alert: SmartAlert) => {
    if (alert.category === 'stock' || alert.category === 'expiry') {
      const med = medications.find((m) => m.id === alert.medicationId);
      if (med) onOpenRestock(med);
      return;
    }
    if ((alert.category === 'overdue' || alert.category === 'alarm_dismissed') && alert.scheduleId) {
      const item = todaySchedule.find(
        (i) => i.medication.id === alert.medicationId && i.slot.id === alert.scheduleId
      );
      if (item) onSendFriendlyReminder(item);
      return;
    }
    if (alert.category === 'snoozed' && alert.scheduleId) {
      onTakeDoseAsCaregiver(alert.medicationId, alert.scheduleId);
    }
  };

  return (
    <div className="space-y-8">
      {/* 4-column unboxed tabular KPI strip separated by clean hairlines */}
      <section
        aria-label="Indicadores principales"
        className="grid grid-cols-2 divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white sm:grid-cols-4 sm:divide-x sm:divide-y-0"
      >
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Tomas de hoy</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900">
            {takenCount} / {totalCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {totalCount - takenCount === 0
              ? 'Día completado'
              : `${totalCount - takenCount} pendientes`}
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Adherencia 7 días</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-teal-800">
            {adherenceRate}%
          </p>
          <p className="mt-1 text-xs text-slate-500">Seguimiento semanal</p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Alertas del botiquín</p>
          <p
            className={`mt-2 font-mono text-2xl font-semibold tabular-nums ${
              lowStockCount > 0 ? 'text-amber-700' : 'text-emerald-700'
            }`}
          >
            {lowStockCount}
          </p>
          <button
            type="button"
            onClick={onGoToStock}
            className="mt-1 text-xs font-medium text-teal-700 hover:underline cursor-pointer"
          >
            {lowStockCount > 0 ? 'Revisar botiquín' : 'Botiquín al día'}
          </button>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Próxima toma</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900">
            {nextPending ? nextPending.slot.time : '—'}
          </p>
          <p className="mt-1 truncate text-xs text-slate-500">
            {nextPending ? nextPending.medication.name : 'Sin tomas restantes'}
          </p>
        </div>
      </section>

      {/* Prioritized Smart Alerts */}
      <section aria-label="Alertas inteligentes" className="space-y-3">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-lg font-bold text-slate-900">Alertas inteligentes</h2>
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {alerts.length} {alerts.length === 1 ? 'aviso activo' : 'avisos activos'}
          </span>
        </div>

        {alerts.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white px-5 py-6 text-sm text-slate-600">
            Todo en orden. El botiquín está cubierto y no hay tomas atrasadas para {patientName}.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white">
            {alerts.map((alert) => {
              const severityLabel =
                alert.severity === 'critical'
                  ? 'Prioridad alta'
                  : alert.severity === 'warning'
                    ? 'Atención'
                    : 'Informativo';

              const severityTextClass =
                alert.severity === 'critical'
                  ? 'text-rose-700'
                  : alert.severity === 'warning'
                    ? 'text-amber-700'
                    : 'text-teal-800';

              return (
                <div
                  key={alert.id}
                  className="flex flex-col gap-4 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-start gap-3.5">
                    <div
                      className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                        alert.severity === 'critical'
                          ? 'bg-rose-50 text-rose-700'
                          : alert.severity === 'warning'
                            ? 'bg-amber-50 text-amber-700'
                            : 'bg-teal-50 text-teal-800'
                      }`}
                    >
                      {alert.category === 'stock' || alert.category === 'expiry' ? (
                        <PackagePlus className="h-4 w-4" aria-hidden="true" />
                      ) : alert.category === 'alarm_dismissed' ? (
                        <BellOff className="h-4 w-4" aria-hidden="true" />
                      ) : alert.category === 'overdue' ? (
                        <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Clock className="h-4 w-4" aria-hidden="true" />
                      )}
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                        <span className={`font-semibold ${severityTextClass}`}>
                          {severityLabel}
                        </span>
                        <span aria-hidden="true" className="text-slate-300">
                          ·
                        </span>
                        <span className="text-slate-500">
                          {alert.category === 'stock'
                            ? 'Inventario'
                            : alert.category === 'expiry'
                              ? 'Caducidad'
                              : alert.category === 'alarm_dismissed'
                                ? 'Alarma silenciada'
                                : alert.category === 'overdue'
                                  ? 'Seguimiento de toma'
                                  : 'Recordatorio pospuesto'}
                        </span>
                        {alert.escalateToObservers && (
                          <span className="rounded-md bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-800">
                            Escalado a observadores
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-sm font-semibold text-slate-900">{alert.title}</p>
                      <p className="mt-0.5 text-sm text-slate-600">{alert.description}</p>
                    </div>
                  </div>

                  {readOnly ? (
                    alert.category === 'stock' || alert.category === 'expiry' ? (
                      <button
                        type="button"
                        onClick={onGoToStock}
                        className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 transition-colors hover:border-teal-300 hover:bg-teal-50 hover:text-teal-900 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Ver botiquín
                      </button>
                    ) : null
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleAlertAction(alert)}
                      className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 transition-colors hover:border-teal-300 hover:bg-teal-50 hover:text-teal-900 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {alert.actionLabel}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Drug-Drug & Drug-Food Interactions Advisory */}
      {interactions.length > 0 && (
        <section aria-label="Interacciones y precauciones" className="space-y-3">
          <div className="flex items-center justify-between gap-4">
            <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
              <ShieldAlert className="h-5 w-5 text-amber-700" aria-hidden="true" />
              <span>Interacciones y precauciones</span>
            </h2>
            <span className="text-xs text-slate-500">Orientativo · consultar al médico</span>
          </div>
          <div className="divide-y divide-slate-200 overflow-hidden rounded-2xl border border-amber-200 bg-white">
            {interactions.map((w) => {
              const badge =
                w.severity === 'high'
                  ? { label: 'Interacción alta', cls: 'bg-rose-100 text-rose-800' }
                  : w.severity === 'moderate'
                    ? { label: 'Moderada', cls: 'bg-amber-100 text-amber-900' }
                    : { label: 'Con alimentos', cls: 'bg-sky-100 text-sky-900' };
              return (
                <div key={w.id} className="px-5 py-4 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className={`rounded-md px-2 py-0.5 font-bold ${badge.cls}`}>
                      {badge.label}
                    </span>
                    <span className="font-semibold text-slate-700">{w.medications.join(' + ')}</span>
                  </div>
                  <p className="text-sm font-semibold text-slate-900">{w.title}</p>
                  <p className="text-xs text-slate-600">{w.description}</p>
                  <p className="text-xs font-medium text-teal-900">
                    Recomendación: {w.recommendation}
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Today's Schedule Monitoring OR Visual Weekly Pillbox */}
      <section aria-label="Seguimiento de tomas de hoy" className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Seguimiento diario de {patientName}
            </h2>
            <p className="text-xs text-slate-500">
              {readOnly
                ? 'Actualización automática en vivo · Solo lectura'
                : 'Las confirmaciones actualizan el botiquín automáticamente'}
            </p>
          </div>
          <div
            role="tablist"
            aria-label="Modo de visualización de tomas"
            className="inline-flex items-center gap-1 rounded-xl bg-slate-100 p-1 self-start"
          >
            <button
              type="button"
              role="tab"
              aria-selected={scheduleView === 'list'}
              onClick={() => setScheduleView('list')}
              className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                scheduleView === 'list'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Lista de hoy
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={scheduleView === 'pillbox'}
              onClick={() => setScheduleView('pillbox')}
              className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                scheduleView === 'pillbox'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Pastillero visual
            </button>
          </div>
        </div>

        {scheduleView === 'pillbox' ? (
          <PillboxVisualBoard
            patientName={patientName}
            medications={medications}
            doseLogs={doseLogs}
            reminderSettings={reminderSettings}
          />
        ) : (
        <div className="divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white">
          {todaySchedule.length === 0 ? (
            <p className="px-5 py-6 text-sm text-slate-500">
              No hay medicamentos activos programados para hoy.
            </p>
          ) : (
            todaySchedule.map((item) => {
              const statusCopy: Record<ScheduledDoseItem['status'], { label: string; color: string }> = {
                taken: { label: 'Tomada', color: 'text-emerald-700' },
                skipped: { label: 'Omitida', color: 'text-slate-500' },
                due: { label: 'En horario', color: 'text-teal-800' },
                overdue: { label: 'Atrasada', color: 'text-rose-700' },
                snoozed: {
                  label: `Pospuesta hasta ${item.snoozedUntilLabel}`,
                  color: 'text-amber-700',
                },
                upcoming: { label: 'Programada', color: 'text-slate-600' },
              };
              const st = statusCopy[item.status];

              return (
                <div
                  key={item.key}
                  className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span className="w-12 shrink-0 font-mono text-sm font-semibold tabular-nums text-slate-900">
                      {item.slot.time}
                    </span>
                    <PillVisual
                      shape={item.medication.shape}
                      color={item.medication.color}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900">
                        {item.medication.name} {item.medication.strength}
                      </p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                        <span>{item.medication.dosageLabel}</span>
                        {item.slot.cue && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{item.slot.cue}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className={`font-semibold ${st.color}`}>{st.label}</span>
                      </div>
                    </div>
                  </div>

                  {!readOnly && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {item.status === 'taken' || item.status === 'skipped' ? (
                        <button
                          type="button"
                          onClick={() => onUndoDose(item.medication.id, item.slot.id)}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap cursor-pointer"
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Deshacer</span>
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => onSendFriendlyReminder(item)}
                            aria-label={`Enviar recordatorio amigable para ${item.medication.name} de las ${item.slot.time}`}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-teal-300 hover:text-teal-800 whitespace-nowrap cursor-pointer"
                          >
                            <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Avisar</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onTakeDoseAsCaregiver(item.medication.id, item.slot.id)}
                            aria-label={`Confirmar toma de ${item.medication.name} de las ${item.slot.time}`}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-teal-800 whitespace-nowrap cursor-pointer"
                          >
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Confirmar</span>
                          </button>
                          {skippingKey === item.key ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {SKIP_REASONS.map((reason) => (
                                <button
                                  key={reason}
                                  type="button"
                                  onClick={() => {
                                    onSkipDose(item.medication.id, item.slot.id, reason);
                                    setSkippingKey(null);
                                  }}
                                  className="min-h-[34px] rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-800 hover:bg-rose-100 cursor-pointer"
                                >
                                  {reason}
                                </button>
                              ))}
                              <button
                                type="button"
                                onClick={() => setSkippingKey(null)}
                                className="min-h-[34px] rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-600 cursor-pointer"
                              >
                                Cancelar
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setSkippingKey(item.key)}
                              aria-label={`Omitir toma de ${item.medication.name} de las ${item.slot.time}`}
                              className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-rose-50 hover:text-rose-700 whitespace-nowrap cursor-pointer"
                            >
                              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Omitir</span>
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
        )}
      </section>
    </div>
  );
}
