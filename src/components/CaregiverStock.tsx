import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  PackagePlus,
  PauseCircle,
  Pencil,
  PlayCircle,
  Plus,
  Search,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import type { Medication, RefillStatus } from '../types/pillbox';
import {
  buildPharmacyRefillList,
  calculateStockProjection,
  formatFrequencySummary,
  formatPharmacyRefillWhatsApp,
  getExpirationStatus,
} from '../utils/pillboxEngine';
import { PillVisual } from './PillVisual';

interface CaregiverStockProps {
  patientName?: string;
  medications: Medication[];
  readOnly?: boolean;
  onAddMedication: () => void;
  onEditMedication: (medication: Medication) => void;
  onDeleteMedication: (medicationId: string) => void;
  onOpenRestock: (medication: Medication) => void;
  onToggleActive?: (medicationId: string) => void;
  onToggleRefillStatus?: (medicationId: string, nextStatus: RefillStatus) => void;
}

type StockFilter = 'all' | 'low' | 'ok';

export function CaregiverStock({
  patientName = 'el paciente',
  medications,
  readOnly = false,
  onAddMedication,
  onEditMedication,
  onDeleteMedication,
  onOpenRestock,
  onToggleActive,
  onToggleRefillStatus,
}: CaregiverStockProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<StockFilter>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copiedPharmacyList, setCopiedPharmacyList] = useState(false);

  const enriched = useMemo(() => {
    return medications.map((med) => ({
      med,
      projection: calculateStockProjection(med),
      expiration: getExpirationStatus(med.expirationDate),
      frequencyLabel: formatFrequencySummary(med),
    }));
  }, [medications]);

  const refillItems = useMemo(() => buildPharmacyRefillList(medications), [medications]);

  const handleCopyPharmacyList = async () => {
    const text = formatPharmacyRefillWhatsApp(refillItems, patientName);
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: `Lista de farmacia — ${patientName}`, text });
        return;
      } catch {
        // Fallback to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopiedPharmacyList(true);
      window.setTimeout(() => setCopiedPharmacyList(false), 2500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return enriched.filter(({ med, projection }) => {
      const matchesQuery =
        !q ||
        med.name.toLowerCase().includes(q) ||
        med.strength.toLowerCase().includes(q) ||
        med.caregiverNotes.toLowerCase().includes(q);
      if (!matchesQuery) return false;
      if (filter === 'low') {
        return projection.health === 'critical' || projection.health === 'low';
      }
      if (filter === 'ok') {
        return projection.health === 'ok';
      }
      return true;
    });
  }, [enriched, query, filter]);

  const lowCount = enriched.filter(
    (e) => e.projection.health === 'critical' || e.projection.health === 'low'
  ).length;

  return (
    <div className="space-y-6">
      {/* Toolbar: Search + Segmented Filter + Primary CTA */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1 sm:max-w-xs">
            <Search
              className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <label htmlFor="stock-search" className="sr-only">
              Buscar medicamento
            </label>
            <input
              id="stock-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar medicamento..."
              className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-white py-2 pr-3.5 pl-10 text-sm text-slate-900 placeholder:text-slate-400"
            />
          </div>

          <div
            role="group"
            aria-label="Filtrar por nivel de botiquín"
            className="inline-flex items-center gap-1 rounded-xl bg-slate-100 p-1 self-start"
          >
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                filter === 'all'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Todos ({medications.length})
            </button>
            <button
              type="button"
              onClick={() => setFilter('low')}
              className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                filter === 'low'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Botiquín bajo ({lowCount})
            </button>
            <button
              type="button"
              onClick={() => setFilter('ok')}
              className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                filter === 'ok'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Suficiente
            </button>
          </div>
        </div>

        {!readOnly && (
          <button
            type="button"
            onClick={onAddMedication}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-teal-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Agregar medicamento</span>
          </button>
        )}
      </div>

      {/* Automatic Pharmacy Refill Shopping List */}
      {refillItems.length > 0 && (
        <section
          aria-label="Lista sugerida para farmacia"
          className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
                <ShoppingBag className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <p className="text-sm font-bold text-slate-900">
                  Lista para farmacia ({refillItems.length}{' '}
                  {refillItems.length === 1 ? 'medicamento' : 'medicamentos'})
                </p>
                <p className="mt-0.5 text-xs text-slate-700">
                  {refillItems
                    .map(
                      (i) =>
                        `${i.medication.name} (+${i.suggestedOrderUnits} ${i.medication.unitName})`
                    )
                    .join(' · ')}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleCopyPharmacyList}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-amber-700 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-amber-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedPharmacyList ? (
                <>
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Lista copiada</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Compartir lista de farmacia</span>
                </>
              )}
            </button>
          </div>
        </section>
      )}

      {/* Inventory Table / Responsive List */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center">
          <p className="text-base font-semibold text-slate-900">
            {medications.length === 0
              ? 'Tu botiquín aún está vacío'
              : 'No se encontraron medicamentos con ese filtro'}
          </p>
          <p className="mt-1 text-sm text-slate-500">
            {medications.length === 0
              ? 'Agrega el primer medicamento para gestionar su botiquín y recordatorios.'
              : 'Prueba limpiando la búsqueda o seleccionando otra categoría.'}
          </p>
          {medications.length === 0 && !readOnly && (
            <button
              type="button"
              onClick={onAddMedication}
              className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 cursor-pointer"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Agregar primer medicamento</span>
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Mobile Card List (avoids awkward horizontal table scrolling on phones) */}
          <div className="space-y-3 md:hidden">
            {filtered.map(({ med, projection, expiration, frequencyLabel }) => {
              const healthLabel =
                !med.active
                  ? 'Pausado'
                  : projection.health === 'critical'
                    ? 'Crítico'
                    : projection.health === 'low'
                      ? 'Botiquín bajo'
                      : 'Suficiente';
              const healthClass =
                !med.active
                  ? 'text-slate-500'
                  : projection.health === 'critical'
                    ? 'text-rose-700'
                    : projection.health === 'low'
                      ? 'text-amber-700'
                      : 'text-emerald-700';
              const isConfirmingDelete = confirmDeleteId === med.id;

              return (
                <article
                  key={med.id}
                  data-testid={`stock-card-${med.id}`}
                  className={`rounded-2xl border bg-white p-4 space-y-3 ${
                    med.active ? 'border-slate-200' : 'border-slate-200 bg-slate-50/70'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <PillVisual shape={med.shape} color={med.color} size="sm" />
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900">
                          {med.name}{' '}
                          {med.strength && (
                            <span className="font-normal text-slate-500">{med.strength}</span>
                          )}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-600">
                          {med.dosageLabel} · {frequencyLabel}
                        </p>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {expiration.status === 'expired' && (
                            <span className="rounded-md bg-rose-100 px-1.5 py-0.5 text-[11px] font-bold text-rose-800">
                              Caducado ({med.expirationDate})
                            </span>
                          )}
                          {expiration.status === 'expiring_soon' && (
                            <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-900">
                              Vence en {expiration.daysUntilExpiry} d
                            </span>
                          )}
                          {med.refillStatus === 'ordered' && (
                            <span className="rounded-md bg-sky-100 px-1.5 py-0.5 text-[11px] font-semibold text-sky-900">
                              Pedido en farmacia
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-mono text-sm font-semibold tabular-nums text-slate-900">
                        {med.stock} {med.unitName}
                      </p>
                      <p className={`text-xs font-semibold ${healthClass}`}>{healthLabel}</p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
                    <div className="flex flex-wrap gap-x-3 gap-y-1">
                      {med.schedules.length === 0 ? (
                        <span className="text-slate-500">Según necesidad</span>
                      ) : (
                        med.schedules.map((slot) => (
                          <span key={slot.id} className="font-mono font-medium tabular-nums text-slate-800">
                            {slot.time}
                          </span>
                        ))
                      )}
                    </div>
                    <span className="font-mono tabular-nums text-slate-700">
                      {Number.isFinite(projection.daysRemaining)
                        ? `${projection.daysRemaining} ${
                            projection.daysRemaining === 1 ? 'día' : 'días'
                          }`
                        : '—'}
                    </span>
                  </div>

                  {med.caregiverNotes && (
                    <p className="text-xs text-slate-600">{med.caregiverNotes}</p>
                  )}

                  {!readOnly &&
                    (isConfirmingDelete ? (
                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteMedication(med.id);
                            setConfirmDeleteId(null);
                          }}
                          className="min-h-[44px] rounded-xl bg-rose-700 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-800 cursor-pointer"
                        >
                          Eliminar
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[44px] rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          Cancelar
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => onOpenRestock(med)}
                          aria-label={`Reponer botiquín de ${med.name}`}
                          className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50/70 px-3 py-2 text-sm font-semibold text-teal-900 hover:bg-teal-100 cursor-pointer"
                        >
                          <PackagePlus className="h-4 w-4" aria-hidden="true" />
                          <span>Reponer</span>
                        </button>
                        {onToggleRefillStatus &&
                          (projection.health === 'low' || projection.health === 'critical') && (
                            <button
                              type="button"
                              onClick={() =>
                                onToggleRefillStatus(
                                  med.id,
                                  med.refillStatus === 'ordered' ? 'none' : 'ordered'
                                )
                              }
                              className={`inline-flex min-h-[44px] items-center gap-1 rounded-xl border px-3 py-2 text-xs font-semibold cursor-pointer ${
                                med.refillStatus === 'ordered'
                                  ? 'border-sky-300 bg-sky-50 text-sky-900'
                                  : 'border-slate-200 bg-white text-slate-700'
                              }`}
                            >
                              <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{med.refillStatus === 'ordered' ? 'Pedido' : 'Pedir'}</span>
                            </button>
                          )}
                        {onToggleActive && (
                          <button
                            type="button"
                            onClick={() => onToggleActive(med.id)}
                            aria-label={med.active ? `Pausar ${med.name}` : `Reactivar ${med.name}`}
                            className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
                          >
                            {med.active ? (
                              <PauseCircle className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <PlayCircle className="h-4 w-4 text-teal-700" aria-hidden="true" />
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onEditMedication(med)}
                          aria-label={`Editar ${med.name}`}
                          className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(med.id)}
                          aria-label={`Eliminar ${med.name}`}
                          className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                </article>
              );
            })}
          </div>

          {/* Desktop Inventory Table */}
          <div className="hidden overflow-hidden rounded-2xl border border-slate-200 bg-white md:block">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                  <th className="px-5 py-3.5">Medicamento</th>
                  <th className="px-4 py-3.5">Frecuencia y horarios</th>
                  <th className="px-4 py-3.5 text-right">Botiquín</th>
                  <th className="px-4 py-3.5 text-right">Cobertura</th>
                  {!readOnly && <th className="px-5 py-3.5 text-right">Acciones</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map(({ med, projection, expiration, frequencyLabel }) => {
                  const healthLabel =
                    !med.active
                      ? 'Pausado'
                      : projection.health === 'critical'
                        ? 'Crítico'
                        : projection.health === 'low'
                          ? 'Botiquín bajo'
                          : 'Suficiente';
                  const healthClass =
                    !med.active
                      ? 'text-slate-500'
                      : projection.health === 'critical'
                        ? 'text-rose-700'
                        : projection.health === 'low'
                          ? 'text-amber-700'
                          : 'text-emerald-700';

                  const isConfirmingDelete = confirmDeleteId === med.id;

                  return (
                    <tr
                      key={med.id}
                      data-testid={`stock-row-${med.id}`}
                      className={`transition-colors hover:bg-slate-50/60 ${
                        med.active ? '' : 'bg-slate-50/50 text-slate-500'
                      }`}
                    >
                      <td className="px-5 py-4 align-top">
                        <div className="flex items-start gap-3">
                          <PillVisual shape={med.shape} color={med.color} size="sm" />
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900">
                              {med.name}{' '}
                              {med.strength && (
                                <span className="font-normal text-slate-500">{med.strength}</span>
                              )}
                            </p>
                            <p className="mt-0.5 text-xs text-slate-500">
                              {med.dosageLabel} ·{' '}
                              <span className="font-mono tabular-nums">
                                {projection.dailyConsumption}/día
                              </span>
                            </p>
                            <div className="mt-1 flex flex-wrap gap-1">
                              {expiration.status === 'expired' && (
                                <span className="rounded-md bg-rose-100 px-1.5 py-0.5 text-[11px] font-bold text-rose-800">
                                  Caducado ({med.expirationDate})
                                </span>
                              )}
                              {expiration.status === 'expiring_soon' && (
                                <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-900">
                                  Vence en {expiration.daysUntilExpiry} d
                                </span>
                              )}
                              {expiration.status === 'ok' && med.expirationDate && (
                                <span className="text-[11px] text-slate-500">
                                  Vence {med.expirationDate}
                                </span>
                              )}
                              {med.refillStatus === 'ordered' && (
                                <span className="rounded-md bg-sky-100 px-1.5 py-0.5 text-[11px] font-semibold text-sky-900">
                                  Pedido en farmacia
                                </span>
                              )}
                            </div>
                            {med.caregiverNotes && (
                              <p className="mt-1 max-w-xs text-xs text-slate-500">
                                {med.caregiverNotes}
                              </p>
                            )}
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-4 align-top">
                        <p className="mb-1 text-xs font-semibold text-teal-800">{frequencyLabel}</p>
                        <div className="space-y-1">
                          {med.schedules.map((slot) => (
                            <div key={slot.id} className="text-xs text-slate-600">
                              <span className="font-mono font-medium tabular-nums text-slate-900">
                                {slot.time}
                              </span>
                              {slot.cue && (
                                <>
                                  <span className="mx-1.5 text-slate-300" aria-hidden="true">
                                    ·
                                  </span>
                                  <span>{slot.cue}</span>
                                </>
                              )}
                            </div>
                          ))}
                        </div>
                      </td>

                      <td className="px-4 py-4 text-right align-top">
                        <p className="font-mono font-semibold tabular-nums text-slate-900">
                          {med.stock} {med.unitName}
                        </p>
                        <p className={`mt-0.5 text-xs font-semibold ${healthClass}`}>
                          {healthLabel}
                        </p>
                      </td>

                      <td className="px-4 py-4 text-right align-top">
                        <p className="font-mono font-medium tabular-nums text-slate-900">
                          {Number.isFinite(projection.daysRemaining)
                            ? `${projection.daysRemaining} ${
                                projection.daysRemaining === 1 ? 'día' : 'días'
                              }`
                            : '—'}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {projection.depletionDateLabel === 'Agotado'
                            ? 'Agotado'
                            : Number.isFinite(projection.daysRemaining)
                              ? `Hasta ${projection.depletionDateLabel}`
                              : projection.depletionDateLabel}
                        </p>
                      </td>

                      {!readOnly && (
                        <td className="px-5 py-4 text-right align-top">
                          {isConfirmingDelete ? (
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  onDeleteMedication(med.id);
                                  setConfirmDeleteId(null);
                                }}
                                className="min-h-[36px] rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-800 whitespace-nowrap cursor-pointer"
                              >
                                Eliminar
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="min-h-[36px] rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                              >
                                Cancelar
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => onOpenRestock(med)}
                                aria-label={`Reponer botiquín de ${med.name}`}
                                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50/70 px-3 py-1.5 text-xs font-semibold text-teal-900 transition-colors hover:bg-teal-100 whitespace-nowrap cursor-pointer"
                              >
                                <PackagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Reponer</span>
                              </button>
                              {onToggleRefillStatus &&
                                (projection.health === 'low' || projection.health === 'critical') && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onToggleRefillStatus(
                                        med.id,
                                        med.refillStatus === 'ordered' ? 'none' : 'ordered'
                                      )
                                    }
                                    title={
                                      med.refillStatus === 'ordered'
                                        ? 'Quitar marca de pedido'
                                        : 'Marcar como pedido en farmacia'
                                    }
                                    className={`inline-flex h-9 w-9 items-center justify-center rounded-xl transition-colors cursor-pointer ${
                                      med.refillStatus === 'ordered'
                                        ? 'bg-sky-100 text-sky-900'
                                        : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'
                                    }`}
                                  >
                                    <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                                  </button>
                                )}
                              {onToggleActive && (
                                <button
                                  type="button"
                                  onClick={() => onToggleActive(med.id)}
                                  aria-label={
                                    med.active ? `Pausar ${med.name}` : `Reactivar ${med.name}`
                                  }
                                  title={med.active ? 'Pausar tratamiento' : 'Reactivar tratamiento'}
                                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                                >
                                  {med.active ? (
                                    <PauseCircle className="h-4 w-4" aria-hidden="true" />
                                  ) : (
                                    <PlayCircle className="h-4 w-4 text-teal-700" aria-hidden="true" />
                                  )}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => onEditMedication(med)}
                                aria-label={`Editar ${med.name}`}
                                className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                              >
                                <Pencil className="h-4 w-4" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(med.id)}
                                aria-label={`Eliminar ${med.name}`}
                                className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
                              >
                                <Trash2 className="h-4 w-4" aria-hidden="true" />
                              </button>
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
        </>
      )}
    </div>
  );
}
