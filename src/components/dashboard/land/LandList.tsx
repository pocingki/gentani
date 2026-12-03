"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Map as MapIcon, Pencil, Plus, Ruler, Search } from "lucide-react";
import { LAND_PAGE_SIZE, landUsageOptions } from "@/config/land";
import { formatShortDate } from "@/features/ipit/dashboard/format";
import { SORT_LABEL, STATUS_LABEL, VERIFICATION_LABEL, formatArea } from "@/features/ipit/land/labels";
import { canStartSurvey } from "@/features/ipit/land/rules";
import type { LandListItem, LandSearchParams, LandSortKey, LandStatus, LandUsage, LandVerification } from "@/features/ipit/land/types";
import { landService } from "@/services/ipit/land";
import { inputClass } from "@/components/ui/form";
import { PageHeader } from "../shell/PageHeader";
import { LoadingNote, ServiceError } from "../farmers/ServiceStates";
import { useAsyncResult } from "../farmers/useAsync";
import { LandIdText, LandStatusBadge, VerificationBadge } from "./badges";
import { usageText } from "@/features/ipit/land/query";

const initial: Omit<LandSearchParams, "query"> = {
  province: "", status: "", usage: "", verification: "", sortKey: "updatedAt", sortDir: "desc", page: 1, pageSize: LAND_PAGE_SIZE,
};
const base = "/ipit/dashboard/lahan";

/** Daftar lahan. Kata kunci dan filter hanya di state memori (tidak di URL). */
export function LandList() {
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [f, setF] = useState(initial);

  useEffect(() => {
    const t = setTimeout(() => { setQuery(input.trim()); setF((s) => ({ ...s, page: 1 })); }, 300);
    return () => clearTimeout(t);
  }, [input]);

  const params: LandSearchParams = { ...f, query };
  const { result, loading, reload } = useAsyncResult(() => landService.search(params), [params]);
  const patch = (p: Partial<typeof initial>) => setF((s) => ({ ...s, page: 1, ...p }));
  const active = input !== "" || f.province || f.status || f.usage || f.verification;
  const reset = () => { setInput(""); setQuery(""); setF((s) => ({ ...initial, sortKey: s.sortKey, sortDir: s.sortDir })); };
  const sortBy = (k: LandSortKey) => setF((s) => ({ ...s, page: 1, sortKey: k, sortDir: s.sortKey === k && s.sortDir === "asc" ? "desc" : "asc" }));
  const data = result?.kind === "ok" ? result.data : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pemetaan Lahan"
        description="Daftar lahan petani dampingan. Lahan dapat dicatat sebelum diukur; pengukuran GPS dapat menyusul."
        actions={<Link href={`${base}/tambah`} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-leaf px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest"><Plus aria-hidden className="size-4" /> Tambah Lahan</Link>}
      />

      <section aria-label="Pencarian dan filter" className="rounded-xl border border-mist bg-white p-4">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-6">
          <div className="md:col-span-2 xl:col-span-2">
            <label htmlFor="l-q" className="mb-1 block text-sm font-semibold">Cari lahan</label>
            <div className="relative">
              <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
              <input id="l-q" type="search" autoComplete="off" value={input} onChange={(e) => setInput(e.target.value)} placeholder="ID Lahan, nama petani, atau lokasi" className={inputClass + " pl-9"} />
            </div>
          </div>
          <Sel id="l-province" label="Provinsi lahan" value={f.province} onChange={(v) => patch({ province: v })} options={(data?.facets.provinces ?? []).map((p) => [p, p])} all="Semua provinsi" />
          <Sel id="l-status" label="Status survei" value={f.status} onChange={(v) => patch({ status: v as LandStatus | "" })} options={Object.entries(STATUS_LABEL)} all="Semua status" />
          <Sel id="l-usage" label="Penggunaan lahan" value={f.usage} onChange={(v) => patch({ usage: v as LandUsage | "" })} options={landUsageOptions} all="Semua penggunaan" />
          <Sel id="l-verif" label="Verifikasi" value={f.verification} onChange={(v) => patch({ verification: v as LandVerification | "" })} options={Object.entries(VERIFICATION_LABEL)} all="Semua" />
          <div className="xl:hidden">
            <label htmlFor="l-sort" className="mb-1 block text-sm font-semibold">Urutkan</label>
            <div className="flex gap-2">
              <select id="l-sort" className={inputClass} value={f.sortKey} onChange={(e) => patch({ sortKey: e.target.value as LandSortKey })}>
                {Object.entries(SORT_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
              <button type="button" onClick={() => patch({ sortDir: f.sortDir === "asc" ? "desc" : "asc" })} aria-label={f.sortDir === "asc" ? "Urutan naik, ubah ke turun" : "Urutan turun, ubah ke naik"}
                className="inline-flex size-12 shrink-0 items-center justify-center rounded-xl border border-[#7d8d82] hover:border-leaf">
                {f.sortDir === "asc" ? <ArrowUp aria-hidden className="size-4" /> : <ArrowDown aria-hidden className="size-4" />}
              </button>
            </div>
          </div>
        </div>
        {active && <button type="button" onClick={reset} className="mt-3 text-sm font-semibold text-leaf hover:underline">Atur ulang filter</button>}
      </section>

      {result === null && <LoadingNote>Memuat daftar lahan…</LoadingNote>}
      {result && result.kind !== "ok" && <ServiceError result={result} onRetry={reload} subject="Daftar lahan" />}

      {data && (
        <section aria-label="Hasil" aria-busy={loading} className={loading ? "opacity-60 transition-opacity" : ""}>
          <p role="status" className="mb-3 text-sm text-muted">{loading ? "Memperbarui hasil…" : `${data.total} lahan ditemukan.`}</p>
          {data.total === 0 ? (
            <div className="rounded-xl border border-dashed border-mist bg-white px-6 py-12 text-center">
              <p className="font-display text-lg font-bold text-forest">{active ? "Tidak ada lahan yang cocok" : "Belum ada lahan"}</p>
              <p className="mx-auto mt-1 max-w-md text-sm text-muted">{active ? "Ubah kata kunci atau filter untuk melihat hasil lain." : "Catat lahan petani dampingan Anda. Pengukuran GPS dapat dilakukan kemudian."}</p>
              <div className="mt-4">
                {active
                  ? <button type="button" onClick={reset} className="rounded-full border border-leaf px-5 py-2.5 text-sm font-semibold text-leaf hover:bg-leaf hover:text-white">Atur ulang filter</button>
                  : <Link href={`${base}/tambah`} className="inline-flex rounded-full bg-leaf px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest">Tambah Lahan</Link>}
              </div>
            </div>
          ) : (
            <>
              <LandTable items={data.items} sortKey={f.sortKey} sortDir={f.sortDir} onSort={sortBy} />
              <LandCards items={data.items} />
              <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={(p) => setF((s) => ({ ...s, page: p }))} />
            </>
          )}
        </section>
      )}
    </div>
  );
}

function Sel({ id, label, value, onChange, options, all }: { id: string; label: string; value: string; onChange: (v: string) => void; options: [string, string][] | [string, string, string][]; all: string }) {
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

function SortHeader({ label, k, sortKey, sortDir, onSort }: { label: string; k: LandSortKey; sortKey: LandSortKey; sortDir: "asc" | "desc"; onSort: (k: LandSortKey) => void }) {
  const on = sortKey === k;
  return (
    <th scope="col" aria-sort={on ? (sortDir === "asc" ? "ascending" : "descending") : "none"} className="px-3 py-3 text-left font-semibold">
      <button type="button" onClick={() => onSort(k)} className="inline-flex items-center gap-1 hover:text-leaf">
        {label}{on && (sortDir === "asc" ? <ArrowUp aria-hidden className="size-3.5" /> : <ArrowDown aria-hidden className="size-3.5" />)}
      </button>
    </th>
  );
}

const act = "inline-flex min-h-9 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-leaf hover:bg-mist";
function Actions({ l }: { l: LandListItem }) {
  const id = encodeURIComponent(l.id);
  return (
    <div className="flex flex-wrap gap-1">
      <Link href={`${base}/${id}`} className={act}>Detail<span className="sr-only"> {l.name}</span></Link>
      <Link href={`${base}/${id}/peta`} className={act}><MapIcon aria-hidden className="size-3.5" /> Peta<span className="sr-only"> {l.name}</span></Link>
      <Link href={`${base}/${id}/edit`} className={act}><Pencil aria-hidden className="size-3.5" /> Ubah<span className="sr-only"> {l.name}</span></Link>
      {canStartSurvey(l) && <Link href={`${base}/${id}/ukur`} className={act}><Ruler aria-hidden className="size-3.5" /> {l.hasGeometry ? "Ukur ulang" : "Mulai ukur"}<span className="sr-only"> {l.name}</span></Link>}
    </div>
  );
}

function LandTable({ items, sortKey, sortDir, onSort }: { items: LandListItem[]; sortKey: LandSortKey; sortDir: "asc" | "desc"; onSort: (k: LandSortKey) => void }) {
  return (
    <div className="hidden overflow-hidden rounded-xl border border-mist bg-white xl:block">
      <table className="w-full text-sm">
        <caption className="sr-only">Daftar lahan</caption>
        <thead className="border-b border-mist bg-paper text-muted">
          <tr>
            <SortHeader label="Lahan" k="name" sortKey={sortKey} sortDir={sortDir} onSort={onSort} />
            <SortHeader label="ID Lahan" k="landId" sortKey={sortKey} sortDir={sortDir} onSort={onSort} />
            <th scope="col" className="px-3 py-3 text-left font-semibold">Petani</th>
            <th scope="col" className="px-3 py-3 text-left font-semibold">Lokasi</th>
            <SortHeader label="Luas" k="areaM2" sortKey={sortKey} sortDir={sortDir} onSort={onSort} />
            <th scope="col" className="px-3 py-3 text-left font-semibold">Penggunaan</th>
            <th scope="col" className="px-3 py-3 text-left font-semibold">Status survei</th>
            <th scope="col" className="px-3 py-3 text-left font-semibold">Verifikasi</th>
            <SortHeader label="Diperbarui" k="updatedAt" sortKey={sortKey} sortDir={sortDir} onSort={onSort} />
            <th scope="col" className="px-3 py-3 text-left font-semibold">Aksi</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-mist">
          {items.map((l) => (
            <tr key={l.id} className="align-top">
              <th scope="row" className="px-3 py-3 text-left font-normal"><Link href={`${base}/${encodeURIComponent(l.id)}`} className="font-semibold text-forest hover:underline">{l.name}</Link></th>
              <td className="px-3 py-3"><LandIdText id={l.landId} /></td>
              <td className="px-3 py-3"><Link href={`/ipit/dashboard/petani/${encodeURIComponent(l.farmerId)}`} className="hover:underline">{l.farmerName}</Link></td>
              <td className="px-3 py-3">{l.villageName}, {l.regencyName}<div className="text-xs text-muted">{l.provinceName}</div></td>
              <td className="px-3 py-3 whitespace-nowrap">{formatArea(l.areaM2)}</td>
              <td className="px-3 py-3">{usageText(l.mainUsage)}</td>
              <td className="px-3 py-3"><LandStatusBadge status={l.status} /></td>
              <td className="px-3 py-3"><VerificationBadge status={l.verification} /></td>
              <td className="px-3 py-3 whitespace-nowrap">{formatShortDate(l.updatedAt)}</td>
              <td className="px-3 py-3"><Actions l={l} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function LandCards({ items }: { items: LandListItem[] }) {
  return (
    <ul className="space-y-3 xl:hidden">
      {items.map((l) => (
        <li key={l.id} className="rounded-xl border border-mist bg-white p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <Link href={`${base}/${encodeURIComponent(l.id)}`} className="font-display text-base font-bold text-forest hover:underline">{l.name}</Link>
              <div className="mt-0.5 text-sm"><LandIdText id={l.landId} /></div>
            </div>
            <LandStatusBadge status={l.status} />
          </div>
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-muted">Petani</dt><dd>{l.farmerName}</dd>
            <dt className="text-muted">Lokasi</dt><dd>{l.villageName}, {l.regencyName}, {l.provinceName}</dd>
            <dt className="text-muted">Luas</dt><dd>{formatArea(l.areaM2)}</dd>
            <dt className="text-muted">Penggunaan</dt><dd>{usageText(l.mainUsage)}</dd>
            <dt className="text-muted">Verifikasi</dt><dd><VerificationBadge status={l.verification} /></dd>
            <dt className="text-muted">Diperbarui</dt><dd>{formatShortDate(l.updatedAt)}</dd>
          </dl>
          <div className="mt-3 border-t border-mist pt-2"><Actions l={l} /></div>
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
