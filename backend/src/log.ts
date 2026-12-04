// Logging terstruktur. LOG_FORMAT=json (default produksi) → satu objek JSON per baris (mudah dikumpulkan journald/Loki/CloudWatch);
// LOG_FORMAT=text (default dev/test) → "[event] k=v". Kunci bernama sensitif DIREDAKSI otomatis; isi permintaan tidak pernah dicatat.
export type Level = "debug" | "info" | "warn" | "error";
export type LogFormat = "json" | "text";

const SENSITIVE_KEY = /pass(word)?|token|secret|otp|^code$|recovery|nik|authorization|cookie|api[-_]?key|enc[-_]?key|hmac|qr|otpauth|session/i;
const MAX_STR = 500;

export function resolveLogFormat(env: Record<string, string | undefined> = process.env): LogFormat {
  const v = env.LOG_FORMAT?.trim().toLowerCase();
  if (v === "json" || v === "text") return v;
  return env.NODE_ENV === "production" ? "json" : "text";
}
/** Membersihkan bidang log: kunci sensitif → "[REDACTED]", string dipotong, nilai bersarang diratakan ke JSON pendek. */
export function sanitize(fields: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (v === undefined) continue;
    if (SENSITIVE_KEY.test(k)) { out[k] = "[REDACTED]"; continue; }
    if (typeof v === "string") out[k] = v.length > MAX_STR ? `${v.slice(0, MAX_STR)}…` : v;
    else if (v === null || typeof v === "number" || typeof v === "boolean") out[k] = v;
    else if (v instanceof Error) out[k] = `${v.name}: ${v.message}`.slice(0, MAX_STR);
    else { try { const s = JSON.stringify(v); out[k] = s.length > MAX_STR ? `${s.slice(0, MAX_STR)}…` : JSON.parse(s); } catch { out[k] = "[unserializable]"; } }
  }
  return out;
}
export function formatLine(format: LogFormat, level: Level, event: string, fields: Record<string, unknown>, at = new Date()): string {
  const f = sanitize(fields);
  if (format === "json") return JSON.stringify({ ts: at.toISOString(), level, event, service: "ipit-backend", ...f });
  const kv = Object.entries(f).map(([k, v]) => `${k}=${typeof v === "string" && !/\s/.test(v) ? v : JSON.stringify(v)}`).join(" ");
  return `[${event}]${level === "info" ? "" : ` ${level.toUpperCase()}`}${kv ? ` ${kv}` : ""}`;
}

let format: LogFormat = resolveLogFormat();
export const setLogFormat = (f: LogFormat) => { format = f; };
/** Satu-satunya jalur log aplikasi server. warn/error → stderr; lainnya → stdout. */
export function log(level: Level, event: string, fields: Record<string, unknown> = {}) {
  const line = formatLine(format, level, event, fields);
  if (level === "error" || level === "warn") console.error(line); else console.log(line);
}
