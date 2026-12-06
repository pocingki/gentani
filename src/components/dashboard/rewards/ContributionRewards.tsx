"use client";

import Link from "next/link";
import { useState } from "react";
import type { ContributionAmounts, ContributionKind } from "@/features/ipit/review/types";
import { reviewService } from "@/services/ipit/review/review.service";
import { inputClass } from "@/components/ui/form";
import { useToast } from "@/components/ui/Toast";
import { useSession } from "../shell/SessionContext";
import { Card, Gate, idr, LedgerBadge, Pager, ReasonAction, Stat, useReview, when } from "../review/shared";

const msg = (x: { kind: string; message?: string }) => (x.kind === "forbidden" ? x.message ?? "Akun Anda tidak berhak." : x.kind === "unauthenticated" ? "Sesi berakhir. Silakan masuk kembali." : x.message ?? "Gagal menyimpan.");
const COND: Record<ContributionKind, string> = {
  farmer: "Petani sudah diverifikasi + minimal 1 foto kamera saat pendataan.",
  land: "Poligon lahan sudah diverifikasi (bukan oleh pengukur) + minimal 1 foto lahan dari kamera aplikasi.",
  unit: "Minimal 1 foto kamera unit usaha; pengesahan reward oleh peninjau sekaligus memverifikasi unit.",
};

/** Pengaturan nominal reward kontribusi per jenis (Super Admin). Tidak ada nominal bawaan. */
export function ContributionAmountsSettings() {
  const { result, reload } = useReview(() => reviewService.contributionAmounts(), []);
  return (
    <Gate result={result} subject="Nominal reward kontribusi" onRetry={reload}>
      {(s) => (
        <div className="space-y-6" data-testid="contribution-amounts">
          <div className="grid gap-4 lg:grid-cols-3">
            {s.kinds.map((k) => <AmountCard key={k.kind} k={k} onSaved={reload} />)}
          </div>
          <Card title="Riwayat nominal kontribusi">
            {s.history.length === 0 ? <p className="text-sm text-muted">Belum ada riwayat.</p> : (
              <ul className="divide-y divide-mist text-sm">{s.history.map((h, i) => (
                <li key={i} className="py-2"><p className="font-semibold">{h.label}: {h.amountIdr === null ? "dihentikan" : idr(h.amountIdr)}</p>
                  <p className="text-muted">{h.setBy} · {when(h.setAt)}{h.reference ? ` · dasar ${h.reference}` : ""} · {h.reason}</p></li>))}</ul>)}
          </Card>
        </div>)}
    </Gate>
  );
}
function AmountCard({ k, onSaved }: { k: ContributionAmounts["kinds"][number]; onSaved: () => void }) {
  const toast = useToast();
  const [amount, setAmount] = useState(""); const [reference, setReference] = useState(""); const [reason, setReason] = useState("");
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  async function save() {
    const n = Number(amount.replace(/[.\s]/g, ""));
    if (!Number.isInteger(n) || n < 1) return setErr("Isi nominal dalam rupiah (angka bulat, minimal 1).");
    if (reference.trim().length < 3) return setErr("Isi dasar keputusan (mis. nomor SK atau notulen rapat).");
    if (reason.trim().length < 5) return setErr("Isi alasan (minimal 5 karakter).");
    setBusy(true); setErr(null);
    const r = await reviewService.setContributionAmount({ kind: k.kind, amountIdr: n, reference: reference.trim(), reason: reason.trim() });
    setBusy(false);
    if (r.kind === "ok") { toast.push(`Nominal ${k.label} ${idr(n)} disimpan.${r.data.created ? ` ${r.data.created} kontribusi yang sudah memenuhi syarat tercatat "Menunggu".` : ""}`); setAmount(""); setReference(""); setReason(""); onSaved(); } else setErr(msg(r));
  }
  const id = `amt-${k.kind}`;
  return (
    <section aria-labelledby={`${id}-t`} className="space-y-3 rounded-xl border border-mist bg-white p-5" data-testid={id}>
      <h3 id={`${id}-t`} className="font-display text-base font-bold text-forest">{k.label}</h3>
      {k.current
        ? <p><span className="font-display text-2xl font-extrabold text-forest">{idr(k.current.amountIdr)}</span> <span className="text-sm text-muted">per kontribusi</span><br /><span className="text-xs text-muted">{k.current.setBy} · {when(k.current.setAt)}</span></p>
        : <p className="rounded-lg bg-amber-50 p-2 text-sm text-[#8a5a00]">Belum diatur — kontribusi jenis ini belum menghasilkan reward.</p>}
      <p className="text-xs text-muted">Syarat: {COND[k.kind]}</p>
      <label className="block text-sm"><span className="mb-1 block font-semibold">Nominal (Rp)<span className="sr-only"> — {k.label}</span></span><input id={`${id}-amount`} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="mis. 25000" className={inputClass} /></label>
      <label className="block text-sm"><span className="mb-1 block font-semibold">Dasar keputusan<span className="sr-only"> — {k.label}</span></span><input id={`${id}-ref`} value={reference} maxLength={120} onChange={(e) => setReference(e.target.value)} placeholder="Nomor SK / notulen" className={inputClass} /></label>
      <label className="block text-sm"><span className="mb-1 block font-semibold">Alasan<span className="sr-only"> — {k.label}</span></span><input id={`${id}-reason`} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} className={inputClass} /></label>
      {err && <p role="alert" className="text-sm font-medium text-[#a1301f]">{err}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={() => void save()} className="min-h-11 rounded-full bg-leaf px-5 text-sm font-semibold text-white hover:bg-forest disabled:opacity-60">{busy ? "Menyimpan…" : <>Simpan<span className="sr-only"> untuk {k.label}</span></>}</button>
        {k.current && <ReasonAction label={`Hentikan ${k.label}`} tone="danger" onSubmit={async (r) => { const x = await reviewService.setContributionAmount({ kind: k.kind, amountIdr: null, reference: "", reason: r }); if (x.kind === "ok") { toast.push(`Reward ${k.label} dihentikan.`); onSaved(); return null; } return msg(x); }} />}
      </div>
    </section>
  );
}

/** Ledger reward kontribusi: pendamping melihat miliknya; peninjau mengesahkan/menolak; Admin Provinsi/Super Admin dapat membalikkan. */
export function ContributionLedger() {
  const role = useSession().user.ipitRole;
  const [status, setStatus] = useState(""); const [kind, setKind] = useState(""); const [page, setPage] = useState(1);
  const { result, reload } = useReview(() => reviewService.contributionRewards({ status, kind, page }), [status, kind, page]);
  const reviewer = role !== "youth_companion";
  const canReverse = role === "provincial_admin" || role === "super_admin";
  const fail = (x: { kind: string; message?: string }) => msg(x);
  return (
    <section aria-labelledby="contrib-title" className="space-y-4" data-testid="contribution-ledger">
      <h2 id="contrib-title" className="font-display text-xl font-bold text-forest">Reward kontribusi (pendaftaran petani, pengukuran lahan, unit usaha)</h2>
      <div className="grid gap-3 md:max-w-xl md:grid-cols-2">
        <label className="block text-sm"><span className="mb-1 block font-semibold">Jenis</span><select className={inputClass} value={kind} onChange={(e) => { setKind(e.target.value); setPage(1); }}>
          <option value="">Semua</option><option value="farmer">Pendaftaran petani</option><option value="land">Pengukuran lahan</option><option value="unit">Unit usaha</option></select></label>
        <label className="block text-sm"><span className="mb-1 block font-semibold">Status</span><select className={inputClass} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">Semua</option><option value="pending">Menunggu</option><option value="approved">Disahkan</option><option value="rejected">Ditolak</option></select></label>
      </div>
      {!reviewer && <OutstandingList />}
      <Gate result={result} subject="Reward kontribusi" onRetry={reload}>
        {(d) => (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3"><Stat label="Disahkan" value={idr(d.totals.approvedIdr)} /><Stat label="Menunggu" value={idr(d.totals.pendingIdr)} /><Stat label="Ditolak" value={String(d.totals.counts.rejected)} /></div>
            {d.items.length === 0 ? <p className="rounded-xl border border-mist bg-white p-6 text-muted">Belum ada reward kontribusi.</p> : (
              <ul className="space-y-3">{d.items.map((r) => (
                <li key={r.id} className="rounded-xl border border-mist bg-white p-4 text-sm" data-testid="contribution-item">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold">{r.kindLabel}: <Link href={r.sourceLink} className="text-forest hover:underline">{r.sourceTitle}</Link></p>
                    <LedgerBadge s={r.status} />
                  </div>
                  <p>{r.entryType === "reversal" ? "Pembalikan" : "Reward"} · {idr(r.amountIdr)}{r.reversed ? " · sudah dibalikkan" : ""}</p>
                  <p className="text-muted">{r.companionName} · petani {r.farmerName} · dicatat {when(r.createdAt)}{r.decidedBy ? ` · diputuskan ${r.decidedBy} ${when(r.decidedAt)}` : ""}</p>
                  {r.reason && <p className="text-muted">Keterangan: {r.reason}</p>}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {reviewer && r.entryType === "reward" && r.status === "pending" && <>
                      <ReasonAction label="Sahkan reward" onSubmit={async (x) => { const o = await reviewService.decideContributionReward(r.id, "approve", x); if (o.kind === "ok") { reload(); return null; } return fail(o); }} />
                      <ReasonAction label="Tolak reward" tone="danger" onSubmit={async (x) => { const o = await reviewService.decideContributionReward(r.id, "reject", x); if (o.kind === "ok") { reload(); return null; } return fail(o); }} />
                    </>}
                    {canReverse && r.entryType === "reward" && r.status === "approved" && !r.reversed && <ReasonAction label="Balikkan entri" tone="danger" onSubmit={async (x) => { const o = await reviewService.reverseContributionReward(r.id, x); if (o.kind === "ok") { reload(); return null; } return fail(o); }} />}
                  </div>
                </li>))}</ul>)}
            <Pager page={d.page} pageSize={d.pageSize} total={d.total} onPage={setPage} />
          </div>)}
      </Gate>
    </section>
  );
}

/** Pendamping: kontribusi yang belum menghasilkan reward dan apa yang masih kurang (mis. foto kamera, verifikasi). */
function OutstandingList() {
  const { result, reload } = useReview(() => reviewService.outstandingContributions(), []);
  if (result === null) return null;
  if (result.kind !== "ok") return <Gate result={result} subject="Kontribusi belum ber-reward" onRetry={reload}>{() => null}</Gate>;
  const items = result.data.items;
  if (items.length === 0) return null;
  return (
    <div className="space-y-2 rounded-xl border border-[#e3c98e] bg-[#fbf3dc] p-4" data-testid="outstanding-contributions">
      <h3 className="font-display text-base font-bold text-[#5c4d0e]">Kontribusi Anda yang belum menghasilkan reward ({items.length})</h3>
      <p className="text-sm text-[#5c4d0e]">Lengkapi syarat di bawah. Reward tercatat otomatis &quot;Menunggu&quot; begitu syaratnya terpenuhi.</p>
      <ul className="divide-y divide-[#e3c98e] text-sm">{items.map((o) => (
        <li key={`${o.kind}-${o.sourceId}`} className="flex flex-wrap items-baseline justify-between gap-2 py-2" data-testid="outstanding-item">
          <span><span className="font-semibold">{o.kindLabel}:</span> <Link href={o.sourceLink} className="text-forest underline">{o.sourceTitle}</Link></span>
          <span className="text-[#7a4a00]">{o.missing}</span>
        </li>))}</ul>
    </div>
  );
}
