"use client";

import { useState } from "react";
import { reviewService } from "@/services/ipit/review/review.service";
import { PageHeader } from "../shell/PageHeader";
import { useSession } from "../shell/SessionContext";
import { inputClass } from "@/components/ui/form";
import { appealKindForLedger, canFileAppeal } from "@/features/ipit/review/appeals";
import { FileAppealButton } from "./AppealsView";
import { ContributionLedger } from "../rewards/ContributionRewards";
import { Gate, idr, LedgerBadge, Notice, Pager, ReasonAction, Stat, useReview, when } from "./shared";

export function LedgerView() {
  const [status, setStatus] = useState(""); const [page, setPage] = useState(1);
  const role = useSession().user.ipitRole;
  const { result, reload } = useReview(() => reviewService.ledger({ status, page }), [status, page]);
  const canReverse = role === "provincial_admin" || role === "super_admin";
  const canAppeal = canFileAppeal(role);
  return (
    <div className="space-y-6">
      <PageHeader title="Ledger Reward" description="Catatan reward yang hanya bertambah (append-only). Pembalikan dicatat sebagai entri baru. Tidak ada pembayaran di sistem ini." />
      <Notice>Sistem ini hanya mencatat reward; pembayaran tidak diproses di sini. Nominal mengikuti Pengaturan Reward yang ditetapkan Super Admin; setiap reward disahkan manusia.</Notice>
      <div className="md:max-w-xs"><label htmlFor="l-st" className="mb-1 block text-sm font-semibold">Status</label><select id="l-st" className={inputClass} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">Semua</option><option value="pending">Menunggu</option><option value="on-hold">Ditahan</option><option value="approved">Disahkan</option><option value="rejected">Ditolak</option></select></div>
      <h2 className="font-display text-xl font-bold text-forest">Reward laporan aktivitas petani</h2>
      <Gate result={result} subject="Ledger reward" onRetry={reload}>
        {(d) => (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3"><Stat label="Disahkan" value={idr(d.totals.approvedIdr)} /><Stat label="Menunggu" value={idr(d.totals.pendingIdr)} /><Stat label="Ditahan" value={idr(d.totals.onHoldIdr)} /></div>
            {d.items.length === 0 ? <p className="rounded-xl border border-mist bg-white p-6 text-muted">Belum ada entri ledger.</p> : (
              <ul className="space-y-3">{d.items.map((l) => (
                <li key={l.id} className="rounded-xl border border-mist bg-white p-4 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-semibold">{l.reportTitle} <span className="font-normal text-muted">({l.reportNumber ?? "tanpa nomor"})</span></p><LedgerBadge s={l.approvalStatus} /></div>
                  <p>{l.entryType} · {idr(l.amountIdr)} · periode {l.period ?? "—"} · aturan {l.ruleKey} v{l.ruleVersion}{l.isDemoRule ? ` (${l.policyLabel ?? "aturan uji non-produksi — bukan kebijakan resmi"})` : ""}</p>
                  <p className="text-muted">{l.companionName} · petani {l.farmerName} · dicatat {when(l.createdAt)}{l.approvedByName ? ` · disahkan ${l.approvedByName}` : ""}</p>
                  {l.reason && <p className="text-muted">Alasan: {l.reason}</p>}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {canReverse && l.entryType === "reward" && l.approvalStatus === "approved" && <ReasonAction label="Balikkan entri" tone="danger" onSubmit={async (r) => { const x = await reviewService.reverseReward(l.id, r); if (x.kind === "ok") { reload(); return null; } return x.kind === "rejected" || x.kind === "forbidden" ? x.message : "Gagal. Coba lagi."; }} />}
                    {canReverse && l.entryType === "reward" && l.approvalStatus === "approved" && <AdjustAction ledgerId={l.id} onDone={reload} />}
                    {canAppeal && appealKindForLedger(l.approvalStatus, l.entryType) && <FileAppealButton reportId={l.reportId} kind={appealKindForLedger(l.approvalStatus, l.entryType)!} />}
                  </div>
                </li>))}</ul>)}
            <Pager page={d.page} pageSize={d.pageSize} total={d.total} onPage={setPage} />
          </div>)}
      </Gate>
      <ContributionLedger />
    </div>
  );
}

/** Penyesuaian nominal reward yang sudah disahkan (Admin Provinsi/Super Admin): entri baru di ledger, entri lama tidak diubah. */
function AdjustAction({ ledgerId, onDone }: { ledgerId: string; onDone: () => void }) {
  const [open, setOpen] = useState(false); const [amt, setAmt] = useState(""); const [reason, setReason] = useState(""); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="min-h-11 rounded-full border border-ink/40 px-5 text-sm font-semibold text-ink hover:bg-mist">Sesuaikan nominal</button>;
  async function save() {
    const n = Number(amt.replace(/[.\s]/g, ""));
    if (!Number.isInteger(n) || n === 0) return setErr("Isi selisih nominal dalam rupiah (boleh negatif, bukan 0).");
    if (reason.trim().length < 5) return setErr("Alasan wajib diisi (min. 5 karakter).");
    setBusy(true); setErr(null); const x = await reviewService.adjustReward(ledgerId, n, reason.trim()); setBusy(false);
    if (x.kind === "ok") { setOpen(false); onDone(); } else setErr(x.kind === "rejected" || x.kind === "forbidden" || x.kind === "error" ? x.message : "Gagal. Coba lagi.");
  }
  return (
    <div className="w-full space-y-2 rounded-xl border border-mist bg-paper p-4">
      <label className="block text-sm"><span className="mb-1 block font-semibold">Selisih nominal (Rp; negatif untuk mengurangi)</span><input inputMode="numeric" value={amt} onChange={(e) => setAmt(e.target.value)} className={inputClass} /></label>
      <label className="block text-sm"><span className="mb-1 block font-semibold">Alasan penyesuaian</span><textarea rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} className={inputClass} /></label>
      {err && <p role="alert" className="text-sm text-[#a1301f]">{err}</p>}
      <div className="flex gap-2"><button type="button" disabled={busy} onClick={() => void save()} className="min-h-11 rounded-full bg-forest px-5 text-sm font-semibold text-white disabled:opacity-60">{busy ? "Menyimpan…" : "Simpan penyesuaian"}</button><button type="button" onClick={() => { setOpen(false); setErr(null); }} className="min-h-11 rounded-full px-4 text-sm font-semibold text-ink/75">Batal</button></div>
    </div>
  );
}
