"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Plus, Search } from "lucide-react";
import { FARMER_PAGE_SIZE } from "@/config/farmers";
import { formatShortDate } from "@/features/ipit/dashboard/format";
import { ASSIGNMENT_FILTER_LABEL, REGISTRATION_STATUS_LABEL, SECTOR_LABEL, SORT_LABEL } from "@/features/ipit/farmers/labels";
import type { AssignmentFilter, BusinessSector, FarmerListItem, FarmerSearchParams, FarmerSortKey, RegistrationStatus } from "@/features/ipit/farmers/types";
import { farmerService } from "@/services/ipit/farmers";
import { inputClass } from "@/components/ui/form";
import { PageHeader } from "../shell/PageHeader";
import { CapacityBanner } from "./CapacityBanner";
import { CompletenessMeter, FarmerIdText, RegistrationBadge, SectorChips } from "./badges";
import { LoadingNote, ServiceError } from "./ServiceStates";
import { useAsyncResult } from "./useAsync";

const initial: Omit<FarmerSearchParams, "query"> = {
  province: "", registrationStatus: "", sector: "", assignment: "semua",
  sortKey: "updatedAt", sortDir: "desc", page: 1, pageSize: FARMER_PAGE_SIZE,
};

/**
 * Daftar petani. Kata kunci dan filter hanya di state memori (TIDAK ditaruh di URL, karena kata kunci bisa berupa NIK).
 */
export function FarmerList() {
  const [input, setInput] = useState(""); // isi kotak cari
  const [query, setQuery] = useState(""); // kata kunci yang dikirim (setelah jeda)
  const [f, setF] = useState(initial);

  useEffect(() => {
    const t = setTimeout(() => { setQuery(input.trim()); setF((s) => ({ ...s, page: 1 })); }, 300);
    return () => clearTimeout(t);
  }, [input]);

  const params: FarmerSearchParams = { ...f, query };
  const { result, loading, reload } = useAsyncResult(() => farmerService.search(params), [params]);

  const patch = (p: Partial<typeof initial>) => setF((s) => ({ ...s, page: 1, ...p }));
  const filtersActive = input !== "" || f.province || f.registrationStatus || f.sector || f.assignment !== "semua";
  const reset = () => { setInput(""); setQuery(""); setF((s) => ({ ...initial, sortKey: s.sortKey, sortDir: s.sortDir })); };
  const sortBy = (k: FarmerSortKey) => setF((s) => ({ ...s, page: 1, sortKey: k, sortDir: s.sortKey === k && s.sortDir === "asc" ? "desc" : "asc" }));

  const data = result?.kind === "ok" ? result.data : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Data Petani"
        description="Daftar petani dampingan. NIK selalu ditampilkan tersamar."
        actions={
          <Link href="/ipit/dashboard/petani/tambah" className="inline-flex min-h-11 items-center gap-2 rounded-full bg-leaf px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest">
            <Plus aria-hidden className="size-4" /> Tambah Petani
          </Link>
        }
      />
      <CapacityBanner />

      <section aria-label="Pencarian dan filter" className="rounded-xl border border-mist bg-white p-4">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-6">
          <div className="md:col-span-2 xl:col-span-2">
            <label htmlFor="f-q" className="mb-1 block text-sm font-semibold">Cari petani</label>
            <div className="relative">
              <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
              <input id="f-q" type="search" autoComplete="off" value={input} onChange={(e) => setInput(e.target.value)}
                placeholder="Nama, NIK, atau ID Petani" className={inputClass + " pl-9"} />
            </div>
          </div>
          <Select id="f-province" label="Provinsi domisili" value={f.province} onChange={(v) => patch({ province: v })}
            options={(data?.facets.provinces ?? []).map((p) => [p, p])} all="Semua provinsi" />
          <Select id="f-status" label="Status registrasi" value={f.registrationStatus} onChange={(v) => patch({ registrationStatus: v as RegistrationStatus | "" })}
            options={Object.entries(REGISTRATION_STATUS_LABEL)} all="Semua status" />
          <Select id="f-sector" label="Sektor usaha" value={f.sector} onChange={(v) => patch({ sector: v as BusinessSector | "" })}
            options={Object.entries(SECTOR_LABEL)} all="Semua sektor" />
          <Select id="f-assign" label="Penugasan" value={f.assignment} onChange={(v) => patch({ assignment: v as AssignmentFilter })}
            options={Object.entries(ASSIGNMENT_FILTER_LABEL)} />
          <div className="xl:hidden">
            <label htmlFor="f-sort" className="mb-1 block text-sm font-semibold">Urutkan</label>
            <div className="flex gap-2">
              <select id="f-sort" className={inputClass} value={f.sortKey} onChange={(e) => patch({ sortKey: e.target.value as FarmerSortKey })}>
                {Object.entries(SORT_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
              <button type="button" onClick={() => patch({ sortDir: f.sortDir === "asc" ? "desc" : "asc" })}
                aria-label={f.sortDir === "asc" ? "Urutan naik, ubah ke turun" : "Urutan turun, ubah ke naik"}
                className="inline-flex size-12 shrink-0 items-center justify-center rounded-xl border border-[#7d8d82] hover:border-leaf">
                {f.sortDir === "asc" ? <ArrowUp aria-hidden className="size-4" /> : <ArrowDown aria-hidden className="size-4" />}
              </button>
            </div>
          </div>
        </div>
        {filtersActive && (
          <button type="button" onClick={reset} className="mt-3 text-sm font-semibold text-leaf hover:underline">Atur ulang filter</button>
        )}
      </section>

      {result === null && <LoadingNote>Memuat daftar petani…</LoadingNote>}
      {result && result.kind !== "ok" && <ServiceError result={result} onRetry={reload} subject="Daftar petani" />}

      {data && (
        <section aria-label="Hasil" aria-busy={loading} className={loading ? "opacity-60 transition-opacity" : ""}>
          <p role="status" className="mb-3 text-sm text-muted">
            {loading ? "Memperbarui hasil…" : `${data.total} petani ditemukan.`}
          </p>
          {data.total === 0 ? (
            <div className="rounded-xl border border-dashed border-mist bg-white px-6 py-12 text-center">
              <p className="font-display text-lg font-bold text-forest">{filtersActive ? "Tidak ada petani yang cocok" : "Belum ada petani"}</p>
              <p className="mx-auto mt-1 max-w-md text-sm text-muted">
                {filtersActive ? "Ubah kata kunci atau filter untuk melihat hasil lain." : "Petani yang Anda daftarkan akan muncul di sini."}
              </p>
              <div className="mt-4">
                {filtersActive
                  ? <button type="button" onClick={reset} className="rounded-full border border-leaf px-5 py-2.5 text-sm font-semibold text-leaf hover:bg-leaf hover:text-white">Atur ulang filter</button>
                  : <Link href="/ipit/dashboard/petani/tambah" className="inline-flex rounded-full bg-leaf px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest">Tambah Petani</Link>}
              </div>
            </div>
          ) : (
            <>
              <FarmerTable items={data.items} sortKey={f.sortKey} sortDir={f.sortDir} onSort={sortBy} />
              <FarmerCards items={data.items} />
              <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={(p) => setF((s) => ({ ...s, page: p }))} />
            </>
          )}
        </section>
      )}
    </div>
  );
}

function Select({ id, label, value, onChange, options, all }: { id: string; label: string; value: string; onChange: (v: string) => void; options: [string, string][]; all?: string }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-semibold">{label}</label>
      <select id={id} className={inputClass} value={value} onChange={(e) => onChange(e.target.value)}>
        {all !== undefined && <option value="">{all}</option>}
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </div>
  );
}

function SortHeader({ label, k, sortKey, sortDir, onSort }: { label: string; k: FarmerSortKey; sortKey: FarmerSortKey; sortDir: "asc" | "desc"; onSort: (k: FarmerSortKey) => void }) {
  const active = sortKey === k;
  return (
    <th scope="col" aria-sort={active ? (sortDir === "asc" ? "ascending" : "descending") : "none"} className="px-3 py-3 text-left font-semibold">
      <button type="button" onClick={() => onSort(k)} className="inline-flex items-center gap-1 hover:text-leaf">
        {label}
        {active && (sortDir === "asc" ? <ArrowUp aria-hidden className="size-3.5" /> : <ArrowDown aria-hidden className="size-3.5" />)}
      </button>
    </th>
  );
}

function FarmerTable({ items, sortKey, sortDir, onSort }: { items: FarmerListItem[]; sortKey: FarmerSortKey; sortDir: "asc" | "desc"; onSort: (k: FarmerSortKey) => void }) {
  return (
    <div className="hidden overflow-hidden rounded-xl border border-mist bg-white xl:block">
      <table className="w-full text-sm">
        <caption className="sr-only">Daftar petani</caption>
        <thead className="border-b border-mist bg-paper text-muted">
          <tr>
            <SortHeader label="Petani" k="name" sortKey={sortKey} sortDir={sortDir} onSort={onSort} />
            <th scope="col" className="px-3 py-3 text-left font-semibold">Kontak</th>
            <th scope="col" className="px-3 py-3 text-left font-semibold">Sektor</th>
            <th scope="col" className="px-3 py-3 text-left font-semibold">Domisili</th>
            <th scope="col" className="px-3 py-3 text-left font-semibold">Pendamping</th>
            <th scope="col" className="px-3 py-3 text-left font-semibold">Status</th>
            <SortHeader label="Kelengkapan" k="completeness" sortKey={sortKey} sortDir={sortDir} onSort={onSort} />
            <SortHeader label="Diperbarui" k="updatedAt" sortKey={sortKey} sortDir={sortDir} onSort={onSort} />
          </tr>
        </thead>
        <tbody className="divide-y divide-mist">
          {items.map((f) => (
            <tr key={f.id} className="align-top">
              <th scope="row" className="px-3 py-3 text-left font-normal">
                <Link href={`/ipit/dashboard/petani/${encodeURIComponent(f.id)}`} className="font-semibold text-forest hover:underline">{f.fullName}</Link>
                <div className="mt-0.5"><FarmerIdText id={f.nationalFarmerId} /></div>
                <div className="text-xs text-muted">NIK {f.nikMasked}</div>
              </th>
              <td className="px-3 py-3">{f.phone}</td>
              <td className="px-3 py-3"><SectorChips sectors={f.sectors} main={f.mainSector} /></td>
              <td className="px-3 py-3">{f.domicileRegency}<div className="text-xs text-muted">{f.domicileProvince}</div></td>
              <td className="px-3 py-3">{f.activeCompanion?.name ?? <span className="text-muted">Belum ditugaskan</span>}</td>
              <td className="px-3 py-3"><RegistrationBadge status={f.registrationStatus} /></td>
              <td className="px-3 py-3"><CompletenessMeter value={f.completeness} /></td>
              <td className="px-3 py-3 whitespace-nowrap">{formatShortDate(f.updatedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FarmerCards({ items }: { items: FarmerListItem[] }) {
  return (
    <ul className="space-y-3 xl:hidden">
      {items.map((f) => (
        <li key={f.id} className="rounded-xl border border-mist bg-white p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <Link href={`/ipit/dashboard/petani/${encodeURIComponent(f.id)}`} className="font-display text-base font-bold text-forest hover:underline">{f.fullName}</Link>
              <div className="mt-0.5 text-sm"><FarmerIdText id={f.nationalFarmerId} /></div>
            </div>
            <RegistrationBadge status={f.registrationStatus} />
          </div>
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-muted">NIK</dt><dd>{f.nikMasked}</dd>
            <dt className="text-muted">Kontak</dt><dd>{f.phone}</dd>
            <dt className="text-muted">Sektor</dt><dd><SectorChips sectors={f.sectors} main={f.mainSector} /></dd>
            <dt className="text-muted">Domisili</dt><dd>{f.domicileRegency}, {f.domicileProvince}</dd>
            <dt className="text-muted">Pendamping</dt><dd>{f.activeCompanion?.name ?? "Belum ditugaskan"}</dd>
            <dt className="text-muted">Kelengkapan</dt><dd><CompletenessMeter value={f.completeness} /></dd>
            <dt className="text-muted">Diperbarui</dt><dd>{formatShortDate(f.updatedAt)}</dd>
          </dl>
        </li>
      ))}
    </ul>
  );
}

function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  const btn = "inline-flex min-h-11 items-center gap-1 rounded-full border border-mist bg-white px-4 text-sm font-semibold hover:border-leaf disabled:cursor-not-allowed disabled:opacity-50";
  return (
    <nav aria-label="Halaman daftar petani" className="mt-4 flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-muted">Halaman {page} dari {pages}</p>
      <div className="flex gap-2">
        <button type="button" className={btn} disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft aria-hidden className="size-4" /> Sebelumnya</button>
        <button type="button" className={btn} disabled={page >= pages} onClick={() => onPage(page + 1)}>Berikutnya <ChevronRight aria-hidden className="size-4" /></button>
      </div>
    </nav>
  );
}
