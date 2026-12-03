"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useMemo } from "react";
import { Ruler } from "lucide-react";
import { MAP_STYLE_URL } from "@/config/land";
import { buildMapData } from "@/features/ipit/land/mapdata";
import { canStartSurvey } from "@/features/ipit/land/rules";
import { formatAreaBoth } from "@/features/ipit/land/labels";
import type { LandParcel } from "@/features/ipit/land/types";
import { landService } from "@/services/ipit/land";
import { PageHeader } from "../shell/PageHeader";
import { LoadingNote, ServiceError } from "../farmers/ServiceStates";
import { useAsyncResult } from "../farmers/useAsync";
import { GeometryPreview } from "./GeometryPreview";
import { LandStatusBadge } from "./badges";

const Canvas = dynamic(() => import("./LandMapCanvas").then((m) => m.LandMapCanvas), { ssr: false, loading: () => <LoadingNote>Memuat peta…</LoadingNote> });

export function MapConfigNotice() {
  return (
    <div role="status" data-testid="map-config-missing" className="rounded-xl border border-[#e3c98e] bg-[#fbf3dc] p-5 text-sm text-[#5c4d0e]">
      <p className="font-semibold">Peta dasar belum dikonfigurasi.</p>
      <p className="mt-1">Isi <code>NEXT_PUBLIC_MAP_STYLE_URL</code> dengan URL gaya MapLibre dari penyedia yang Anda berhak pakai. Jangan memasukkan kunci rahasia ke variabel publik. Sementara itu ditampilkan pratinjau skematis tanpa peta dasar.</p>
    </div>
  );
}

export function LandMap({ id }: { id: string }) {
  const { result, reload } = useAsyncResult(() => landService.get(id), [id]);
  if (result === null) return <LoadingNote>Memuat data lahan…</LoadingNote>;
  if (result.kind !== "ok") return <ServiceError result={result} onRetry={reload} subject="Data lahan" />;
  return <Body p={result.data} demo={result.demo} />;
}

function Body({ p, demo }: { p: LandParcel; demo: boolean }) {
  const data = useMemo(() => buildMapData({ geometry: p.geometry, pending: p.pendingRevision?.geometry ?? null }), [p]);
  const eid = encodeURIComponent(p.id);
  const has = data.features.length > 0;
  return (
    <div className="space-y-5">
      <PageHeader title={`Peta: ${p.name}`} description={p.areaM2 === null ? "Belum ada batas lahan." : `Luas ${formatAreaBoth(p.areaM2)}`}
        actions={canStartSurvey(p) ? <Link href={`/ipit/dashboard/lahan/${eid}/ukur`} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-leaf px-5 text-sm font-semibold text-white hover:bg-forest"><Ruler aria-hidden className="size-4" /> {has ? "Ukur ulang (GPS)" : "Mulai pengukuran GPS"}</Link> : undefined} />
      <div className="flex flex-wrap items-center gap-3 text-sm"><LandStatusBadge status={p.status} />{demo && <span className="rounded-full bg-[#f1ecd6] px-2.5 py-1 text-xs font-bold text-[#5c4d0e]">DEMO</span>}
        {p.pendingRevision && <span className="text-xs text-[#5c4d0e]">Garis kuning: revisi menunggu verifikasi.</span>}</div>
      {!MAP_STYLE_URL && <MapConfigNotice />}
      {!has && <p className="rounded-xl border border-mist bg-white p-5 text-sm text-muted">Lahan ini belum memiliki poligon. Peta menampilkan batas setelah pengukuran GPS dilakukan; tidak ada koordinat contoh.</p>}
      {has && (MAP_STYLE_URL ? <Canvas data={data} label={`Peta batas lahan ${p.name}`} /> : (
        <GeometryPreview label={`Pratinjau skematis ${p.name}`} height={380} shapes={[
          ...(p.geometry ? [{ ring: p.geometry.coordinates[0], kind: "active" as const, closed: true }] : []),
          ...(p.pendingRevision ? [{ ring: p.pendingRevision.geometry.coordinates[0], kind: "pending" as const, closed: true }] : []),
        ]} />
      ))}
    </div>
  );
}
