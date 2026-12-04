"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Pencil, Plus, Search } from "lucide-react";
import { BUSINESS_PAGE_SIZE, operationalOptions, sectorOptions } from "@/config/business";
import { formatShortDate } from "@/features/ipit/dashboard/format";
import type { BusinessListItem, BusinessSearchParams, BusinessSortKey, OperationalStatus, UnitSector } from "@/features/ipit/business/types";
import { businessService } from "@/services/ipit/business";
import { inputClass } from "@/components/ui/form";
import { PageHeader } from "../shell/PageHeader";
import { LoadingNote, ServiceError } from "../farmers/ServiceStates";
import { useAsyncResult } from "../farmers/useAsync";
import { OperationalBadge, SectorText } from "./badges";

const initial: Omit<BusinessSearchParams, "query"> = { sector: "", status: "", province: "", regency: "", sortKey: "updatedAt", sortDir: "desc", page: 1, pageSize: BUSINESS_PAGE_SIZE };
const base = "/ipit/dashboard/unit-usaha";
const SORT: Record<BusinessSortKey, string> = { updatedAt: "Terakhir diperbarui", name: "Nama unit usaha", sector: "Sektor" };

/** Daftar unit usaha. Kata kunci dan filter hanya di state memori (tidak di URL). Filter petani memakai pencarian nama/ID petani. */
export function BusinessList() {
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [f, setF] = useState(initial);
  useEffect(() => {
    const t = setTimeout(() => { setQuery(input.trim()); setF((s) => ({ ...s, page: 1 })); }, 300);
    return () => clearTimeout(t);
  }, [input]);
  const params: BusinessSearchParams = { ...f, query };
  const { result, loading, reload } = useAsyncResult(() => businessService.search(params), [params]);
  const patch = (p: Partial<typeof initial>) => setF((s) => ({ ...s, page: 1, ...p }));
  const active = input !== "" || f.sector || f.status || f.province || f.regency;
  const reset = () => { setInput(""); setQuery(""); setF((s) => ({ ...initial, sortKey: s.sortKey, sortDir: s.sortDir })); };
  const sortBy = (k: BusinessSortKey) => setF((s) => ({ ...s, page: 1, sortKey: k, sortDir: s.sortKey === k && s.sortDir === "asc" ? "desc" : "asc" }));
  const data = result?.kind === "ok" ? result.data : null;

  return (
    <div className="space-y-6">
      <PageHeader title="Unit Usaha" description="Daftar unit usaha milik atau dikelola petani. Satu petani dapat memiliki beberapa unit usaha."
        actions={<Link href={`${base}/tambah`} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-leaf px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest"><Plus aria-hidden className="size-4" /> Tambah Unit Usaha</Link>} />

      <section aria-label="Pencarian dan filter" className="rounded-xl border border-mist bg-white p-4">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-6">
          <div className="md:col-span-2 xl:col-span-2">
            <label htmlFor="b-q" className="mb-1 block text-sm font-semibold">Cari unit usaha</label>
            <div className="relative">
              <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
              <input id="b-q" type="search" autoComplete="off" value={input} onChange={(e) => setInput(e.target.value)} placeholder="Nama unit, ID petani, nama petani, atau komoditas" className={inputClass + " pl-9"} />
            </div>
          </div>
          <Sel id="b-sector" label="Sektor usaha" value={f.sector} onChange={(v) => patch({ sector: v as UnitSector | "" })} options={sectorOptions.map((o) => [o.value, o.label])} all="Semua sektor" />
          <Sel id="b-status" label="Status operasional" value={f.status} onChange={(v) => patch({ status: v as OperationalStatus | "" })} options={operationalOptions.map((o) => [o.value, o.label])} all="Semua status" />
          <Sel id="b-province" label="Provinsi" value={f.province} onChange={(v) => patch({ province: v, regency: "" })} options={(data?.facets.provinces ?? []).map((p) => [p, p])} all="Semua provinsi" />
          <Sel id="b-regency" label="Kabupaten/kota" value={f.regency} onChange={(v) => patch({ regency: v })} options={(data?.facets.regencies ?? []).map((p) => [p, p])} all="Semua kabupaten/kota" />
          <div className="xl:hidden">
            <label htmlFor="b-sort" className="mb-1 block text-sm font-semibold">Urutkan</label>
            <div className="flex gap-2">
              <select id="b-sort" className={inputClass} value={f.sortKey} onChange={(e) => patch({ sortKey: e.target.value as BusinessSortKey })}>
                {Object.entries(SORT).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
              <button type="button" onClick={() => patch({ sortDir: f.sortDir === "asc" ? "desc" : "asc" })} aria-label={f.sortDir === "asc" ? "Urutan naik, ubah ke turun" : "Urutan turun, ubah ke naik"} className="inline-flex size-12 shrink-0 items-center justify-center rounded-xl border border-[#7d8d82] hover:border-leaf">
                {f.sortDir === "asc" ? <ArrowUp aria-hidden className="size-4" /> : <ArrowDown aria-hidden className="size-4" />}
              </button>
            </div>
          </div>
        </div>
        {active && <button type="button" onClick={reset} className="mt-3 text-sm font-semibold text-leaf hover:underline">Atur ulang filter</button>}
      </section>

      {result === null && <LoadingNote>Memuat daftar unit usaha…</LoadingNote>}
      {result && result.kind !== "ok" && <ServiceError result={result} onRetry={reload} subject="Daftar unit usaha" />}

      {data && (
        <section aria-label="Hasil" aria-busy={loading} className={loading ? "opacity-60 transition-opacity" : ""}>
          <p role="status" className="mb-3 flex items-center gap-2 text-sm text-muted">{loading ? "Memperbarui hasil…" : `${data.total} unit usaha ditemukan.`}</p>
          {data.total === 0 ? (
            <div className="rounded-xl border border-dashed border-mist bg-white px-6 py-12 text-center">
              <p className="font-display text-lg font-bold text-forest">{active ? "Tidak ada unit usaha yang cocok" : "Belum ada unit usaha"}</p>
              <p className="mx-auto mt-1 max-w-md text-sm text-muted">{active ? "Ubah kata kunci atau filter untuk melihat hasil lain." : "Catat unit usaha petani. Relasi lahan, komoditas, dan siklus produksi dapat menyusul."}</p>
              <div className="mt-4">{active
                ? <button type="button" onClick={reset} className="rounded-full border border-leaf px-5 py-2.5 text-sm font-semibold text-leaf hover:bg-leaf hover:text-white">Atur ulang filter</button>
                : <Link href={`${base}/tambah`} className="inline-flex rounded-full bg-leaf px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest">Tambah Unit Usaha</Link>}</div>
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
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-semibold">{label}</label>
      <select id={id} className={inputClass} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{all}</option>
        {options.map((o) => <option key={o[0]} value={o[0]}>{o[1]}</option>)}
      </select>
    </div>
  );
}
function SortHeader({ label, k, sortKey, sortDir, onSort }: { label: string; k: BusinessSortKey; sortKey: BusinessSortKey; sortDir: "asc" | "desc"; onSort: (k: BusinessSortKey) => void }) {
  const on = sortKey === k;
  return (
    <th scope="col" aria-sort={on ? (sortDir === "asc" ? "ascending" : "descending") : "none"} className="px-3 py-3 text-left font-semibold">
      <button type="button" onClick={() => onSort(k)} className="inline-flex items-center gap-1 hover:text-leaf">{label}{on && (sortDir === "asc" ? <ArrowUp aria-hidden className="size-3.5" /> : <ArrowDown aria-hidden className="size-3.5" />)}</button>
    </th>
  );
}
const act = "inline-flex min-h-9 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-leaf hover:bg-mist";
const farmerIdText = (id: string | null) => id ? <span className="font-mono text-[0.8rem]">{id}</span> : <span className="text-muted">Belum diterbitkan</span>;
function Actions({ u }: { u: BusinessListItem }) {
  const id = encodeURIComponent(u.id);
  return (<div className="flex flex-wrap gap-1">
    <Link href={`${base}/${id}`} className={act}>Detail<span className="sr-only"> {u.name}</span></Link>
    <Link href={`${base}/${id}/edit`} className={act}><Pencil aria-hidden className="size-3.5" /> Ubah<span className="sr-only"> {u.name}</span></Link>
  </div>);
}
function Table({ items, sortKey, sortDir, onSort }: { items: BusinessListItem[]; sortKey: BusinessSortKey; sortDir: "asc" | "desc"; onSort: (k: BusinessSortKey) => void }) {
  return (
    <div className="hidden overflow-hidden rounded-xl border border-mist bg-white xl:block">
      <table className="w-full text-sm">
        <caption className="sr-only">Daftar unit usaha</caption>
        <thead className="border-b border-mist bg-paper text-muted"><tr>
          <SortHeader label="Unit usaha" k="name" sortKey={sortKey} sortDir={sortDir} onSort={onSort} />
          <th scope="col" className="px-3 py-3 text-left font-semibold">ID Petani</th>
          <th scope="col" className="px-3 py-3 text-left font-semibold">Petani</th>
          <SortHeader label="Sektor" k="sector" sortKey={sortKey} sortDir={sortDir} onSort={onSort} />
          <th scope="col" className="px-3 py-3 text-left font-semibold">Komoditas utama</th>
          <th scope="col" className="px-3 py-3 text-left font-semibold">Lokasi</th>
          <th scope="col" className="px-3 py-3 text-left font-semibold">Status</th>
          <SortHeader label="Diperbarui" k="updatedAt" sortKey={sortKey} sortDir={sortDir} onSort={onSort} />
          <th scope="col" className="px-3 py-3 text-left font-semibold">Aksi</th>
        </tr></thead>
        <tbody className="divide-y divide-mist">
          {items.map((u) => (
            <tr key={u.id} className="align-top">
              <th scope="row" className="px-3 py-3 text-left font-normal"><Link href={`${base}/${encodeURIComponent(u.id)}`} className="font-semibold text-forest hover:underline">{u.name}</Link></th>
              <td className="px-3 py-3">{farmerIdText(u.farmerNationalId)}</td>
              <td className="px-3 py-3"><Link href={`/ipit/dashboard/petani/${encodeURIComponent(u.farmerId)}`} className="hover:underline">{u.farmerName}</Link></td>
              <td className="px-3 py-3"><SectorText sector={u.sector} /></td>
              <td className="px-3 py-3">{u.mainCommodity ?? <span className="text-muted">Belum ada</span>}{u.commodityCount > 1 && <div className="text-xs text-muted">+{u.commodityCount - 1} komoditas lain</div>}</td>
              <td className="px-3 py-3">{[u.villageName, u.regencyName].filter(Boolean).join(", ")}<div className="text-xs text-muted">{u.provinceName}</div></td>
              <td className="px-3 py-3"><OperationalBadge status={u.operationalStatus} /></td>
              <td className="px-3 py-3 whitespace-nowrap">{formatShortDate(u.updatedAt)}</td>
              <td className="px-3 py-3"><Actions u={u} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function Cards({ items }: { items: BusinessListItem[] }) {
  return (
    <ul className="space-y-3 xl:hidden">
      {items.map((u) => (
        <li key={u.id} className="rounded-xl border border-mist bg-white p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <Link href={`${base}/${encodeURIComponent(u.id)}`} className="font-display text-base font-bold text-forest hover:underline">{u.name}</Link>
            <OperationalBadge status={u.operationalStatus} />
          </div>
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-muted">Petani</dt><dd>{u.farmerName} · {farmerIdText(u.farmerNationalId)}</dd>
            <dt className="text-muted">Sektor</dt><dd><SectorText sector={u.sector} /></dd>
            <dt className="text-muted">Komoditas</dt><dd>{u.mainCommodity ?? "Belum ada"}{u.commodityCount > 1 ? ` (+${u.commodityCount - 1})` : ""}</dd>
            <dt className="text-muted">Lokasi</dt><dd>{[u.villageName, u.regencyName, u.provinceName].filter(Boolean).join(", ")}</dd>
            <dt className="text-muted">Diperbarui</dt><dd>{formatShortDate(u.updatedAt)}</dd>
          </dl>
          <div className="mt-3 border-t border-mist pt-2"><Actions u={u} /></div>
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
