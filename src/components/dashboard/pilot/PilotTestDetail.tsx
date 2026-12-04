"use client";

import { useState } from "react";
import { PageHeader } from "../shell/PageHeader";
import { BackLink, Card, Gate, Notice, useReview } from "../review/shared";
import { ActionResult, btn } from "../governance/shared";
import { inputClass } from "@/components/ui/form";
import { pilotService } from "@/services/ipit/pilot/pilot.service";
import { evidenceErrors, localToUtcIso, type EvidenceInput, type PilotEnv, type TestDetail } from "@/features/ipit/pilot/types";
import type { ReviewResult } from "@/features/ipit/review/types";
import { PilotBadge, saveBlob, utc } from "./shared";

/** Detail uji pilot: rencana, syarat bukti, pencatatan evidence (dengan lampiran), riwayat & verifikasi pihak kedua. */
export function PilotTestDetail({ id }: { id: string }) {
  const { result, reload } = useReview(() => pilotService.test(id), [id]);
  return (
    <div className="space-y-6">
      <BackLink href="/ipit/dashboard/pilot">← Kembali ke workflow pilot</BackLink>
      <Gate result={result} subject="Uji pilot" onRetry={reload}>{(d) => <Body d={d} reload={reload} />}</Gate>
    </div>
  );
}

function Body({ d, reload }: { d: TestDetail; reload: () => void }) {
  const t = d.test; const r = t.req;
  return (
    <>
      <PageHeader title={`${t.id} — ${t.title}`} description={t.description} actions={<PilotBadge s={d.state.status} />} />
      {d.state.reasons.length > 0 && <ul className="list-disc rounded-lg bg-white p-4 pl-8 text-sm" aria-label="Alasan status">{d.state.reasons.map((x) => <li key={x}>{x}</li>)}</ul>}
      <Card title="Rencana uji" id="rencana">
        {t.checks.length > 0 && <ul className="list-disc pl-5 text-sm">{t.checks.map((c) => <li key={c}><code>{c}</code></li>)}</ul>}
        <p><span className="font-semibold">Hasil yang diharapkan:</span> {t.expected}</p>
        <p className="text-sm text-muted">Syarat PASS: lingkungan {r.envs.join("/")}; ≥ {r.minEvidence} lampiran/rujukan ber-SHA-256{r.device ? "; perangkat (model & OS)" : ""}{r.authenticator ? "; aplikasi autentikator + versi" : ""}{r.diagnostic ? `; laporan Diagnostik Perangkat dari Android nyata (${r.diagnostic.join(", ")})` : ""}; verifikasi pihak kedua. Rujukan: {t.ref}</p>
      </Card>
      <EvidenceForm d={d} onDone={reload} />
      <Card title={`Riwayat evidence (${d.history.length})`} id="riwayat">
        {d.history.length === 0 && <p className="text-sm text-muted">Belum ada evidence. Status: NOT VERIFIED.</p>}
        <ol className="space-y-4">{d.history.map((h) => <li key={h.id}><EvidenceItem h={h} onDone={reload} /></li>)}</ol>
      </Card>
    </>
  );
}

function EvidenceItem({ h, onDone }: { h: TestDetail["history"][number]; onDone: () => void }) {
  const e = h.evidence; const [note, setNote] = useState(""); const [r, setR] = useState<ReviewResult<unknown> | null>(null); const [busy, setBusy] = useState(false);
  const review = async (decision: "accept" | "reject") => { setBusy(true); const x = await pilotService.review(h.id, decision, note); setBusy(false); setR(x); if (x.kind === "ok") { setNote(""); onDone(); } };
  const dl = async (id: string) => { const x = await pilotService.attachment(id); if (x.kind === "ok") saveBlob(x.data.blob, x.data.fileName); else setR(x); };
  return (
    <article className="rounded-lg border border-mist p-4 text-sm" data-testid="evidence-item">
      <p className="font-semibold">{e.result} · {e.environment} · {e.target} · {utc(e.executedAt)}</p>
      <p className="text-muted">Operator {e.operator} · dicatat {h.recordedBy} ({h.recordedRole}) {utc(h.at)} · versi {e.appVersion}{e.serverRelease ? ` · rilis server ${e.serverRelease}` : ""}</p>
      {e.device && <p>Perangkat: {e.device.model} / {e.device.os} / {e.device.browser}</p>}
      {e.authenticator && <p>Autentikator: {e.authenticator.app} {e.authenticator.version}</p>}
      <p className="mt-1"><span className="font-semibold">Aktual:</span> {e.actual}</p>
      {e.reason && <p><span className="font-semibold">Alasan:</span> {e.reason}</p>}
      {e.attachments.map((a) => (
        <p key={a.id} className="mt-1">Lampiran: <button type="button" className="font-semibold text-leaf underline" onClick={() => dl(a.id)}>{a.fileName}</button> ({a.mime}, {Math.ceil(a.size / 1024)} KB) <code className="break-all text-xs">{a.sha256}</code>
          {a.diagnostic && <span className="block text-xs text-muted">Diagnostik: Android={String(a.diagnostic.isAndroid)}, webdriver={String(a.diagnostic.webdriver)}, GPS ok={a.diagnostic.geoOk}, kamera baru={String(a.diagnostic.cameraFresh)}, IndexedDB={String(a.diagnostic.idbOk)}</span>}</p>
      ))}
      {e.references.map((x, i) => <p key={i}>Rujukan: {x.label} {x.sha256 && <code className="break-all text-xs">{x.sha256}</code>}</p>)}
      {h.qualification.length > 0 && <ul className="mt-2 list-disc pl-5 text-[#8a2a1c]">{h.qualification.map((q) => <li key={q}>{q}</li>)}</ul>}
      {h.reviews.map((v) => <p key={v.id} className="mt-1">Verifikasi: <strong>{v.decision === "accept" ? "DITERIMA" : "DITOLAK"}</strong> oleh {v.by} {utc(v.at)}{v.note ? ` — ${v.note}` : ""}</p>)}
      <p className="mt-1 break-all text-xs text-muted">Hash catatan #{h.seq}: {h.hash}</p>
      <div className="mt-3 space-y-2 border-t border-mist pt-3">
        <label htmlFor={`rv-${h.id}`} className="block text-xs font-semibold">Verifikasi pihak kedua (Super Admin / Admin Provinsi, bukan pencatat)</label>
        <input id={`rv-${h.id}`} value={note} maxLength={1000} onChange={(x) => setNote(x.target.value)} placeholder="Catatan (wajib bila menolak)" className={inputClass} />
        <div className="flex flex-wrap gap-2"><button type="button" className={btn.outline} disabled={busy} onClick={() => review("accept")}>Terima evidence</button><button type="button" className={btn.danger} disabled={busy || note.trim().length < 10} onClick={() => review("reject")}>Tolak</button></div>
        <ActionResult r={r} ok="Verifikasi tercatat." />
      </div>
    </article>
  );
}

const nowLocal = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
function EvidenceForm({ d, onDone }: { d: TestDetail; onDone: () => void }) {
  const t = d.test;
  const [environment, setEnv] = useState<PilotEnv>(t.req.envs[0] ?? "staging"); const [target, setTarget] = useState(""); const [operator, setOperator] = useState(""); const [at, setAt] = useState(nowLocal());
  const [result, setResult] = useState<"PASS" | "FAIL" | "BLOCKED">("BLOCKED"); const [actual, setActual] = useState(""); const [reason, setReason] = useState(""); const [appVersion, setAppVersion] = useState("");
  const [model, setModel] = useState(""); const [os, setOs] = useState(""); const [browser, setBrowser] = useState(""); const [app, setApp] = useState(""); const [appVer, setAppVer] = useState("");
  const [files, setFiles] = useState<File[]>([]); const [refLabel, setRefLabel] = useState(""); const [refSha, setRefSha] = useState("");
  const [busy, setBusy] = useState(false); const [r, setR] = useState<ReviewResult<unknown> | null>(null); const [fe, setFe] = useState<Record<string, string>>({});
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const input: EvidenceInput = { testId: t.id, environment, target, operator, executedAt: localToUtcIso(at) ?? "", actual, result, ...(reason ? { reason } : {}), appVersion,
      ...(model || os || browser ? { device: { model, os, browser } } : {}), ...(app || appVer ? { authenticator: { app, version: appVer } } : {}), attachments: [], references: refLabel ? [{ label: refLabel, ...(refSha ? { sha256: refSha.trim().toLowerCase() } : {}) }] : [] };
    const errs = evidenceErrors(input, t.req); setFe(errs); if (Object.keys(errs).length) return;
    setBusy(true);
    for (const f of files) { const u = await pilotService.upload(f); if (u.kind !== "ok") { setBusy(false); setR(u); return; } input.attachments.push(u.data.id); }
    const x = await pilotService.record(input); setBusy(false); setR(x);
    if (x.kind === "ok") { setActual(""); setReason(""); setFiles([]); setRefLabel(""); setRefSha(""); onDone(); }
  };
  const err = (k: string) => fe[k] ? <p className="mt-1 text-xs text-[#8a2a1c]">{fe[k]}</p> : null;
  const field = (id: string, label: string, v: string, set: (x: string) => void, max = 120) => (<div><label htmlFor={id} className="mb-1.5 block text-sm font-semibold">{label}</label><input id={id} value={v} maxLength={max} onChange={(e) => set(e.target.value)} className={inputClass} />{err(id.replace("ev-", ""))}</div>);
  return (
    <Card title="Catat evidence" id="catat">
      <Notice>Catat apa yang BENAR-BENAR teramati. Jangan melampirkan foto/tangkapan layar yang memuat QR atau kunci MFA, kode pemulihan, kata sandi, token, atau NIK nyata — buramkan dahulu. Teks/JSON yang memuat data tersebut ditolak server.</Notice>
      <form onSubmit={submit} className="space-y-3" noValidate>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label htmlFor="ev-env" className="mb-1.5 block text-sm font-semibold">Lingkungan</label>
            <select id="ev-env" value={environment} onChange={(e) => setEnv(e.target.value as PilotEnv)} className={inputClass}><option value="staging">staging</option><option value="field">lapangan (field)</option><option value="local">lokal (tidak dihitung)</option><option value="ci">CI/otomatis (tidak dihitung)</option></select>
            {(environment === "local" || environment === "ci") && <p className="mt-1 text-xs text-[#8a2a1c]">Evidence lokal/otomatis dicatat tetapi tidak pernah menjadi PASS.</p>}</div>
          {field("ev-target", "Host / perangkat yang diuji", target, setTarget)}
          {field("ev-operator", "Operator / penguji", operator, setOperator, 80)}
          <div><label htmlFor="ev-at" className="mb-1.5 block text-sm font-semibold">Waktu pelaksanaan (disimpan UTC)</label><input id="ev-at" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} className={inputClass} />{err("executedAt")}</div>
          {field("ev-appVersion", "Versi aplikasi yang diuji (tag/commit)", appVersion, setAppVersion, 64)}
          <div><label htmlFor="ev-result" className="mb-1.5 block text-sm font-semibold">Hasil</label><select id="ev-result" value={result} onChange={(e) => setResult(e.target.value as "PASS" | "FAIL" | "BLOCKED")} className={inputClass}><option value="PASS">PASS</option><option value="FAIL">FAIL</option><option value="BLOCKED">BLOCKED</option></select></div>
        </div>
        <div><label htmlFor="ev-actual" className="mb-1.5 block text-sm font-semibold">Hasil aktual</label><textarea id="ev-actual" rows={3} maxLength={4000} value={actual} onChange={(e) => setActual(e.target.value)} className={inputClass} />{err("actual")}</div>
        {result !== "PASS" && <div><label htmlFor="ev-reason" className="mb-1.5 block text-sm font-semibold">Alasan {result}</label><textarea id="ev-reason" rows={2} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} className={inputClass} />{err("reason")}</div>}
        {t.req.device && <fieldset className="grid gap-3 sm:grid-cols-3"><legend className="mb-1 text-sm font-semibold">Perangkat</legend>{field("ev-model", "Model", model, setModel, 80)}{field("ev-os", "OS", os, setOs, 80)}{field("ev-browser", "Browser", browser, setBrowser, 80)}{err("device")}</fieldset>}
        {t.req.authenticator && <fieldset className="grid gap-3 sm:grid-cols-2"><legend className="mb-1 text-sm font-semibold">Aplikasi autentikator</legend>{field("ev-app", "Aplikasi", app, setApp, 80)}{field("ev-appver", "Versi", appVer, setAppVer, 40)}{err("authenticator")}</fieldset>}
        <div><label htmlFor="ev-files" className="mb-1.5 block text-sm font-semibold">Lampiran (PDF/PNG/JPEG/JSON/teks; mis. laporan Diagnostik Perangkat, keluaran skrip)</label>
          <input id="ev-files" type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.json,.txt,.log,.md,application/pdf,image/png,image/jpeg,application/json,text/plain" onChange={(e) => setFiles([...(e.target.files ?? [])].slice(0, 20))} className="text-sm" />
          {files.length > 0 && <p className="mt-1 text-xs text-muted">{files.map((f) => f.name).join(", ")}</p>}</div>
        <div className="grid gap-3 sm:grid-cols-2">{field("ev-ref", "Rujukan eksternal (opsional, mis. lokasi berkas bukti)", refLabel, setRefLabel, 200)}{field("ev-refsha", "SHA-256 rujukan (opsional)", refSha, setRefSha, 64)}</div>
        <button type="submit" className={btn.primary} disabled={busy}>{busy ? "Menyimpan…" : "Simpan evidence"}</button>
        <ActionResult r={r} ok="Evidence tercatat (append-only). Status dihitung ulang." />
      </form>
    </Card>
  );
}
