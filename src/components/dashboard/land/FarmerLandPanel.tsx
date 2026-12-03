"use client";

import Link from "next/link";
import { useMemo } from "react";
import { formatAreaBoth } from "@/features/ipit/land/labels";
import { landService } from "@/services/ipit/land";
import { LoadingNote, ServiceError } from "../farmers/ServiceStates";
import { useAsyncResult } from "../farmers/useAsync";
import { LandIdText, LandStatusBadge } from "./badges";

const base = "/ipit/dashboard/lahan";

/** Panel lahan di detail petani. Total luas hanya dari lahan yang benar-benar sudah diukur. */
export function FarmerLandPanel({ farmerId }: { farmerId: string }) {
  const { result, reload } = useAsyncResult(() => landService.search({ query: "", province: "", status: "", usage: "", verification: "", sortKey: "updatedAt", sortDir: "desc", page: 1, pageSize: 100, farmerId }), [farmerId]);
  const stats = useMemo(() => {
    if (result?.kind !== "ok") return null;
    const items = result.data.items;
    const measured = items.filter((i) => i.areaM2 !== null);
    return { total: result.data.total, items, measured: measured.length, area: measured.reduce((a, i) => a + (i.areaM2 ?? 0), 0) };
  }, [result]);
  const add = `${base}/tambah?farmerId=${encodeURIComponent(farmerId)}`;
  if (result === null) return <LoadingNote>Memuat data lahan…</LoadingNote>;
  if (result.kind !== "ok") return <ServiceError result={result} onRetry={reload} subject="Data lahan petani" />;
  const s = stats!;
  return (
    <section aria-labelledby="fl-h" className="space-y-4 rounded-xl border border-mist bg-white p-5 sm:p-6" data-testid="farmer-land-panel">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="fl-h" className="font-display text-lg font-bold text-forest">Lahan petani</h2>
        <Link href={add} className="inline-flex min-h-11 items-center rounded-full bg-leaf px-5 text-sm font-semibold text-white hover:bg-forest">Tambah lahan</Link>
      </div>
      {s.total === 0 ? <p className="text-sm text-muted">Petani ini belum memiliki lahan tercatat. Petani tetap dapat didampingi sebelum lahan dicatat atau diukur.</p> : (<>
        <p className="text-sm" data-testid="farmer-land-summary">{s.total} lahan · {s.measured} dari {s.total} sudah diukur{s.measured > 0 && <> · total luas terukur {formatAreaBoth(s.area)}</>}. Lahan belum diukur tidak dihitung dalam total luas.</p>
        <ul className="divide-y divide-mist">
          {s.items.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
              <span><Link href={`${base}/${encodeURIComponent(i.id)}`} className="font-semibold text-forest hover:underline">{i.name}</Link><span className="block text-xs text-muted">{[i.villageName, i.regencyName, i.provinceName].filter(Boolean).join(", ")} · {i.areaM2 === null ? "belum diukur" : formatAreaBoth(i.areaM2)} · <LandIdText id={i.landId} /></span></span>
              <LandStatusBadge status={i.status} />
            </li>
          ))}
        </ul>
      </>)}
    </section>
  );
}
