import type { IncomingMessage, ServerResponse } from "node:http";
import type { Config } from "./config";
import type { User } from "./auth";

export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string, public fieldErrors?: Record<string, string>, public extra?: Record<string, unknown>) { super(message); }
}
export const bad = (message: string, fieldErrors?: Record<string, string>, code = "VALIDATION") => new HttpError(422, code, message, fieldErrors);
export const notFound = (what = "Data") => new HttpError(404, "NOT_FOUND", `${what} tidak ditemukan.`);
export const forbidden = (m = "Akun Anda tidak berhak melakukan tindakan ini.", code = "FORBIDDEN") => new HttpError(403, code, m);
export const conflict = (code: string, m: string, extra?: Record<string, unknown>) => new HttpError(409, code, m, undefined, extra);

export type Ctx = {
  req: IncomingMessage; res: ServerResponse; params: Record<string, string>; query: URLSearchParams;
  body: unknown; raw: Buffer | null; contentType: string; user: User | null; ip: string; headers: IncomingMessage["headers"];
};
export type Result = { status?: number; json?: unknown; headers?: Record<string, string>; raw?: Buffer; contentType?: string };
type Handler = (c: Ctx) => Promise<Result> | Result;
type Route = { method: string; path: string; re: RegExp; keys: string[]; h: Handler; public: boolean };

export class Router {
  routes: Route[] = [];
  add(method: string, path: string, h: Handler, opts: { public?: boolean } = {}) {
    const keys: string[] = [];
    const re = new RegExp("^" + path.replace(/:([a-zA-Z]+)/g, (_, k) => { keys.push(k); return "([^/]+)"; }) + "$");
    this.routes.push({ method, path, re, keys, h, public: !!opts.public });
  }
  get = (p: string, h: Handler, o?: { public?: boolean }) => this.add("GET", p, h, o);
  post = (p: string, h: Handler, o?: { public?: boolean }) => this.add("POST", p, h, o);
  patch = (p: string, h: Handler, o?: { public?: boolean }) => this.add("PATCH", p, h, o);
  put = (p: string, h: Handler, o?: { public?: boolean }) => this.add("PUT", p, h, o);
  del = (p: string, h: Handler, o?: { public?: boolean }) => this.add("DELETE", p, h, o);
  match(method: string, path: string) {
    let pathMatched = false;
    for (const r of this.routes) {
      const m = r.re.exec(path); if (!m) continue; pathMatched = true;
      if (r.method !== method) continue;
      const params: Record<string, string> = {}; r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1])));
      return { route: r, params, pathMatched };
    }
    return { route: null, params: {}, pathMatched };
  }
}

export const MAX_JSON = 1024 * 1024;
export const MAX_UPLOAD = 9 * 1024 * 1024;

export async function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = []; let n = 0;
  for await (const c of req) { n += (c as Buffer).length; if (n > limit) throw new HttpError(413, "PAYLOAD_TOO_LARGE", "Ukuran permintaan terlalu besar."); chunks.push(c as Buffer); }
  return Buffer.concat(chunks);
}

/** Parser multipart minimal (field teks + satu/lebih berkas). Cukup untuk unggah dokumentasi; bukan parser serbaguna. */
export type Part = { name: string; filename?: string; type?: string; data: Buffer };
export function parseMultipart(body: Buffer, contentType: string): Part[] {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType); if (!m) throw bad("Multipart tidak valid.");
  const boundary = Buffer.from("--" + (m[1] ?? m[2]));
  const parts: Part[] = []; let pos = body.indexOf(boundary);
  while (pos !== -1) {
    const start = pos + boundary.length;
    if (body.subarray(start, start + 2).toString() === "--") break;
    const next = body.indexOf(boundary, start); if (next === -1) break;
    const seg = body.subarray(start + 2, next - 2); // buang CRLF di awal/akhir
    const he = seg.indexOf("\r\n\r\n"); if (he === -1) { pos = next; continue; }
    const head = seg.subarray(0, he).toString("utf8"); const data = seg.subarray(he + 4);
    const cdLine = /content-disposition:([^\r\n]*)/i.exec(head)?.[1] ?? "";
    const pn = /(?:^|;)\s*name="([^"]*)"/i.exec(cdLine); const pf = /(?:^|;)\s*filename="([^"]*)"/i.exec(cdLine);
    const cd = pn ? [cdLine, pn[1], pf?.[1]] : null;
    const ct = /content-type:\s*([^\r\n]+)/i.exec(head);
    if (cd) parts.push({ name: cd[1] as string, filename: cd[2] as string | undefined, type: ct?.[1]?.trim(), data });
    pos = next;
  }
  return parts;
}

/**
 * Pembatas laju jendela-geser (dua ember: jendela sekarang + sebelumnya, ditimbang).
 * O(1) per permintaan & memori per kunci tetap (versi lama menyimpan setiap stempel waktu dan TIDAK pernah membuang
 * kunci → memori tumbuh tanpa batas selama server hidup; tiap IP/pengguna baru menambah entri). Kunci kedaluwarsa disapu berkala.
 */
type Bucket = { win: number; start: number; cur: number; prev: number };
export class RateLimiter {
  private hits = new Map<string, Bucket>();
  private lastSweep = 0;
  constructor(private readonly maxKeys = 200_000) {}
  get size() { return this.hits.size; }
  allow(key: string, max: number, windowMs = 60_000, now = Date.now()): boolean {
    this.sweep(now);
    let b = this.hits.get(key);
    if (!b || b.win !== windowMs) { b = { win: windowMs, start: now, cur: 0, prev: 0 }; this.hits.set(key, b); }
    const elapsed = now - b.start;
    if (elapsed >= windowMs) { const n = Math.floor(elapsed / windowMs); b.prev = n === 1 ? b.cur : 0; b.cur = 0; b.start += n * windowMs; }
    const est = b.prev * Math.max(0, 1 - (now - b.start) / windowMs) + b.cur;
    if (est >= max) return false;
    b.cur++; return true;
  }
  /** Buang kunci yang tidak aktif ≥ 2 jendela. Juga dipicu bila jumlah kunci melewati batas (banjir IP/token acak). */
  sweep(now = Date.now(), force = false) {
    if (!force && now - this.lastSweep < 60_000 && this.hits.size < this.maxKeys) return;
    this.lastSweep = now;
    for (const [k, b] of this.hits) if (now - b.start >= 2 * b.win) this.hits.delete(k);
    // Masih penuh setelah disapu (serangan dengan banyak kunci unik aktif): buang entri tertua lebih dulu (urutan sisip Map).
    if (this.hits.size >= this.maxKeys) { let drop = this.hits.size - Math.floor(this.maxKeys * 0.9); for (const k of this.hits.keys()) { if (drop-- <= 0) break; this.hits.delete(k); } }
  }
}

export function cors(cfg: Config, req: IncomingMessage, res: ServerResponse) {
  const origin = req.headers.origin;
  if (origin && cfg.corsOrigins.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin); res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Idempotency-Key, X-IPIT-CSRF, Authorization");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
    // Hanya untuk origin dalam allowlist: UI membaca hash dokumen bukti yang diverifikasi server & nama berkas.
    res.setHeader("Access-Control-Expose-Headers", "X-Content-SHA256, Content-Disposition");
  }
}
export const parseCookies = (h: string | undefined) => Object.fromEntries((h ?? "").split(";").map((s) => s.trim().split("=")).filter((p) => p[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join("="))]));
