// Antrean pekerjaan AI berbasis DB (persisten, idempoten per laporan/versi/jenis/lampiran) + worker dalam proses.
// Kegagalan AI → job 'failed'/'unavailable' + penilaian manual. TIDAK PERNAH menyetujui apa pun otomatis.
import { isEmergencyStopped } from "../emergency";
import type { Deps } from "../types";
import { q, tx } from "../db";
import { uuid } from "../crypto";
import { audit, type Actor } from "../audit";
import { AiError } from "./provider";
import { buildRequest, callAgent, SchemaError } from "./agents";
import type { AiKind } from "./schemas";
import { assessReport, latestAssessment } from "../evidence";
import { evaluateEligibility, saveEligibility } from "../reward";
import { redactText } from "./redact";
import { hasConsent } from "../consent";
import { processRegistrationChecks } from "../registration-checks";

const NO_AI_CONSENT = "Persetujuan petani untuk pemrosesan AI belum tercatat atau sudah dicabut; tidak ada data yang dikirim ke penyedia AI (tinjauan manual).";
const farmerOf = (d: Deps, reportId: string) => q.one<{ farmer_id: string }>(d.db, "SELECT farmer_id FROM activity_reports WHERE id = ?", reportId)!.farmer_id;

export type JobRow = { id: string; report_id: string; report_version: number; kind: AiKind; attachment_id: string | null; status: "queued" | "running" | "succeeded" | "failed" | "unavailable"; attempts: number; last_error: string | null; created_at: string; started_at: string | null; finished_at: string | null };
const TERMINAL = ["succeeded", "failed", "unavailable"];
const MAX_JOB_ATTEMPTS = 2; // percobaan ulang tingkat-job (skema tidak valid); retry transport ada di provider

export function aiAvailability(d: Deps, kind: AiKind): { available: boolean; reason: string | null } {
  if (!d.provider || d.cfg.ai.provider === "none") return { available: false, reason: "Penyedia AI belum dikonfigurasi (AI_PROVIDER)." };
  if (!d.cfg.ai.models[kind]) return { available: false, reason: `Model untuk "${kind}" belum diatur (AI_MODEL_${kind.toUpperCase()}).` };
  if ((d.cfg.ai.provider === "openai" || d.cfg.ai.provider === "anthropic") && !d.cfg.ai.apiKey) return { available: false, reason: `${d.cfg.ai.provider === "anthropic" ? "ANTHROPIC" : "OPENAI"}_API_KEY belum diatur.` };
  return { available: true, reason: null };
}
function insertJob(d: Deps, reportId: string, version: number, kind: AiKind, attachmentId: string | null): string | null {
  const base = aiAvailability(d, kind); const av = base.available && !hasConsent(d, farmerOf(d, reportId), "ai_processing") ? { available: false, reason: NO_AI_CONSENT } : base;
  const id = uuid(); const now = d.now().toISOString();
  const r = q.run(d.db, "INSERT OR IGNORE INTO ai_jobs(id,report_id,report_version,kind,attachment_id,status,attempts,last_error,created_at,finished_at) VALUES (?,?,?,?,?,?,0,?,?,?)", id, reportId, version, kind, attachmentId, av.available ? "queued" : "unavailable", av.reason, now, av.available ? null : now);
  return Number(r.changes) ? id : null;
}
/** Dipanggil setelah laporan terkirim/dikoreksi: antre analisis laporan + tiap foto. */
export function enqueueReport(d: Deps, reportId: string) {
  const r = q.one<{ version: number }>(d.db, "SELECT version FROM activity_reports WHERE id = ?", reportId)!;
  tx(d.db, () => {
    insertJob(d, reportId, r.version, "report", null);
    for (const a of q.all<{ id: string; mime: string }>(d.db, "SELECT id, mime FROM activity_attachments WHERE report_id = ? AND purged_at IS NULL ORDER BY uploaded_at", reportId)) if (a.mime.startsWith("image/")) insertJob(d, reportId, r.version, "photo", a.id);
    audit(d.db, null, "ai.enqueue", "activity_report", reportId, { version: r.version }, d.now());
  });
  advance(d, reportId, r.version); // bila AI tidak tersedia semua job langsung terminal → lanjut ke penilaian manual
}
const jobsFor = (d: Deps, reportId: string, version: number) => q.all<JobRow>(d.db, "SELECT * FROM ai_jobs WHERE report_id = ? AND report_version = ?", reportId, version);

/** Setelah job selesai: bila semua job tahap-1 terminal → nilai ulang + antre konsistensi; lalu advisor. Kelayakan selalu dievaluasi pada akhir alur (juga saat AI tidak tersedia). */
export function advance(d: Deps, reportId: string, version: number) {
  const cur = q.one<{ version: number }>(d.db, "SELECT version FROM activity_reports WHERE id = ?", reportId); if (!cur || cur.version !== version) return; // versi usang
  let jobs = jobsFor(d, reportId, version); const stage1 = jobs.filter((j) => j.kind === "report" || j.kind === "photo");
  if (!stage1.length || !stage1.every((j) => TERMINAL.includes(j.status))) return;
  if (!jobs.some((j) => j.kind === "consistency")) {
    assessReport(d, reportId);
    if (stage1.some((j) => j.status === "succeeded")) insertJob(d, reportId, version, "consistency", null);
    else { saveEligibility(d, evaluateEligibility(d, reportId), null); return; }
    jobs = jobsFor(d, reportId, version);
  }
  const cons = jobs.find((j) => j.kind === "consistency");
  if (cons && TERMINAL.includes(cons.status) && !jobs.some((j) => j.kind === "reward")) { assessReport(d, reportId); saveEligibility(d, evaluateEligibility(d, reportId), null); insertJob(d, reportId, version, "reward", null); }
}

function extraFor(d: Deps, j: JobRow): unknown {
  const results = q.all<{ kind: string; attachment_id: string | null; output_json: string }>(d.db, `SELECT r.kind, r.attachment_id, r.output_json FROM ai_results r JOIN ai_jobs x ON x.id = r.job_id WHERE r.report_id = ? AND x.report_version = ?`, j.report_id, j.report_version);
  const parse = (s: string) => { try { return JSON.parse(s); } catch { return null; } };
  const ass = latestAssessment(d, j.report_id);
  if (j.kind === "consistency") return { ringkasanLaporanAI: results.filter((r) => r.kind === "report").map((r) => parse(r.output_json)), analisisFoto: results.filter((r) => r.kind === "photo").map((r) => parse(r.output_json)), temuanOtomatis: ass?.flags.map((f) => ({ kode: f.code, tingkat: f.severity, pesan: f.message })) ?? [] };
  const el = evaluateEligibility(d, j.report_id);
  return { statusKelayakan: el.status, alasan: el.reasons.map(redactText), kekurangan: el.missing.map(redactText), skorBukti: ass?.evidenceScore ?? null, skorRisiko: ass?.riskScore ?? null, bendera: ass?.flags.map((f) => f.code) ?? [] };
}

export async function runJob(d: Deps, jobId: string): Promise<JobRow> {
  const j = q.one<JobRow>(d.db, "SELECT * FROM ai_jobs WHERE id = ?", jobId)!;
  if (j.status !== "queued") return j;
  const startedAt = d.now().toISOString();
  q.run(d.db, "UPDATE ai_jobs SET status='running', attempts = attempts + 1, started_at = ? WHERE id = ? AND status = 'queued'", startedAt, jobId);
  const fail = (status: "failed" | "unavailable", msg: string) => { q.run(d.db, "UPDATE ai_jobs SET status = ?, last_error = ?, finished_at = ? WHERE id = ?", status, msg.slice(0, 500), d.now().toISOString(), jobId); audit(d.db, null, `ai.job.${status}`, "ai_job", jobId, { kind: j.kind, reportId: j.report_id, error: msg.slice(0, 200) }, d.now()); };
  try {
    if (!hasConsent(d, farmerOf(d, j.report_id), "ai_processing")) throw new AiError("not_configured", NO_AI_CONSENT); // dicabut setelah antre
    const { req, skip } = await buildRequest(d, j.kind, { reportId: j.report_id, attachmentId: j.attachment_id, extra: j.kind === "consistency" || j.kind === "reward" ? extraFor(d, j) : undefined }, async (k) => { const b = await d.store.get(k); if (!b) throw new Error("Berkas tidak ditemukan di penyimpanan."); return b; });
    if (skip) fail("unavailable", skip);
    else {
      const res = await callAgent(d, j.kind, req);
      tx(d.db, () => {
        q.run(d.db, "INSERT INTO ai_results(id,job_id,report_id,attachment_id,kind,provider,model,prompt_version,output_json,confidence,tokens_in,tokens_out,cost_usd,latency_ms,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
          uuid(), jobId, j.report_id, j.attachment_id, j.kind, d.provider!.name, res.resp.model, res.promptVersion, JSON.stringify(res.output), typeof res.output.confidence === "number" ? res.output.confidence : null, res.resp.inputTokens, res.resp.outputTokens, res.costUsd, res.resp.latencyMs, d.now().toISOString());
        q.run(d.db, "UPDATE ai_jobs SET status='succeeded', last_error=NULL, finished_at=? WHERE id=?", d.now().toISOString(), jobId);
        audit(d.db, null, "ai.job.succeeded", "ai_job", jobId, { kind: j.kind, reportId: j.report_id, model: res.resp.model, promptVersion: res.promptVersion, tokensIn: res.resp.inputTokens, tokensOut: res.resp.outputTokens, costUsd: res.costUsd }, d.now());
      });
    }
  } catch (e) {
    const retryable = e instanceof SchemaError || (e instanceof AiError && e.kind === "invalid_json");
    const attempts = q.one<{ attempts: number }>(d.db, "SELECT attempts FROM ai_jobs WHERE id = ?", jobId)!.attempts;
    if (e instanceof AiError && e.kind === "not_configured") fail("unavailable", e.message);
    else if (retryable && attempts < MAX_JOB_ATTEMPTS) { q.run(d.db, "UPDATE ai_jobs SET status='queued', last_error=? WHERE id=?", (e as Error).message.slice(0, 500), jobId); return q.one<JobRow>(d.db, "SELECT * FROM ai_jobs WHERE id = ?", jobId)!; }
    else fail("failed", e instanceof AiError ? `${e.kind}: ${e.message}` : (e as Error).message);
  }
  advance(d, j.report_id, j.report_version);
  return q.one<JobRow>(d.db, "SELECT * FROM ai_jobs WHERE id = ?", jobId)!;
}

/** Memproses job antre (serial). Mengembalikan jumlah job yang dijalankan. */
export async function processPending(d: Deps, limit = 20): Promise<number> {
  // pulihkan job 'running' yang macet (proses mati) → antre ulang
  q.run(d.db, "UPDATE ai_jobs SET status='queued' WHERE status='running' AND started_at < ?", new Date(d.now().getTime() - 10 * 60000).toISOString());
  let n = 0;
  for (let i = 0; i < limit; i++) {
    const j = q.one<{ id: string }>(d.db, "SELECT id FROM ai_jobs WHERE status = 'queued' ORDER BY created_at, rowid LIMIT 1"); if (!j) break;
    await runJob(d, j.id); n++;
  }
  return n;
}
export function startWorker(d: Deps, intervalMs = 3000): () => void {
  let busy = false;
  // Emergency stop: worker tidak memproses antrean (tidak menulis DB / memanggil provider) selama mode darurat aktif.
  const t = setInterval(async () => { if (busy || isEmergencyStopped(d.cfg)) return; busy = true; try { await processPending(d); await processRegistrationChecks(d); } catch (e) { console.error("[ai-worker]", (e as Error).message); } finally { busy = false; } }, intervalMs);
  t.unref?.();
  return () => clearInterval(t);
}
export function retryJob(d: Deps, actor: Actor, jobId: string) {
  const j = q.one<JobRow>(d.db, "SELECT * FROM ai_jobs WHERE id = ?", jobId); if (!j) return null;
  if (j.status !== "failed" && j.status !== "unavailable") return j;
  const av = aiAvailability(d, j.kind);
  q.run(d.db, "UPDATE ai_jobs SET status = ?, attempts = 0, last_error = ?, finished_at = NULL, started_at = NULL WHERE id = ?", av.available ? "queued" : "unavailable", av.reason, jobId);
  audit(d.db, actor, "ai.job.retry", "ai_job", jobId, { kind: j.kind, available: av.available }, d.now());
  return q.one<JobRow>(d.db, "SELECT * FROM ai_jobs WHERE id = ?", jobId)!;
}
export function jobsOfReport(d: Deps, reportId: string) {
  const v = q.one<{ version: number }>(d.db, "SELECT version FROM activity_reports WHERE id = ?", reportId)?.version ?? 0;
  return q.all<JobRow>(d.db, "SELECT * FROM ai_jobs WHERE report_id = ? ORDER BY created_at DESC, rowid DESC", reportId).map((j) => ({ id: j.id, kind: j.kind, attachmentId: j.attachment_id, reportVersion: j.report_version, current: j.report_version === v, status: j.status, attempts: j.attempts, error: j.last_error, createdAt: j.created_at, finishedAt: j.finished_at }));
}
export function aiResultsOfReport(d: Deps, reportId: string) {
  return q.all<{ id: string; kind: string; attachment_id: string | null; provider: string; model: string; prompt_version: string; output_json: string; confidence: number | null; tokens_in: number | null; tokens_out: number | null; cost_usd: number | null; latency_ms: number | null; created_at: string; report_version: number }>(d.db,
    "SELECT r.*, j.report_version FROM ai_results r JOIN ai_jobs j ON j.id = r.job_id WHERE r.report_id = ? ORDER BY r.created_at DESC, r.rowid DESC", reportId)
    .map((r) => ({ id: r.id, kind: r.kind, attachmentId: r.attachment_id, reportVersion: r.report_version, provider: r.provider, model: r.model, promptVersion: r.prompt_version, output: JSON.parse(r.output_json), confidence: r.confidence, tokensIn: r.tokens_in, tokensOut: r.tokens_out, costUsd: r.cost_usd, latencyMs: r.latency_ms, createdAt: r.created_at }));
}
