"use client";

import Link from "next/link";
import { typeLabel } from "@/features/ipit/activity/labels";
import { formatShortDate } from "@/features/ipit/dashboard/format";
import { activityService } from "@/services/ipit/activity";
import { LoadingNote, ServiceError } from "../farmers/ServiceStates";
import { useAsyncResult } from "../farmers/useAsync";
import { ReportStatusBadge } from "./badges";

const base = "/ipit/dashboard/laporan";

/** Riwayat aktivitas di detail petani. Tombol tambah membawa ID Petani; di sisi server, hak akses tetap ditegakkan. */
export function FarmerActivityPanel({ farmerId }: { farmerId: string }) {
  const { result, reload } = useAsyncResult(() => activityService.byFarmer(farmerId), [farmerId]);
  const add = `${base}/tambah?farmerId=${encodeURIComponent(farmerId)}`;
  if (result === null) return <LoadingNote>Memuat riwayat aktivitas…</LoadingNote>;
  if (result.kind !== "ok") return <ServiceError result={result} onRetry={reload} subject="Riwayat aktivitas petani" />;
  const items = result.data;
  return (
    <section aria-labelledby="fa-h" className="space-y-4 rounded-xl border border-mist bg-white p-5 sm:p-6" data-testid="farmer-activity-panel">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="fa-h" className="flex items-center gap-2 font-display text-lg font-bold text-forest">Riwayat aktivitas</h2>
        <Link href={add} className="inline-flex min-h-11 items-center rounded-full bg-leaf px-5 text-sm font-semibold text-white hover:bg-forest">Tambah laporan</Link>
      </div>
      {items.length === 0 ? <p className="text-sm text-muted">Belum ada laporan aktivitas untuk petani ini.</p> : (<>
        <p className="text-sm text-muted" data-testid="farmer-activity-count">{items.length} laporan.</p>
        <ul className="divide-y divide-mist">
          {items.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm" data-testid="farmer-activity-row">
              <span className="min-w-0">
                <span className="block font-semibold text-forest">{a.title}</span>
                <span className="block text-xs text-muted">{formatShortDate(a.date)} · {typeLabel(a.type)} · {a.companion.name}</span>
              </span>
              <span className="flex items-center gap-2">
                <ReportStatusBadge status={a.status} />
                <Link href={`${base}/${encodeURIComponent(a.id)}`} className="inline-flex min-h-9 items-center rounded-lg px-2.5 text-xs font-semibold text-leaf hover:bg-mist">Detail<span className="sr-only"> {a.title}</span></Link>
              </span>
            </li>
          ))}
        </ul>
      </>)}
    </section>
  );
}
