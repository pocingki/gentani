"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { LoaderCircle, TriangleAlert, type LucideIcon } from "lucide-react";
import type { CountMap, ServiceResult } from "@/features/ipit/dashboard/types";
import { formatDateTime, formatNumber } from "@/features/ipit/dashboard/format";
import { VERIFICATION_LABEL as FARMER_VERIFICATION } from "@/features/ipit/farmers/labels";
import { STATUS_LABEL as LAND_STATUS } from "@/features/ipit/land/labels";
import { STATUS_LABEL as REPORT_STATUS } from "@/features/ipit/activity/labels";
import { links } from "@/lib/site";

/** Label status (nilai tak dikenal ditampilkan apa adanya). Semua angka berasal dari server. */
export const LABELS = {
  farmer: FARMER_VERIFICATION as Record<string, string>,
  land: LAND_STATUS as Record<string, string>,
  report: REPORT_STATUS as Record<string, string>,
  review: { none: "Belum masuk tinjauan", pending: "Menunggu tinjauan", "correction-requested": "Diminta koreksi", approved: "Disetujui", rejected: "Ditolak", escalated: "Dieskalasi" } as Record<string, string>,
  reward: { pending: "Menunggu", approved: "Disahkan", rejected: "Ditolak", "on-hold": "Ditahan" } as Record<string, string>,
  account: { super_admin: "Super Admin", provincial_admin: "Admin Provinsi", youth_companion: "Pemuda Pendamping", reviewer: "Reviewer" } as Record<string, string>,
};

/** Memuat satu sumber data server; null = sedang memuat. Ganti sumber (mis. provinsi lain) dengan `key` pada komponen. */
export function useServerData<T>(load: () => Promise<ServiceResult<T>>) {
  const [result, setResult] = useState<ServiceResult<T> | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    load().then((r) => { if (!cancelled) setResult(r); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);
  return { result, retry: () => { setResult(null); setAttempt((n) => n + 1); } };
}

export function Loading({ what }: { what: string }) {
  return (
    <div className="space-y-4" aria-busy="true">
      <p role="status" className="flex items-center gap-3 text-muted">
        <LoaderCircle aria-hidden className="size-5 animate-spin motion-reduce:animate-none" /> Memuat {what}…
      </p>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-24 rounded-xl bg-mist" />)}</div>
      <div className="h-64 rounded-xl bg-mist" />
    </div>
  );
}

/** Kegagalan memuat: tidak ada data pengganti. 403 = di luar kewenangan peran/wilayah. */
export function LoadFailed({ result, onRetry, what }: { result: Exclude<ServiceResult<unknown>, { kind: "ok" }>; onRetry: () => void; what: string }) {
  const message = result.kind === "unauthenticated" ? "Sesi Anda telah berakhir. Silakan login kembali."
    : result.kind === "forbidden" ? "Data ini di luar kewenangan peran atau wilayah akun Anda."
    : result.message;
  return (
    <section role="alert" aria-labelledby="load-err" className="rounded-xl border border-[#e3b3ab] bg-[#fbeeeb] p-6">
      <h2 id="load-err" className="flex items-center gap-2 font-display text-lg font-bold text-[#7d2217]"><TriangleAlert aria-hidden className="size-5" /> {what} tidak dapat ditampilkan</h2>
      <p className="mt-2 text-[0.95rem] text-[#5c1d14]">{message}</p>
      <div className="mt-4">
        {result.kind === "unauthenticated" ? (
          <Link href={links.ipitLogin} className="rounded-full bg-leaf px-5 py-3 text-sm font-semibold text-white hover:bg-forest">Login</Link>
        ) : result.kind !== "forbidden" ? (
          <button type="button" onClick={onRetry} className="rounded-full border border-leaf px-5 py-3 text-sm font-semibold text-leaf hover:bg-leaf hover:text-white">Coba lagi</button>
        ) : null}
      </div>
    </section>
  );
}

export type Stat = { label: string; value: number; note?: string; icon: LucideIcon; href?: string; tone?: "warn" };

export function StatGrid({ items, label }: { items: Stat[]; label: string }) {
  return (
    <section aria-label={label}>
      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {items.map(({ label: l, value, note, icon: Icon, href, tone }) => {
          const body = (
            <>
              <div className="flex items-center gap-2 text-sm font-semibold text-muted"><Icon aria-hidden className="size-4 text-leaf" />{l}</div>
              <p className={`mt-2 font-display text-2xl font-extrabold ${tone === "warn" && value > 0 ? "text-[#a3471c]" : "text-forest"}`}>{formatNumber(value)}</p>
              {note && <p className="mt-0.5 text-xs text-muted">{note}</p>}
            </>
          );
          return (
            <li key={l} className="rounded-xl border border-mist bg-white">
              {href ? <Link href={href} className="block h-full rounded-xl p-4 hover:border-leaf hover:bg-moss/40">{body}</Link> : <div className="p-4">{body}</div>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Rincian hitungan per status, berlabel. Kosong → tidak ada data (bukan nol palsu). */
export function Breakdown({ counts, labels, empty = "Belum ada data." }: { counts: CountMap; labels: Record<string, string>; empty?: string }) {
  const rows = Object.entries(counts).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  if (!rows.length) return <p className="text-sm text-muted">{empty}</p>;
  return (
    <dl className="divide-y divide-mist">
      {rows.map(([k, n]) => (
        <div key={k} className="flex items-center justify-between gap-3 py-2 text-sm">
          <dt className="text-ink/80">{labels[k] ?? k}</dt>
          <dd className="font-semibold text-forest">{formatNumber(n)}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Generated({ at }: { at: string }) {
  return <p className="text-xs text-muted">Dihitung server dari basis data · {formatDateTime(at)}</p>;
}
