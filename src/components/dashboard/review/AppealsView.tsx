"use client";

import Link from "next/link";
import { useState } from "react";
import { reviewService } from "@/services/ipit/review/review.service";
import { APPEAL_KIND_LABEL, APPEAL_STATUS_LABEL, canResolveAppeal, canStartAppeal, canWithdrawAppeal } from "@/features/ipit/review/appeals";
import type { Appeal, AppealKind } from "@/features/ipit/review/types";
import { PageHeader } from "../shell/PageHeader";
import { useSession } from "../shell/SessionContext";
import { inputClass } from "@/components/ui/form";
import { useToast } from "@/components/ui/Toast";
import { Gate, Notice, ReasonAction, useReview, when } from "./shared";

const errOf = (x: { kind: string; message?: string }) => (x.kind === "forbidden" ? (x.message || "Akun Anda tidak berwenang untuk tindakan ini.") : x.kind === "unauthenticated" ? "Sesi berakhir. Silakan masuk kembali." : x.message ?? "Gagal menyimpan.");

/** Daftar banding: pendamping melihat bandingnya sendiri; peninjau/admin melihat banding di wilayahnya dan memprosesnya. */
export function AppealsView() {
  const [status, setStatus] = useState("");
  const { result, reload } = useReview(() => reviewService.appeals({ status }), [status]);
  const role = useSession().user.ipitRole;
  return (
    <div className="space-y-6">
      <PageHeader title="Banding" description="Keberatan atas laporan yang ditolak, reward yang ditolak, atau nominal reward. Banding ditangani peninjau yang tidak ikut memutuskan sebelumnya." />
      <Notice>
        {role === "youth_companion"
          ? "Banding diajukan dari halaman detail laporan (laporan ditolak) atau dari menu Reward Saya (reward ditolak / nominal). Anda dapat menarik banding selama belum diputus."
          : "Alur: Mulai tangani → Admin Provinsi/Super Admin memutuskan Kabulkan atau Tolak banding. Peninjau yang ikut memutuskan keputusan awal tidak dapat menangani banding yang sama."}
      </Notice>
      <div className="md:max-w-xs"><label htmlFor="ap-st" className="mb-1 block text-sm font-semibold">Status</label>
        <select id="ap-st" className={inputClass} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Semua</option>{Object.entries(APPEAL_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select></div>
      <Gate result={result} subject="Banding" onRetry={reload}>
        {(d) => d.items.length === 0 ? <p className="rounded-xl border border-mist bg-white p-6 text-muted">Belum ada banding.</p> : (
          <ul className="space-y-3">{d.items.map((a) => <AppealItem key={a.id} a={a} onChanged={reload} />)}</ul>
        )}
      </Gate>
    </div>
  );
}

function AppealItem({ a, onChanged }: { a: Appeal; onChanged: () => void }) {
  const { user } = useSession();
  const toast = useToast();
  const [outcome, setOutcome] = useState<"upheld" | "overturned" | null>(null);
  const [resolution, setResolution] = useState("");
  const [adj, setAdj] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const done = (t: string) => { toast.push(t); onChanged(); };

  async function start() {
    setBusy(true); setMsg(null); const x = await reviewService.startAppeal(a.id); setBusy(false);
    if (x.kind === "ok") done("Banding mulai ditangani."); else setMsg(errOf(x));
  }
  async function resolve() {
    if (!outcome) return;
    if (resolution.trim().length < 10) return setMsg("Uraian keputusan wajib (minimal 10 karakter).");
    const n = Number(adj.replace(/[.\s]/g, ""));
    if (outcome === "overturned" && a.kind === "reward-amount" && (!Number.isInteger(n) || n === 0)) return setMsg("Isi selisih nominal (Rp, boleh negatif, bukan 0).");
    setBusy(true); setMsg(null);
    const x = await reviewService.resolveAppeal(a.id, { outcome, resolution: resolution.trim(), expectedVersion: a.version, ...(outcome === "overturned" && a.kind === "reward-amount" ? { adjustmentIdr: n } : {}) });
    setBusy(false);
    if (x.kind === "ok") done("Keputusan banding disimpan."); else setMsg(errOf(x));
  }

  return (
    <li className="rounded-xl border border-mist bg-white p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">{APPEAL_KIND_LABEL[a.kind]} · <Link className="text-leaf hover:underline" href={`/ipit/dashboard/laporan/${encodeURIComponent(a.reportId)}`}>{a.reportTitle || "Laporan"}{a.reportNumber ? ` (${a.reportNumber})` : ""}</Link></p>
        <span className="rounded-full bg-mist px-2.5 py-0.5 text-xs font-bold">{APPEAL_STATUS_LABEL[a.status]}</span>
      </div>
      <p className="mt-1">Alasan: {a.reason}</p>
      <p className="text-muted">Diajukan {a.filedByName ?? ""} · {when(a.createdAt)}{a.handledByName ? ` · ditangani ${a.handledByName}` : ""}</p>
      {a.resolution && <p className="mt-1">Keputusan: {a.resolution}{a.resolvedByName ? ` — ${a.resolvedByName}, ${when(a.resolvedAt)}` : ""}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {canStartAppeal(user.ipitRole, a, user.id) && <button type="button" disabled={busy} onClick={() => void start()} className="min-h-11 rounded-full bg-leaf px-5 font-semibold text-white hover:bg-forest disabled:opacity-60">Mulai tangani</button>}
        {canResolveAppeal(user.ipitRole, a, user.id) && <>
          <button type="button" onClick={() => setOutcome("overturned")} className="min-h-11 rounded-full border border-leaf px-5 font-semibold text-leaf hover:bg-leaf hover:text-white">Kabulkan banding</button>
          <button type="button" onClick={() => setOutcome("upheld")} className="min-h-11 rounded-full border border-[#a1301f] px-5 font-semibold text-[#a1301f] hover:bg-[#a1301f] hover:text-white">Tolak banding</button>
        </>}
        {canWithdrawAppeal(a, user.id) && <ReasonAction label="Tarik banding" tone="neutral" onSubmit={async (r) => { const x = await reviewService.withdrawAppeal(a.id, r); if (x.kind === "ok") { done("Banding ditarik."); return null; } return errOf(x); }} />}
      </div>
      {outcome && (
        <div className="mt-3 space-y-2 rounded-xl border border-mist bg-paper p-4">
          <p className="font-semibold">{outcome === "overturned" ? "Kabulkan banding" : "Tolak banding (keputusan awal tetap)"}</p>
          {outcome === "overturned" && <p className="text-muted">{a.kind === "report-decision" ? "Laporan kembali ke antrean tinjauan untuk diputus ulang." : a.kind === "reward-decision" ? "Reward kembali menunggu pengesahan." : "Selisih nominal dicatat sebagai entri penyesuaian baru di ledger."}</p>}
          {outcome === "overturned" && a.kind === "reward-amount" && <label className="block"><span className="mb-1 block">Selisih nominal (Rp, negatif untuk mengurangi)</span><input inputMode="numeric" value={adj} onChange={(e) => setAdj(e.target.value)} className={inputClass} /></label>}
          <label className="block"><span className="mb-1 block">Uraian keputusan (wajib, min. 10 karakter)</span><textarea rows={3} maxLength={2000} value={resolution} onChange={(e) => setResolution(e.target.value)} className={inputClass} /></label>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => void resolve()} className="min-h-11 rounded-full bg-forest px-5 font-semibold text-white disabled:opacity-60">{busy ? "Menyimpan…" : "Simpan keputusan"}</button>
            <button type="button" onClick={() => { setOutcome(null); setMsg(null); }} className="min-h-11 rounded-full px-4 font-semibold text-muted hover:bg-mist">Batal</button>
          </div>
        </div>
      )}
      {msg && <p role="alert" className="mt-2 font-medium text-[#a1301f]">{msg}</p>}
    </li>
  );
}

/** Tombol "Ajukan banding" (dipakai di detail laporan dan ledger reward). */
export function FileAppealButton({ reportId, kind, onFiled }: { reportId: string; kind: AppealKind; onFiled?: () => void }) {
  const toast = useToast();
  return (
    <ReasonAction label={kind === "reward-amount" ? "Ajukan banding nominal" : "Ajukan banding"} tone="neutral" onSubmit={async (reason) => {
      if (reason.length < 10) return "Alasan banding minimal 10 karakter.";
      const x = await reviewService.fileAppeal({ reportId, kind, reason });
      if (x.kind === "ok") { toast.push("Banding diajukan. Pantau statusnya di menu Banding."); onFiled?.(); return null; }
      return errOf(x);
    }} />
  );
}
