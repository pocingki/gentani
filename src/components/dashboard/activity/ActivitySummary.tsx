"use client";

import Link from "next/link";
import { useState } from "react";
import { DEFAULT_SUMMARY_PERIOD, summaryPeriods } from "@/config/activity";
import { typeLabel } from "@/features/ipit/activity/labels";
import { formatShortDate } from "@/features/ipit/dashboard/format";
import { activityService } from "@/services/ipit/activity";
import { inputClass } from "@/components/ui/form";
import { LoadingNote, ServiceError } from "../farmers/ServiceStates";
import { useAsyncResult } from "../farmers/useAsync";
import { ReportStatusBadge } from "./badges";

const base = "/ipit/dashboard/laporan";
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Ringkasan laporan aktivitas untuk dashboard. Hanya hitungan dan sebaran dari data laporan; tidak ada angka produktivitas. */
export function ActivitySummary() {
  const [period, setPeriod] = useState<string>(DEFAULT_SUMMARY_PERIOD);
  const cfg = summaryPeriods.find((p) => p.value === period) ?? summaryPeriods[1];
  const [from, to] = (() => { if (cfg.days === null) return [null, null] as const; const now = new Date(); const s = new Date(now); s.setDate(s.getDate() - cfg.days); return [iso(s), iso(now)] as const; })();
  const { result, reload } = useAsyncResult(() => activityService.summary(from, to), [from, to]);
  const data = result?.kind === "ok" ? result.data : null;
  return (
    <section aria-labelledby="as-h" className="rounded-xl border border-mist bg-white p-5 sm:p-6" data-testid="activity-summary">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="as-h" className="flex items-center gap-2 font-display text-lg font-bold text-forest">Ringkasan laporan aktivitas</h2>
        <div className="flex items-center gap-2">
          <label htmlFor="as-period" className="text-sm font-semibold">Periode</label>
          <select id="as-period" className={inputClass + " !w-auto !min-h-10"} value={period} onChange={(e) => setPeriod(e.target.value)}>{summaryPeriods.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</select>
        </div>
      </div>
      {result === null && <div className="mt-4"><LoadingNote>Memuat ringkasan aktivitas…</LoadingNote></div>}
      {result && result.kind !== "ok" && <div className="mt-4"><ServiceError result={result} onRetry={reload} subject="Ringkasan aktivitas" /></div>}
      {data && (<>
        <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6" data-testid="as-counts">
          {([["Total", data.counts.total], ["Draf", data.counts.draft], ["Terkirim", data.counts.submitted], ["Perlu koreksi", data.counts.needsCorrection], ["Dikoreksi", data.counts.corrected], ["Diarsipkan", data.counts.archived]] as [string, number][]).map(([k, n]) => (
            <div key={k} className="rounded-xl border border-mist px-3 py-2"><dt className="text-xs text-muted">{k}</dt><dd className="font-display text-xl font-extrabold text-forest">{n}</dd></div>
          ))}
        </dl>
        {data.counts.total === 0 ? <p className="mt-4 text-sm text-muted">Tidak ada laporan pada periode ini.</p> : (
          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <div>
              <h3 className="mb-2 font-display text-base font-bold text-forest">Sebaran menurut tipe</h3>
              <ul className="space-y-2 text-sm" data-testid="as-bytype">{data.byType.map((t) => (
                <li key={t.type}><div className="flex justify-between gap-2"><span>{typeLabel(t.type)}</span><span className="font-semibold">{t.count}</span></div>
                  <div className="mt-1 h-2 rounded-full bg-mist" aria-hidden><div className="h-2 rounded-full bg-leaf" style={{ width: `${Math.round((t.count / data.counts.total) * 100)}%` }} /></div></li>
              ))}</ul>
            </div>
            <div>
              <h3 className="mb-2 font-display text-base font-bold text-forest">Laporan terbaru</h3>
              <ul className="divide-y divide-mist text-sm" data-testid="as-recent">{data.recent.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0">
                  <span className="min-w-0"><Link href={`${base}/${encodeURIComponent(a.id)}`} className="font-semibold text-forest hover:underline">{a.title}</Link><span className="block text-xs text-muted">{a.farmerName} · {formatShortDate(a.date)}</span></span>
                  <ReportStatusBadge status={a.status} />
                </li>
              ))}</ul>
            </div>
            <div>
              <h3 className="mb-2 font-display text-base font-bold text-forest">Laporan per petani</h3>
              <ul className="space-y-1 text-sm" data-testid="as-perfarmer">{data.perFarmer.map((f) => <li key={f.farmerId} className="flex justify-between gap-2"><Link href={`/ipit/dashboard/petani/${encodeURIComponent(f.farmerId)}`} className="hover:underline">{f.farmerName}</Link><span className="font-semibold">{f.count}</span></li>)}</ul>
            </div>
            <div>
              <h3 className="mb-2 font-display text-base font-bold text-forest">Laporan per unit usaha</h3>
              {data.perUnit.length === 0 ? <p className="text-sm text-muted">Belum ada laporan yang terhubung ke unit usaha pada periode ini.</p> : (
                <ul className="space-y-1 text-sm" data-testid="as-perunit">{data.perUnit.map((u) => <li key={u.businessUnitId} className="flex justify-between gap-2"><span>{u.unitName}</span><span className="font-semibold">{u.count}</span></li>)}</ul>
              )}
              <p className="mt-2 text-xs text-muted">Hanya laporan yang dihubungkan ke unit usaha yang dihitung.</p>
            </div>
          </div>
        )}
        <div className="mt-5"><Link href={base} className="text-sm font-semibold text-leaf hover:underline">Lihat semua laporan</Link></div>
      </>)}
    </section>
  );
}
