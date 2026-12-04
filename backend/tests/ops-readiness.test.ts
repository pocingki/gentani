// Operasional deployment: readiness, X-Request-Id, log terstruktur (redaksi), graceful-drain. Data SINTETIS.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { makeWorld, PW } from "./helpers";
import { startApi } from "./http-helper";
import { lifecycle } from "../src/app";
import { formatLine, resolveLogFormat, sanitize, setLogFormat } from "../src/log";

async function capture<T>(fn: () => Promise<T>) {
  const o = { log: console.log, error: console.error }; const lines: string[] = [];
  console.log = (...a: unknown[]) => { lines.push(a.map(String).join(" ")); }; console.error = console.log;
  try { const value = await fn(); await new Promise((r) => setTimeout(r, 20)); return { lines, value }; } finally { Object.assign(console, o); }
}

test("READY: 200 bila DB/migrasi/penyimpanan/kunci sehat; emergency stop tetap ready (hanya-baca); penyimpanan hilang/draining → 503 tanpa membocorkan path", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ipit-ready-")); const stop = join(dir, "STOP");
  const w = await makeWorld({ cfg: { dataDir: dir, emergencyStopFile: stop } }); const api = await startApi(w);
  try {
    const r = await api.call("GET", "/ipit/ready"); assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual(r.json.checks, { database: "ok", migrations: "ok", storage: "ok", keys: "ok", accepting: "ok" }); assert.equal(r.json.ready, true); assert.equal(r.json.emergencyStop, false);
    writeFileSync(stop, "drill"); await new Promise((res) => setTimeout(res, 2100));
    const e = await api.call("GET", "/ipit/ready"); assert.equal(e.status, 200); assert.equal(e.json.emergencyStop, true, "emergency stop dilaporkan, bukan not-ready");
    rmSync(stop);
    lifecycle.draining = true;
    try { const dr = await api.call("GET", "/ipit/ready"); assert.equal(dr.status, 503); assert.equal(dr.json.checks.accepting, "fail"); } finally { lifecycle.draining = false; }
    w.d.cfg.dataDir = join(dir, "tidak-ada");
    const bad = await api.call("GET", "/ipit/ready"); assert.equal(bad.status, 503); assert.equal(bad.json.checks.storage, "fail");
    assert.ok(!bad.raw.toString().includes(dir.replace(/\\/g, "\\\\")) && !bad.raw.toString().includes("tidak-ada"), "tanpa path internal");
    assert.equal((await api.call("GET", "/ipit/health")).status, 200, "liveness terpisah dari readiness");
  } finally { await api.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("REQUEST-ID & ACCESS-LOG: X-Request-Id aman diteruskan, yang tidak aman diganti; log JSON tanpa query string, isi, IP, token", async () => {
  const w = await makeWorld(); const api = await startApi(w); const prev = process.env.LOG_ACCESS; process.env.LOG_ACCESS = "true"; setLogFormat("json");
  try {
    const a = await api.call("GET", "/ipit/health", { headers: { "x-request-id": "nginx-req-0123456789abcdef" } }); assert.equal(a.headers.get("x-request-id"), "nginx-req-0123456789abcdef");
    const b = await api.call("GET", "/ipit/health", { headers: { "x-request-id": "bad id\" with spaces" } }); assert.match(b.headers.get("x-request-id")!, /^[0-9a-f-]{36}$/);
    const token = await api.as("c1@t.id");
    const { lines } = await capture(async () => {
      await api.call("GET", "/ipit/health?query=3201234567890123&token=abc", { headers: { "x-request-id": "trace-aaaaaaaa" } });
      await api.call("POST", "/ipit/farmers/search", { token, body: { query: "3201234567890123" } });
      await api.call("POST", "/ipit/auth/token", { body: { email: "c1@t.id", password: PW } });
    });
    const recs = lines.map((l) => JSON.parse(l)); const http = recs.filter((r) => r.event === "http");
    assert.ok(http.length >= 3, lines.join("\n"));
    const h = http.find((r) => r.reqId === "trace-aaaaaaaa")!; assert.equal(h.path, "/ipit/health"); assert.equal(h.status, 200); assert.equal(typeof h.ms, "number"); assert.equal(h.service, "ipit-backend"); assert.ok(h.ts);
    assert.ok(http.some((r) => r.path === "/ipit/farmers/search" && r.userId === w.c1.id), "userId (pseudonim) dicatat untuk penelusuran");
    const all = lines.join("\n");
    assert.ok(!all.includes("3201234567890123") && !all.includes(PW) && !all.includes(token) && !all.includes("127.0.0.1"), "tanpa NIK/kata sandi/token/IP");
  } finally { await api.close(); setLogFormat(resolveLogFormat()); if (prev === undefined) delete process.env.LOG_ACCESS; else process.env.LOG_ACCESS = prev; }
});

test("LOG: format default json di produksi/text di dev; kunci sensitif diredaksi; string panjang dipotong; galat server tercatat tanpa isi permintaan", () => {
  assert.equal(resolveLogFormat({ NODE_ENV: "production" }), "json"); assert.equal(resolveLogFormat({ NODE_ENV: "development" }), "text"); assert.equal(resolveLogFormat({ NODE_ENV: "production", LOG_FORMAT: "text" }), "text");
  const s = sanitize({ password: "x", otp: "123456", code: "1", recoveryCode: "A", secret: "S", token: "T", authorization: "B", nik: "N", qrCodeDataUri: "data:", otpauthUri: "o", sessionId: "s", status: 200, path: "/a", long: "y".repeat(900), obj: { a: 1 } });
  for (const k of ["password", "otp", "code", "recoveryCode", "secret", "token", "authorization", "nik", "qrCodeDataUri", "otpauthUri", "sessionId"]) assert.equal(s[k], "[REDACTED]", k);
  assert.equal(s.status, 200); assert.equal(s.path, "/a"); assert.equal((s.long as string).length, 501); assert.deepEqual(s.obj, { a: 1 });
  const j = JSON.parse(formatLine("json", "error", "server-error", { reqId: "r1", message: "boom" }, new Date("2026-12-04T00:00:00Z")));
  assert.deepEqual(j, { ts: "2026-12-04T00:00:00.000Z", level: "error", event: "server-error", service: "ipit-backend", reqId: "r1", message: "boom" });
  assert.equal(formatLine("text", "error", "server-error", { name: "Error", message: "boom x" }), '[server-error] ERROR name=Error message="boom x"', "baris teks tetap diawali [server-error] (kompatibel alarm lama)");
});
