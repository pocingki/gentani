/**
 * UJI KONTRAK BROWSER NYATA (Chromium) untuk backend IPIT — BUKAN E2E aplikasi Next.js.
 * Memeriksa perilaku yang hanya benar-benar ditegakkan browser: cookie HttpOnly tak terbaca JS, CORS dengan kredensial hanya untuk origin
 * yang diizinkan, preflight, dan CSRF header kustom. Halaman uji adalah halaman statis minimal, bukan UI GENTANI.
 * Jalankan: tsx --tsconfig tsconfig.json scripts/browser-contract.ts   (butuh paket `playwright` + Chromium terpasang)
 */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createRequire } from "node:module";
import { makeWorld, PW } from "../tests/helpers";
import { createHandler } from "../src/app";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const page = (title: string) => createServer((_q, r) => { r.setHeader("content-type", "text/html"); r.end(`<!doctype html><title>${title}</title>`); });
const listen = (s: ReturnType<typeof createServer>) => new Promise<string>((ok) => s.listen(0, "127.0.0.1", () => ok(`http://127.0.0.1:${(s.address() as AddressInfo).port}`)));

async function main() {
  const good = page("allowed"), evil = page("evil"); const goodOrigin = await listen(good), evilOrigin = await listen(evil);
  const w = await makeWorld({ env: { CORS_ORIGINS: goodOrigin } });
  const api = createServer(createHandler(w.d)); const base = await listen(api);
  const results: [string, boolean, string][] = []; const check = (n: string, ok: boolean, d = "") => { results.push([n, ok, d]); console.log(`${ok ? "PASS" : "FAIL"}  ${n}${d ? ` — ${d}` : ""}`); };
  const browser = await chromium.launch(); 
  try {
    const ctx = await browser.newContext(); const p = await ctx.newPage(); await p.goto(goodOrigin);
    const call = (pg: typeof p, path: string, init: object) => pg.evaluate(async ([u, i]: [string, RequestInit]) => { try { const r = await fetch(u, i); return { status: r.status, body: await r.text() }; } catch (e) { return { error: String(e) }; } }, [base + path, init] as [string, RequestInit]);
    const json = { "content-type": "application/json" };
    const login = await call(p, "/ipit/auth/login", { method: "POST", credentials: "include", headers: json, body: JSON.stringify({ identifier: "c1@t.id", password: PW, rememberMe: false }) }) as { status: number };
    check("login lintas-origin dari origin yang diizinkan (preflight + kredensial)", login.status === 200, `status ${login.status}`);
    check("cookie sesi tidak terbaca JavaScript (HttpOnly)", !(await p.evaluate(() => document.cookie)).includes("ipit_session"));
    const stored = (await ctx.cookies(base)).find((c: { name: string }) => c.name === "ipit_session");
    check("cookie tersimpan di browser dengan HttpOnly + SameSite=Lax", !!stored && stored.httpOnly === true && stored.sameSite === "Lax", JSON.stringify(stored && { httpOnly: stored.httpOnly, sameSite: stored.sameSite }));
    const sess = await call(p, "/ipit/auth/session", { credentials: "include" }) as { status: number }; check("sesi terbaca saat credentials=include", sess.status === 200, `status ${sess.status}`);
    const noCsrf = await call(p, "/ipit/farmers", { method: "POST", credentials: "include", headers: json, body: "{}" }) as { status: number }; check("mutasi tanpa X-IPIT-CSRF ditolak 403", noCsrf.status === 403, `status ${noCsrf.status}`);
    const csrf = await call(p, "/ipit/farmers", { method: "POST", credentials: "include", headers: { ...json, "x-ipit-csrf": "1" }, body: "{}" }) as { status: number }; check("mutasi dengan header CSRF lolos ke validasi (422)", csrf.status === 422, `status ${csrf.status}`);
    const noCreds = await call(p, "/ipit/auth/session", { credentials: "omit" }) as { status: number }; check("tanpa kredensial = 401", noCreds.status === 401, `status ${noCreds.status}`);

    const ev = await ctx.newPage(); await ev.goto(evilOrigin);
    const e1 = await call(ev, "/ipit/auth/session", { credentials: "include" }) as { error?: string }; check("origin asing TIDAK dapat membaca respons berkredensial (diblokir CORS)", !!e1.error, e1.error ?? "tidak diblokir!");
    const e2 = await call(ev, "/ipit/farmers", { method: "POST", credentials: "include", headers: { ...json, "x-ipit-csrf": "1" }, body: "{}" }) as { error?: string }; check("origin asing: preflight mutasi dengan header kustom diblokir", !!e2.error, e2.error ?? "tidak diblokir!");
    const e3 = await call(ev, "/ipit/farmers", { method: "POST", credentials: "include", headers: { "content-type": "text/plain" }, body: "{}", mode: "no-cors" }) as { status?: number; error?: string };
    const afterSimple = await call(p, "/ipit/auth/session", { credentials: "include" }) as { status: number };
    check("origin asing: POST 'sederhana' no-cors tidak dapat meniru mutasi (tidak ada efek, sesi tetap utuh)", afterSimple.status === 200, `respons buram: ${JSON.stringify(e3)}`);
    const nav = await (await ctx.newPage()).goto(base + "/ipit/health"); const h = nav!.headers(); const hdr = [h["x-frame-options"], h["content-security-policy"], h["x-content-type-options"]];
    check("header keamanan diterima browser pada navigasi langsung", hdr.every(Boolean), JSON.stringify(hdr));
  } finally { await browser.close(); for (const s of [good, evil, api]) { (s as any).closeAllConnections?.(); s.close(); } }
  const bad = results.filter((r) => !r[1]).length; console.log(bad ? `\n${bad} GAGAL` : "\nSEMUA LULUS (kontrak browser; BUKAN E2E Next.js)"); process.exitCode = bad ? 1 : 0;
}
main().catch((e) => { console.error("Gagal menjalankan:", (e as Error).message); process.exitCode = 2; });
