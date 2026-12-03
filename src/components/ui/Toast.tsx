"use client";

import { createContext, useCallback, useContext, useRef, useState } from "react";
import { CircleCheck, X } from "lucide-react";

type ToastCtx = { push: (message: string) => void };
const Ctx = createContext<ToastCtx>({ push: () => {} });
export const useToast = () => useContext(Ctx);

/** Toast sederhana: wilayah aria-live sopan, hilang otomatis setelah 7 detik, bisa ditutup manual. */
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<{ id: number; message: string }[]>([]);
  const next = useRef(0);
  const dismiss = (id: number) => setItems((l) => l.filter((t) => t.id !== id));
  const push = useCallback((message: string) => {
    const id = ++next.current;
    setItems((l) => [...l, { id, message }]);
    setTimeout(() => setItems((l) => l.filter((t) => t.id !== id)), 7000);
  }, []);
  return (
    <Ctx.Provider value={{ push }}>
      {children}
      <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex flex-col items-center gap-2 px-4">
        {items.map((t) => (
          <div key={t.id} className="pointer-events-auto flex max-w-md items-start gap-3 rounded-xl bg-forest px-4 py-3 text-sm text-white shadow-lg">
            <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-sprout" />
            <p>{t.message}</p>
            <button type="button" onClick={() => dismiss(t.id)} aria-label="Tutup pemberitahuan" className="-my-1 -mr-2 inline-flex size-8 shrink-0 items-center justify-center rounded-lg hover:bg-white/15">
              <X aria-hidden className="size-4" />
            </button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
