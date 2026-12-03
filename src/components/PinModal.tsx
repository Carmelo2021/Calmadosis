import { useEffect, useState } from 'react';
import { Lock, X } from 'lucide-react';

interface PinModalProps {
  open: boolean;
  expectedPin: string;
  onSuccess: () => void;
  onClose: () => void;
}

export function PinModal({ open, expectedPin, onSuccess, onClose }: PinModalProps) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setPin('');
    setError('');
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (pin.trim() === expectedPin.trim()) {
      onSuccess();
      onClose();
    } else {
      setError('PIN incorrecto. Intenta nuevamente.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pin-modal-title"
    >
      <div className="w-full max-w-sm rounded-3xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-teal-700" aria-hidden="true" />
            <h2 id="pin-modal-title" className="text-base font-bold text-slate-900">
              Acceso al Panel del Cuidador
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar acceso por PIN"
            className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          <div>
            <label htmlFor="caregiver-pin-input" className="block text-sm font-medium text-slate-700">
              Ingresa el PIN de 4 dígitos
            </label>
            <input
              id="caregiver-pin-input"
              type="password"
              inputMode="numeric"
              maxLength={4}
              value={pin}
              onChange={(e) => {
                setPin(e.target.value);
                setError('');
              }}
              placeholder="••••"
              autoFocus
              className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 text-center font-mono text-xl tracking-[0.4em] text-slate-900"
            />
            {error && (
              <p role="alert" className="mt-2 text-xs font-medium text-rose-700">
                {error}
              </p>
            )}
          </div>

          <div className="flex items-center justify-end gap-3 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="min-h-[44px] rounded-xl bg-teal-700 px-5 py-2 text-sm font-semibold text-white hover:bg-teal-800 cursor-pointer"
            >
              Entrar
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
