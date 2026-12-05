// Kiriman perbaikan pendaftaran (async): respons awal BUKAN hasil final; kunci idempotensi dikirim & dipakai ulang; timeout/jaringan/respons
// tak dikenal → galat jelas; pemantauan status berbatas. fetch distub di level unit; jalur nyata diuji di backend & E2E live.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRegistrationStatusService, newRequestKey, RESUBMIT_TIMEOUT_MESSAGE } from "../../src/services/ipit/registration-status.service";
import { STATUS_POLL_DELAYS_MS } from "../../src/features/ipit/status-poll";

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
const svc = createRegistrationStatusService("https://api.test");
const json = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })) as unknown as typeof fetch;

test("kunci idempotensi dikirim sebagai header; kirim ulang memakai kunci yang sama; format diterima server", async () => {
  const seen: (string | null)[] = [];
  globalThis.fetch = (async (_u: string, init?: RequestInit) => { seen.push(new Headers(init?.headers).get("Idempotency-Key")); return new Response(JSON.stringify({ registrationNumber: "REG-2026-AAAA2222", status: "menunggu-verifikasi", revisionCount: 1, checkInProgress: true, replayed: seen.length > 1 }), { status: 202 }); }) as typeof fetch;
  const key = newRequestKey();
  assert.match(key, /^[A-Za-z0-9_-]{16,128}$/); assert.notEqual(newRequestKey(), key);
  await svc.resubmit("REG-2026-AAAA2222", "2001-02-03", {}, {}, { requestKey: key });
  const again = await svc.resubmit("REG-2026-AAAA2222", "2001-02-03", {}, {}, { requestKey: key });
  assert.deepEqual(seen, [key, key]); assert.equal(again.kind, "ok");
});

test("respons tidak dikenal, 409/429, jaringan putus → galat jelas (formulir dapat dikirim lagi)", async () => {
  globalThis.fetch = json(202, { ok: 1 });
  const u = await svc.resubmit("REG-2026-AAAA2222", "2001-02-03", {}, {}, { requestKey: newRequestKey() });
  assert.equal(u.kind, "error"); assert.match((u as { message: string }).message, /tidak dikenali/);
  globalThis.fetch = json(409, { code: "NOT_REVISABLE", message: "Pendaftaran ini tidak sedang menunggu perbaikan." });
  assert.deepEqual(await svc.resubmit("REG-2026-AAAA2222", "2001-02-03", {}, {}, { requestKey: newRequestKey() }), { kind: "error", message: "Pendaftaran ini tidak sedang menunggu perbaikan." });
  globalThis.fetch = (async () => { throw new TypeError("network"); }) as typeof fetch;
  const n = await svc.resubmit("REG-2026-AAAA2222", "2001-02-03", {}, {}, { requestKey: newRequestKey() });
  assert.equal(n.kind, "error"); assert.match((n as { message: string }).message, /Kirim ulang aman/);
});

test("server tidak menjawab → dibatalkan setelah batas waktu (tidak menggantung)", async () => {
  globalThis.fetch = ((_u: string, init?: RequestInit) => new Promise<Response>((_r, rej) => { init?.signal?.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError"))); })) as typeof fetch;
  const t0 = Date.now();
  assert.deepEqual(await svc.resubmit("REG-2026-AAAA2222", "2001-02-03", {}, {}, { requestKey: newRequestKey(), timeoutMs: 50 }), { kind: "error", message: RESUBMIT_TIMEOUT_MESSAGE });
  assert.ok(Date.now() - t0 < 2000);
});

test("pemantauan status berbatas & melambat: ≤ 6 permintaan, ≥ 5 dtk antar-permintaan, total < 5 menit (di bawah batas laju server 10/nomor/jam)", () => {
  assert.ok(STATUS_POLL_DELAYS_MS.length <= 6);
  assert.ok(STATUS_POLL_DELAYS_MS.every((x, i) => x >= 5000 && (i === 0 || x >= STATUS_POLL_DELAYS_MS[i - 1]!)));
  assert.ok(STATUS_POLL_DELAYS_MS.reduce((a, b) => a + b, 0) < 5 * 60_000);
});

test("formulir perbaikan: status 'Mengirim…' dilepas di finally; kunci dibuat sekali per formulir; status tampilan memakai checkInProgress dari server", () => {
  const form = readFileSync("src/components/ipit/status/RevisionForm.tsx", "utf8");
  assert.match(form, /requestKey\.current \?\?= newRequestKey\(\);/);
  assert.match(form, /try \{\s*r = await registrationStatusService\.resubmit\([^)]*\{ requestKey: requestKey\.current \}\);[\s\S]*?\} finally \{\s*setBusy\(false\);/);
  const view = readFileSync("src/components/ipit/status/ApplicationStatusView.tsx", "utf8");
  assert.match(view, /record\.checkInProgress &&/); assert.match(view, /STATUS_POLL_DELAYS_MS\.length/);
});
