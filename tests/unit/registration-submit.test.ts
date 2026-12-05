// Kiriman pendaftaran pemuda: status pemuatan SELALU selesai — sukses, galat backend (pesan & galat isian ditampilkan),
// respons tak dikenal, jaringan putus, atau server tidak menjawab (batas waktu). fetch distub di level unit; E2E live memakai backend nyata.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

process.env.NEXT_PUBLIC_IPIT_API_URL = "https://api.test";
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
const load = () => import("../../src/services/ipit/registration.service");
const values = async () => (await import("../../src/features/ipit/validation")).emptyValues;
const json = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })) as unknown as typeof fetch;

test("sukses: nomor pendaftaran dari server; dikirim sebagai multipart ke /ipit/registrations", async () => {
  const { submitRegistration } = await load(); let seen = "";
  globalThis.fetch = (async (url: string, init?: RequestInit) => { seen = `${init?.method} ${url} ${init?.body instanceof FormData}`; return new Response(JSON.stringify({ registrationNumber: "REG-2026-ABCDEFGH", submittedAt: "2026-12-05T00:00:00Z" }), { status: 201 }); }) as typeof fetch;
  const r = await submitRegistration(await values(), {});
  assert.deepEqual(r, { ok: true, registrationNumber: "REG-2026-ABCDEFGH", submittedAt: "2026-12-05T00:00:00Z" });
  assert.equal(seen, "POST https://api.test/ipit/registrations true");
});

test("galat backend: pesan & galat isian diteruskan ke formulir (tidak terkunci)", async () => {
  const { submitRegistration } = await load();
  globalThis.fetch = json(422, { message: "Data pendaftaran belum valid.", fieldErrors: { idPhoto: "Foto identitas wajib diunggah." } });
  assert.deepEqual(await submitRegistration(await values(), {}), { ok: false, message: "Data pendaftaran belum valid.", fieldErrors: { idPhoto: "Foto identitas wajib diunggah." } });
  globalThis.fetch = json(409, { message: "NIK ini sudah pernah didaftarkan.", code: "DUPLICATE_REGISTRATION" });
  const dup = await submitRegistration(await values(), {}); assert.equal(dup.ok, false); assert.match((dup as { message: string }).message, /sudah pernah didaftarkan/);
  globalThis.fetch = json(429, { message: "Terlalu banyak pendaftaran dari jaringan ini." });
  assert.equal((await submitRegistration(await values(), {})).ok, false);
});

test("respons sukses tanpa nomor pendaftaran → galat jelas (bukan konfirmasi kosong); jaringan putus → galat koneksi", async () => {
  const { submitRegistration } = await load();
  globalThis.fetch = json(201, { foo: 1 });
  const r = await submitRegistration(await values(), {}); assert.equal(r.ok, false); assert.match((r as { message: string }).message, /tidak dikenali/);
  globalThis.fetch = (async () => { throw new TypeError("network"); }) as typeof fetch;
  const n = await submitRegistration(await values(), {}); assert.equal(n.ok, false); assert.match((n as { message: string }).message, /Tidak dapat terhubung/);
});

test("server tidak menjawab → permintaan dibatalkan setelah batas waktu dan formulir menerima galat (tidak menggantung)", async () => {
  const { submitRegistration, TIMEOUT_MESSAGE } = await load();
  globalThis.fetch = ((_u: string, init?: RequestInit) => new Promise<Response>((_res, rej) => { init?.signal?.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError"))); })) as typeof fetch;
  const t0 = Date.now(); const r = await submitRegistration(await values(), {}, 50);
  assert.deepEqual(r, { ok: false, message: TIMEOUT_MESSAGE }); assert.ok(Date.now() - t0 < 2000);
});

test("wizard: status 'Mengirim…' dilepas di finally (sukses maupun gagal)", () => {
  const src = readFileSync("src/components/ipit/register/RegisterWizard.tsx", "utf8");
  assert.match(src, /setSubmitting\(true\);\s*let res[\s\S]*?try \{\s*res = await submitRegistration\(values, files\);[\s\S]*?\} finally \{\s*setSubmitting\(false\);/);
});
