"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Pencil, Plus, Search } from "lucide-react";
import { ACTIVITY_PAGE_SIZE, activityTypes, reportStatusOptions } from "@/config/activity";
import { typeLabel } from "@/features/ipit/activity/labels";
import { editModeOf } from "@/features/ipit/activity/rules";
import type { ActivityListItem, ActivitySearchParams, ReportStatus } from "@/features/ipit/activity/types";
import { formatShortDate } from "@/features/ipit/dashboard/format";
import { activityService } from "@/services/ipit/activity";
import { inputClass } from "@/components/ui/form";
import { PageHeader } from "../shell/PageHeader";
import { LoadingNote, ServiceError } from "../farmers/ServiceStates";
import { useAsyncResult } from "../farmers/useAsync";
import { FarmerPicker } from "../land/FarmerPicker";
import { ReportStatusBadge } from "./badges";
import { DraftsPanel } from "./DraftsPanel";

const initial: Omit<ActivitySearchParams, "query"> = { dateFrom: "", dateTo: "", type: "", status: "", farmerId: "", companionId: "", province: "", regency: "", sortKey: "date", sortDir: "desc", page: 1, pageSize: ACTIVITY_PAGE_SIZE };
const base = "/ipit/dashboard/laporan";
type SortKey = ActivitySearchParams["sortKey"];
const SORT: Record<SortKey, string> = { date: "Tanggal aktivitas", updatedAt: "Terakhir diperbarui", title: "Judul", status: "Status" };

/** Daftar laporan aktivitas. Kata kunci dan filter hanya di state memori (tidak di URL). */
export function ActivityList() {
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [f, setF] = useState(initial);
  const [farmer, setFarmer] = useState<{ id: string; name: string } | null>(null);
  useEffect(() => { const t = setTimeout(() => { setQuery(input.trim()); setF((s) => ({ ...s, page: 1 })); }, 300); return () => clearTimeout(t); }, [input]);
  const params: ActivitySearchParams = { ...f, query };
  const { result, loading, reload } = useAsyncResult(() => activityService.search(params), [params]);
  const patch = (p: Partial<typeof initial>) => setF((s) => ({ ...s, page: 1, ...p }));
  const active = input !== "" || f.dateFrom || f.dateTo || f.type || f.status || f.farmerId || f.companionId || f.province || f.regency;
  const reset = () => { setInput(""); setQuery(""); setFarmer(null); setF((s) => ({ ...initial, sortKey: s.sortKey, sortDir: s.sortDir })); };
  const sortBy = (k: SortKey) => setF((s) => ({ ...s, page: 1, sortKey: k, sortDir: s.sortKey === k && s.sortDir === "desc" ? "asc" : "desc" }));
  const data = result?.kind === "ok" ? result.data : null;

  return (
    <div className="space-y-6">
      <PageHeader title="Laporan Aktivitas" description="Catatan aktivitas pendampingan di lapangan: petani, lahan, unit usaha, komoditas, dokumentasi, hasil, dan tindak lanjut."
        actions={<Link href={`${base}/tambah`} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-leaf px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest"><Plus aria-hidden className="size-4" /> Tambah Laporan</Link>} />

      <DraftsPanel onSynced={reload} />

      <section aria-label="Pencarian dan filter" className="rounded-xl border border-mist bg-white p-4">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <div className="md:col-span-2">
            <label htmlFor="a-q" className="mb-1 block text-sm font-semibold">Cari laporan</label>
            <div className="relative">
              <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
              <input id="a-q" type="search" autoComplete="off" value={input} onChange={(e) => setInput(e.target.value)} placeholder="ID aktivitas, ID petani, nama petani, judul, atau pendamping" className={inputClass + " pl-9"} />
            </div>
          </div>
          <div><label htmlFor="a-from" className="mb-1 block text-sm font-semibold">Tanggal dari</label><input id="a-from" type="date" className={inputClass} value={f.dateFrom} max={f.dateTo || undefined} onChange={(e) => patch({ dateFrom: e.target.value })} /></div>
          <div><label htmlFor="a-to" className="mb-1 block text-sm font-semibold">Tanggal sampai</label><input id="a-to" type="date" className={inputClass} value={f.dateTo} min={f.dateFrom || undefined} onChange={(e) => patch({ dateTo: e.target.value })} /></div>
          <Sel id="a-type" label="Tipe aktivitas" value={f.type} onChange={(v) => patch({ type: v })} options={activityTypes.map((t) => [t.value, t.label])} all="Semua tipe" />
          <Sel id="a-status" label="Status laporan" value={f.status} onChange={(v) => patch({ status: v as ReportStatus | "" })} options={reportStatusOptions.map((o) => [o.value, o.label])} all="Semua status" />
          <Sel id="a-companion" label="Pendamping" value={f.companionId} onChange={(v) => patch({ companionId: v })} options={(data?.facets.companions ?? []).map((c) => [c.id, c.name])} all="Semua pendamping" />
          <Sel id="a-province" label="Provinsi" value={f.province} onChange={(v) => patch({ province: v, regency: "" })} options={(data?.facets.provinces ?? []).map((p) => [p, p])} all="Semua provinsi" />
          <Sel id="a-regency" label="Kabupaten/kota" value={f.regency} onChange={(v) => patch({ regency: v })} options={(data?.facets.regencies ?? []).map((p) => [p, p])} all="Semua kabupaten/kota" />
          <div className="md:col-span-2">
            <span className="mb-1 block text-sm font-semibold">Petani</span>
            <FarmerPicker selected={farmer} onSelect={(x) => { setFarmer({ id: x.id, name: x.name }); patch({ farmerId: x.id }); }} onClear={() => { setFarmer(null); patch({ farmerId: "" }); }} />
          </div>
          <div className="xl:hidden">
            <label htmlFor="a-sort" className="mb-1 block text-sm font-semibold">Urutkan</label>
            <div className="flex gap-2">
              <select id="a-sort" className={inputClass} value={f.sortKey} onChange={(e) => patch({ sortKey: e.target.value as SortKey })}>{Object.entries(SORT).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
              <button type="button" onClick={() => patch({ sortDir: f.sortDir === "asc" ? "desc" : "asc" })} aria-label={f.sortDir === "asc" ? "Urutan naik, ubah ke turun" : "Urutan turun, ubah ke naik"} className="inline-flex size-12 shrink-0 items-center justify-center rounded-xl border border-[#7d8d82] hover:border-leaf">
                {f.sortDir === "asc" ? <ArrowUp aria-hidden className="size-4" /> : <ArrowDown aria-hidden className="size-4" />}
              </button>
            </div>
          </div>
        </div>
        {active && <button type="button" onClick={reset} className="mt-3 text-sm font-semibold text-leaf hover:underline">Atur ulang filter</button>}
      </section>

      {result === null && <LoadingNote>Memuat daftar laporan…</LoadingNote>}
      {result && result.kind !== "ok" && <ServiceError result={result} onRetry={reload} subject="Daftar laporan aktivitas" />}

      {data && (
        <section aria-label="Hasil" aria-busy={loading} className={loading ? "opacity-60 transition-opacity" : ""}>
          <dl className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6" data-testid="a-counts" aria-label="Ringkasan pada filter dan periode terpilih">
            {([["Total", data.counts.total], ["Draf", data.counts.draft], ["Terkirim", data.counts.submitted], ["Perlu koreksi", data.counts.needsCorrection], ["Dikoreksi", data.counts.corrected], ["Diarsipkan", data.counts.archived]] as [string, number][]).map(([k, n]) => (
              <div key={k} className="rounded-xl border border-mist bg-white px-3 py-2"><dt className="text-xs text-muted">{k}</dt><dd className="font-display text-xl font-extrabold text-forest">{n}</dd></div>
            ))}
          </dl>
          <p role="status" className="mb-3 flex items-center gap-2 text-sm text-muted">{loading ? "Memperbarui hasil…" : `${data.total} laporan ditemukan.`}</p>
          {data.total === 0 ? (
            <div className="rounded-xl border border-dashed border-mist bg-white px-6 py-12 text-center">
              <p className="font-display text-lg font-bold text-forest">{active ? "Tidak ada laporan yang cocok" : "Belum ada laporan aktivitas"}</p>
              <p className="mx-auto mt-1 max-w-md text-sm text-muted">{active ? "Ubah kata kunci, periode, atau filter untuk melihat hasil lain." : "Catat aktivitas pendampingan pertama Anda."}</p>
              <div className="mt-4">{active ? <button type="button" onClick={reset} className="rounded-full border border-leaf px-5 py-2.5 text-sm font-semibold text-leaf hover:bg-leaf hover:text-white">Atur ulang filter</button>
                : <Link href={`${base}/tambah`} className="inline-flex rounded-full bg-leaf px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest">Tambah Laporan</Link>}</div>
            </div>
          ) : (<>
            <Table items={data.items} sortKey={f.sortKey} sortDir={f.sortDir} onSort={sortBy} />
            <Cards items={data.items} />
            <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={(p) => setF((s) => ({ ...s, page: p }))} />
          </>)}
        </section>
      )}
    </div>
  );
}

function Sel({ id, label, value, onChange, options, all }: { id: string; label: string; value: string; onChange: (v: string) => void; options: [string, string][]; all: string }) {
  return (<div><label htmlFor={id} className="mb-1 block text-sm font-semibold">{label}</label>
    <select id={id} className={inputClass} value={value} onChange={(e) => onChange(e.target.value)}><option value="">{all}</option>{options.map((o) => <option key={o[0]} value={o[0]}>{o[1]}</option>)}</select></div>);
}
function SortHeader({ label, k, sortKey, sortDir, onSort }: { label: string; k: SortKey; sortKey: SortKey; sortDir: "asc" | "desc"; onSort: (k: SortKey) => void }) {
  const on = sortKey === k;
  return (<th scope="col" aria-sort={on ? (sortDir === "asc" ? "ascending" : "descending") : "none"} className="px-3 py-3 text-left font-semibold">
    <button type="button" onClick={() => onSort(k)} className="inline-flex items-center gap-1 hover:text-leaf">{label}{on && (sortDir === "asc" ? <ArrowUp aria-hidden className="size-3.5" /> : <ArrowDown aria-hidden className="size-3.5" />)}</button></th>);
}
const act = "inline-flex min-h-9 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-leaf hover:bg-mist";
/** Tombol ubah mengikuti status (aturan di rules.ts). Server menegakkan kepemilikan dan hak akses. */
const canEditRow = (r: ActivityListItem) => editModeOf(r.status) !== null;
function Actions({ r }: { r: ActivityListItem }) {
  const id = encodeURIComponent(r.id);
  return (<div className="flex flex-wrap gap-1">
    <Link href={`${base}/${id}`} className={act}>Detail<span className="sr-only"> {r.title}</span></Link>
    {canEditRow(r) && <Link href={`${base}/${id}/edit`} className={act}><Pencil aria-hidden className="size-3.5" /> {r.status === "draft" ? "Ubah" : "Koreksi"}<span className="sr-only"> {r.title}</span></Link>}
  </div>);
}
const numText = (n: string | null) => (n ? <span className="font-mono text-[0.8rem]">{n}</span> : <span className="text-muted">Belum diterbitkan</span>);
function Table({ items, sortKey, sortDir, onSort }: { items: ActivityListItem[]; sortKey: SortKey; sortDir: "asc" | "desc"; onSort: (k: SortKey) => void }) {
  return (
    <div className="hidden overflow-hidden rounded-xl border border-mist bg-white xl:block">
      <table className="w-full text-sm">
        <caption className="sr-only">Daftar laporan aktivitas</caption>
        <thead className="border-b border-mist bg-paper text-muted"><tr>
          <SortHeader label="Tanggal" k="date" sortKey={sortKey} sortDir={sortDir} onSort={onSort} />
          <SortHeader label="Judul" k="title" sortKey={sortKey} sortDir={sortDir} onSort={onSort} />
          <th scope="col" className="px-3 py-3 text-left font-semibold">Tipe</th>
          <th scope="col" className="px-3 py-3 text-left font-semibold">Petani</th>
          <th scope="col" className="px-3 py-3 text-left font-semibold">Pendamping</th>
          <th scope="col" className="px-3 py-3 text-left font-semibold">Nomor laporan</th>
          <SortHeader label="Status" k="status" sortKey={sortKey} sortDir={sortDir} onSort={onSort} />
          <th scope="col" className="px-3 py-3 text-left font-semibold">Aksi</th>
        </tr></thead>
        <tbody className="divide-y divide-mist">
          {items.map((r) => (
            <tr key={r.id} className="align-top" data-testid="activity-row">
              <td className="whitespace-nowrap px-3 py-3">{formatShortDate(r.date)}</td>
              <th scope="row" className="px-3 py-3 text-left font-normal"><Link href={`${base}/${encodeURIComponent(r.id)}`} className="font-semibold text-forest hover:underline">{r.title}</Link>{r.attachmentCount > 0 && <div className="text-xs text-muted">{r.attachmentCount} dokumentasi</div>}</th>
              <td className="px-3 py-3">{typeLabel(r.type)}</td>
              <td className="px-3 py-3"><Link href={`/ipit/dashboard/petani/${encodeURIComponent(r.farmerId)}`} className="hover:underline">{r.farmerName}</Link><div className="text-xs text-muted">{r.regencyName}, {r.provinceName}</div></td>
              <td className="px-3 py-3">{r.companion.name}</td>
              <td className="px-3 py-3">{numText(r.reportNumber)}</td>
              <td className="px-3 py-3"><ReportStatusBadge status={r.status} /></td>
              <td className="px-3 py-3"><Actions r={r} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function Cards({ items }: { items: ActivityListItem[] }) {
  return (
    <ul className="space-y-3 xl:hidden">
      {items.map((r) => (
        <li key={r.id} className="rounded-xl border border-mist bg-white p-4" data-testid="activity-row">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <Link href={`${base}/${encodeURIComponent(r.id)}`} className="font-display text-base font-bold text-forest hover:underline">{r.title}</Link>
            <ReportStatusBadge status={r.status} />
          </div>
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-muted">Tanggal</dt><dd>{formatShortDate(r.date)}</dd>
            <dt className="text-muted">Tipe</dt><dd>{typeLabel(r.type)}</dd>
            <dt className="text-muted">Petani</dt><dd>{r.farmerName}</dd>
            <dt className="text-muted">Pendamping</dt><dd>{r.companion.name}</dd>
            <dt className="text-muted">Nomor</dt><dd>{numText(r.reportNumber)}</dd>
          </dl>
          <div className="mt-3 border-t border-mist pt-2"><Actions r={r} /></div>
        </li>
      ))}
    </ul>
  );
}
function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <nav aria-label="Halaman hasil" className="mt-4 flex items-center justify-between gap-3">
      <button type="button" disabled={page <= 1} onClick={() => onPage(page - 1)} className="inline-flex min-h-11 items-center gap-1 rounded-full border border-[#7d8d82] px-4 text-sm font-semibold hover:border-leaf disabled:opacity-50"><ChevronLeft aria-hidden className="size-4" /> Sebelumnya</button>
      <span className="text-sm text-muted">Halaman {page} dari {pages}</span>
      <button type="button" disabled={page >= pages} onClick={() => onPage(page + 1)} className="inline-flex min-h-11 items-center gap-1 rounded-full border border-[#7d8d82] px-4 text-sm font-semibold hover:border-leaf disabled:opacity-50">Berikutnya <ChevronRight aria-hidden className="size-4" /></button>
    </nav>
  );
}
