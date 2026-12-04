// Abstraksi provider AI. Model TIDAK di-hardcode: dibaca dari konfigurasi per task.
import Anthropic from "@anthropic-ai/sdk";
import type { Config, AiTask } from "../config";

/** Lampiran untuk model: gambar (jpeg/png) atau PDF (hanya provider anthropic yang mengirim PDF). */
export type AiImage = { mime: string; base64: string };
export type AiRequest = {
  task: AiTask; model: string; system: string; user: string; images?: AiImage[];
  schemaName: string; jsonSchema: Record<string, unknown>; timeoutMs: number;
};
export type AiResponse = { json: unknown; rawText: string; model: string; inputTokens: number | null; outputTokens: number | null; latencyMs: number; attempts: number };
export type AiErrorKind = "timeout" | "rate_limit" | "http" | "network" | "invalid_json" | "refusal" | "not_configured";
export class AiError extends Error {
  constructor(public kind: AiErrorKind, message: string, public status?: number, public attempts = 1) { super(message); }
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
/** Provider OpenAI (Chat Completions, structured outputs). Timeout, retry (429/5xx/jaringan/timeout) dengan backoff, hormati Retry-After. */
export class OpenAiProvider implements AiProvider {
  readonly name = "openai";
  constructor(private cfg: Config["ai"], private transport: Transport = (u, i) => fetch(u, i) as never, private sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))) {}
  async complete(req: AiRequest): Promise<AiResponse> {
    if (!this.cfg.apiKey) throw new AiError("not_configured", "OPENAI_API_KEY belum diatur.");
    const content: unknown[] = [{ type: "text", text: req.user }];
    for (const im of req.images ?? []) content.push({ type: "image_url", image_url: { url: `data:${im.mime};base64,${im.base64}` } });
    const body = JSON.stringify({
      model: req.model,
      messages: [{ role: "system", content: req.system }, { role: "user", content }],
      response_format: { type: "json_schema", json_schema: { name: req.schemaName, strict: true, schema: strictSchema(req.jsonSchema) } },
    });
    const started = Date.now(); let lastErr: AiError | null = null;
    const max = Math.max(0, this.cfg.maxRetries);
    for (let attempt = 1; attempt <= max + 1; attempt++) {
      const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), req.timeoutMs);
      try {
        const res = await this.transport(`${this.cfg.baseUrl}/chat/completions`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${this.cfg.apiKey}` }, body, signal: ctl.signal });
        const text = await res.text();
        if (res.status === 429 || res.status >= 500) {
          const ra = Number(res.headers.get("retry-after"));
          lastErr = new AiError(res.status === 429 ? "rate_limit" : "http", `Provider mengembalikan HTTP ${res.status}`, res.status, attempt);
          if (attempt <= max) { await this.sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra * 1000, 30000) : Math.min(500 * 2 ** (attempt - 1), 8000)); continue; }
          throw lastErr;
        }
        if (res.status >= 400) throw new AiError("http", `Provider menolak permintaan (HTTP ${res.status})`, res.status, attempt);
        let parsed: { choices?: { message?: { content?: string; refusal?: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number }; model?: string };
        try { parsed = JSON.parse(text); } catch { throw new AiError("invalid_json", "Respons provider bukan JSON.", res.status, attempt); }
        const msg = parsed.choices?.[0]?.message;
        if (msg?.refusal) throw new AiError("refusal", "Provider menolak menjawab.", res.status, attempt);
        const raw = msg?.content ?? "";
        let json: unknown; try { json = JSON.parse(raw); } catch { throw new AiError("invalid_json", "Keluaran model bukan JSON valid.", res.status, attempt); }
        return { json, rawText: raw, model: parsed.model ?? req.model, inputTokens: parsed.usage?.prompt_tokens ?? null, outputTokens: parsed.usage?.completion_tokens ?? null, latencyMs: Date.now() - started, attempts: attempt };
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

/**
 * Skema untuk structured outputs Claude: batas numerik/panjang (maxLength, minimum, maximum, maxItems) dibuang dari skema yang DIKIRIM;
 * batas tetap ditegakkan validator lokal (validateAgainst) terhadap keluaran.
 */
export function claudeSchema<T>(s: T): T {
  if (Array.isArray(s)) return s.map(claudeSchema) as T;
  if (s && typeof s === "object") return Object.fromEntries(Object.entries(s as Record<string, unknown>).filter(([k]) => !["maxLength", "minimum", "maximum", "maxItems"].includes(k)).map(([k, v]) => [k, claudeSchema(v)])) as T;
  return s;
}
type ClaudeMediaType = "image/jpeg" | "image/png" | "image/gif" | "image/webp";
/**
 * Provider Anthropic (Claude) lewat SDK resmi @anthropic-ai/sdk: Messages API + structured outputs (output_config.format json_schema).
 * Retry/timeout ditangani SDK (maxRetries, timeout). Penolakan model (stop_reason "refusal") → AiError "refusal" (tinjauan manual);
 * fallback sisi server diaktifkan (fallbacks "default") agar penolakan keliru dicoba ulang pada model cadangan.
 */
export class AnthropicProvider implements AiProvider {
  readonly name = "anthropic";
  private client: Anthropic | null;
  constructor(private cfg: Config["ai"], opts: { fetch?: typeof fetch } = {}) {
    this.client = cfg.apiKey ? new Anthropic({ apiKey: cfg.apiKey, maxRetries: Math.max(0, cfg.maxRetries), timeout: cfg.timeoutMs, ...(opts.fetch ? { fetch: opts.fetch } : {}) }) : null;
  }
  async complete(req: AiRequest): Promise<AiResponse> {
    if (!this.client) throw new AiError("not_configured", "ANTHROPIC_API_KEY belum diatur.");
    const content: Anthropic.Beta.BetaContentBlockParam[] = [];
    for (const im of req.images ?? []) {
      if (im.mime === "application/pdf") content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: im.base64 } });
      else content.push({ type: "image", source: { type: "base64", media_type: im.mime as ClaudeMediaType, data: im.base64 } });
    }
    content.push({ type: "text", text: req.user });
    const started = Date.now();
    let res: Anthropic.Beta.BetaMessage;
    try {
      res = await this.client.beta.messages.create({
        model: req.model,
        max_tokens: 16000,
        system: req.system,
        messages: [{ role: "user", content }],
        output_config: { effort: "medium", format: { type: "json_schema", schema: claudeSchema(req.jsonSchema) } },
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
      }, { timeout: req.timeoutMs });
    } catch (e) {
      if (e instanceof Anthropic.APIConnectionTimeoutError) throw new AiError("timeout", `Timeout setelah ${req.timeoutMs} ms`);
      if (e instanceof Anthropic.APIConnectionError) throw new AiError("network", `Kesalahan jaringan: ${e.message}`);
      if (e instanceof Anthropic.RateLimitError) throw new AiError("rate_limit", "Provider membatasi laju (HTTP 429).", 429);
      if (e instanceof Anthropic.APIError) throw new AiError("http", `Provider menolak permintaan (HTTP ${e.status ?? "?"})`, e.status ?? undefined);
      throw e;
    }
    if (res.stop_reason === "refusal") throw new AiError("refusal", "Model menolak menjawab.");
    if (res.stop_reason === "max_tokens") throw new AiError("invalid_json", "Keluaran model terpotong (max_tokens).");
    const raw = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    let json: unknown; try { json = JSON.parse(raw); } catch { throw new AiError("invalid_json", "Keluaran model bukan JSON valid."); }
    return { json, rawText: raw, model: res.model, inputTokens: res.usage.input_tokens ?? null, outputTokens: res.usage.output_tokens ?? null, latencyMs: Date.now() - started, attempts: 1 };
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
