"use client";

import Link from "next/link";
import { useState } from "react";
import { Pencil } from "lucide-react";
import { OPERATIONAL_HELP, SECTOR_LABEL, formatQty } from "@/features/ipit/business/labels";
import type { BusinessUnit } from "@/features/ipit/business/types";
import { formatDateTime } from "@/features/ipit/dashboard/format";
import { businessService } from "@/services/ipit/business";
import { farmerService } from "@/services/ipit/farmers";
import { PageHeader } from "../shell/PageHeader";
import { LoadingNote, ServiceError } from "../farmers/ServiceStates";
import { useAsyncResult } from "../farmers/useAsync";
import { OperationalBadge } from "./badges";
import { CommodityManager, CyclesPanel, LandLinksManager } from "./UnitManagers";
import { ContributionPhotoManager } from "../rewards/CameraPhotos";
import { useSession } from "../shell/SessionContext";

const base = "/ipit/dashboard/unit-usaha";

export function BusinessDetail({ id }: { id: string }) {
  const { result, reload } = useAsyncResult(() => businessService.get(id), [id]);
  if (result === null) return <LoadingNote>Memuat unit usaha…</LoadingNote>;
  if (result.kind !== "ok") return <ServiceError result={result} onRetry={reload} subject="Unit usaha" />;
  return <Detail initial={result.data} />;
}

function Sec({ id, title, children, aside }: { id: string; title: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="rounded-xl border border-mist bg-white p-5 sm:p-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 id={id} className="font-display text-lg font-bold text-forest">{title}</h2>{aside}</div>
      {children}
    </section>
  );
}
function Dl({ rows }: { rows: [string, React.ReactNode][] }) {
  return (<dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">{rows.map(([k, v]) => (<div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="min-w-0 break-words">{v || <span className="text-muted">—</span>}</dd></div>))}</dl>);
}

function Detail({ initial }: { initial: BusinessUnit }) {
  const [u, setU] = useState(initial);
  const eid = encodeURIComponent(u.id);
  const farmer = useAsyncResult(() => farmerService.get(u.farmerId), [u.farmerId]);
  const f = farmer.result?.kind === "ok" ? farmer.result.data : null;
  const infra = u.infrastructure;
  const companion = useSession().user.ipitRole === "youth_companion";
  return (
    <div className="space-y-6">
      <PageHeader title={u.name} actions={<Link href={`${base}/${eid}/edit`} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-leaf px-5 text-sm font-semibold text-leaf hover:bg-leaf hover:text-white"><Pencil aria-hidden className="size-4" /> Ubah data</Link>} />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <span>{SECTOR_LABEL[u.sector]}</span><OperationalBadge status={u.operationalStatus} />
      </div>
      <p className="-mt-3 text-xs text-muted">{OPERATIONAL_HELP[u.operationalStatus]}</p>

      <div className="grid gap-6 lg:grid-cols-2">
        <Sec id="b-profil" title="Profil unit usaha">
          <Dl rows={[["Deskripsi", u.description], ["Sektor", SECTOR_LABEL[u.sector]], ["Jenis kegiatan", u.businessType], ["Tahun mulai", String(u.startYear)],
            ["Dibuat", `${formatDateTime(u.createdAt)} oleh ${u.createdBy}`], ["Diperbarui", `${formatDateTime(u.updatedAt)} oleh ${u.updatedBy}`], ["Catatan", u.notes]]} />
        </Sec>
        <Sec id="b-petani" title="Petani">
          <Dl rows={[
            ["Nama", <Link key="n" href={`/ipit/dashboard/petani/${encodeURIComponent(u.farmerId)}`} className="font-semibold text-forest hover:underline">{u.farmerName}</Link>],
            ["ID Petani", u.farmerNationalId ? <span key="i" className="font-mono text-[0.8rem]">{u.farmerNationalId}</span> : "Belum diterbitkan"],
            ["NIK", f?.nikMasked ?? ""],
          ]} />
        </Sec>
      </div>

      <Sec id="b-lokasi" title="Lokasi usaha">
        <Dl rows={[["Lokasi", [u.location.villageName, u.location.districtName, u.location.regencyName, u.location.provinceName].filter(Boolean).join(", ")], ["Alamat", u.location.address],
          ["Koordinat", u.coordinates ? `${u.coordinates.lat}, ${u.coordinates.lng} (diketik pengguna, bukan hasil survei)` : "Tidak diisi"]]} />
        <p className="mt-3 text-xs text-muted">Lokasi usaha dapat berbeda dari domisili petani.</p>
      </Sec>

      <ContributionPhotoManager target="business-units" id={u.id} canAdd={companion} what="unit usaha" />

      <Sec id="b-lahan" title="Lahan terhubung" aside={<Link href={`${base}/${eid}/edit`} className="text-sm font-semibold text-leaf hover:underline">Kelola di halaman ubah</Link>}>
        <LandLinksManager unit={u} onChange={setU} readOnly />
      </Sec>

      <Sec id="b-komoditas" title={`Komoditas (${u.commodities.length})`} aside={<Link href={`${base}/${eid}/edit`} className="text-sm font-semibold text-leaf hover:underline">Kelola di halaman ubah</Link>}>
        <CommodityManager unit={u} onChange={setU} readOnly />
      </Sec>

      <Sec id="b-siklus" title="Siklus produksi"><CyclesPanel unit={u} onChange={setU} /></Sec>

      <Sec id="b-sarana" title="Infrastruktur dan kapasitas">
        <Dl rows={[["Sarana produksi", infra.inputs], ["Infrastruktur", infra.infrastructure], ["Peralatan", infra.equipment],
          ["Kapasitas produksi", u.productionCapacity === null ? "" : formatQty(u.productionCapacity, u.productionCapacityUnit)], ["Catatan kondisi sarana", infra.conditionNotes]]} />
      </Sec>

      <History key={u.updatedAt} id={u.id} />
    </div>
  );
}

function History({ id }: { id: string }) {
  const { result, reload } = useAsyncResult(() => businessService.getHistory(id), [id]);
  return (
    <Sec id="b-riwayat" title="Riwayat perubahan">
      {result === null && <LoadingNote>Memuat riwayat…</LoadingNote>}
      {result && result.kind !== "ok" && <ServiceError result={result} onRetry={reload} subject="Riwayat perubahan" />}
      {result?.kind === "ok" && (result.data.length === 0 ? <p className="text-sm text-muted">Belum ada riwayat perubahan.</p> : (
        <ol className="space-y-2">
          {result.data.map((h) => (
            <li key={h.id} className="rounded-lg border border-mist p-3 text-sm" data-testid="history-row">
              <p className="font-semibold">{h.summary}</p>
              <p className="text-xs text-muted">{formatDateTime(h.at)} · {h.by}{h.reason && ` · alasan: ${h.reason}`}</p>
            </li>
          ))}
        </ol>
      ))}
      <p className="mt-3 text-xs text-muted">Riwayat otoritatif disimpan server; tampilan ini hanya membacanya.</p>
    </Sec>
  );
}
