// PENGATURAN AI LEWAT APLIKASI (Super Admin) — keputusan pemilik 2026-12-06: AI selalu aktif, konfigurasi sederhana,
// kanal TEKS dan GAMBAR terpisah dengan API key masing-masing. Penyedia: kompatibel-OpenAI (alamat API + API key + nama model).
// Tidak ada sakelar mati: AI berjalan otomatis untuk setiap kanal yang sudah lengkap. Env (OPENAI_API_KEY/AI_MODEL_*) hanya cadangan.
// API key disimpan terenkripsi (keyring, AAD per kanal); tidak pernah dikembalikan ke klien — hanya 4 karakter terakhir.
import type { Deps } from "../types";
import { q, tx } from "../db";
import { audit } from "../audit";
import { bad } from "../http";
import { require_, type User } from "../auth";
import { AiError } from "./provider";
import { log } from "../log";
const hostOf = (u: string) => { try { return new URL(u).host; } catch { return "?"; } };

export type Channel = "text" | "image";
export const CHANNELS: Channel[] = ["text", "image"];
/** Kanal per jenis agen: hanya analisis foto yang memakai kanal gambar. */
export const channelOf = (kind: string): Channel => (kind === "photo" ? "image" : "text");
export const CHANNEL_LABEL: Record<Channel, string> = { text: "AI Teks", image: "AI Gambar" };
/** Empat agen (istilah pemilik) dan kanal yang dipakai — untuk ditampilkan di halaman pengaturan. */
export const AGENTS = [
  { id: "farmer-data", name: "Agen Data Petani", channel: "text" as Channel, does: "Memeriksa kelengkapan & konsistensi data petani, indikasi data ganda, rekomendasi koreksi." },
  { id: "field-activity", name: "Agen Aktivitas Lapangan", channel: "text" as Channel, does: "Membaca laporan, mengategorikan aktivitas, menandai laporan janggal, meringkas perkembangan petani." },
  { id: "evidence", name: "Agen Verifikasi Bukti", channel: "image" as Channel, does: "Menganalisis foto (kanal gambar) lalu mencocokkan foto, GPS, waktu, dan uraian (kanal teks). Memberi skor, alasan, dan tanda." },
  { id: "reward", name: "Agen Kelayakan Reward", channel: "text" as Channel, does: "Menyusun rekomendasi layak / perlu dokumentasi / perlu pemeriksaan beserta alasannya." },
];

type Row = { channel: Channel; base_url: string; model: string; api_key_enc: string | null; key_hint: string | null; updated_by: string | null; updated_at: string };
const aad = (ch: Channel) => `ai_settings.api_key:${ch}`;
export type ResolvedChannel = { baseUrl: string; apiKey: string | null; model: string; source: "aplikasi" | "env" };

/** Konfigurasi efektif satu kanal: dari Pengaturan AI; bila belum ada, cadangan env. null = belum lengkap. */
export function resolveChannel(d: Pick<Deps, "db" | "cfg">, ch: Channel): ResolvedChannel | null {
  const r = q.one<Row>(d.db, "SELECT * FROM ai_settings WHERE channel = ?", ch);
  if (r) {
    let apiKey: string | null = null;
    try { apiKey = r.api_key_enc ? d.cfg.keyring.decryptField(r.api_key_enc, aad(ch)) : null; } catch { apiKey = null; } // kunci enkripsi diganti → simpan ulang
    return apiKey && r.model ? { baseUrl: r.base_url, apiKey, model: r.model, source: "aplikasi" } : null;
  }
  const model = ch === "image" ? d.cfg.ai.models.photo : d.cfg.ai.models.report;
  const okKey = d.cfg.ai.apiKey || d.cfg.ai.provider === "fake";
  return model && okKey && d.cfg.ai.provider !== "none" ? { baseUrl: d.cfg.ai.baseUrl, apiKey: d.cfg.ai.apiKey, model, source: "env" } : null;
}
/** Model per jenis agen: env per-task (AI_MODEL_CONSISTENCY, dst.) hanya dipakai bila kanal berasal dari env. */
export function modelFor(d: Pick<Deps, "db" | "cfg">, kind: string): { ch: ResolvedChannel; model: string } | null {
  const ch = resolveChannel(d, channelOf(kind)); if (!ch) return null;
  const envModel = (d.cfg.ai.models as Record<string, string | null>)[kind === "farmer" || kind === "progress" ? "report" : kind];
  return { ch, model: ch.source === "env" && envModel ? envModel : ch.model };
}

function isUrl(s: string, prod: boolean) {
  try { const u = new URL(s); return u.protocol === "https:" || (!prod && u.protocol === "http:"); } catch { return false; }
}
const userName = (d: Pick<Deps, "db">, id: string | null) => (id ? q.one<{ name: string }>(d.db, "SELECT name FROM users WHERE id = ?", id)?.name ?? "—" : null);

export function aiSettingsView(d: Deps, user: User | null) {
  require_(user, "ai:manage");
  const since = new Date(d.now().getTime() - 7 * 86_400_000).toISOString();
  const stat = (kinds: string[]) => {
    const rows = q.all<{ status: string; n: number }>(d.db, `SELECT status, COUNT(*) AS n FROM ai_jobs WHERE created_at >= ? AND kind IN (${kinds.map(() => "?").join(",")}) GROUP BY status`, since, ...kinds);
    const g = (s: string) => rows.find((r) => r.status === s)?.n ?? 0; return { succeeded: g("succeeded"), failed: g("failed"), unavailable: g("unavailable"), queued: g("queued") + g("running") };
  };
  const lastErr = (kinds: string[]) => q.one<{ last_error: string | null; finished_at: string | null }>(d.db, `SELECT last_error, finished_at FROM ai_jobs WHERE status = 'failed' AND kind IN (${kinds.map(() => "?").join(",")}) ORDER BY finished_at DESC LIMIT 1`, ...kinds);
  return {
    channels: CHANNELS.map((ch) => {
      const r = q.one<Row>(d.db, "SELECT * FROM ai_settings WHERE channel = ?", ch); const eff = resolveChannel(d, ch);
      const kinds = ch === "image" ? ["photo"] : ["report", "consistency", "reward"];
      return { channel: ch, label: CHANNEL_LABEL[ch], active: !!eff, source: eff?.source ?? null, baseUrl: r?.base_url ?? (eff?.source === "env" ? eff.baseUrl : ""), model: r?.model ?? (eff?.source === "env" ? eff.model : ""),
        keyHint: r?.key_hint ?? null, keyStored: !!r?.api_key_enc, updatedBy: userName(d, r?.updated_by ?? null), updatedAt: r?.updated_at ?? null, last7Days: stat(kinds), lastError: lastErr(kinds) };
    }),
    agents: AGENTS,
  };
}

export function saveAiChannel(d: Deps, user: User | null, ch: string, b: Record<string, unknown>) {
  const u = require_(user, "ai:manage");
  if (!CHANNELS.includes(ch as Channel)) throw bad("Kanal tidak dikenal.", { channel: "text | image" });
  const c = ch as Channel; const e: Record<string, string> = {};
  const baseUrl = typeof b.baseUrl === "string" ? b.baseUrl.trim().replace(/\/+$/, "") : "";
  if (!isUrl(baseUrl, d.cfg.env === "production")) e.baseUrl = "Alamat API harus URL https:// (mis. https://api.penyedia.com/v1).";
  const model = typeof b.model === "string" ? b.model.trim() : "";
  if (!/^[\w.:/@+-]{1,120}$/.test(model)) e.model = "Nama model wajib (huruf/angka/titik/garis miring/tanda hubung, tanpa spasi).";
  const apiKey = typeof b.apiKey === "string" ? b.apiKey.trim() : "";
  const cur = q.one<Row>(d.db, "SELECT * FROM ai_settings WHERE channel = ?", c);
  if (apiKey && (apiKey.length < 8 || apiKey.length > 400 || /\s/.test(apiKey))) e.apiKey = "API key tidak valid (8–400 karakter, tanpa spasi).";
  if (!apiKey && !cur?.api_key_enc) e.apiKey = "API key wajib diisi.";
  if (Object.keys(e).length) throw bad("Pengaturan AI belum valid.", e);
  const now = d.now().toISOString();
  tx(d.db, () => {
    const enc = apiKey ? d.cfg.keyring.encryptField(apiKey, aad(c)) : cur!.api_key_enc; const hint = apiKey ? apiKey.slice(-4) : cur!.key_hint;
    q.run(d.db, `INSERT INTO ai_settings(channel,base_url,model,api_key_enc,key_hint,updated_by,updated_at) VALUES (?,?,?,?,?,?,?)
      ON CONFLICT(channel) DO UPDATE SET base_url=excluded.base_url, model=excluded.model, api_key_enc=excluded.api_key_enc, key_hint=excluded.key_hint, updated_by=excluded.updated_by, updated_at=excluded.updated_at`, c, baseUrl, model, enc, hint, u.id, now);
    // Tanpa nilai API key di audit — hanya fakta bahwa kunci diganti.
    audit(d.db, u, "ai.settings", "ai_settings", c, { baseUrl, model, keyChanged: !!apiKey }, d.now());
  });
  const requeued = requeueUnavailable(d, c);
  return { ...aiSettingsView(d, u), requeued };
}

/** Setelah kanal diaktifkan: pekerjaan AI yang tadinya "tidak tersedia" (laporan versi terkini yang belum diputus) diantre ulang otomatis. */
export function requeueUnavailable(d: Deps, ch: Channel): number {
  if (!resolveChannel(d, ch)) return 0;
  const kinds = ch === "image" ? ["photo"] : ["report"];
  const rows = q.all<{ id: string }>(d.db, `SELECT j.id FROM ai_jobs j JOIN activity_reports r ON r.id = j.report_id AND r.version = j.report_version
    WHERE j.status = 'unavailable' AND j.kind IN (${kinds.map(() => "?").join(",")}) AND r.review_status IN ('pending','needs-correction','escalated') AND r.status IN ('submitted','corrected')`, ...kinds);
  for (const r of rows) q.run(d.db, "UPDATE ai_jobs SET status='queued', attempts=0, last_error=NULL, finished_at=NULL, started_at=NULL WHERE id = ?", r.id);
  if (rows.length) audit(d.db, null, "ai.requeue", "ai_settings", ch, { jobs: rows.length }, d.now());
  // Tahap lanjutan (konsistensi/advisor) dibuat ulang oleh advance() setelah tahap-1 selesai; hapus yang lama berstatus tidak tersedia.
  if (rows.length && ch === "text") q.run(d.db, "DELETE FROM ai_jobs WHERE status = 'unavailable' AND kind IN ('consistency','reward') AND report_id IN (SELECT report_id FROM ai_jobs WHERE status = 'queued')");
  return rows.length;
}

// Gambar uji 32x32 PNG (hijau polos) untuk uji koneksi kanal gambar — sintetis, bukan data pengguna.
const TEST_PNG = "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAO0lEQVRIiWPQWGBDU8QwasGC0SCyGU1FGqMZzWa0qNAYLU0XjFY4GqNV5oLRVoXNaMNrwWjT0WZQt64BLZ4QPREGbjUAAAAASUVORK5CYII=";
export type TestStage = "reachable" | "auth" | "model" | "request" | "response";
export type StageStatus = "ok" | "fail" | "unknown";
const STAGE_LABEL: Record<TestStage, string> = { reachable: "Server penyedia terjangkau", auth: "API key diterima", model: "Model tersedia", request: "Permintaan berhasil", response: "Jawaban valid (JSON)" };
const STAGES = Object.keys(STAGE_LABEL) as TestStage[];
/** Memetakan hasil/galat uji koneksi ke tahap diagnosis: tahap sebelum titik gagal = ok, titik gagal = fail, sesudahnya = unknown. */
export function diagnoseStages(e: unknown): { stages: { key: TestStage; label: string; status: StageStatus }[]; failed: TestStage | null } {
  let failed: TestStage | null = null; const unknown = new Set<TestStage>();
  if (e) {
    const a = e instanceof AiError ? e : null; const st = a?.status ?? 0; const code = a?.code ?? "";
    if (!a || a.kind === "network") failed = "reachable";
    else if (a.kind === "timeout") { failed = "request"; unknown.add("auth"); unknown.add("model"); }
    else if (code === "invalid_api_key" || ((st === 401 || st === 403) && !["key_spend_limit_reached", "insufficient_balance"].includes(code))) failed = "auth";
    else if (code === "model_not_found" || code === "model_retired") failed = "model";
    else if (st === 404) { failed = "model"; unknown.add("auth"); } // alamat API ATAU model salah
    else if (a.kind === "invalid_json" || a.kind === "refusal") failed = "response";
    else { failed = "request"; if (code === "insufficient_balance" || code === "key_spend_limit_reached" || st >= 500) unknown.add("model"); }
  }
  const at = failed ? STAGES.indexOf(failed) : STAGES.length;
  return { failed, stages: STAGES.map((k, i) => ({ key: k, label: STAGE_LABEL[k], status: i < at ? (unknown.has(k) ? "unknown" : "ok") : i === at ? "fail" : "unknown" })) };
}

export async function testAiChannel(d: Deps, user: User | null, ch: string) {
  const u = require_(user, "ai:manage");
  if (!CHANNELS.includes(ch as Channel)) throw bad("Kanal tidak dikenal.", { channel: "text | image" });
  const c = ch as Channel; const eff = resolveChannel(d, c);
  if (!eff) return { ok: false, message: `${CHANNEL_LABEL[c]} belum lengkap: isi alamat API, nama model, dan API key lalu simpan.` };
  if (!d.provider) return { ok: false, message: "Penyedia AI tidak tersedia di server." };
  const schema = { type: "object", properties: { ok: { type: "boolean" }, note: { type: "string" } }, required: ["ok", "note"], additionalProperties: false };
  try {
    // Biaya minimal: SATU permintaan (tanpa retry), keluaran dibatasi. Model penalaran tetap diberi ruang berpikir secukupnya.
    const r = await d.provider.complete({ maxRetries: 0, maxTokens: Math.min(d.cfg.ai.maxTokens, 1024), task: c === "image" ? "photo" : "report", model: eff.model, system: "Anda sedang diuji koneksinya. Jawab JSON saja.", user: c === "image" ? "Sebutkan warna dominan gambar ini di 'note' dan isi ok=true." : "Isi ok=true dan note='siap'.",
      images: c === "image" ? [{ mime: "image/png", base64: TEST_PNG }] : undefined, schemaName: "connection_test", jsonSchema: schema, timeoutMs: Math.min(d.cfg.ai.timeoutMs, 30000), endpoint: eff.apiKey ? { baseUrl: eff.baseUrl, apiKey: eff.apiKey } : undefined });
    const real = d.provider.name !== "fake"; const host = hostOf(eff.baseUrl);
    const validJson = r.json !== null && typeof r.json === "object" && !Array.isArray(r.json);
    const diag = diagnoseStages(validJson ? null : new AiError("invalid_json", "Jawaban bukan objek JSON."));
    log(validJson ? "info" : "warn", "ai-connection-test", { channel: c, host, model: r.model, real, ok: validJson, failedStage: diag.failed, latencyMs: r.latencyMs, usageIn: r.inputTokens, usageOut: r.outputTokens, requestId: r.requestId ?? null });
    audit(d.db, u, "ai.settings.test", "ai_settings", c, { ok: validJson, real, model: r.model, latencyMs: r.latencyMs, requestId: r.requestId ?? null }, d.now());
    if (!validJson) return { ok: false, real, message: "Terhubung, tetapi jawaban model bukan objek JSON. Coba model lain.", model: r.model, latencyMs: r.latencyMs, stages: diag.stages, requestId: r.requestId ?? null };
    return { ok: true, real, message: `Terhubung. Model ${r.model} menjawab dalam ${(r.latencyMs / 1000).toFixed(1)} detik.`, model: r.model, latencyMs: r.latencyMs, stages: diag.stages, requestId: r.requestId ?? null,
      tokens: { input: r.inputTokens, output: r.outputTokens } };
  } catch (e) {
    const GW: Record<string, string> = {
      insufficient_balance: "Saldo AI di penyedia habis. Isi ulang saldo lalu coba lagi.",
      key_spend_limit_reached: "API key sudah mencapai batas pengeluaran bulanannya. Naikkan batas atau pakai key lain.",
      model_not_found: "Nama model tidak dikenal atau tidak diizinkan untuk API key ini.",
      model_retired: `Model sudah dihentikan penyedia${e instanceof AiError && e.message.includes(": ") ? ` — ${e.message.split(": ").slice(1).join(": ")}` : ""}. Ganti nama model.`,
      invalid_api_key: "API key ditolak penyedia. Periksa API key.",
    };
    const m = e instanceof AiError && e.code && GW[e.code] ? GW[e.code]! : e instanceof AiError ? (e.status === 401 || e.status === 403 ? "API key ditolak penyedia (401/403). Periksa API key." : e.status === 404 ? "Alamat API atau nama model tidak ditemukan (404)." : e.kind === "timeout" ? "Penyedia tidak menjawab (timeout)." : e.kind === "network" ? "Tidak dapat menghubungi alamat API." : e.kind === "invalid_json" ? "Terhubung, tetapi model tidak menjawab dalam format JSON. Coba model lain." : `Gagal: ${e.message}`) : `Gagal: ${(e as Error).message}`;
    const diag = diagnoseStages(e); const real = d.provider.name !== "fake"; const ae = e instanceof AiError ? e : null;
    // Hanya metadata: tanpa API key, tanpa isi prompt/jawaban.
    log("warn", "ai-connection-test", { channel: c, host: hostOf(eff.baseUrl), model: eff.model, real, ok: false, failedStage: diag.failed, kind: ae?.kind ?? "unknown", status: ae?.status ?? null, gatewayError: ae?.code ?? null, requestId: ae?.requestId ?? null });
    audit(d.db, u, "ai.settings.test", "ai_settings", c, { ok: false, real, error: m, failedStage: diag.failed, requestId: ae?.requestId ?? null }, d.now());
    return { ok: false, real, message: m, stages: diag.stages, requestId: ae?.requestId ?? null };
  }
}
