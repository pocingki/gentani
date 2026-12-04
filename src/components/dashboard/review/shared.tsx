"use client";

import Link from "next/link";
import { useState } from "react";
import { Info, ShieldAlert } from "lucide-react";
import { Badge, type Tone } from "@/components/ui/Badge";
import { inputClass } from "@/components/ui/form";
import { useAsyncResult } from "../farmers/useAsync";
import { LoadingNote, ServiceError } from "../farmers/ServiceStates";
import type { ReviewResult } from "@/features/ipit/review/types";
import type { ServiceResult } from "@/features/ipit/dashboard/types";

export const idr = (n: number) => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(n);
export const when = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" }) : "—");

const RISK: Record<string, [string, Tone]> = { low: ["Risiko rendah", "success"], medium: ["Risiko sedang", "pending"], high: ["Risiko tinggi", "danger"] };
export const RiskBadge = ({ level }: { level: string | null }) => (level ? <Badge tone={RISK[level]![1]}>{RISK[level]![0]}</Badge> : <Badge tone="neutral">Belum dinilai</Badge>);
const REVIEW: Record<string, [string, Tone]> = { pending: ["Menunggu tinjauan", "pending"], escalated: ["Dieskalasi", "action"], approved: ["Disahkan", "success"], rejected: ["Ditolak", "danger"], "correction-requested": ["Perlu koreksi", "action"] };
export const ReviewBadge = ({ s }: { s: string }) => <Badge tone={REVIEW[s]?.[1] ?? "neutral"}>{REVIEW[s]?.[0] ?? s}</Badge>;
const LEDGER: Record<string, [string, Tone]> = { pending: ["Menunggu", "pending"], approved: ["Disahkan", "success"], "on-hold": ["Ditahan", "action"], rejected: ["Ditolak", "danger"] };
export const LedgerBadge = ({ s }: { s: string }) => <Badge tone={LEDGER[s]?.[1] ?? "neutral"}>{LEDGER[s]?.[0] ?? s}</Badge>;

/** Hasil layanan review → komponen: memuat / belum dikonfigurasi / galat / data. */
export function useReview<T>(load: () => Promise<ReviewResult<T>>, deps: unknown[]) {
  const wrapped = () => load().then((r): ServiceResult<T> | { kind: "unconfigured" } => (r.kind === "ok" ? { kind: "ok", data: r.data } : r.kind === "rejected" ? { kind: "error", message: r.message } : r.kind === "forbidden" ? { kind: "forbidden" } : r.kind === "unconfigured" ? { kind: "unconfigured" } : r));
  return useAsyncResult(wrapped as never, deps) as unknown as { result: (ServiceResult<T> | { kind: "unconfigured" }) | null; loading: boolean; reload: () => void };
}
export function Gate<T>({ result, subject, onRetry, children }: { result: (ServiceResult<T> | { kind: "unconfigured" }) | null; subject: string; onRetry: () => void; children: (d: T) => React.ReactNode }) {
  if (!result) return <LoadingNote>Memuat {subject.toLowerCase()}…</LoadingNote>;
  if (result.kind === "unconfigured") return <Unconfigured />;
  if (result.kind !== "ok") return <ServiceError result={result} onRetry={onRetry} subject={subject} />;
  return <>{children(result.data)}</>;
}
export function Unconfigured() {
  return (
    <section role="status" className="rounded-xl border border-mist bg-white p-6">
      <h2 className="flex items-center gap-2 font-display text-lg font-bold text-forest"><Info aria-hidden className="size-5" /> Server IPIT belum dikonfigurasi</h2>
      <p className="mt-2 max-w-prose text-[0.95rem] text-muted">Fitur ini membaca data langsung dari server IPIT, tetapi alamat server (<code>NEXT_PUBLIC_IPIT_API_URL</code>) belum diisi pada deployment ini. Hubungi operator sistem.</p>
    </section>
  );
}
export const Notice = ({ children }: { children: React.ReactNode }) => (
  <p className="flex items-start gap-2 rounded-lg bg-[#f1ecd6] px-4 py-3 text-sm text-[#5c4d0e]"><ShieldAlert aria-hidden className="mt-0.5 size-4 shrink-0" /> <span>{children}</span></p>
);
export const Card = ({ title, children, id }: { title: string; children: React.ReactNode; id?: string }) => (
  <section aria-labelledby={id} className="rounded-xl border border-mist bg-white p-5">
    <h2 id={id} className="font-display text-lg font-bold text-forest">{title}</h2>
    <div className="mt-3 space-y-3 text-[0.95rem]">{children}</div>
  </section>
);
export const Stat = ({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) => (
  <div className="rounded-xl border border-mist bg-white p-4"><p className="text-sm font-semibold text-muted">{label}</p><p className="mt-1 font-display text-2xl font-extrabold text-forest">{value}</p>{hint && <p className="mt-1 text-xs text-muted">{hint}</p>}</div>
);
export function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <nav aria-label="Halaman" className="flex items-center justify-between gap-3 text-sm">
      <span className="text-muted">{total} data · halaman {page} dari {pages}</span>
      <span className="flex gap-2">
        <button type="button" disabled={page <= 1} onClick={() => onPage(page - 1)} className="min-h-11 rounded-full border border-leaf px-4 font-semibold text-leaf disabled:opacity-40">Sebelumnya</button>
        <button type="button" disabled={page >= pages} onClick={() => onPage(page + 1)} className="min-h-11 rounded-full border border-leaf px-4 font-semibold text-leaf disabled:opacity-40">Berikutnya</button>
      </span>
    </nav>
  );
}
/** Dialog alasan inline: setiap keputusan wajib beralasan (min. 5 karakter), sama seperti server. */
export function ReasonAction({ label, tone = "primary", onSubmit, busy }: { label: string; tone?: "primary" | "danger" | "neutral"; onSubmit: (reason: string) => Promise<string | null>; busy?: boolean }) {
  const [open, setOpen] = useState(false); const [reason, setReason] = useState(""); const [err, setErr] = useState<string | null>(null); const [wait, setWait] = useState(false);
  const cls = tone === "danger" ? "border-[#a1301f] text-[#a1301f] hover:bg-[#a1301f] hover:text-white" : tone === "neutral" ? "border-ink/40 text-ink hover:bg-mist" : "border-leaf bg-leaf text-white hover:bg-forest";
  if (!open) return <button type="button" disabled={busy} onClick={() => setOpen(true)} className={`min-h-11 rounded-full border px-5 text-sm font-semibold disabled:opacity-50 ${cls}`}>{label}</button>;
  const submit = async () => { if (reason.trim().length < 5) { setErr("Alasan wajib diisi (min. 5 karakter)."); return; } setWait(true); const e = await onSubmit(reason.trim()); setWait(false); if (e) setErr(e); else { setOpen(false); setReason(""); setErr(null); } };
  return (
    <div className="w-full rounded-xl border border-mist bg-paper p-4">
      <label className="mb-1 block text-sm font-semibold" htmlFor={`r-${label}`}>Alasan — {label}</label>
      <textarea id={`r-${label}`} rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} aria-invalid={err ? true : undefined} className={inputClass} />
      {err && <p role="alert" className="mt-1 text-sm text-[#a1301f]">{err}</p>}
      <div className="mt-3 flex gap-2">
        <button type="button" disabled={wait} onClick={submit} className={`min-h-11 rounded-full border px-5 text-sm font-semibold disabled:opacity-50 ${cls}`}>{wait ? "Menyimpan…" : `Konfirmasi: ${label}`}</button>
        <button type="button" onClick={() => { setOpen(false); setErr(null); }} className="min-h-11 rounded-full px-4 text-sm font-semibold text-ink/75 hover:text-leaf">Batal</button>
      </div>
    </div>
  );
}
export const BackLink = ({ href, children }: { href: string; children: React.ReactNode }) => <Link href={href} className="text-sm font-semibold text-leaf hover:underline">{children}</Link>;
