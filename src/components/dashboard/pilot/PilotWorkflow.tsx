"use client";

import Link from "next/link";
import { useState } from "react";
import { PageHeader } from "../shell/PageHeader";
import { Card, Gate, Notice, useReview } from "../review/shared";
import { ActionResult, StepUpFields, btn } from "../shared/actions";
import { inputClass } from "@/components/ui/form";
import { pilotService } from "@/services/ipit/pilot/pilot.service";
import type { AreaState, StageState, Workflow } from "@/features/ipit/pilot/types";
import type { ReviewResult } from "@/features/ipit/review/types";
import { PilotBadge, saveBlob, utc } from "./shared";

/** Workflow Controlled Pilot: 9 tahap, status dihitung server dari evidence; ekspor laporan; sign-off per area (kata sandi + MFA). */
export function PilotWorkflow() {
  const { result, reload } = useReview(() => pilotService.workflow(), []);
  return (
    <div className="space-y-6">
      <PageHeader title="Pilot Terkendali (Controlled Pilot)" description="Alur pilot dari kesiapan infrastruktur sampai sign-off. Status dihitung dari evidence nyata yang diverifikasi pihak kedua — tidak dapat ditandai manual." />
      <Notice>PASS hanya dari evidence lingkungan nyata (staging/lapangan) dengan lampiran ber-SHA-256 dan verifikasi pihak kedua. Hasil lokal/otomatis, Playwright, GPS palsu, atau kamera tiruan tidak dihitung. Jangan unggah kata sandi, QR/kunci MFA, kode pemulihan, atau NIK nyata.</Notice>
      <Gate result={result} subject="Workflow pilot" onRetry={reload}>{(wf) => <Body wf={wf} reload={reload} />}</Gate>
    </div>
  );
}

function Body({ wf, reload }: { wf: Workflow; reload: () => void }) {
  return (
    <>
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Ringkasan pilot">
        <Summary label="Pilot selesai" value={wf.pilotComplete ? "YA" : "TIDAK"} testId="pilot-complete" />
        <Summary label="Rantai evidence" value={wf.chain.intact ? `Utuh (${wf.chain.entries})` : `RUSAK di #${wf.chain.firstBrokenSeq}`} />
        <Summary label="Penanda tangan ber-MFA siap" value={`${wf.signerReadiness.ready}/${wf.signerReadiness.required}`} />
        <Summary label="Reward produksi" value={wf.rewardProduction.status} hint={wf.rewardProduction.reason} />
      </section>
      <Export />
      <ol className="space-y-4" aria-label="Tahapan pilot">{wf.stages.map((s) => <li key={s.id}><Stage s={s} wf={wf} /></li>)}</ol>
      <Signoff wf={wf} onDone={reload} />
      <p className="text-xs text-muted">{wf.planVersion} · dihitung {utc(wf.generatedAt)}</p>
    </>
  );
}
const Summary = ({ label, value, hint, testId }: { label: string; value: string; hint?: string; testId?: string }) => (
  <div className="rounded-xl border border-mist bg-white p-4" title={hint}><p className="text-xs font-semibold uppercase text-muted">{label}</p><p className="mt-1 font-display text-xl font-bold text-forest" data-testid={testId}>{value}</p></div>
);

function Export() {
  const [r, setR] = useState<ReviewResult<unknown> | null>(null); const [busy, setBusy] = useState(false);
  const go = async (kind: "md" | "json") => { setBusy(true); const x = kind === "md" ? await pilotService.reportMarkdown() : await pilotService.reportJson(); setBusy(false); setR(x); if (x.kind === "ok") saveBlob(x.data.blob, x.data.fileName); };
  return (
    <Card title="Laporan pilot" id="laporan-pilot">
      <p className="text-sm text-muted">Ekspor seluruh tahapan, evidence (dengan hash), verifikasi, dan sign-off. Hanya Super Admin / Admin Provinsi.</p>
      <div className="flex flex-wrap gap-2"><button type="button" className={btn.outline} disabled={busy} onClick={() => go("md")}>Unduh laporan (Markdown)</button><button type="button" className={btn.outline} disabled={busy} onClick={() => go("json")}>Unduh laporan (JSON)</button></div>
      <ActionResult r={r} ok="Laporan diunduh." />
    </Card>
  );
}

function Stage({ s, wf }: { s: StageState; wf: Workflow }) {
  return (
    <section aria-labelledby={`st-${s.id}`} className="rounded-xl border border-mist bg-white p-5" data-testid={`stage-${s.id}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={`st-${s.id}`} className="font-display text-lg font-bold text-forest">{s.n}. {s.title}</h2>
        <PilotBadge s={s.status} />
      </div>
      <p className="mt-1 text-sm text-muted">{s.description}</p>
      {s.reasons.length > 0 && <ul className="mt-2 list-disc pl-5 text-sm">{s.reasons.slice(0, 4).map((r) => <li key={r}>{r}</li>)}</ul>}
      {s.id === "mfa" && <p className="mt-2 text-sm">Penanda tangan (Super Admin/Admin Provinsi) ber-MFA aktif: {wf.signerReadiness.ready}/{wf.signerReadiness.required}. Daftarkan MFA di <Link className="font-semibold text-leaf underline" href="/ipit/dashboard/keamanan">Keamanan Akun (MFA)</Link>.</p>}
      {s.tests.length > 0 && (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[34rem] text-sm">
            <thead><tr className="text-left text-xs uppercase text-muted"><th className="py-1 pr-3">Uji</th><th className="py-1 pr-3">Judul</th><th className="py-1 pr-3">Status</th><th className="py-1">Keterangan</th></tr></thead>
            <tbody>{s.tests.map((t) => (
              <tr key={t.id} className="border-t border-mist align-top">
                <td className="py-2 pr-3 font-mono"><Link href={`/ipit/dashboard/pilot/${encodeURIComponent(t.id)}`} className="font-semibold text-leaf hover:underline">{t.id}</Link></td>
                <td className="py-2 pr-3">{t.title}</td><td className="py-2 pr-3"><PilotBadge s={t.status} /></td>
                <td className="py-2 text-muted">{t.reasons[0] ?? (t.latest ? `Evidence ${utc(t.latest.at)} oleh ${t.latest.recordedBy}` : "")}</td>
              </tr>))}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Signoff({ wf, onDone }: { wf: Workflow; onDone: () => void }) {
  const [area, setArea] = useState(wf.areas[0]?.id ?? ""); const [decision, setDecision] = useState<"approve" | "reject">("approve"); const [note, setNote] = useState("");
  const [pw, setPw] = useState(""); const [otp, setOtp] = useState(""); const [busy, setBusy] = useState(false); const [r, setR] = useState<ReviewResult<unknown> | null>(null);
  const submit = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); const x = await pilotService.signoff(area, decision, note, { password: pw, otp }); setBusy(false); setR(x); setPw(""); setOtp(""); if (x.kind === "ok") { setNote(""); onDone(); } };
  return (
    <Card title="Sign-off pilot (berbasis hasil aktual)" id="signoff">
      <p className="text-sm text-muted">Persetujuan area hanya diterima bila hasil aktual area PASS. Tes otomatis yang lulus tidak cukup. Sign-off terikat potret hasil; bila evidence berubah, sign-off lama kedaluwarsa. Setiap area membutuhkan persetujuan dari sejumlah penanda tangan berbeda (Super Admin/Admin Provinsi, kata sandi + MFA).</p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[34rem] text-sm">
          <thead><tr className="text-left text-xs uppercase text-muted"><th className="py-1 pr-3">Area</th><th className="py-1 pr-3">Hasil aktual</th><th className="py-1 pr-3">Sign-off</th><th className="py-1">Catatan</th></tr></thead>
          <tbody>{wf.areas.map((a: AreaState) => (
            <tr key={a.id} className="border-t border-mist align-top" data-testid={`area-${a.id}`}>
              <td className="py-2 pr-3">{a.title}</td><td className="py-2 pr-3"><PilotBadge s={a.status} /></td>
              <td className="py-2 pr-3">{a.signed ? "TERTANDA" : `${a.approvals.length}/${a.required}`}{a.rejections.length ? ` · ditolak ${a.rejections.length}` : ""}{a.staleSignoffs ? ` · ${a.staleSignoffs} kedaluwarsa` : ""}</td>
              <td className="py-2 text-muted">{[...a.approvals.map((x) => `${x.by} (${utc(x.at)})`), ...a.rejections.map((x) => `Ditolak ${x.by}: ${x.note}`), ...a.reasons.slice(0, 2)].join("; ")}</td>
            </tr>))}</tbody>
        </table>
      </div>
      <form onSubmit={submit} className="space-y-3 border-t border-mist pt-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label htmlFor="so-area" className="mb-1.5 block text-sm font-semibold">Area</label><select id="so-area" value={area} onChange={(e) => setArea(e.target.value)} className={inputClass}>{wf.areas.map((a) => <option key={a.id} value={a.id}>{a.title} — {a.status}</option>)}</select></div>
          <div><label htmlFor="so-dec" className="mb-1.5 block text-sm font-semibold">Keputusan</label><select id="so-dec" value={decision} onChange={(e) => setDecision(e.target.value as "approve" | "reject")} className={inputClass}><option value="approve">Setujui (hasil aktual PASS)</option><option value="reject">Tolak</option></select></div>
        </div>
        <div><label htmlFor="so-note" className="mb-1.5 block text-sm font-semibold">Dasar keputusan</label><textarea id="so-note" required minLength={10} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} rows={3} /></div>
        <StepUpFields idPrefix="so" password={pw} otp={otp} onPassword={setPw} onOtp={setOtp} />
        <button type="submit" className={decision === "approve" ? btn.primary : btn.danger} disabled={busy || note.trim().length < 10 || !pw || otp.length !== 6}>{busy ? "Mengirim…" : "Kirim sign-off"}</button>
        <ActionResult r={r} ok="Sign-off tercatat." />
      </form>
    </Card>
  );
}
