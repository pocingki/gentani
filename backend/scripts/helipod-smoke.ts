// Uji koneksi Helipod AI Gateway memakai provider aplikasi yang sama (OpenAI-compatible, /v1/chat/completions).
// Kunci dibaca dari env HELIPOD_AI_KEY (tidak pernah dicetak). Model: argumen pertama atau HELIPOD_AI_MODEL, bawaan deepseek-v4.1-flash.
// Pakai:  HELIPOD_AI_KEY=hel_ai_... npm run ai:helipod [-- <model>]
// Untuk aplikasi berjalan, kunci diisi Super Admin di halaman Pengaturan AI (bukan env).
import { loadConfig } from "../src/config";
import { AiError, OpenAiProvider } from "../src/ai/provider";

const key = process.env.HELIPOD_AI_KEY?.trim();
if (!key) { console.error("HELIPOD_AI_KEY belum diisi di environment."); process.exit(2); }
const model = process.argv[2] || process.env.HELIPOD_AI_MODEL || "deepseek-v4.1-flash";
const baseUrl = process.env.HELIPOD_AI_BASE_URL || "https://ai.helipod.io/v1";
const cfg = loadConfig({ NODE_ENV: "test", AI_PROVIDER: "none", AI_MAX_TOKENS: process.env.AI_MAX_TOKENS ?? "4000" }).ai;
const prov = new OpenAiProvider({ ...cfg, maxRetries: 1 });
const schema = { type: "object", properties: { ok: { type: "boolean" }, note: { type: "string" } }, required: ["ok", "note"], additionalProperties: false };
try {
  const r = await prov.complete({ task: "report", model, system: "Anda sedang diuji koneksinya. Jawab JSON saja.", user: "Isi ok=true dan note berisi sapaan singkat dalam bahasa Indonesia.",
    schemaName: "connection_test", jsonSchema: schema, timeoutMs: 60_000, endpoint: { baseUrl, apiKey: key } });
  console.log(JSON.stringify({ ok: true, model: r.model, requestId: r.requestId ?? null, latencyMs: r.latencyMs, inputTokens: r.inputTokens, outputTokens: r.outputTokens, answer: r.json }, null, 2));
} catch (e) {
  const x = e instanceof AiError ? { kind: e.kind, status: e.status ?? null, code: e.code, requestId: e.requestId, message: e.message } : { message: (e as Error).message };
  console.error(JSON.stringify({ ok: false, ...x }, null, 2)); process.exitCode = 1;
}
