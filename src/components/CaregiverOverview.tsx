import {
  AlertTriangle,
  Bell,
  Check,
  Clock,
  PackagePlus,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import type {
  Medication,
  ScheduledDoseItem,
  SmartAlert,
} from '../types/pillbox';
import { calculateStockProjection } from '../utils/pillboxEngine';
import { PillVisual } from './PillVisual';

interface CaregiverOverviewProps {
  patientName: string;
  todaySchedule: ScheduledDoseItem[];
  medications: Medication[];
  alerts: SmartAlert[];
  adherenceRate: number;
  onOpenRestock: (medication: Medication) => void;
  onTakeDoseAsCaregiver: (medicationId: string, scheduleId: string) => void;
  onSkipDose: (medicationId: string, scheduleId: string) => void;
  onUndoDose: (medicationId: string, scheduleId: string) => void;
  onSendFriendlyReminder: (item: ScheduledDoseItem) => void;
  onGoToStock: () => void;
}

export function CaregiverOverview({
  patientName,
  todaySchedule,
  medications,
  alerts,
  adherenceRate,
  onOpenRestock,
  onTakeDoseAsCaregiver,
  onSkipDose,
  onUndoDose,
  onSendFriendlyReminder,
  onGoToStock,
}: CaregiverOverviewProps) {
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
    if (alert.category === 'stock') {
      const med = medications.find((m) => m.id === alert.medicationId);
      if (med) onOpenRestock(med);
      return;
    }
    if (alert.category === 'overdue' && alert.scheduleId) {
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
                      {alert.category === 'stock' ? (
                        <PackagePlus className="h-4 w-4" aria-hidden="true" />
                      ) : alert.category === 'overdue' ? (
                        <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Clock className="h-4 w-4" aria-hidden="true" />
                      )}
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-x-2 text-xs">
                        <span className={`font-semibold ${severityTextClass}`}>
                          {severityLabel}
                        </span>
                        <span aria-hidden="true" className="text-slate-300">
                          ·
                        </span>
                        <span className="text-slate-500">
                          {alert.category === 'stock'
                            ? 'Inventario'
                            : alert.category === 'overdue'
                              ? 'Seguimiento de toma'
                              : 'Recordatorio pospuesto'}
                        </span>
                      </div>
                      <p className="mt-0.5 text-sm font-semibold text-slate-900">{alert.title}</p>
                      <p className="mt-0.5 text-sm text-slate-600">{alert.description}</p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleAlertAction(alert)}
                    className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 transition-colors hover:border-teal-300 hover:bg-teal-50 hover:text-teal-900 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {alert.actionLabel}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Today's Schedule Monitoring */}
      <section aria-label="Seguimiento de tomas de hoy" className="space-y-3">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-lg font-bold text-slate-900">
            Seguimiento diario de {patientName}
          </h2>
          <span className="text-xs text-slate-500">
            Las confirmaciones actualizan el botiquín automáticamente
          </span>
        </div>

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
                        <button
                          type="button"
                          onClick={() => onSkipDose(item.medication.id, item.slot.id)}
                          aria-label={`Omitir toma de ${item.medication.name} de las ${item.slot.time}`}
                          className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-rose-50 hover:text-rose-700 whitespace-nowrap cursor-pointer"
                        >
                          <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Omitir</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}
