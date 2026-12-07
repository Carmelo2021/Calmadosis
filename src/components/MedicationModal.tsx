import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Plus, Trash2, X } from 'lucide-react';
import type {
  Medication,
  MedicationFormInput,
  MedicationFrequencyType,
  MedicationScheduleSlot,
  PillColor,
  PillShape,
} from '../types/pillbox';
import {
  generateIntervalSchedules,
  getDateKey,
  validateMedicationForm,
} from '../utils/pillboxEngine';
import { detectMedicationInteractions } from '../utils/interactionsEngine';
import { PILL_COLOR_OPTIONS, PILL_SHAPE_OPTIONS, PillVisual } from './PillVisual';

interface MedicationModalProps {
  open: boolean;
  editingMedication: Medication | null;
  existingMedications?: Medication[];
  onClose: () => void;
  onSave: (input: MedicationFormInput, existingId?: string) => void;
}

const WEEKDAYS = [
  { value: 1, label: 'Lun' },
  { value: 2, label: 'Mar' },
  { value: 3, label: 'Mié' },
  { value: 4, label: 'Jue' },
  { value: 5, label: 'Vie' },
  { value: 6, label: 'Sáb' },
  { value: 0, label: 'Dom' },
];

const FREQUENCY_OPTIONS: { value: MedicationFrequencyType; label: string }[] = [
  { value: 'daily', label: 'Todos los días' },
  { value: 'specific_days', label: 'Días específicos' },
  { value: 'every_n_days', label: 'Cada N días' },
  { value: 'interval', label: 'Cada X horas' },
  { value: 'prn', label: 'Según necesidad (PRN)' },
];

const DEFAULT_SLOT: MedicationScheduleSlot = {
  id: 'slot-new-1',
  time: '09:00',
  cue: 'Con el desayuno',
};

function buildInitialForm(med: Medication | null): MedicationFormInput {
  if (!med) {
    return {
      name: '',
      strength: '',
      dosageLabel: '1 pastilla',
      unitsPerDose: 1,
      unitName: 'pastillas',
      shape: 'round',
      color: 'teal',
      stock: 30,
      lowStockDays: 7,
      schedules: [{ ...DEFAULT_SLOT, id: `slot-${Date.now()}` }],
      caregiverNotes: '',
      frequencyType: 'daily',
      daysOfWeek: [1, 3, 5],
      intervalDays: 2,
      intervalHours: 8,
      startDateKey: getDateKey(new Date()),
      maxDailyUnits: 4,
      expirationDate: '',
      batchNumber: '',
    };
  }
  return {
    name: med.name,
    strength: med.strength,
    dosageLabel: med.dosageLabel,
    unitsPerDose: med.unitsPerDose,
    unitName: med.unitName,
    shape: med.shape,
    color: med.color,
    stock: med.stock,
    lowStockDays: med.lowStockDays,
    schedules: med.schedules.map((s) => ({ ...s })),
    caregiverNotes: med.caregiverNotes,
    frequencyType: med.frequencyType ?? 'daily',
    daysOfWeek: med.daysOfWeek ?? [1, 3, 5],
    intervalDays: med.intervalDays ?? 2,
    intervalHours: med.intervalHours ?? 8,
    startDateKey: med.startDateKey ?? getDateKey(new Date()),
    maxDailyUnits: med.maxDailyUnits ?? 4,
    expirationDate: med.expirationDate ?? '',
    batchNumber: med.batchNumber ?? '',
  };
}

export function MedicationModal({
  open,
  editingMedication,
  existingMedications = [],
  onClose,
  onSave,
}: MedicationModalProps) {
  const [form, setForm] = useState<MedicationFormInput>(() => buildInitialForm(editingMedication));
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    setForm(buildInitialForm(editingMedication));
    setErrors({});
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, editingMedication, onClose]);

  const liveInteractions = useMemo(() => {
    if (!form.name.trim()) return [];
    const candidate = {
      id: editingMedication?.id ?? '__draft__',
      name: form.name.trim(),
      active: true,
    };
    const others = existingMedications.filter((m) => m.id !== editingMedication?.id);
    return detectMedicationInteractions([...others, candidate]).filter((w) =>
      w.medications.some((n) => n.toLowerCase() === candidate.name.toLowerCase())
    );
  }, [form.name, existingMedications, editingMedication?.id]);

  if (!open) return null;

  const freq = form.frequencyType ?? 'daily';

  const toggleWeekday = (dayVal: number) => {
    const current = form.daysOfWeek ?? [];
    const next = current.includes(dayVal)
      ? current.filter((d) => d !== dayVal)
      : [...current, dayVal];
    setForm({ ...form, daysOfWeek: next });
  };

  const applyIntervalPreset = (hours: number) => {
    const firstTime = form.schedules[0]?.time || '08:00';
    const firstCue = form.schedules[0]?.cue || '';
    setForm({
      ...form,
      frequencyType: 'interval',
      intervalHours: hours,
      schedules: generateIntervalSchedules(firstTime, hours, firstCue),
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateMedicationForm(form);
    if (!validation.valid) {
      setErrors(validation.errors);
      return;
    }
    onSave(
      {
        ...form,
        name: form.name.trim(),
        strength: form.strength.trim(),
        dosageLabel: form.dosageLabel.trim(),
        unitName: form.unitName.trim() || 'pastillas',
        caregiverNotes: form.caregiverNotes.trim(),
        frequencyType: freq,
        daysOfWeek: freq === 'specific_days' ? form.daysOfWeek : undefined,
        intervalDays: freq === 'every_n_days' ? form.intervalDays : undefined,
        intervalHours: freq === 'interval' ? form.intervalHours : undefined,
        startDateKey: freq === 'every_n_days' ? form.startDateKey || getDateKey(new Date()) : undefined,
        maxDailyUnits: freq === 'prn' ? form.maxDailyUnits : undefined,
        expirationDate: form.expirationDate?.trim() || undefined,
        batchNumber: form.batchNumber?.trim() || undefined,
        schedules:
          freq === 'prn'
            ? []
            : form.schedules.map((slot) => ({
                ...slot,
                cue: slot.cue.trim(),
              })),
      },
      editingMedication?.id
    );
    onClose();
  };

  const addScheduleSlot = () => {
    setForm((prev) => ({
      ...prev,
      schedules: [
        ...prev.schedules,
        {
          id: `slot-${Date.now()}-${prev.schedules.length + 1}`,
          time: '20:00',
          cue: 'Con la cena',
        },
      ],
    }));
  };

  const updateSlot = (id: string, field: 'time' | 'cue', value: string) => {
    setForm((prev) => ({
      ...prev,
      schedules: prev.schedules.map((slot) =>
        slot.id === id ? { ...slot, [field]: value } : slot
      ),
    }));
  };

  const removeSlot = (id: string) => {
    setForm((prev) => ({
      ...prev,
      schedules: prev.schedules.filter((slot) => slot.id !== id),
    }));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="med-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-slate-200 bg-white">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-6 py-4">
          <h2 id="med-modal-title" className="text-lg font-bold text-slate-900">
            {editingMedication ? 'Editar medicamento' : 'Agregar medicamento'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ventana"
            className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-6 p-6">
          {/* Preview + Core Identity */}
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
            <PillVisual shape={form.shape} color={form.color} size="lg" />
            <div className="grid flex-1 grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="med-name" className="block text-sm font-medium text-slate-700">
                  Nombre del medicamento
                </label>
                <input
                  id="med-name"
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Ej. Magnesio"
                  className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400"
                />
                {errors.name && (
                  <p role="alert" className="mt-1 text-xs font-medium text-rose-700">
                    {errors.name}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="med-strength" className="block text-sm font-medium text-slate-700">
                  Concentración (opcional)
                </label>
                <input
                  id="med-strength"
                  type="text"
                  value={form.strength}
                  onChange={(e) => setForm({ ...form, strength: e.target.value })}
                  placeholder="Ej. 400 mg"
                  className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400"
                />
              </div>

              <div>
                <label htmlFor="med-dosage" className="block text-sm font-medium text-slate-700">
                  Dosis visible al paciente
                </label>
                <input
                  id="med-dosage"
                  type="text"
                  value={form.dosageLabel}
                  onChange={(e) => setForm({ ...form, dosageLabel: e.target.value })}
                  placeholder="Ej. 1 cápsula"
                  className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400"
                />
                {errors.dosageLabel && (
                  <p role="alert" className="mt-1 text-xs font-medium text-rose-700">
                    {errors.dosageLabel}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="med-units" className="block text-sm font-medium text-slate-700">
                    Unidades / toma
                  </label>
                  <input
                    id="med-units"
                    type="number"
                    min={1}
                    max={20}
                    value={Number.isNaN(form.unitsPerDose) ? '' : form.unitsPerDose}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        unitsPerDose:
                          e.target.value === '' ? Number.NaN : Number.parseInt(e.target.value, 10),
                      })
                    }
                    className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 font-mono text-sm tabular-nums text-slate-900"
                  />
                  {errors.unitsPerDose && (
                    <p role="alert" className="mt-1 text-xs font-medium text-rose-700">
                      {errors.unitsPerDose}
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="med-unit-name" className="block text-sm font-medium text-slate-700">
                    Formato
                  </label>
                  <select
                    id="med-unit-name"
                    value={form.unitName}
                    onChange={(e) => setForm({ ...form, unitName: e.target.value })}
                    className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900"
                  >
                    <option value="pastillas">Pastillas</option>
                    <option value="cápsulas">Cápsulas</option>
                    <option value="comprimidos">Comprimidos</option>
                    <option value="gotas">Gotas</option>
                  </select>
                </div>
              </div>
            </div>
          </div>

          {/* Visual Identification for Patient */}
          <div className="grid grid-cols-1 gap-4 border-t border-slate-100 pt-5 sm:grid-cols-2">
            <div>
              <span className="block text-sm font-medium text-slate-700">
                Forma visual (para el paciente)
              </span>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {PILL_SHAPE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setForm({ ...form, shape: opt.value as PillShape })}
                    className={`min-h-[40px] rounded-xl border px-3 py-2 text-left text-xs font-medium transition-colors cursor-pointer ${
                      form.shape === opt.value
                        ? 'border-teal-600 bg-teal-50 text-teal-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="block text-sm font-medium text-slate-700">Color identificativo</span>
              <div className="mt-2 grid grid-cols-3 gap-2">
                {PILL_COLOR_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setForm({ ...form, color: opt.value as PillColor })}
                    className={`flex min-h-[40px] items-center gap-2 rounded-xl border px-2.5 py-2 text-xs font-medium transition-colors cursor-pointer ${
                      form.color === opt.value
                        ? 'border-teal-600 bg-teal-50 text-teal-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span
                      className="h-3.5 w-3.5 shrink-0 rounded-full"
                      style={{ backgroundColor: opt.swatch }}
                      aria-hidden="true"
                    />
                    <span className="truncate">{opt.label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Live Drug Interaction Preview */}
          {liveInteractions.length > 0 && (
            <div
              role="alert"
              className="rounded-2xl border border-amber-300 bg-amber-50 p-4 space-y-2"
            >
              <p className="flex items-center gap-2 text-xs font-bold text-amber-950">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                <span>
                  Posible interacción o precaución detectada ({liveInteractions.length})
                </span>
              </p>
              <ul className="space-y-1.5 text-xs text-amber-900">
                {liveInteractions.map((w) => (
                  <li key={w.id}>
                    <strong>{w.title}:</strong> {w.recommendation}
                  </li>
                ))}
              </ul>
              <p className="text-[11px] text-amber-800">
                Aviso informativo: confirmar siempre con el médico tratante.
              </p>
            </div>
          )}

          {/* Frequency & Schedule Slots */}
          <div className="border-t border-slate-100 pt-5 space-y-4">
            <div>
              <span className="block text-sm font-semibold text-slate-900">Frecuencia de toma</span>
              <div className="mt-2 flex flex-wrap gap-2">
                {FREQUENCY_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      if (opt.value === 'interval') {
                        applyIntervalPreset(form.intervalHours ?? 8);
                      } else {
                        setForm((prev) => ({
                          ...prev,
                          frequencyType: opt.value,
                          schedules:
                            opt.value !== 'prn' && prev.schedules.length === 0
                              ? [{ ...DEFAULT_SLOT, id: `slot-${Date.now()}` }]
                              : prev.schedules,
                        }));
                      }
                    }}
                    className={`min-h-[38px] rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      freq === opt.value
                        ? 'border-teal-600 bg-teal-50 text-teal-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {freq === 'specific_days' && (
              <div>
                <span className="block text-xs font-semibold text-slate-700">
                  Selecciona los días de la semana
                </span>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {WEEKDAYS.map((day) => {
                    const selected = (form.daysOfWeek ?? []).includes(day.value);
                    return (
                      <button
                        key={day.value}
                        type="button"
                        onClick={() => toggleWeekday(day.value)}
                        className={`min-h-[38px] min-w-[44px] rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                          selected
                            ? 'border-teal-600 bg-teal-700 text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {day.label}
                      </button>
                    );
                  })}
                </div>
                {errors.daysOfWeek && (
                  <p role="alert" className="mt-1 text-xs font-medium text-rose-700">
                    {errors.daysOfWeek}
                  </p>
                )}
              </div>
            )}

            {freq === 'every_n_days' && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="med-interval-days" className="block text-xs font-semibold text-slate-700">
                    Repetir cada (días)
                  </label>
                  <input
                    id="med-interval-days"
                    type="number"
                    min={2}
                    max={30}
                    value={form.intervalDays ?? 2}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        intervalDays: Number.parseInt(e.target.value, 10) || 2,
                      })
                    }
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label htmlFor="med-start-date" className="block text-xs font-semibold text-slate-700">
                    Fecha de inicio
                  </label>
                  <input
                    id="med-start-date"
                    type="date"
                    value={form.startDateKey ?? getDateKey(new Date())}
                    onChange={(e) => setForm({ ...form, startDateKey: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900"
                  />
                </div>
              </div>
            )}

            {freq === 'interval' && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-slate-700">Intervalo automático:</span>
                {[6, 8, 12].map((hrs) => (
                  <button
                    key={hrs}
                    type="button"
                    onClick={() => applyIntervalPreset(hrs)}
                    className={`min-h-[36px] rounded-xl border px-3 py-1 font-mono text-xs font-semibold cursor-pointer ${
                      (form.intervalHours ?? 8) === hrs
                        ? 'border-teal-600 bg-teal-50 text-teal-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    Cada {hrs} h
                  </button>
                ))}
              </div>
            )}

            {freq === 'prn' ? (
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-2">
                <p className="text-xs text-slate-600">
                  Los medicamentos <strong>según necesidad (PRN)</strong> no generan alarmas fijas y
                  no penalizan la adherencia diaria, pero incluyen un tope máximo diario de
                  seguridad.
                </p>
                <div className="max-w-xs">
                  <label htmlFor="med-max-daily" className="block text-xs font-semibold text-slate-700">
                    Tope máximo diario ({form.unitName})
                  </label>
                  <input
                    id="med-max-daily"
                    type="number"
                    min={1}
                    max={20}
                    value={form.maxDailyUnits ?? 4}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        maxDailyUnits: Number.parseInt(e.target.value, 10) || 1,
                      })
                    }
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900"
                  />
                </div>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">Horarios y guía amigable</h3>
                    <p className="text-xs text-slate-500">
                      El paciente verá únicamente la hora y la indicación sencilla.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={addScheduleSlot}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-teal-800 transition-colors hover:bg-teal-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>Añadir horario</span>
                  </button>
                </div>

                {errors.schedules && (
                  <p role="alert" className="mt-2 text-xs font-medium text-rose-700">
                    {errors.schedules}
                  </p>
                )}

                <div className="space-y-3">
                  {form.schedules.map((slot, index) => (
                    <div
                      key={slot.id}
                      className="flex flex-col gap-2.5 rounded-2xl border border-slate-200 bg-slate-50/70 p-3 sm:flex-row sm:items-center"
                    >
                      <div className="sm:w-32">
                        <label htmlFor={`slot-time-${slot.id}`} className="sr-only">
                          Hora de toma {index + 1}
                        </label>
                        <input
                          id={`slot-time-${slot.id}`}
                          type="time"
                          value={slot.time}
                          onChange={(e) => updateSlot(slot.id, 'time', e.target.value)}
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm tabular-nums text-slate-900"
                        />
                      </div>
                      <div className="flex-1">
                        <label htmlFor={`slot-cue-${slot.id}`} className="sr-only">
                          Indicación amigable {index + 1}
                        </label>
                        <input
                          id={`slot-cue-${slot.id}`}
                          type="text"
                          value={slot.cue}
                          onChange={(e) => updateSlot(slot.id, 'cue', e.target.value)}
                          placeholder="Ej. Con el desayuno / Con la cena"
                          className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400"
                        />
                      </div>
                      {form.schedules.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeSlot(slot.id)}
                          aria-label={`Eliminar horario ${slot.time}`}
                          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

          {/* Stock & Caregiver Notes (never shown to patient) */}
          <div className="grid grid-cols-1 gap-4 border-t border-slate-100 pt-5 sm:grid-cols-2">
            <div>
              <label htmlFor="med-stock" className="block text-sm font-medium text-slate-700">
                En botiquín ({form.unitName})
              </label>
              <input
                id="med-stock"
                type="number"
                min={0}
                max={999}
                value={Number.isNaN(form.stock) ? '' : form.stock}
                onChange={(e) =>
                  setForm({
                    ...form,
                    stock: e.target.value === '' ? Number.NaN : Number.parseInt(e.target.value, 10),
                  })
                }
                className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-sm tabular-nums text-slate-900"
              />
              {errors.stock && (
                <p role="alert" className="mt-1 text-xs font-medium text-rose-700">
                  {errors.stock}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="med-low-days" className="block text-sm font-medium text-slate-700">
                Avisarme cuando queden (días)
              </label>
              <input
                id="med-low-days"
                type="number"
                min={1}
                max={60}
                value={form.lowStockDays}
                onChange={(e) =>
                  setForm({ ...form, lowStockDays: Number.parseInt(e.target.value, 10) || 1 })
                }
                className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-sm tabular-nums text-slate-900"
              />
              {errors.lowStockDays && (
                <p role="alert" className="mt-1 text-xs font-medium text-rose-700">
                  {errors.lowStockDays}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="med-expiration" className="block text-sm font-medium text-slate-700">
                Fecha de vencimiento (opcional)
              </label>
              <input
                id="med-expiration"
                type="date"
                value={form.expirationDate ?? ''}
                onChange={(e) => setForm({ ...form, expirationDate: e.target.value })}
                className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-sm text-slate-900"
              />
            </div>

            <div>
              <label htmlFor="med-batch" className="block text-sm font-medium text-slate-700">
                Lote / caja (opcional)
              </label>
              <input
                id="med-batch"
                type="text"
                maxLength={32}
                value={form.batchNumber ?? ''}
                onChange={(e) => setForm({ ...form, batchNumber: e.target.value })}
                placeholder="Ej. L-2026B"
                className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="med-notes" className="block text-sm font-medium text-slate-700">
                Notas privadas del cuidador (ocultas para el paciente)
              </label>
              <textarea
                id="med-notes"
                rows={2}
                value={form.caregiverNotes}
                onChange={(e) => setForm({ ...form, caregiverNotes: e.target.value })}
                placeholder="Ej. Receta renovable cada 3 meses en centro de salud."
                className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-5">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="min-h-[44px] rounded-xl bg-teal-700 px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-teal-800 whitespace-nowrap cursor-pointer"
            >
              {editingMedication ? 'Guardar cambios' : 'Guardar medicamento'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
