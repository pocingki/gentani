"use client";

import { useState } from "react";
import { reviewService } from "@/services/ipit/review/review.service";
import { PageHeader } from "../shell/PageHeader";
import { useSession } from "../shell/SessionContext";
import { inputClass } from "@/components/ui/form";
import { Gate, idr, LedgerBadge, Notice, Pager, ReasonAction, Stat, useReview, when } from "./shared";

export function LedgerView() {
  const [status, setStatus] = useState(""); const [page, setPage] = useState(1);
  const role = useSession().user.ipitRole;
  const { result, reload } = useReview(() => reviewService.ledger({ status, page }), [status, page]);
  const canReverse = role === "provincial_admin" || role === "super_admin";
  return (
    <div className="space-y-6">
      <PageHeader title="Ledger Reward" description="Catatan reward yang hanya bertambah (append-only). Pembalikan dicatat sebagai entri baru. Tidak ada pembayaran di sistem ini." />
      <Notice>Sistem ini hanya mencatat reward; pembayaran tidak diproses di sini. Reward produksi hanya mengikuti kebijakan reward yang disetujui (empat mata) dan konfigurasi yang berlaku.</Notice>
      <div className="md:max-w-xs"><label htmlFor="l-st" className="mb-1 block text-sm font-semibold">Status</label><select id="l-st" className={inputClass} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">Semua</option><option value="pending">Menunggu</option><option value="on-hold">Ditahan</option><option value="approved">Disahkan</option><option value="rejected">Ditolak</option></select></div>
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
                  {canReverse && l.entryType === "reward" && l.approvalStatus === "approved" && <div className="mt-3"><ReasonAction label="Balikkan entri" tone="danger" onSubmit={async (r) => { const x = await reviewService.reverseReward(l.id, r); if (x.kind === "ok") { reload(); return null; } return x.kind === "rejected" || x.kind === "forbidden" ? x.message : "Gagal. Coba lagi."; }} /></div>}
                </li>))}</ul>)}
            <Pager page={d.page} pageSize={d.pageSize} total={d.total} onPage={setPage} />
          </div>)}
      </Gate>
    </div>
  );
}
