"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { FileCheck2, FileWarning } from "lucide-react";
import { PageHeader } from "../shell/PageHeader";
import { Card, Gate, Notice, useReview } from "../review/shared";
import { Dialog } from "@/components/ui/Dialog";
import { inputClass } from "@/components/ui/form";
import { governanceService } from "@/services/ipit/governance/governance.service";
import { buildValue, designationCovers, formatBytes, formatValue, isOtp, proposalActions, quorum } from "@/features/ipit/governance/types";
import type { DecisionDetail as Detail, GovernanceMe, MfaStatus, ProposalView } from "@/features/ipit/governance/types";
import type { ReviewResult } from "@/features/ipit/review/types";
import { todayIso } from "@/lib/field-date";
import { ActionResult, Hash, StatusBadge, StepUpFields, btn, when } from "./shared";

type Data = { me: GovernanceMe; d: Detail; mfa: MfaStatus | null };
const load = (id: string) => async () => {
  const me = await governanceService.me(); if (me.kind !== "ok") return me;
  if (!me.data.canRead) return { kind: "forbidden" as const, message: "Hanya Super Admin dan approver yang ditunjuk." };
  const [d, mfa] = await Promise.all([governanceService.decision(id), governanceService.mfaStatus()]);
  if (d.kind !== "ok") return d;
  return { kind: "ok" as const, data: { me: me.data, d: d.data, mfa: mfa.kind === "ok" ? mfa.data : null } satisfies Data };
};

export function DecisionDetailView({ id }: { id: string }) {
  const { result, reload } = useReview(load(id), [id]);
  return (
    <div className="space-y-6">
      <p><Link href="/ipit/dashboard/keputusan" className="text-sm font-semibold text-leaf hover:underline">← Semua keputusan</Link></p>
      <Gate result={result} subject="Keputusan" onRetry={reload}>
        {(x) => <Body {...x} reload={reload} />}
      </Gate>
    </div>
  );
}

function Body({ me, d, mfa, reload }: Data & { reload: () => void }) {
  const open = d.openProposal;
  const closed = d.proposals.filter((p) => p.id !== open?.id).reverse();
  const mfaBlocked = me.mfaRequired && (!mfa?.enrolled || !!mfa?.holdUntil);
  return (
    <div className="space-y-6">
      <PageHeader title={`${d.id} — ${d.title}`} description={d.question} />
      <div className="flex flex-wrap items-center gap-2"><StatusBadge s={d.effectiveStatus === "approved" || d.effectiveStatus === "invalid" ? d.effectiveStatus : open ? "proposed" : d.effectiveStatus} />{d.gateB && <span className="text-sm text-muted">Wajib sebelum Gate B</span>}</div>
      {d.effectiveStatus === "invalid" && <Notice>Catatan APPROVED terakhir gagal verifikasi ({d.problems.slice(0, 3).join("; ")}). Nilainya TIDAK dipakai sistem. Laporkan ke operator; keputusan perlu disetujui ulang.</Notice>}
      {designationCovers(me, d.id) && mfaBlocked && (
        <Notice>{mfa?.holdUntil ? `MFA baru dipulihkan; persetujuan ditahan sampai ${when(mfa.holdUntil)}.` : "MFA belum aktif pada akun Anda; persetujuan tidak dapat dilakukan."} <Link className="font-semibold underline" href="/ipit/dashboard/keamanan">Keamanan Akun (MFA)</Link></Notice>
      )}

      <Card title="Keputusan yang berlaku" id="berlaku">
        {d.effectiveStatus === "approved" && d.current ? (
          <dl className="grid gap-2 sm:grid-cols-[12rem_1fr]">
            <dt className="text-muted">Nilai</dt><dd className="font-semibold">{formatValue(d.current.value)}</dd>
            <dt className="text-muted">Ringkasan</dt><dd>{d.current.summary}</dd>
            <dt className="text-muted">Tanggal keputusan</dt><dd>{d.current.decidedOn}</dd>
            <dt className="text-muted">Disetujui oleh</dt><dd>{d.current.approverName} <span className="text-muted">({d.current.approverRole})</span></dd>
            <dt className="text-muted">Hash isi</dt><dd><Hash value={d.current.contentSha256} label="hash isi keputusan" /></dd>
          </dl>
        ) : (
          <p className="text-muted">Belum ada keputusan yang berlaku. {d.effectiveStatus === "revoked" ? "Keputusan terakhir telah dicabut." : "Sistem tidak menganggap keputusan ini disetujui."}</p>
        )}
        {d.effectiveStatus === "approved" && designationCovers(me, d.id) && <RevokeAction id={d.id} disabled={mfaBlocked} onDone={reload} />}
      </Card>

      {open ? <ProposalCard p={open} me={me} mfaBlocked={mfaBlocked} onDone={reload} /> : me.canPropose ? <ProposeForm d={d} onDone={reload} /> : (
        <Card title="Proposal" id="proposal"><p className="text-muted">Tidak ada proposal terbuka.</p></Card>
      )}

      <Card title="Riwayat versi & status" id="riwayat">
        {d.history.length === 0 && closed.length === 0 ? <p className="text-muted">Belum ada riwayat.</p> : (
          <>
            {d.history.length > 0 && (
              <ol className="space-y-1 text-sm" aria-label="Riwayat status">
                {d.history.map((h) => <li key={h.id} className="flex flex-wrap items-center gap-2"><StatusBadge s={h.status} /><span>{when(h.recordedAt)}</span><span className="text-muted">{formatValue(h.value)}</span>{h.status === "revoked" && h.summary && <span className="text-muted">— {h.summary}</span>}</li>)}
              </ol>
            )}
            {closed.length > 0 && (
              <ul className="space-y-2">
                {closed.map((p) => (
                  <li key={p.id} className="rounded-lg border border-mist p-3 text-sm">
                    <p className="flex flex-wrap items-center gap-2"><span className="font-semibold">Proposal v{p.version}</span><StatusBadge s={p.state} /><span className="text-muted">{when(p.closedAt)}</span></p>
                    <p className="text-muted">{formatValue(p.value)} · {p.approvals.length}/{p.requiredApprovals} persetujuan{p.approvals.length ? `: ${p.approvals.map((a) => a.approverName).join(", ")}` : ""}</p>
                    {p.closeReason && p.state !== "approved" && <p className="text-muted">Alasan: {p.closeReason}</p>}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </Card>
    </div>
  );
}

function ProposalCard({ p, me, mfaBlocked, onDone }: { p: ProposalView; me: GovernanceMe; mfaBlocked: boolean; onDone: () => void }) {
  const q = quorum(p); const act = proposalActions(me, p);
  const [doc, setDoc] = useState<{ ok: boolean; sha: string; url: string; name: string } | null>(null);
  const [docErr, setDocErr] = useState<ReviewResult<unknown> | null>(null);
  const [dlg, setDlg] = useState<null | "approve" | "reject" | "withdraw">(null);
  useEffect(() => () => { if (doc) URL.revokeObjectURL(doc.url); }, [doc]);
  const openDoc = async () => {
    setDocErr(null); const r = await governanceService.evidence(p.id);
    if (r.kind !== "ok") { setDocErr(r); return; }
    const { sha256Hex } = await import("@/features/ipit/governance/types");
    const sha = await sha256Hex(await r.data.blob.arrayBuffer());
    setDoc({ ok: sha === p.evidenceSha256 && (!r.data.serverSha256 || r.data.serverSha256 === p.evidenceSha256), sha, url: URL.createObjectURL(r.data.blob), name: r.data.fileName });
  };
  return (
    <Card title={`Proposal terbuka — versi ${p.version}`} id="proposal">
      {!q.met && <Notice>Belum memenuhi kuorum: {q.label}. Kurang {q.remaining} persetujuan. Keputusan BELUM berlaku.</Notice>}
      <dl className="grid gap-2 sm:grid-cols-[12rem_1fr]">
        <dt className="text-muted">Nilai diajukan</dt><dd className="font-semibold">{formatValue(p.value)}</dd>
        <dt className="text-muted">Ringkasan isi</dt><dd className="whitespace-pre-wrap">{p.summary}</dd>
        <dt className="text-muted">Tanggal keputusan</dt><dd>{p.decidedOn}</dd>
        <dt className="text-muted">Rujukan dokumen</dt><dd>{p.evidenceRef}</dd>
        <dt className="text-muted">Diajukan</dt><dd>{p.proposedByName ?? "—"} · {when(p.proposedAt)}</dd>
        <dt className="text-muted">Hash isi (yang disetujui)</dt><dd><Hash value={p.contentSha256} label="hash isi proposal" /></dd>
        <dt className="text-muted">Hash dokumen (server)</dt><dd><Hash value={p.evidenceSha256} label="hash dokumen bukti" /></dd>
        <dt className="text-muted">Dokumen</dt>
        <dd className="space-y-2">
          {p.evidence.available ? (
            <>
              <p>{p.evidence.fileName} · {p.evidence.mime} · {formatBytes(p.evidence.size)}</p>
              <button type="button" className={btn.outline} onClick={openDoc}>Muat & verifikasi dokumen</button>
              {doc && (doc.ok
                ? <p className="flex flex-wrap items-center gap-2 text-sm text-forest"><FileCheck2 aria-hidden className="size-4" /> SHA-256 dokumen yang diunduh cocok dengan hash tercatat. <a href={doc.url} target="_blank" rel="noopener noreferrer" download={doc.name} className="font-semibold underline">Buka / unduh dokumen</a></p>
                : <p role="alert" className="flex items-center gap-2 text-sm font-semibold text-[#8a2a1c]"><FileWarning aria-hidden className="size-4" /> Hash dokumen TIDAK cocok ({doc.sha.slice(0, 12)}…). Jangan setujui; laporkan ke operator.</p>)}
              <ActionResult r={docErr} />
            </>
          ) : <p className="text-muted">Dokumen tidak disimpan di server (proposal lama); verifikasi dokumen fisik terhadap hash di atas.</p>}
          <p className="text-xs text-muted">Hash membuktikan dokumen tidak berubah, bukan keaslian penanda tangannya. Periksa isi dan penanda tangan dokumen secara langsung.</p>
        </dd>
        <dt className="text-muted">Persetujuan</dt>
        <dd>
          <p className="font-semibold">{q.label}</p>
          {p.approvals.length ? <ul className="mt-1 space-y-1 text-sm">{p.approvals.map((a) => <li key={a.approverUserId}>{a.approverName} — {a.approverTitle} · {when(a.approvedAt)}</li>)}</ul> : <p className="text-sm text-muted">Belum ada.</p>}
        </dd>
      </dl>
      <div className="flex flex-wrap gap-2 pt-2">
        {act.canApprove && <button type="button" className={btn.primary} disabled={mfaBlocked} onClick={() => setDlg("approve")}>Setujui…</button>}
        {act.canReject && <button type="button" className={btn.danger} disabled={mfaBlocked} onClick={() => setDlg("reject")}>Tolak…</button>}
        {act.canWithdraw && <button type="button" className={btn.outline} onClick={() => setDlg("withdraw")}>Tarik proposal…</button>}
      </div>
      {act.reason && !act.canApprove && <p className="text-sm text-muted">{act.reason}</p>}
      <ApproveDialog open={dlg === "approve"} p={p} docVerified={!!doc?.ok || !p.evidence.available} onClose={() => setDlg(null)} onDone={onDone} />
      <ReasonDialog open={dlg === "reject"} title="Tolak proposal" minLen={10} stepUp onClose={() => setDlg(null)} onDone={onDone}
        submit={(reason, s) => governanceService.reject(p.id, reason, s!)} okText="Proposal ditolak." />
      <ReasonDialog open={dlg === "withdraw"} title="Tarik proposal" minLen={5} onClose={() => setDlg(null)} onDone={onDone}
        submit={(reason) => governanceService.withdraw(p.id, reason)} okText="Proposal ditarik." />
    </Card>
  );
}

function ApproveDialog({ open, p, docVerified, onClose, onDone }: { open: boolean; p: ProposalView; docVerified: boolean; onClose: () => void; onDone: () => void }) {
  const [read, setRead] = useState(false); const [pw, setPw] = useState(""); const [otp, setOtp] = useState("");
  const [busy, setBusy] = useState(false); const [r, setR] = useState<ReviewResult<{ finalized: boolean }> | null>(null);
  // Data dimuat ulang SETELAH dialog ditutup: bila kuorum tercapai, proposal tidak lagi "terbuka" dan dialog ini akan hilang sebelum hasil terbaca.
  const close = () => { const ok = r?.kind === "ok"; setPw(""); setOtp(""); setRead(false); setR(null); onClose(); if (ok) onDone(); };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    const res = await governanceService.approve(p.id, p.contentSha256, { password: pw, otp }); setBusy(false); setPw(""); setOtp(""); setR(res);
  };
  const done = r?.kind === "ok";
  return (
    <Dialog open={open} onClose={close} title={`Setujui ${p.decisionId} versi ${p.version}`} description="Persetujuan Anda terikat pada ID keputusan, versi, dan hash isi di bawah. Bila isi berubah, server menolak persetujuan.">
      {done ? (
        <div className="space-y-3"><ActionResult r={r} ok={r.data.finalized ? "Kuorum tercapai: keputusan disetujui dan terverifikasi." : "Persetujuan tercatat. Menunggu approver lain."} /><button type="button" className={btn.outline} onClick={close}>Tutup</button></div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <p className="text-sm">Hash isi: <Hash value={p.contentSha256} label="hash isi yang disetujui" /></p>
          {!docVerified && <Notice>Muat & verifikasi dokumen bukti terlebih dahulu sebelum menyetujui.</Notice>}
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={read} onChange={(e) => setRead(e.target.checked)} className="mt-1 size-4" />
            <span>Saya telah membaca dokumen keputusan dan isi proposal ini, dan menyetujuinya atas nama pemilik program sesuai surat penunjukan saya.</span></label>
          <StepUpFields idPrefix="apv" password={pw} otp={otp} onPassword={setPw} onOtp={setOtp} />
          <ActionResult r={r} />
          {r?.kind === "rejected" && (r.code === "CONTENT_MISMATCH" || r.code === "PROPOSAL_CLOSED") && <button type="button" className={btn.outline} onClick={() => { close(); onDone(); }}>Muat ulang proposal</button>}
          <div className="flex flex-wrap gap-2"><button type="submit" className={btn.primary} disabled={busy || !read || !docVerified || !pw || !isOtp(otp)}>{busy ? "Memproses…" : "Setujui"}</button><button type="button" className={btn.outline} onClick={close}>Batal</button></div>
        </form>
      )}
    </Dialog>
  );
}

function ReasonDialog({ open, title, minLen, stepUp, submit, okText, onClose, onDone }: {
  open: boolean; title: string; minLen: number; stepUp?: boolean; okText: string; onClose: () => void; onDone: () => void;
  submit: (reason: string, s?: { password: string; otp: string }) => Promise<ReviewResult<unknown>>;
}) {
  const [reason, setReason] = useState(""); const [pw, setPw] = useState(""); const [otp, setOtp] = useState(""); const [busy, setBusy] = useState(false); const [r, setR] = useState<ReviewResult<unknown> | null>(null);
  const close = () => { const ok = r?.kind === "ok"; setReason(""); setPw(""); setOtp(""); setR(null); onClose(); if (ok) onDone(); };
  const go = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); const res = await submit(reason.trim(), stepUp ? { password: pw, otp } : undefined); setBusy(false); setPw(""); setOtp(""); setR(res); };
  const id = title.replace(/\W+/g, "-").toLowerCase();
  return (
    <Dialog open={open} onClose={close} title={title} description="Alasan wajib dan tercatat di jejak audit.">
      {r?.kind === "ok" ? <div className="space-y-3"><ActionResult r={r} ok={okText} /><button type="button" className={btn.outline} onClick={close}>Tutup</button></div> : (
        <form onSubmit={go} className="space-y-4">
          <div><label htmlFor={`${id}-reason`} className="mb-1.5 block text-sm font-semibold">Alasan (min. {minLen} karakter)</label>
            <textarea id={`${id}-reason`} required minLength={minLen} maxLength={2000} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} className={inputClass} /></div>
          {stepUp && <StepUpFields idPrefix={id} password={pw} otp={otp} onPassword={setPw} onOtp={setOtp} />}
          <ActionResult r={r} />
          <div className="flex flex-wrap gap-2"><button type="submit" className={btn.danger} disabled={busy || reason.trim().length < minLen || (stepUp && (!pw || !isOtp(otp)))}>{busy ? "Memproses…" : title}</button><button type="button" className={btn.outline} onClick={close}>Batal</button></div>
        </form>
      )}
    </Dialog>
  );
}

function RevokeAction({ id, disabled, onDone }: { id: string; disabled: boolean; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="pt-2">
      <button type="button" className={btn.danger} disabled={disabled} onClick={() => setOpen(true)}>Cabut keputusan…</button>
      <ReasonDialog open={open} title="Cabut keputusan" minLen={10} stepUp onClose={() => setOpen(false)} onDone={onDone} submit={(reason, s) => governanceService.revoke(id, reason, s!)} okText="Keputusan dicabut dan tidak lagi berlaku." />
    </div>
  );
}

/** Pengajuan proposal (Super Admin). Mengajukan versi baru tidak mengubah versi lama; versi lama digantikan hanya setelah versi baru mencapai kuorum. */
function ProposeForm({ d, onDone }: { d: Detail; onDone: () => void }) {
  const [raw, setRaw] = useState(""); const [summary, setSummary] = useState(""); const [decidedOn, setDecidedOn] = useState(""); const [ref, setRef] = useState("");
  const [file, setFile] = useState<File | null>(null); const [busy, setBusy] = useState(false); const [r, setR] = useState<ReviewResult<unknown> | null>(null);
  const v = buildValue(d.valueKind, raw);
  const [today] = useState(() => todayIso(new Date())); // tanggal WIB (aturan tanggal lapangan)
  const valid = !v.error && summary.trim().length >= 10 && /^\d{4}-\d{2}-\d{2}$/.test(decidedOn) && decidedOn <= today && ref.trim().length >= 3 && !!file;
  const go = async (e: React.FormEvent) => {
    e.preventDefault(); if (!file) return; setBusy(true);
    const res = await governanceService.propose(d.id, { value: v.value, summary: summary.trim(), decidedOn, evidenceRef: ref.trim() }, file); setBusy(false); setR(res);
    if (res.kind === "ok") onDone();
  };
  const next = (d.proposals.at(-1)?.version ?? 0) + 1;
  return (
    <Card title={d.proposals.length ? `Ajukan versi baru (v${next})` : "Ajukan proposal keputusan"} id="ajukan">
      <p className="text-sm text-muted">Isi harus sesuai dokumen keputusan pemilik program yang ditandatangani. Setelah diajukan, isi tidak dapat diubah; perubahan = versi baru. Hash dokumen dihitung server.</p>
      <form onSubmit={go} className="space-y-4">
        {d.valueKind && (
          <div><label htmlFor="pv" className="mb-1.5 block text-sm font-semibold">{d.valueKind === "days" ? "Masa (hari)" : d.valueKind === "capacity" ? "Maks. petani aktif per pendamping" : d.valueKind === "ai" ? "Penyedia AI" : "Versi pemberitahuan persetujuan"}</label>
            {d.valueKind === "ai" ? <select id="pv" value={raw} onChange={(e) => setRaw(e.target.value)} className={inputClass}><option value="">Pilih…</option><option value="none">none (tanpa AI)</option><option value="openai">openai</option></select>
              : <input id="pv" inputMode={d.valueKind === "consentVersion" ? "text" : "numeric"} value={raw} onChange={(e) => setRaw(e.target.value)} className={inputClass} />}
            {raw && v.error && <p className="mt-1 text-sm text-[#8a2a1c]">{v.error}</p>}</div>
        )}
        <div><label htmlFor="ps" className="mb-1.5 block text-sm font-semibold">Ringkasan isi keputusan</label><textarea id="ps" rows={3} maxLength={2000} value={summary} onChange={(e) => setSummary(e.target.value)} className={inputClass} /></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label htmlFor="pd" className="mb-1.5 block text-sm font-semibold">Tanggal keputusan (WIB)</label><input id="pd" type="date" max={today} value={decidedOn} onChange={(e) => setDecidedOn(e.target.value)} className={inputClass} /></div>
          <div><label htmlFor="pr" className="mb-1.5 block text-sm font-semibold">Nomor surat / notulen</label><input id="pr" maxLength={200} value={ref} onChange={(e) => setRef(e.target.value)} className={inputClass} /></div>
        </div>
        <div><label htmlFor="pf" className="mb-1.5 block text-sm font-semibold">Dokumen keputusan (PDF disarankan)</label><input id="pf" type="file" accept="application/pdf,image/png,image/jpeg" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="block w-full text-sm" /></div>
        <ActionResult r={r} ok="Proposal diajukan. Menunggu persetujuan approver yang ditunjuk." />
        <button type="submit" className={btn.primary} disabled={busy || !valid}>{busy ? "Mengirim…" : "Ajukan proposal"}</button>
      </form>
    </Card>
  );
}
