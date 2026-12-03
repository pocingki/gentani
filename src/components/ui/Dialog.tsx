"use client";

import { useEffect, useRef } from "react";
import { X } from "lucide-react";

/**
 * Dialog modal memakai elemen <dialog> native: fokus terperangkap, Escape menutup,
 * dan fokus kembali ke pemicu secara otomatis oleh browser.
 */
export function Dialog({
  open, onClose, title, description, children,
}: { open: boolean; onClose: () => void; title: string; description?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby="dlg-title"
      aria-describedby={description ? "dlg-desc" : undefined}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-xl border border-mist bg-white p-0 text-ink shadow-xl backdrop:bg-ink/40"
    >
      {open && (
        <div className="p-6">
          <div className="flex items-start justify-between gap-4">
            <h2 id="dlg-title" className="font-display text-xl font-bold text-forest">{title}</h2>
            <button type="button" onClick={onClose} aria-label="Tutup dialog" className="-mr-2 -mt-1 inline-flex size-10 items-center justify-center rounded-lg hover:bg-mist">
              <X aria-hidden className="size-5" />
            </button>
          </div>
          {description && <p id="dlg-desc" className="mt-1 text-sm text-muted">{description}</p>}
          <div className="mt-4">{children}</div>
        </div>
      )}
    </dialog>
  );
}
