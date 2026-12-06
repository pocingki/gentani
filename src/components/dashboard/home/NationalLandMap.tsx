"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { MAP_STYLE_URL } from "@/config/land";
import { formatNumber } from "@/features/ipit/dashboard/format";
import { formatAreaBoth } from "@/features/ipit/land/labels";
import { dashboardService } from "@/services/ipit/dashboard";
import { Section } from "../overview/Section";
import { MapConfigNotice } from "../land/LandMap";
import { LoadFailed, Loading, useServerData } from "./shared";
import { provinceKey } from "./provinceKey";

const focusCount = (items: { province: string | null }[], p: string) => { const k = provinceKey(p); return items.filter((l) => provinceKey(l.province) === k).length; };
const Canvas = dynamic(() => import("./NationalLandMapCanvas").then((m) => m.NationalLandMapCanvas), { ssr: false, loading: () => <p role="status" className="text-sm text-muted">Memuat peta…</p> });

/** Dashboard Nasional: peta seluruh Indonesia dengan lokasi poligon lahan terverifikasi (Super Admin). */
export function NationalLandMap({ focus = null, onClearFocus }: { focus?: string | null; onClearFocus?: () => void }) {
  const { result, retry } = useServerData(() => dashboardService.getNationalLandMap());
  const total = result?.kind === "ok" ? result.data.total : null;
  return (
    <Section id="nat-map" title="Peta lahan terverifikasi" action={<Link href="/ipit/dashboard/lahan" className="text-sm font-semibold text-leaf hover:underline">Daftar lahan</Link>}>
      {result === null ? <Loading what="peta lahan" /> : result.kind !== "ok" ? <LoadFailed result={result} onRetry={retry} what="Peta lahan nasional" /> : (() => {
        const { items, truncated } = result.data;
        const area = items.reduce((a, l) => a + (l.areaM2 ?? 0), 0);
        const prov = Object.entries(items.reduce<Record<string, number>>((a, l) => { const k = l.province || "Tanpa provinsi"; a[k] = (a[k] ?? 0) + 1; return a; }, {})).sort((a, b) => b[1] - a[1]);
        return (
          <div className="space-y-3">
            <p className="text-sm text-muted" data-testid="national-land-summary">
              {formatNumber(total ?? 0)} lahan terverifikasi{items.length ? ` · total luas ${formatAreaBoth(area)}` : ""}. Perbesar peta untuk melihat batas poligon; klik titik atau poligon untuk detail.
              {truncated && ` Ditampilkan ${formatNumber(items.length)} lahan terbaru.`}
            </p>
            {focus && (
              <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#fff4e5] px-3 py-2 text-sm text-[#7a4a00]" data-testid="map-focus">
                <span>{focusCount(items, focus) > 0
                  ? <>Menampilkan <span className="font-semibold">{formatNumber(focusCount(items, focus))} lahan terverifikasi</span> di <span className="font-semibold">{focus}</span> (oranye).</>
                  : <>Belum ada lahan terverifikasi di <span className="font-semibold">{focus}</span>.</>}</span>
                {onClearFocus && <button type="button" onClick={onClearFocus} className="min-h-9 rounded-full border border-[#7a4a00] px-3 text-xs font-semibold hover:bg-white">Tampilkan seluruh Indonesia</button>}
              </div>
            )}
            {!MAP_STYLE_URL ? <MapConfigNotice /> : <Canvas items={items} focus={focus} />}
            {items.length === 0 && <p className="text-sm text-muted">Belum ada lahan terverifikasi. Lahan muncul di peta setelah poligonnya diverifikasi.</p>}
            {prov.length > 0 && (
              <ul className="flex flex-wrap gap-2 text-xs" aria-label="Jumlah lahan terverifikasi per provinsi">
                {prov.map(([p, n]) => <li key={p} className="rounded-full bg-paper px-3 py-1 ring-1 ring-mist">{p}: <span className="font-semibold">{formatNumber(n)}</span></li>)}
              </ul>
            )}
          </div>
        );
      })()}
    </Section>
  );
}
