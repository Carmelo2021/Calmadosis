import { useMemo, useState } from 'react';
import { Calendar, Moon, Sun, Sunrise, Sunset } from 'lucide-react';
import type {
  DayBucket,
  DoseLogEntry,
  Medication,
  ReminderSettings,
  ScheduledDoseItem,
} from '../types/pillbox';
import { buildDailySchedule, getDateKey } from '../utils/pillboxEngine';
import { PillVisual } from './PillVisual';

interface PillboxVisualBoardProps {
  patientName: string;
  medications: Medication[];
  doseLogs: DoseLogEntry[];
  reminderSettings: ReminderSettings;
  referenceDate?: Date;
}

const COMPARTMENTS: Array<{
  bucket: DayBucket;
  label: string;
  windowLabel: string;
  icon: typeof Sunrise;
  accentClass: string;
}> = [
  {
    bucket: 'morning',
    label: 'Mañana',
    windowLabel: '05:00 – 11:59',
    icon: Sunrise,
    accentClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  {
    bucket: 'midday',
    label: 'Mediodía',
    windowLabel: '12:00 – 14:59',
    icon: Sun,
    accentClass: 'bg-teal-50 text-teal-900 border-teal-200',
  },
  {
    bucket: 'afternoon',
    label: 'Tarde',
    windowLabel: '15:00 – 19:59',
    icon: Sunset,
    accentClass: 'bg-sky-50 text-sky-900 border-sky-200',
  },
  {
    bucket: 'night',
    label: 'Noche',
    windowLabel: '20:00 – 23:59',
    icon: Moon,
    accentClass: 'bg-slate-100 text-slate-800 border-slate-300',
  },
];

export function PillboxVisualBoard({
  patientName,
  medications,
  doseLogs,
  reminderSettings,
  referenceDate = new Date(),
}: PillboxVisualBoardProps) {
  const [dayOffset, setDayOffset] = useState(0);

  const weekDays = useMemo(() => {
    const list: Array<{ offset: number; dateKey: string; shortDay: string; dayNum: number }> = [];
    for (let offset = 0; offset < 7; offset++) {
      const d = new Date(referenceDate);
      d.setDate(d.getDate() + offset);
      const raw = new Intl.DateTimeFormat('es-ES', { weekday: 'short' }).format(d);
      list.push({
        offset,
        dateKey: getDateKey(d),
        shortDay: offset === 0 ? 'Hoy' : raw.charAt(0).toUpperCase() + raw.slice(1, 3),
        dayNum: d.getDate(),
      });
    }
    return list;
  }, [referenceDate]);

  const selectedDay = weekDays[dayOffset] ?? weekDays[0];
  const nowMinutes =
    dayOffset === 0 ? referenceDate.getHours() * 60 + referenceDate.getMinutes() : -1;

  const scheduleForDay = useMemo(
    () =>
      buildDailySchedule(
        medications,
        doseLogs,
        selectedDay.dateKey,
        nowMinutes,
        reminderSettings
      ),
    [medications, doseLogs, selectedDay.dateKey, nowMinutes, reminderSettings]
  );

  const byBucket = useMemo(() => {
    const map: Record<DayBucket, ScheduledDoseItem[]> = {
      morning: [],
      midday: [],
      afternoon: [],
      night: [],
    };
    for (const item of scheduleForDay) {
      map[item.bucket].push(item);
    }
    return map;
  }, [scheduleForDay]);

  const prnMeds = medications.filter((m) => m.active && m.frequencyType === 'prn');

  return (
    <section
      aria-label="Pastillero visual semanal"
      className="rounded-2xl border border-slate-200 bg-white p-5 space-y-5"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
            <Calendar className="h-4 w-4 text-teal-700" aria-hidden="true" />
            <span>Pastillero visual de {patientName}</span>
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Organización por compartimentos (Mañana, Mediodía, Tarde y Noche) según la frecuencia de
            cada medicamento.
          </p>
        </div>

        {/* 7-day compartment selector */}
        <div
          role="tablist"
          aria-label="Seleccionar día de la semana"
          className="flex items-center gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1"
        >
          {weekDays.map((day) => {
            const active = day.offset === dayOffset;
            return (
              <button
                key={day.dateKey}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setDayOffset(day.offset)}
                className={`min-h-[40px] min-w-[46px] rounded-lg px-2.5 py-1 text-center transition-colors cursor-pointer ${
                  active
                    ? 'bg-white text-teal-900 shadow-2xs font-bold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span className="block text-[11px] leading-tight">{day.shortDay}</span>
                <span className="block font-mono text-xs tabular-nums">{day.dayNum}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 4 physical-style compartments */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {COMPARTMENTS.map((comp) => {
          const Icon = comp.icon;
          const items = byBucket[comp.bucket];
          return (
            <div
              key={comp.bucket}
              className="flex flex-col rounded-2xl border border-slate-200 bg-[#F8FAF9] overflow-hidden"
            >
              <div
                className={`flex items-center justify-between border-b px-3.5 py-2.5 ${comp.accentClass}`}
              >
                <span className="flex items-center gap-1.5 text-xs font-bold">
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{comp.label}</span>
                </span>
                <span className="font-mono text-[11px] tabular-nums opacity-80">
                  {items.length} {items.length === 1 ? 'toma' : 'tomas'}
                </span>
              </div>

              <div className="flex-1 p-3 space-y-2.5">
                {items.length === 0 ? (
                  <p className="py-4 text-center text-xs text-slate-400">Casilla libre</p>
                ) : (
                  items.map((item) => {
                    const statusBadge =
                      item.status === 'taken'
                        ? { label: 'Tomada', cls: 'bg-emerald-100 text-emerald-800' }
                        : item.status === 'overdue'
                          ? { label: 'Atrasada', cls: 'bg-rose-100 text-rose-800' }
                          : item.status === 'due'
                            ? { label: 'Ahora', cls: 'bg-teal-100 text-teal-900' }
                            : item.status === 'snoozed'
                              ? { label: 'Pospuesta', cls: 'bg-amber-100 text-amber-900' }
                              : item.status === 'skipped'
                                ? { label: 'Omitida', cls: 'bg-slate-200 text-slate-700' }
                                : { label: item.slot.time, cls: 'bg-slate-100 text-slate-700' };

                    return (
                      <div
                        key={item.key}
                        className="flex items-center gap-2.5 rounded-xl border border-slate-200/80 bg-white p-2.5"
                      >
                        <PillVisual
                          shape={item.medication.shape}
                          color={item.medication.color}
                          size="sm"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-bold text-slate-900">
                            {item.medication.name}
                          </p>
                          <p className="truncate text-[11px] text-slate-500">
                            {item.slot.time} · {item.medication.dosageLabel}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold ${statusBadge.cls}`}
                        >
                          {statusBadge.label}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>

      {prnMeds.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
          <p className="text-xs font-bold text-slate-700">
            Según necesidad (PRN · fuera de horario fijo):
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {prnMeds.map((med) => (
              <span
                key={med.id}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-800"
              >
                <strong>{med.name}</strong> {med.strength} · {med.dosageLabel}
                {med.maxDailyUnits ? ` (máx. ${med.maxDailyUnits}/día)` : ''}
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
