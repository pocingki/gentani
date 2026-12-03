"use client";

import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import type { FarmerListItem } from "@/features/ipit/farmers/types";
import { farmerService } from "@/services/ipit/farmers";
import { FieldError, inputClass } from "@/components/ui/form";

/** Memilih petani lewat pencarian nama/ID (POST; kata kunci tidak masuk URL). Hanya petani yang boleh diakses pengguna yang dikembalikan server. */
export function FarmerPicker({ selected, error, onSelect, onClear }: {
  selected: { id: string; name: string; nikMasked?: string } | null; error?: string; onSelect: (f: { id: string; name: string; nikMasked: string }) => void; onClear: () => void;
}) {
  const [input, setInput] = useState("");
  const [state, setState] = useState<{ q: string; items: FarmerListItem[] | null; error: string | null }>({ q: "", items: null, error: null });
  const q = input.trim();

  useEffect(() => {
    if (q.length < 2) return;
    let cancelled = false;
    const t = setTimeout(() => {
      farmerService.search({ query: q, province: "", registrationStatus: "", sector: "", assignment: "semua", sortKey: "name", sortDir: "asc", page: 1, pageSize: 5 }).then((r) => {
        if (cancelled) return;
        setState({ q, items: r.kind === "ok" ? r.data.items : null, error: r.kind === "ok" ? null : r.kind === "error" ? r.message : "Pencarian petani tidak diizinkan." });
      });
    }, 300);
    return () => { cancelled = true; clearTimeout(t); };
  }, [q]);

  if (selected) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-leaf bg-moss/40 p-4">
        <div>
          <p className="font-semibold text-forest" data-testid="picked-farmer">{selected.name}</p>
          {selected.nikMasked && <p className="text-sm text-muted">NIK {selected.nikMasked}</p>}
        </div>
        <button type="button" onClick={onClear} className="text-sm font-semibold text-leaf hover:underline">Ganti petani</button>
      </div>
    );
  }
  const shown = q.length >= 2 && state.q === q ? state : null;
  return (
    <div>
      <label htmlFor="farmerSearch" className="mb-1.5 block text-[0.95rem] font-semibold">Petani pemilik/pengelola lahan <span aria-hidden className="text-[#a1301f]">*</span></label>
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
        <input id="farmerSearch" type="search" autoComplete="off" value={input} onChange={(e) => setInput(e.target.value)} placeholder="Cari nama atau ID Petani" aria-invalid={error ? true : undefined} className={inputClass + " pl-9"} />
      </div>
      {error && <FieldError>{error}</FieldError>}
      <div aria-live="polite">
        {q.length > 0 && q.length < 2 && <p className="mt-2 text-sm text-muted">Ketik minimal 2 karakter.</p>}
        {shown?.error && <p className="mt-2 text-sm text-[#a1301f]">{shown.error}</p>}
        {shown?.items && shown.items.length === 0 && <p className="mt-2 text-sm text-muted">Tidak ada petani yang cocok.</p>}
        {shown?.items && shown.items.length > 0 && (
          <ul className="mt-2 divide-y divide-mist rounded-xl border border-mist bg-white">
            {shown.items.map((f) => (
              <li key={f.id}>
                <button type="button" onClick={() => onSelect({ id: f.id, name: f.fullName, nikMasked: f.nikMasked })} className="flex w-full flex-col items-start px-4 py-3 text-left hover:bg-mist">
                  <span className="font-semibold">{f.fullName}</span>
                  <span className="text-xs text-muted">{f.nationalFarmerId ?? "ID belum diterbitkan"} · NIK {f.nikMasked}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
