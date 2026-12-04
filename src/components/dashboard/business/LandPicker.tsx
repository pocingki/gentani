"use client";

import { useAsyncResult } from "../farmers/useAsync";
import { LoadingNote, ServiceError } from "../farmers/ServiceStates";
import { formatArea } from "@/features/ipit/land/labels";
import { landService } from "@/services/ipit/land";
import { LandIdText, LandStatusBadge, VerificationBadge } from "../land/badges";

/**
 * Memilih lahan yang SUDAH terdaftar (Phase 03C) milik petani yang sama. Tidak membuat atau menyalin data lahan.
 * Opsional: tanpa pilihan, unit usaha tetap dapat dibuat.
 */
export function LandPicker({ farmerId, selected, exclude = [], onToggle, name = "land" }: {
  farmerId: string; selected: string[]; exclude?: string[]; onToggle: (id: string, on: boolean) => void; name?: string;
}) {
  const { result, reload } = useAsyncResult(() => landService.search({ query: "", province: "", status: "", usage: "", verification: "", sortKey: "name", sortDir: "asc", page: 1, pageSize: 100, farmerId }), [farmerId]);
  if (!farmerId) return <p className="text-sm text-muted">Pilih petani terlebih dahulu untuk melihat lahannya.</p>;
  if (result === null) return <LoadingNote>Memuat lahan petani…</LoadingNote>;
  if (result.kind !== "ok") return <ServiceError result={result} onRetry={reload} subject="Lahan petani" />;
  const items = result.data.items.filter((l) => !exclude.includes(l.id));
  if (items.length === 0) return <p className="text-sm text-muted" data-testid="land-picker-empty">{result.data.items.length === 0 ? "Petani ini belum memiliki lahan terdaftar. Unit usaha tetap dapat disimpan tanpa relasi lahan." : "Semua lahan petani sudah terhubung."}</p>;
  return (
    <ul className="space-y-2" data-testid="land-picker">
      {items.map((l) => (
        <li key={l.id}>
          <label htmlFor={`${name}-${l.id}`} className="flex cursor-pointer items-start gap-3 rounded-xl border border-[#7d8d82] bg-white p-3 text-sm hover:border-leaf has-[:checked]:border-leaf has-[:checked]:bg-moss/40">
            <input id={`${name}-${l.id}`} type="checkbox" className="mt-1 size-5 accent-[#176B45]" checked={selected.includes(l.id)} onChange={(e) => onToggle(l.id, e.target.checked)} />
            <span className="min-w-0">
              <span className="font-semibold">{l.name}</span> <LandIdText id={l.landId} />
              <span className="block text-xs text-muted">{[l.villageName, l.regencyName, l.provinceName].filter(Boolean).join(", ")} · {formatArea(l.areaM2)}</span>
              <span className="mt-1 flex flex-wrap gap-1"><LandStatusBadge status={l.status} /><VerificationBadge status={l.verification} /></span>
            </span>
          </label>
        </li>
      ))}
    </ul>
  );
}
