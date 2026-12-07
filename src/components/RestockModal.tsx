import { useEffect, useState } from 'react';
import { PackagePlus, X } from 'lucide-react';
import type { Medication } from '../types/pillbox';
import { calculateStockProjection } from '../utils/pillboxEngine';
import { PillVisual } from './PillVisual';

interface RestockModalProps {
  medication: Medication | null;
  onClose: () => void;
  onConfirmRestock: (
    medicationId: string,
    amount: number,
    meta?: { expirationDate?: string; batchNumber?: string }
  ) => void;
  onConfirmExactCount?: (medicationId: string, exactStock: number) => void;
}

const PRESETS = [15, 30, 60];

export function RestockModal({
  medication,
  onClose,
  onConfirmRestock,
  onConfirmExactCount,
}: RestockModalProps) {
  const [mode, setMode] = useState<'add' | 'exact'>('add');
  const [amount, setAmount] = useState<number>(30);
  const [exactStock, setExactStock] = useState<number>(0);
  const [expirationDate, setExpirationDate] = useState<string>('');
  const [batchNumber, setBatchNumber] = useState<string>('');
  const [error, setError] = useState<string>('');

  useEffect(() => {
    if (!medication) return;
    setMode('add');
    setAmount(30);
    setExactStock(medication.stock);
    setExpirationDate(medication.expirationDate ?? '');
    setBatchNumber(medication.batchNumber ?? '');
    setError('');
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [medication, onClose]);

  if (!medication) return null;

  const computedNextStock =
    mode === 'add'
      ? medication.stock + (Number.isFinite(amount) && amount > 0 ? Math.round(amount) : 0)
      : Number.isFinite(exactStock) && exactStock >= 0
        ? Math.round(exactStock)
        : medication.stock;

  const simulatedMed: Medication = {
    ...medication,
    stock: computedNextStock,
  };
  const nextProjection = calculateStockProjection(simulatedMed);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'add') {
      if (!Number.isFinite(amount) || amount < 1) {
        setError('Ingresa una cantidad válida mayor a 0.');
        return;
      }
      onConfirmRestock(medication.id, Math.round(amount), {
        expirationDate: expirationDate.trim() || undefined,
        batchNumber: batchNumber.trim() || undefined,
      });
      onClose();
      return;
    }

    if (!Number.isFinite(exactStock) || exactStock < 0) {
      setError('Ingresa un conteo físico igual o mayor a 0.');
      return;
    }
    onConfirmExactCount?.(medication.id, Math.round(exactStock));
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="restock-modal-title"
    >
      <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <h2 id="restock-modal-title" className="text-lg font-bold text-slate-900">
            Reponer botiquín
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar reposición"
            className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-5 p-6">
          <div className="flex items-center gap-3.5">
            <PillVisual shape={medication.shape} color={medication.color} size="md" />
            <div>
              <p className="text-base font-bold text-slate-900">
                {medication.name} {medication.strength}
              </p>
              <p className="text-sm text-slate-500">
                Botiquín actual:{' '}
                <span className="font-mono font-semibold tabular-nums text-slate-800">
                  {medication.stock} {medication.unitName}
                </span>
              </p>
            </div>
          </div>

          {onConfirmExactCount && (
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => {
                  setMode('add');
                  setError('');
                }}
                className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  mode === 'add' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                }`}
              >
                Sumar reposición
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('exact');
                  setError('');
                }}
                className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  mode === 'exact' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                }`}
              >
                Conteo físico exacto
              </button>
            </div>
          )}

          {mode === 'add' ? (
            <>
              <div>
                <span className="block text-sm font-medium text-slate-700">
                  Cantidad a sumar ({medication.unitName})
                </span>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setAmount(preset);
                        setError('');
                      }}
                      className={`min-h-[44px] rounded-xl border font-mono text-sm font-semibold tabular-nums transition-colors cursor-pointer ${
                        amount === preset
                          ? 'border-teal-600 bg-teal-50 text-teal-900'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      +{preset}
                    </button>
                  ))}
                </div>

                <div className="mt-3">
                  <label htmlFor="restock-custom" className="sr-only">
                    Cantidad personalizada
                  </label>
                  <input
                    id="restock-custom"
                    type="number"
                    min={1}
                    max={999}
                    value={Number.isNaN(amount) ? '' : amount}
                    onChange={(e) => {
                      setAmount(Number.parseInt(e.target.value, 10));
                      setError('');
                    }}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-sm tabular-nums text-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="restock-exp" className="block text-xs font-medium text-slate-600">
                    Nuevo vencimiento (opcional)
                  </label>
                  <input
                    id="restock-exp"
                    type="date"
                    value={expirationDate}
                    onChange={(e) => setExpirationDate(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label htmlFor="restock-batch" className="block text-xs font-medium text-slate-600">
                    Lote (opcional)
                  </label>
                  <input
                    id="restock-batch"
                    type="text"
                    maxLength={32}
                    value={batchNumber}
                    onChange={(e) => setBatchNumber(e.target.value)}
                    placeholder="Ej. L-2026"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                  />
                </div>
              </div>
            </>
          ) : (
            <div>
              <label htmlFor="restock-exact" className="block text-sm font-medium text-slate-700">
                Unidades reales contadas en la caja ({medication.unitName})
              </label>
              <input
                id="restock-exact"
                type="number"
                min={0}
                max={999}
                value={Number.isNaN(exactStock) ? '' : exactStock}
                onChange={(e) => {
                  setExactStock(Number.parseInt(e.target.value, 10));
                  setError('');
                }}
                className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-base tabular-nums text-slate-900"
              />
            </div>
          )}

          {error && (
            <p role="alert" className="text-xs font-medium text-rose-700">
              {error}
            </p>
          )}

          <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
            <div className="flex items-center justify-between">
              <span>Nuevo total en botiquín</span>
              <span className="font-mono font-semibold tabular-nums text-slate-900">
                {simulatedMed.stock} {medication.unitName}
              </span>
            </div>
            <div className="mt-1 flex items-center justify-between text-xs text-slate-500">
              <span>Cobertura estimada</span>
              <span className="font-mono tabular-nums text-teal-800">
                {Number.isFinite(nextProjection.daysRemaining)
                  ? `${nextProjection.daysRemaining} días · hasta ${nextProjection.depletionDateLabel}`
                  : 'Sin consumo diario'}
              </span>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-teal-800 whitespace-nowrap cursor-pointer"
            >
              <PackagePlus className="h-4 w-4" aria-hidden="true" />
              <span>Confirmar reposición</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
