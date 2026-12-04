"use client";

import Link from "next/link";
import { businessService } from "@/services/ipit/business";
import { LoadingNote, ServiceError } from "../farmers/ServiceStates";
import { useAsyncResult } from "../farmers/useAsync";
import { OperationalBadge, SectorText } from "./badges";

const base = "/ipit/dashboard/unit-usaha";

/** Unit usaha milik atau dikelola petani (detail petani). CTA "Tambah unit usaha" membawa farmerId. Akses sebenarnya ditegakkan server. */
export function FarmerBusinessPanel({ farmerId }: { farmerId: string }) {
  const { result, reload } = useAsyncResult(() => businessService.byFarmer(farmerId), [farmerId]);
  if (result === null) return <LoadingNote>Memuat unit usaha petani…</LoadingNote>;
  if (result.kind !== "ok") return <ServiceError result={result} onRetry={reload} subject="Unit usaha petani" />;
  const items = result.data;
  return (
    <section aria-labelledby="fb-h" className="space-y-3" data-testid="farmer-business-panel">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id="fb-h" className="flex items-center gap-2 font-display text-base font-bold text-forest">Unit usaha</h3>
        <Link href={`${base}/tambah?farmerId=${encodeURIComponent(farmerId)}`} className="inline-flex min-h-11 items-center rounded-full bg-leaf px-5 text-sm font-semibold text-white hover:bg-forest">Tambah unit usaha</Link>
      </div>
      {items.length === 0 ? <p className="text-sm text-muted">Petani ini belum memiliki unit usaha tercatat.</p> : (<>
        <p className="text-sm" data-testid="farmer-business-summary">{items.length} unit usaha.</p>
        <ul className="divide-y divide-mist rounded-xl border border-mist">
          {items.map((u) => (
            <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
              <span><Link href={`${base}/${encodeURIComponent(u.id)}`} className="font-semibold text-forest hover:underline">{u.name}</Link>
                <span className="block text-xs text-muted"><SectorText sector={u.sector} /> · {u.mainCommodity ?? "belum ada komoditas"}{u.commodityCount > 1 && ` (+${u.commodityCount - 1})`}</span></span>
              <OperationalBadge status={u.operationalStatus} />
            </li>
          ))}
        </ul>
      </>)}
    </section>
  );
}
