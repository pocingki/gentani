// Abstraksi provider AI. Model TIDAK di-hardcode: dibaca dari konfigurasi per task.
import type { Config, AiTask } from "../config";
import { log } from "../log";

export type AiImage = { mime: string; base64: string };
export type AiRequest = {
  task: AiTask; model: string; system: string; user: string; images?: AiImage[];
  schemaName: string; jsonSchema: Record<string, unknown>; timeoutMs: number;
  /** Alamat API + kunci per kanal (Pengaturan AI). Tanpa ini dipakai OPENAI_BASE_URL/OPENAI_API_KEY dari env. */
  endpoint?: { baseUrl: string; apiKey: string };
  /** Override per permintaan (mis. uji koneksi: tanpa retry & batas token kecil agar biaya minimal). */
  maxRetries?: number; maxTokens?: number;
};
export type AiResponse = { json: unknown; rawText: string; model: string; inputTokens: number | null; outputTokens: number | null; latencyMs: number; attempts: number; requestId?: string | null };
export type AiErrorKind = "timeout" | "rate_limit" | "http" | "network" | "invalid_json" | "refusal" | "not_configured";
export class AiError extends Error {
  /** code = kode galat penyedia/gateway (mis. Helipod: insufficient_balance, key_spend_limit_reached, model_retired); requestId = header x-request-id. */
  constructor(public kind: AiErrorKind, message: string, public status?: number, public attempts = 1, public code: string | null = null, public requestId: string | null = null) { super(message); }
}
export interface AiProvider { readonly name: string; complete(req: AiRequest): Promise<AiResponse>; }

export type Transport = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{ status: number; headers: { get(n: string): string | null }; text(): Promise<string> }>;

/**
 * Skema untuk mode `strict`: dokumentasi OpenAI (Structured Outputs → Supported schemas) tidak mendaftarkan `maxLength` untuk string,
 * jadi dibuang dari skema yang DIKIRIM. Batas panjang tetap ditegakkan oleh validator lokal terhadap keluaran. (Belum diuji dengan API live.)
 */
export function strictSchema<T>(s: T): T {
  if (Array.isArray(s)) return s.map(strictSchema) as T;
  if (s && typeof s === "object") return Object.fromEntries(Object.entries(s as Record<string, unknown>).filter(([k]) => k !== "maxLength").map(([k, v]) => [k, strictSchema(v)])) as T;
  return s;
}
/** Galat format OpenAI `{error:{message,type,code}}` atau Anthropic `{type:"error",error:{type,message}}` → kode + pesan (tanpa isi prompt). */
export function gatewayError(text: string): { code: string | null; message: string | null } {
  try {
    const e = (JSON.parse(text) as { error?: { code?: unknown; type?: unknown; message?: unknown } }).error;
    const code = typeof e?.code === "string" ? e.code : typeof e?.type === "string" ? e.type : null;
    return { code, message: typeof e?.message === "string" ? e.message.slice(0, 300) : null };
  } catch { return { code: null, message: null }; }
}

/** Mode format respons, dicoba berurutan: gateway/model yang tidak mendukung json_schema strict menolak dengan HTTP 400. */
export type JsonMode = "json_schema" | "json_object" | "prompt";
const MODES: JsonMode[] = ["json_schema", "json_object", "prompt"];
/** Mode yang terbukti berhasil per (alamat API, model) — dalam memori proses. */
const modeCache = new Map<string, JsonMode>();
export const resetJsonModeCache = () => modeCache.clear();
/** Ambil JSON dari teks model (mode "prompt"): buang pagar ```json bila ada, lalu objek {...} pertama..terakhir. */
export function extractJson(raw: string): unknown {
  const t = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try { return JSON.parse(t); } catch { /* lanjut */ }
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a >= 0 && b > a) return JSON.parse(t.slice(a, b + 1));
  throw new Error("bukan JSON");
}
/**
 * Provider kompatibel-OpenAI (Chat Completions): OpenAI, gateway/aggregator (mis. helipod, OpenRouter) dan penyedia lain yang memakai format sama.
 * Structured outputs bila didukung; bila ditolak (HTTP 400) turun ke json_object lalu ke instruksi di prompt — keluaran SELALU divalidasi lokal.
 * Timeout, retry (429/5xx/jaringan/timeout) dengan backoff, hormati Retry-After.
 */
export class OpenAiProvider implements AiProvider {
  readonly name = "openai";
  constructor(private cfg: Config["ai"], private transport: Transport = (u, i) => fetch(u, i) as never, private sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))) {}
  async complete(req: AiRequest): Promise<AiResponse> {
    const baseUrl = (req.endpoint?.baseUrl ?? this.cfg.baseUrl).replace(/\/$/, ""); const apiKey = req.endpoint?.apiKey ?? this.cfg.apiKey;
    if (!apiKey) throw new AiError("not_configured", "API key AI belum diatur (Pengaturan AI).");
    const key = `${baseUrl}|${req.model}`; const start = modeCache.get(key);
    const order = start ? [start, ...MODES.filter((m) => m !== start)] : MODES;
    let last: unknown = null;
    for (const mode of order) {
      try { const r = await this.once(req, baseUrl, apiKey, mode); modeCache.set(key, mode); return r; }
      catch (e) { last = e; if (!(e instanceof AiError && e.kind === "http" && e.status === 400)) throw e; }
    }
    throw last;
  }
  private async once(req: AiRequest, baseUrl: string, apiKey: string, mode: JsonMode): Promise<AiResponse> {
    const content: unknown[] = [{ type: "text", text: req.user }];
    for (const im of req.images ?? []) content.push({ type: "image_url", image_url: { url: `data:${im.mime};base64,${im.base64}` } });
    const system = mode === "json_schema" ? req.system : `${req.system}\n\nKeluarkan SATU objek JSON saja (tanpa teks lain, tanpa markdown) yang memenuhi JSON Schema berikut:\n${JSON.stringify(req.jsonSchema)}`;
    const body = JSON.stringify({
      model: req.model,
      // Model penalaran memakai token keluaran untuk berpikir; tanpa batas yang cukup jawaban bisa kosong (gateway memberi batas bawaan bila tidak dikirim).
      max_tokens: req.maxTokens ?? this.cfg.maxTokens,
      messages: [{ role: "system", content: system }, { role: "user", content }],
      ...(mode === "json_schema" ? { response_format: { type: "json_schema", json_schema: { name: req.schemaName, strict: true, schema: strictSchema(req.jsonSchema) } } }
        : mode === "json_object" ? { response_format: { type: "json_object" } } : {}),
    });
    const started = Date.now(); let lastErr: AiError | null = null;
    const max = Math.max(0, req.maxRetries ?? this.cfg.maxRetries);
    for (let attempt = 1; attempt <= max + 1; attempt++) {
      const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), req.timeoutMs);
      try {
        const res = await this.transport(`${baseUrl}/chat/completions`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` }, body, signal: ctl.signal });
        const text = await res.text();
        const requestId = res.headers.get("x-request-id");
        // Hanya metadata (tanpa isi prompt/jawaban): memudahkan penelusuran ke penyedia/gateway.
        log(res.status >= 400 ? "warn" : "info", "ai-request", { requestId, model: req.model, task: req.task, status: res.status, mode, attempt, ms: Date.now() - started });
        if (res.status === 429 || res.status >= 500) {
          const ra = Number(res.headers.get("retry-after")); const g = gatewayError(text);
          lastErr = new AiError(res.status === 429 ? "rate_limit" : "http", `Provider mengembalikan HTTP ${res.status}${g.code ? ` (${g.code})` : ""}`, res.status, attempt, g.code, requestId);
          if (attempt <= max) { await this.sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra * 1000, 30000) : Math.min(500 * 2 ** (attempt - 1), 8000)); continue; }
          throw lastErr;
        }
        if (res.status >= 400) { const g = gatewayError(text); throw new AiError("http", `Provider menolak permintaan (HTTP ${res.status}${g.code ? ` ${g.code}` : ""})${g.message ? `: ${g.message}` : ""}`, res.status, attempt, g.code, requestId); }
        let parsed: { choices?: { message?: { content?: string; refusal?: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number }; model?: string };
        try { parsed = JSON.parse(text); } catch { throw new AiError("invalid_json", "Respons provider bukan JSON.", res.status, attempt); }
        const msg = parsed.choices?.[0]?.message;
        if (msg?.refusal) throw new AiError("refusal", "Provider menolak menjawab.", res.status, attempt);
        const raw = msg?.content ?? "";
        let json: unknown; try { json = mode === "json_schema" ? JSON.parse(raw) : extractJson(raw); } catch { throw new AiError("invalid_json", "Keluaran model bukan JSON valid.", res.status, attempt); }
        return { json, rawText: raw, model: parsed.model ?? req.model, inputTokens: parsed.usage?.prompt_tokens ?? null, outputTokens: parsed.usage?.completion_tokens ?? null, latencyMs: Date.now() - started, attempts: attempt, requestId };
      } catch (e) {
        if (e instanceof AiError) { if (e.kind === "rate_limit" || (e.kind === "http" && (e.status ?? 0) >= 500)) { if (attempt > max) throw e; continue; } throw e; }
        const aborted = (e as { name?: string }).name === "AbortError";
        lastErr = new AiError(aborted ? "timeout" : "network", aborted ? `Timeout setelah ${req.timeoutMs} ms` : `Kesalahan jaringan: ${(e as Error).message}`, undefined, attempt);
        if (attempt > max) throw lastErr;
        await this.sleep(Math.min(500 * 2 ** (attempt - 1), 8000));
      } finally { clearTimeout(timer); }
    }
    throw lastErr ?? new AiError("network", "Gagal tanpa sebab diketahui.");
  }
}

/** Provider palsu DETERMINISTIK untuk tes/dev lokal. Dilarang di produksi (config). Keluaran ditandai model "fake". */
export class ScriptedProvider implements AiProvider {
  readonly name = "fake";
  calls: AiRequest[] = [];
  constructor(private handler: (req: AiRequest) => unknown | Promise<unknown>) {}
  async complete(req: AiRequest): Promise<AiResponse> {
    this.calls.push(req);
    const out = await this.handler(req);
    return { json: out, rawText: JSON.stringify(out), model: "fake", inputTokens: 0, outputTokens: 0, latencyMs: 0, attempts: 1 };
  }
}
