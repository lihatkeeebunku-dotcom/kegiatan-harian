import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { ConfirmDialogState } from '../types';

interface ConfirmModalProps {
  dialog: ConfirmDialogState | null;
  onClose: () => void;
}

export function ConfirmModal({ dialog, onClose }: ConfirmModalProps) {
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    setChecked(Boolean(dialog?.checkboxDefaultChecked));
  }, [dialog]);

  if (!dialog) return null;

  const handleConfirm = async () => {
    setBusy(true);
    try {
      await dialog.onConfirm(checked);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <h2 id="confirm-modal-title" className="text-lg font-bold text-[var(--ink)]">
            {dialog.title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Tutup dialog"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[var(--muted)] transition-colors hover:bg-[var(--surface-soft)] hover:text-[var(--ink)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">{dialog.description}</p>

        {dialog.details && dialog.details.length > 0 && (
          <ul className="mt-4 max-h-48 space-y-1.5 overflow-y-auto rounded-xl bg-[var(--surface-soft)] p-3 text-xs text-[var(--ink)]">
            {dialog.details.map((item, idx) => (
              <li key={idx} className="truncate">
                {item}
              </li>
            ))}
          </ul>
        )}

        {dialog.checkboxLabel && (
          <label className="mt-4 flex cursor-pointer items-center gap-2.5 rounded-xl bg-[var(--surface-soft)] px-3.5 py-3 text-xs font-semibold text-[var(--ink)]">
            <input
              type="checkbox"
              checked={checked}
              onChange={(e) => setChecked(e.target.checked)}
              className="h-4 w-4 rounded accent-[var(--accent)]"
            />
            <span>{dialog.checkboxLabel}</span>
          </label>
        )}

        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="min-h-[44px] rounded-xl bg-[var(--surface-soft)] px-4 py-2 text-sm font-semibold text-[var(--ink)] transition-colors hover:opacity-90 whitespace-nowrap"
          >
            {dialog.cancelLabel || 'Batal'}
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={busy}
            className={`min-h-[44px] rounded-xl px-5 py-2 text-sm font-semibold transition-colors whitespace-nowrap disabled:opacity-60 ${
              dialog.destructive
                ? 'bg-red-600 text-white hover:bg-red-700'
                : 'bg-[var(--accent)] text-[var(--on-accent)] hover:bg-[var(--accent-hover)]'
            }`}
          >
            {busy ? 'Memproses...' : dialog.confirmLabel || 'Konfirmasi'}
          </button>
        </div>
      </div>
    </div>
  );
}
