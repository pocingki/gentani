import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createHandler } from "../src/app";
import type { World } from "./helpers";
import { PW } from "./helpers";

export type Resp = { status: number; json: any; headers: Headers; raw: Buffer };
export async function startApi(w: World) {
  const server: Server = createServer(createHandler(w.d)); await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, o: { token?: string; body?: unknown; headers?: Record<string, string>; form?: FormData } = {}): Promise<Resp> => {
    const h: Record<string, string> = { ...(o.headers ?? {}) }; if (o.token) h.authorization = `Bearer ${o.token}`;
    let body: FormData | string | undefined; if (o.form) body = o.form; else if (o.body !== undefined) { h["content-type"] = "application/json"; body = JSON.stringify(o.body); }
    const res = await fetch(base + path, { method, headers: h, body });
    const raw = Buffer.from(await res.arrayBuffer()); let json: any = null; try { json = raw.length ? JSON.parse(raw.toString("utf8")) : null; } catch { /* bukan JSON */ }
    return { status: res.status, json, headers: res.headers, raw };
  };
  const tokens: Record<string, string> = {};
  const as = async (email: string) => { if (!tokens[email]) { const r = await call("POST", "/ipit/auth/token", { body: { email, password: PW } }); if (r.status !== 200) throw new Error(`login ${email}: ${r.status} ${JSON.stringify(r.json)}`); tokens[email] = r.json.token; } return tokens[email]!; };
  return { base, call, as, d: w.d, close: () => new Promise<void>((r) => { server.closeAllConnections?.(); server.close(() => r()); }) };
}
export function upload(bytes: Buffer, name: string, mime: string, id: string) {
  const f = new FormData(); f.set("file", new Blob([new Uint8Array(bytes)], { type: mime }), name); f.set("metadata", JSON.stringify({ id, fileName: name, mimeType: mime, sizeBytes: bytes.length })); return f;
}

type Api = { call: (m: string, p: string, o: { form: FormData; headers?: Record<string, string> }) => Promise<Resp>; d: import("../src/types").Deps };
/** Menjalankan job pemeriksaan pendaftaran yang jatuh tempo sampai habis (worker nyata, di proses uji). */
export async function drainChecks(api: Pick<Api, "d">) { const { drainCheckJobs } = await import("../src/registration-jobs"); return drainCheckJobs(api.d); }
/** POST /ipit/registrations lalu jalankan job pemeriksaannya (respons tidak menunggu pemeriksaan; lihat registration-jobs.ts). */
export async function postRegistration(api: Api, o: { form: FormData }): Promise<Resp> {
  const r = await api.call("POST", "/ipit/registrations", o);
  await drainChecks(api);
  return r;
}
