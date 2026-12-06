// PENGATURAN AI (Super Admin): dua kanal (teks/gambar) dengan API key masing-masing, disimpan terenkripsi, tidak pernah dikembalikan;
// AI selalu aktif begitu kanal lengkap; foto → kanal gambar, lainnya → kanal teks; Agen Data Petani tanpa identitas.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeWorld, farmerFor, baseInput, jpeg, type World } from "./helpers";
import * as A from "../src/activity";
import { runPostSubmit } from "../src/pipeline";
import { processPending, aiAvailability } from "../src/ai/queue";
import { aiSettingsView, saveAiChannel, testAiChannel, resolveChannel } from "../src/ai/settings";
import { farmerAiReviews, farmerDataPayload, processFarmerReviews, requestFarmerAiReview, safeEnqueueFarmerReview } from "../src/ai/farmer-agent";
import { OpenAiProvider, ScriptedProvider, extractJson, resetJsonModeCache, type AiRequest, type Transport } from "../src/ai/provider";
import { defaultHandler } from "./helpers";
import { loadConfig } from "../src/config";
import { createFarmer } from "../src/farmers";
import { q } from "../src/db";
import type { HttpError } from "../src/http";

const NO_ENV_AI = { AI_PROVIDER: "none", AI_MODEL_REPORT: "", AI_MODEL_PHOTO: "", AI_MODEL_CONSISTENCY: "", AI_MODEL_REWARD: "" };
const code = (fn: () => unknown) => { try { fn(); } catch (e) { return (e as HttpError).code ?? "ERR"; } return null; };
const TEXT = { baseUrl: "https://api.teks.example/v1", model: "model-teks-1", apiKey: "sk-teks-RAHASIA-0001" };
const IMG = { baseUrl: "https://api.gambar.example/v1", model: "model-gambar-1", apiKey: "sk-gambar-RAHASIA-0002" };
async function submitted(w: World) {
  const s = farmerFor(w, w.c1, 1); const r = A.createReport(w.d, w.c1, baseInput(s.f.id, { landParcelId: s.land.id }));
  const v = (await A.addAttachment(w.d, w.c1, r.id, { data: await jpeg(5), name: "a.jpg", claimedMime: "image/jpeg" }, `att-ais-${r.id.slice(0, 8)}`)).version;
  A.submitReport(w.d, w.c1, r.id, { expectedVersion: v }); runPostSubmit(w.d, r.id, w.c1); return { r, s };
}

test("AI-SETTINGS: hanya Super Admin; validasi; API key terenkripsi & tidak pernah dikembalikan; kosong = pakai kunci lama; audit tanpa kunci", async () => {
  const w = await makeWorld({ env: NO_ENV_AI, provider: new ScriptedProvider(defaultHandler) });
  for (const u of [w.pa, w.rv, w.c1]) { assert.equal(code(() => aiSettingsView(w.d, u)), "FORBIDDEN"); assert.equal(code(() => saveAiChannel(w.d, u, "text", TEXT)), "FORBIDDEN"); }
  assert.equal(code(() => saveAiChannel(w.d, w.sa, "suara", TEXT)), "VALIDATION");
  assert.equal(code(() => saveAiChannel(w.d, w.sa, "text", { ...TEXT, baseUrl: "bukan-url" })), "VALIDATION");
  assert.equal(code(() => saveAiChannel(w.d, w.sa, "text", { ...TEXT, model: "ada spasi" })), "VALIDATION");
  assert.equal(code(() => saveAiChannel(w.d, w.sa, "text", { ...TEXT, apiKey: "" })), "VALIDATION", "kunci wajib pada simpan pertama");
  const v0 = aiSettingsView(w.d, w.sa); assert.ok(v0.channels.every((c) => !c.active)); assert.equal(v0.agents.length, 4);
  const v = saveAiChannel(w.d, w.sa, "text", TEXT);
  const t = v.channels.find((c) => c.channel === "text")!; assert.equal(t.active, true); assert.equal(t.keyHint, "0001"); assert.equal(t.source, "aplikasi");
  assert.equal(v.channels.find((c) => c.channel === "image")!.active, false, "kanal gambar terpisah");
  const all = JSON.stringify(v) + JSON.stringify(q.all(w.d.db, "SELECT * FROM ai_settings")) + JSON.stringify(q.all(w.d.db, "SELECT * FROM audit_logs"));
  assert.ok(!all.includes("RAHASIA"), "kunci tidak tersimpan polos, tidak dikembalikan, tidak diaudit");
  assert.equal(resolveChannel(w.d, "text")!.apiKey, TEXT.apiKey, "dapat didekripsi server");
  saveAiChannel(w.d, w.sa, "text", { ...TEXT, model: "model-teks-2", apiKey: "" });
  assert.equal(resolveChannel(w.d, "text")!.apiKey, TEXT.apiKey, "kunci kosong = kunci lama tetap"); assert.equal(resolveChannel(w.d, "text")!.model, "model-teks-2");
});

test("AI-SETTINGS: kanal teks & gambar memakai alamat/kunci/model masing-masing; tanpa kanal gambar foto 'tidak tersedia' lalu diantre ulang otomatis saat diaktifkan", async () => {
  const p = new ScriptedProvider(defaultHandler); const w = await makeWorld({ env: NO_ENV_AI, provider: p });
  assert.equal(aiAvailability(w.d, "report").available, false);
  saveAiChannel(w.d, w.sa, "text", TEXT);
  const { r } = await submitted(w); await processPending(w.d);
  const jobs = () => q.all<{ kind: string; status: string }>(w.d.db, "SELECT kind, status FROM ai_jobs WHERE report_id = ?", r.id);
  assert.equal(jobs().find((j) => j.kind === "photo")!.status, "unavailable"); assert.equal(jobs().find((j) => j.kind === "report")!.status, "succeeded");
  for (const c of p.calls) { assert.equal(c.endpoint!.apiKey, TEXT.apiKey); assert.equal(c.model, TEXT.model); }
  const out = saveAiChannel(w.d, w.sa, "image", IMG); assert.equal(out.requeued, 1);
  await processPending(w.d);
  const photo = p.calls.filter((c: AiRequest) => c.task === "photo"); assert.equal(photo.length, 1);
  assert.equal(photo[0]!.endpoint!.apiKey, IMG.apiKey); assert.equal(photo[0]!.endpoint!.baseUrl, IMG.baseUrl); assert.equal(photo[0]!.model, IMG.model);
  assert.ok(p.calls.filter((c) => c.task !== "photo").every((c) => c.endpoint!.apiKey === TEXT.apiKey), "konsistensi/reward tetap kanal teks");
  assert.ok(jobs().every((j) => j.status === "succeeded"), JSON.stringify(jobs()));
  assert.equal(q.one<{ provider: string }>(w.d.db, "SELECT provider FROM ai_results WHERE kind = 'photo'")!.provider, "api.gambar.example");
  const report = q.one<{ output_json: string }>(w.d.db, "SELECT output_json FROM ai_results WHERE kind = 'report'")!; assert.equal(JSON.parse(report.output_json).category, "perawatan");
  const ok = await testAiChannel(w.d, w.sa, "image"); assert.equal(ok.ok, true);
  await assert.rejects(testAiChannel(w.d, w.c1, "image"), (e: HttpError) => e.code === "FORBIDDEN");
});

test("AI-PROVIDER: gateway yang menolak json_schema (400) → json_object → JSON di prompt (dengan pagar ```), mode diingat; endpoint per kanal dipakai", async () => {
  resetJsonModeCache(); const seen: { url: string; auth: string; fmt: string }[] = [];
  const body = (content: string) => JSON.stringify({ model: "g-1", choices: [{ message: { content } }], usage: { prompt_tokens: 1, completion_tokens: 1 } });
  const t: Transport = async (url, init) => {
    const b = JSON.parse(init.body); const fmt = b.response_format?.type ?? "none"; seen.push({ url, auth: (init.headers as Record<string, string>).authorization, fmt });
    return fmt === "none" ? { status: 200, headers: { get: () => null }, text: async () => body("Berikut:\n```json\n{\"ok\": true}\n```") } as never : { status: 400, headers: { get: () => null }, text: async () => "{}" } as never;
  };
  const cfg = loadConfig({ NODE_ENV: "test", AI_PROVIDER: "none" }).ai; const prov = new OpenAiProvider(cfg, t, async () => {});
  const req = { task: "report" as const, model: "g-1", system: "S", user: "U", schemaName: "x", jsonSchema: { type: "object" }, timeoutMs: 500, endpoint: { baseUrl: "https://gw.example/v1/", apiKey: "sk-gw-xyz12345" } };
  const r = await prov.complete(req); assert.deepEqual(r.json, { ok: true });
  assert.deepEqual(seen.map((s) => s.fmt), ["json_schema", "json_object", "none"]);
  assert.ok(seen.every((s) => s.url === "https://gw.example/v1/chat/completions" && s.auth === "Bearer sk-gw-xyz12345"));
  seen.length = 0; await prov.complete(req); assert.deepEqual(seen.map((s) => s.fmt), ["none"], "mode yang berhasil diingat");
  assert.deepEqual(extractJson('{"a":1}'), { a: 1 }); assert.throws(() => extractJson("tidak ada json"));
  await assert.rejects(new OpenAiProvider(cfg, t, async () => {}).complete({ ...req, endpoint: undefined }), /API key AI belum diatur/);
});

test("AI-PROVIDER gateway (Helipod): max_tokens dikirim (model penalaran); x-request-id dicatat; kode galat gateway → pesan jelas, 402/403 tidak diulang", async () => {
  resetJsonModeCache(); const bodies: Record<string, unknown>[] = []; let status = 200; let errBody = "";
  const t: Transport = async (_url, init) => {
    bodies.push(JSON.parse(init.body));
    return status === 200
      ? { status: 200, headers: { get: (n: string) => (n === "x-request-id" ? "req-uji-1" : null) }, text: async () => JSON.stringify({ model: "deepseek-v4.1-flash", choices: [{ message: { content: "{\"ok\":true}", reasoning_content: "berpikir..." } }] }) } as never
      : { status, headers: { get: (n: string) => (n === "x-request-id" ? "req-uji-2" : null) }, text: async () => errBody } as never;
  };
  const cfg = loadConfig({ NODE_ENV: "test", AI_PROVIDER: "none", AI_MAX_TOKENS: "6000" }).ai; assert.equal(cfg.maxTokens, 6000);
  assert.equal(loadConfig({ NODE_ENV: "test", AI_PROVIDER: "none" }).ai.maxTokens, 8000, "bawaan cukup untuk penalaran");
  const prov = new OpenAiProvider(cfg, t, async () => {});
  const req = { task: "report" as const, model: "deepseek-v4.1-flash", system: "S", user: "U", schemaName: "x", jsonSchema: { type: "object" }, timeoutMs: 500, endpoint: { baseUrl: "https://ai.helipod.io/v1", apiKey: "hel_ai_uji12345" } };
  const r = await prov.complete(req);
  assert.deepEqual(r.json, { ok: true }, "jawaban dari content, bukan reasoning_content"); assert.equal(r.requestId, "req-uji-1"); assert.equal(bodies[0]!.max_tokens, 6000);
  for (const [st, code] of [[402, "insufficient_balance"], [403, "key_spend_limit_reached"]] as const) {
    status = st; errBody = JSON.stringify({ error: { message: "x", type: "billing", code } }); bodies.length = 0;
    const e = await prov.complete(req).catch((x) => x);
    assert.equal(e.code, code); assert.equal(e.requestId, "req-uji-2"); assert.equal(bodies.length, 1, `${st} tidak diulang`);
  }
});

test("AGEN DATA PETANI: muatan hanya struktur (tanpa nama/NIK/telepon/alamat); otomatis saat petani dibuat; hasil tersimpan; ringkasan perkembangan sesuai permintaan", async () => {
  const p = new ScriptedProvider(defaultHandler); const w = await makeWorld({ env: NO_ENV_AI, provider: p });
  saveAiChannel(w.d, w.sa, "text", TEXT); saveAiChannel(w.d, w.sa, "image", IMG);
  const f = createFarmer(w.d, w.c1, { fullName: "Sutrisno Wiryo", nik: "3201999900000001", phone: "081277770001", birthDate: "1975-03-04", provinceName: "Jawa Barat", regencyName: "Bandung", address: "Jl. Mawar No. 9", consents: [{ purpose: "data_collection", status: "granted", method: "tertulis", noticeVersion: "draft-0.1", givenOn: "2026-06-01" }] });
  createFarmer(w.d, w.c1, { fullName: "sutrisno  WIRYO", nik: "3201999900000002", birthDate: "1975-03-04", provinceName: "Jawa Barat", regencyName: "Bandung", consents: [{ purpose: "data_collection", status: "granted", method: "tertulis", noticeVersion: "draft-0.1", givenOn: "2026-06-01" }] });
  const pl = farmerDataPayload(w.d, q.one(w.d.db, "SELECT * FROM farmers WHERE id = ?", f.id) as never);
  assert.equal(pl.sinyalDataGanda.namaDanTanggalLahirSamaPersis, 1, "indikasi ganda dihitung server");
  const raw = JSON.stringify(pl); for (const pii of ["Sutrisno", "Wiryo", "3201999900000001", "081277770001", "Mawar", "1975-03-04"]) assert.ok(!raw.includes(pii), pii);
  safeEnqueueFarmerReview(w.d, f.id, w.c1); safeEnqueueFarmerReview(w.d, f.id, w.c1);
  assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM farmer_ai_reviews WHERE farmer_id = ? AND status = 'queued'", f.id)!.n, 1, "idempoten");
  await processFarmerReviews(w.d);
  const sent = JSON.stringify(p.calls.map((c) => c.user)); for (const pii of ["Sutrisno", "3201999900000001", "081277770001", "Mawar"]) assert.ok(!sent.includes(pii), pii);
  const v = farmerAiReviews(w.d, w.c1, f.id); assert.equal(v.data!.status, "succeeded"); assert.equal(v.data!.output!.completeness, "sebagian"); assert.equal(v.progress, null);
  assert.equal(code(() => farmerAiReviews(w.d, w.rv2, f.id)), "NOT_FOUND", "di luar wilayah ditolak");
  // ringkasan perkembangan: tanpa laporan → tidak tersedia; dengan laporan → berhasil
  requestFarmerAiReview(w.d, w.c1, f.id, "progress"); await processFarmerReviews(w.d);
  assert.equal(farmerAiReviews(w.d, w.c1, f.id).progress!.status, "unavailable");
  const { s } = await submitted(w); await processPending(w.d);
  requestFarmerAiReview(w.d, w.c1, s.f.id, "progress"); await processFarmerReviews(w.d);
  const pr = farmerAiReviews(w.d, w.c1, s.f.id).progress!; assert.equal(pr.status, "succeeded"); assert.equal(pr.output!.trend, "stabil");
  assert.equal(code(() => requestFarmerAiReview(w.d, w.c1, f.id, "lain")), "VALIDATION");
});

// UJI KONEKSI (transport TIRUAN — memverifikasi logika diagnosis, BUKAN bukti koneksi produksi).
test("AI-TEST-DIAG: uji koneksi = 1 permintaan tanpa retry + batas token; tahap diagnosis per galat; tanpa API key di hasil/audit", async () => {
  const cases: { name: string; status?: number; body?: string; throws?: boolean; failed: string | null; ok: boolean }[] = [
    { name: "berhasil", status: 200, body: JSON.stringify({ model: "m-1", choices: [{ message: { content: '{"ok":true,"note":"siap"}' } }], usage: { prompt_tokens: 9, completion_tokens: 4 } }), failed: null, ok: true },
    { name: "jaringan", throws: true, failed: "reachable", ok: false },
    { name: "kunci salah", status: 401, body: JSON.stringify({ error: { code: "invalid_api_key", message: "bad key" } }), failed: "auth", ok: false },
    { name: "saldo habis", status: 402, body: JSON.stringify({ error: { code: "insufficient_balance", message: "x" } }), failed: "request", ok: false },
    { name: "model tidak ada", status: 404, body: JSON.stringify({ error: { code: "model_not_found", message: "x" } }), failed: "model", ok: false },
    { name: "gangguan server", status: 503, body: "{}", failed: "request", ok: false },
    { name: "bukan JSON", status: 200, body: JSON.stringify({ model: "m-1", choices: [{ message: { content: "halo" } }] }), failed: "response", ok: false },
  ];
  for (const c of cases) {
    resetJsonModeCache(); let calls = 0; const sent: { max_tokens?: number }[] = [];
    const t: Transport = async (_u, init) => { calls++; sent.push(JSON.parse(init.body)); if (c.throws) throw new Error("getaddrinfo EAI_AGAIN"); return { status: c.status!, headers: { get: (n: string) => (n === "x-request-id" ? "req-uji-1" : null) }, text: async () => c.body! }; };
    const cfg = loadConfig({ ...process.env, ...NO_ENV_AI, NODE_ENV: "test" }).ai;
    const w = await makeWorld({ env: NO_ENV_AI, provider: new OpenAiProvider({ ...cfg, maxRetries: 3 }, t, async () => undefined) });
    saveAiChannel(w.d, w.sa, "text", TEXT);
    const r = await testAiChannel(w.d, w.sa, "text") as { ok: boolean; real: boolean; stages: { key: string; status: string }[] };
    assert.equal(r.ok, c.ok, c.name); assert.equal(r.real, true, "provider OpenAI-compatible = jalur nyata");
    const failed = r.stages.find((s) => s.status === "fail")?.key ?? null; assert.equal(failed, c.failed, `${c.name}: ${JSON.stringify(r.stages)}`);
    if (c.ok) assert.ok(r.stages.every((s) => s.status === "ok"));
    // tanpa retry: 503/jaringan tetap 1 panggilan (mode JSON hanya berganti pada HTTP 400)
    assert.equal(calls, 1, `${c.name}: ${calls} panggilan`); assert.ok(sent[0]!.max_tokens! <= 1024, "batas token uji");
    assert.ok(!(JSON.stringify(r) + JSON.stringify(q.all(w.d.db, "SELECT * FROM audit_logs"))).includes("RAHASIA"), "API key tidak bocor");
  }
  const fake = await makeWorld({ env: NO_ENV_AI, provider: new ScriptedProvider(defaultHandler) }); saveAiChannel(fake.d, fake.sa, "text", TEXT);
  assert.equal((await testAiChannel(fake.d, fake.sa, "text") as { real: boolean }).real, false, "provider tiruan ditandai bukan koneksi nyata");
});
