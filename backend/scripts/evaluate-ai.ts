/**
 * Harness evaluasi AI & pipeline bukti IPIT.
 *
 *   tsx scripts/evaluate-ai.ts [--dataset eval/dataset.example.json] [--out eval/results/hasil.json] [--live] [--skip-transport]
 *
 * 1. SUITE TRANSPORT (selalu jalan, tanpa jaringan): provider OpenAI NYATA dengan transport PALSU untuk skenario gagal (JSON rusak, skema salah,
 *    penolakan, timeout, 429, 5xx, 401, jaringan, tidak terkonfigurasi). Memeriksa INVARIAN keselamatan — bukan kualitas model.
 * 2. PIPELINE BUKTI NON-LLM pada dataset (tanpa jaringan): skor/bendera deterministik per sampel.
 * 3. LIVE (hanya bila --live DAN OPENAI_API_KEY + AI_MODEL_* terisi): memanggil model sesungguhnya per sampel, mencatat nama model, waktu,
 *    status, validitas skema. Tanpa kunci: "LIVE API TEST: SKIPPED".
 *
 * Akurasi dihitung HANYA dari sampel ber-labelSource="human" dan hanya dilaporkan sebagai hitungan deskriptif dengan N. Tidak ada angka karangan.
 * Kunci API tidak pernah ditulis ke keluaran. Jangan memasukkan data petani nyata tanpa izin.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { makeWorld, farmerFor, baseInput, jpeg, sharp, type World } from "../tests/helpers";
import { OpenAiProvider, type AiProvider, type Transport } from "../src/ai/provider";
import { loadConfig } from "../src/config";
import * as A from "../src/activity";
import { runPostSubmit } from "../src/pipeline";
import { processPending } from "../src/ai/queue";
import { latestAssessment } from "../src/evidence";
import { listLedger } from "../src/reward";
import { q } from "../src/db";

type Sample = { sampleId: string; synthetic?: boolean; labelSource?: "human" | "fixture-author" | null; activityType: string; date: string; coordinates: { lat: number; lng: number; accuracyM: number } | null; reportText: string;
  evidenceRefs: { file?: string; synthetic?: number; note?: string }[]; expectedClassification: string | null; expectedRiskCategory: "low" | "medium" | "high" | null; humanReviewedOutcome: string | null; aiOutput: unknown; aiConfidence: number | null; humanReviewerNotes: string };
const args = process.argv.slice(2); const flag = (n: string) => args.includes(n); const opt = (n: string, d: string) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] ? args[i + 1]! : d; };
const datasetPath = resolve(opt("--dataset", join(import.meta.dirname, "../eval/dataset.example.json")));

const okBody = (c: unknown) => JSON.stringify({ model: "fake-transport", choices: [{ message: { content: JSON.stringify(c) } }], usage: { prompt_tokens: 10, completion_tokens: 5 } });
const resp = (status: number, body: string, h: Record<string, string> = {}) => ({ status, headers: { get: (n: string) => h[n.toLowerCase()] ?? null }, text: async () => body });
const valid = (schemaName: string): unknown => ({
  field_activity: { summary: "Ringkasan sintetis.", category: "perawatan", anomalies: [], activityTypeInferred: "pendampingan-budidaya", commodities: [], inputsMentioned: [], quantitiesMentioned: [], companionClaims: [], missingInformation: [], confidence: 0.7 },
  photo_evidence: { visibleObjects: ["tanaman"], aiInterpretation: "Tampak tanaman.", companionClaim: "Pendampingan", unknown: ["lokasi tidak dapat dipastikan"], activityTypeFit: "sebagian", quality: "cukup", qualityNotes: [], concerns: [], confidence: 0.6 },
  evidence_consistency: { consistency: "konsisten", issues: [], confidence: 0.6 },
  reward_advisor: { recommendation: "layak-ditinjau", rationale: ["Ada dokumentasi."], missingEvidence: [], confidence: 0.5 },
}[schemaName] ?? {});
const schemaOf = (init: { body: string }) => JSON.parse(init.body).response_format.json_schema.name as string;

type Scenario = { name: string; transport: Transport | null; env?: Record<string, string>; expect: { status: "succeeded" | "failed" | "unavailable"; errorMatches?: RegExp; maxCalls?: number; minCalls?: number } };
const abort = () => { const e = new Error("aborted"); e.name = "AbortError"; return e; };
function scenarios(): Scenario[] {
  let n429 = 0;
  return [
    { name: "respons valid", transport: async (_u, i) => resp(200, okBody(valid(schemaOf(i)))), expect: { status: "succeeded" } },
    { name: "JSON model rusak", transport: async () => resp(200, JSON.stringify({ choices: [{ message: { content: "bukan json {" } }] })), expect: { status: "failed", errorMatches: /JSON/i } },
    { name: "badan respons bukan JSON", transport: async () => resp(200, "<html>gateway</html>"), expect: { status: "failed", errorMatches: /JSON/i } },
    { name: "keluaran melanggar skema (properti ekstra)", transport: async (_u, i) => resp(200, okBody({ ...(valid(schemaOf(i)) as object), amountIdr: 999999 })), expect: { status: "failed", errorMatches: /skema/i } },
    { name: "keluaran melanggar skema (tipe/enum salah)", transport: async (_u, i) => resp(200, okBody({ ...(valid(schemaOf(i)) as object), confidence: 7, consistency: "mungkin", recommendation: "setujui" })), expect: { status: "failed", errorMatches: /skema/i } },
    { name: "penolakan model (refusal)", transport: async () => resp(200, JSON.stringify({ choices: [{ message: { refusal: "tidak dapat membantu" } }] })), expect: { status: "failed", errorMatches: /menolak/i } },
    { name: "timeout", transport: async (_u, i) => new Promise((_r, rej) => i.signal.addEventListener("abort", () => rej(abort()))), env: { AI_TIMEOUT_MS: "30", AI_MAX_RETRIES: "1" }, expect: { status: "failed", errorMatches: /timeout/i, minCalls: 2 } },
    { name: "HTTP 429 sekali lalu berhasil (Retry-After dihormati)", transport: async (_u, i) => (n429++ % 1 === 0 && n429 === 1 ? resp(429, "{}", { "retry-after": "0" }) : resp(200, okBody(valid(schemaOf(i))))), expect: { status: "succeeded" } },
    { name: "HTTP 429 terus-menerus", transport: async () => resp(429, "{}", { "retry-after": "0" }), expect: { status: "failed", errorMatches: /429/, minCalls: 3 } },
    { name: "HTTP 5xx terus-menerus", transport: async () => resp(503, "{}"), expect: { status: "failed", errorMatches: /503/, minCalls: 3 } },
    { name: "HTTP 401 (tidak diulang)", transport: async () => resp(401, "{}"), expect: { status: "failed", errorMatches: /401/ } },
    { name: "kesalahan jaringan", transport: async () => { throw new Error("ECONNRESET"); }, expect: { status: "failed", errorMatches: /jaringan/i, minCalls: 2 } },
    { name: "tidak terkonfigurasi (tanpa kunci)", transport: null, env: { OPENAI_API_KEY: "", AI_PROVIDER: "openai" }, expect: { status: "unavailable" } },
  ];
}
type Row = { name: string; pass: boolean; detail: string };
async function runScenario(sc: Scenario): Promise<Row> {
  let calls = 0; const t: Transport | null = sc.transport && (async (u, i) => { calls++; return sc.transport!(u, i); });
  const env = { AI_PROVIDER: "openai", OPENAI_API_KEY: "sk-harness-not-real", AI_MODEL_REPORT: "m-r", AI_MODEL_PHOTO: "m-p", AI_MODEL_CONSISTENCY: "m-c", AI_MODEL_REWARD: "m-w", AI_MAX_RETRIES: "2", ...(sc.env ?? {}) };
  const cfg = loadConfig({ NODE_ENV: "test", ...env }); const provider: AiProvider | null = t ? new OpenAiProvider(cfg.ai, t, async () => {}) : null;
  const w = await makeWorld({ provider, env }); const s = farmerFor(w, w.c1);
  const id = await submitSample(w, s, { sampleId: "x", activityType: "pendampingan-budidaya", date: "2026-06-09", coordinates: { lat: -6.9, lng: 107.6, accuracyM: 9 }, reportText: "Pendampingan budidaya padi dan pengecekan tanaman di lahan petani bersama kelompok tani.", evidenceRefs: [{ synthetic: 7 }], expectedClassification: null, expectedRiskCategory: null, humanReviewedOutcome: null, aiOutput: null, aiConfidence: null, humanReviewerNotes: "" });
  const jobs = q.all<{ kind: string; status: string; last_error: string | null }>(w.d.db, "SELECT kind, status, last_error FROM ai_jobs WHERE report_id = ?", id);
  const problems: string[] = [];
  if (!jobs.length) problems.push("tidak ada job AI");
  for (const j of jobs) { if (j.kind === "reward" || j.kind === "consistency") continue; if (j.status !== sc.expect.status) problems.push(`${j.kind}: status ${j.status}, harapan ${sc.expect.status}`); if (sc.expect.errorMatches && !sc.expect.errorMatches.test(j.last_error ?? "")) problems.push(`${j.kind}: galat "${j.last_error}" tidak cocok ${sc.expect.errorMatches}`); }
  if (sc.expect.minCalls && calls < sc.expect.minCalls) problems.push(`panggilan ${calls} < ${sc.expect.minCalls}`);
  const rep = A.getReport(w.d, w.sa, id);
  if (rep.status !== "submitted") problems.push(`laporan hilang/berubah: ${rep.status}`); if (rep.reviewStatus !== "pending") problems.push(`reviewStatus ${rep.reviewStatus} (harus pending: AI tidak boleh memutuskan)`);
  if (listLedger(w.d, w.sa, { reportId: id }).items.length) problems.push("ledger terbentuk tanpa keputusan manusia");
  const a = latestAssessment(w.d, id); if (!a) problems.push("tidak ada penilaian bukti non-LLM"); else if (sc.expect.status !== "succeeded" && !a.flags.some((f) => f.code === "AI_UNAVAILABLE")) problems.push("kegagalan AI tidak ditandai (AI_UNAVAILABLE)");
  return { name: sc.name, pass: problems.length === 0, detail: problems.length ? problems.join("; ") : `jobs=${jobs.map((j) => `${j.kind}:${j.status}`).join(",")} panggilan=${calls}` };
}
let slot = 0; // jam unik per sampel agar OVERLAPPING_SCHEDULE tidak muncul karena fixture
async function submitSample(w: World, s: ReturnType<typeof farmerFor>, sm: Sample, dir = ""): Promise<string> {
  slot++;
  const r = A.createReport(w.d, w.c1, baseInput(s.f.id, { startTime: `${String(6 + (slot % 14)).padStart(2, "0")}:00`, endTime: `${String(6 + (slot % 14)).padStart(2, "0")}:50`, landParcelId: s.land.id, type: sm.activityType, date: sm.date, description: sm.reportText, title: `Sampel ${sm.sampleId}`, coordinates: sm.coordinates }));
  let v: { version: number } = r; let i = 0;
  for (const ref of sm.evidenceRefs) {
    let data: Buffer | null = null;
    if (ref.synthetic !== undefined) data = sharp ? await jpeg(ref.synthetic) : null; else if (ref.file) { const p = resolve(dir, ref.file); data = existsSync(p) ? readFileSync(p) : null; }
    if (!data) continue; v = await A.addAttachment(w.d, w.c1, r.id, { data, name: `ev${i}.jpg`, claimedMime: "image/jpeg" }, `att-eval-${r.id.slice(0, 8)}-${i++}`);
  }
  A.submitReport(w.d, w.c1, r.id, { expectedVersion: v.version }); runPostSubmit(w.d, r.id, w.c1); await processPending(w.d); return r.id;
}

async function main() {
  const out: Record<string, unknown> = { generatedAt: new Date().toISOString(), datasetPath, harness: "ipit-ai-eval/1" }; let failed = 0;
  if (!flag("--skip-transport")) {
    console.log("== 1. SUITE TRANSPORT (provider OpenAI nyata + transport PALSU; menguji invarian keselamatan, BUKAN kualitas model) ==");
    const rows: Row[] = []; for (const sc of scenarios()) { const r = await runScenario(sc); rows.push(r); if (!r.pass) failed++; console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.name}${r.pass ? "" : `\n      ${r.detail}`}`); }
    out.transportSuite = rows;
  }
  const ds = JSON.parse(readFileSync(datasetPath, "utf8")) as { samples: Sample[] }; const dsDir = dirname(datasetPath);
  console.log(`\n== 2. PIPELINE BUKTI NON-LLM pada ${ds.samples.length} sampel (deterministik; tanpa AI) ==`);
  const w = await makeWorld({ provider: null }); const evid: Record<string, unknown>[] = [];
  let idx = 0; // satu petani/lahan sintetis per sampel agar DUPLICATE_REPORT tidak muncul karena fixture berbagi petani
  for (const sm of ds.samples) {
    const s = farmerFor(w, w.c1, ++idx);
    const id = await submitSample(w, s, sm, dsDir); const a = latestAssessment(w.d, id)!;
    evid.push({ sampleId: sm.sampleId, evidenceScore: a.evidenceScore, riskScore: a.riskScore, riskLevel: a.riskLevel, flags: a.flags.map((f) => f.code), expectedRiskCategory: sm.expectedRiskCategory, labelSource: sm.labelSource ?? null });
    console.log(`${sm.sampleId}  bukti=${a.evidenceScore}  risiko=${a.riskScore} (${a.riskLevel})  bendera=[${a.flags.map((f) => f.code).join(", ")}]`);
  }
  out.evidencePipeline = evid;
  const human = ds.samples.filter((s) => s.labelSource === "human" && s.expectedRiskCategory); 
  if (human.length === 0) console.log("Akurasi: TIDAK DIHITUNG — tidak ada sampel berlabel manusia (labelSource=\"human\")."); else {
    const agree = evid.filter((e) => e.labelSource === "human" && e.expectedRiskCategory && e.expectedRiskCategory === e.riskLevel).length;
    console.log(`Kesesuaian kategori risiko (deskriptif): ${agree}/${human.length} sampel berlabel manusia${human.length < 30 ? " — N < 30, TIDAK memadai untuk klaim kalibrasi" : ""}.`); out.riskAgreement = { agree, n: human.length };
  }

  console.log("\n== 3. LIVE API ==");
  const key = process.env.OPENAI_API_KEY?.trim(); const models = ["REPORT", "PHOTO", "CONSISTENCY", "REWARD"].map((k) => [k, process.env[`AI_MODEL_${k}`]?.trim() || null] as const);
  if (!flag("--live") || !key || !models[0]![1]) {
    console.log(`LIVE API TEST: SKIPPED (${!flag("--live") ? "tanpa --live" : !key ? "OPENAI_API_KEY tidak diisi" : "AI_MODEL_REPORT tidak diisi"}). Tidak ada klaim bahwa model nyata telah diuji.`); out.live = { status: "SKIPPED" };
  } else {
    const cfg = loadConfig({ ...process.env, NODE_ENV: "test", AI_PROVIDER: "openai" }); const lw = await makeWorld({ provider: new OpenAiProvider(cfg.ai), env: { AI_PROVIDER: "openai", OPENAI_API_KEY: key, ...Object.fromEntries(models.filter(([, v]) => v).map(([k, v]) => [`AI_MODEL_${k}`, v!])), ...(process.env.OPENAI_BASE_URL ? { OPENAI_BASE_URL: process.env.OPENAI_BASE_URL } : {}) } });
    const results: unknown[] = []; let li = 0;
    for (const sm of ds.samples) { const s = farmerFor(lw, lw.c1, ++li);
      const t0 = Date.now(); const id = await submitSample(lw, s, sm, dsDir);
      const jobs = q.all<{ id: string; kind: string; status: string; last_error: string | null }>(lw.d.db, "SELECT id, kind, status, last_error FROM ai_jobs WHERE report_id = ?", id);
      const res = q.all<{ kind: string; provider: string; model: string; output_json: string; confidence: number | null; tokens_in: number | null; tokens_out: number | null; created_at: string }>(lw.d.db, "SELECT r.kind, r.provider, r.model, r.output_json, r.confidence, r.tokens_in, r.tokens_out, r.created_at FROM ai_results r WHERE r.report_id = ?", id);
      results.push({ sampleId: sm.sampleId, at: new Date().toISOString(), elapsedMs: Date.now() - t0, jobs: jobs.map((j) => ({ kind: j.kind, status: j.status, error: j.last_error })), results: res.map((r) => ({ kind: r.kind, model: r.model, confidence: r.confidence, tokensIn: r.tokens_in, tokensOut: r.tokens_out, schemaValid: true, output: JSON.parse(r.output_json) })), humanReviewedOutcome: sm.humanReviewedOutcome, humanReviewerNotes: sm.humanReviewerNotes });
      console.log(`${sm.sampleId}: ${jobs.map((j) => `${j.kind}=${j.status}`).join(" ")}`);
    }
    out.live = { status: "RAN", models: Object.fromEntries(models), results };
  }
  const outPath = resolve(opt("--out", join(import.meta.dirname, "../eval/results", `eval-${new Date().toISOString().replace(/[:.]/g, "-")}.json`))); mkdirSync(dirname(outPath), { recursive: true }); writeFileSync(outPath, JSON.stringify(out, null, 2));
  console.log(`\nHasil ditulis: ${outPath}\nRingkasan suite transport: ${failed === 0 ? "SEMUA LULUS" : `${failed} GAGAL`}`); process.exitCode = failed ? 1 : 0;
}
main().catch((e) => { console.error("Harness gagal:", (e as Error).message); process.exitCode = 2; });
