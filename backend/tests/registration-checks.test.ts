// Pemeriksaan otomatis pendaftaran (keputusan pemilik 2026-12-04): aturan NIK, bacaan KTP oleh AI (provider palsu, tanpa API live),
// minta perbaikan otomatis, tolak otomatis hanya untuk aturan pasti, AI gagal → antrean admin, persetujuan AI opsional, provider Claude (fetch palsu).
import { test } from "node:test";
import assert from "node:assert/strict";
import { q } from "../src/db";
import { AiError, AnthropicProvider, ScriptedProvider, type AiRequest } from "../src/ai/provider";
import { processRegistrationChecks } from "../src/registration-checks";
import { jpeg, makeWorld } from "./helpers";
import { startApi } from "./http-helper";
import { aiFindings, compareNames, decideOutcome, deterministicFindings, parseNik, type CheckFinding, type KtpReading } from "../../src/features/ipit/registration-checks";

const BIRTH = "2001-02-03";
const NIK = "3273010302010031"; // 327301 | 03-02-01 | 0031 → laki-laki, lahir 3 Feb 2001 — cocok dengan BIRTH
async function regForm(nik: string, email: string, over: Record<string, string> = {}, aiConsent = true) {
  const img = await jpeg(7); const f = new FormData();
  const v: Record<string, string> = { fullName: "Pemuda Sintetis", nik, birthPlace: "Bandung", birthDate: BIRTH, gender: "L", whatsapp: "081234500009", email, provinceId: "32", provinceName: "Jawa Barat", regencyId: "3273", regencyName: "Bandung",
    districtId: "1", districtName: "Cileunyi", villageId: "1", villageName: "Cibiru", address: "Jl. Sintetis 9", postalCode: "40625", education: "s1", institution: "Universitas Contoh", occupation: "mahasiswa", experience: "", motivation: "Membantu petani di desa.", ...over };
  for (const [k, x] of Object.entries(v)) f.set(k, x);
  if (aiConsent) f.set("consentAiCheck", "true");
  f.set("profilePhoto", new Blob([new Uint8Array(img)], { type: "image/jpeg" }), "foto.jpg"); f.set("idPhoto", new Blob([new Uint8Array(img)], { type: "image/jpeg" }), "ktp.jpg");
  return f;
}
const reading = (over: Partial<KtpReading["idPhoto"]> = {}, profile: Partial<KtpReading["profilePhoto"]> = {}): KtpReading => ({
  idPhoto: { documentType: "ktp-elektronik", legibility: "jelas", nik: NIK, fullName: "PEMUDA SINTETIS", birthPlace: "BANDUNG", birthDate: BIRTH, gender: "L", editingSigns: "tidak-ada", notes: [], confidence: 0.95, ...over },
  profilePhoto: { kind: "foto-wajah-orang", notes: "", confidence: 0.95, ...profile },
});
const P = { fullName: "Pemuda Sintetis", birthPlace: "Bandung", birthDate: BIRTH, gender: "L", address: "Jl. Sintetis 9", institution: "Universitas Contoh", motivation: "Membantu petani di desa." };
const codes = (f: CheckFinding[]) => f.filter((x) => x.severity !== "ok").map((x) => `${x.code}:${x.severity}`);

test("aturan NIK & perbandingan (tanpa AI): struktur, tanggal lahir/jenis kelamin dari NIK, nama, isian asal", () => {
  assert.deepEqual(parseNik(NIK), { ok: true, provinceCode: "32", regencyCode: "3273", districtCode: "327301", day: 3, month: 2, yy: 1, gender: "L" });
  const f = parseNik("3273014302010031"); assert.ok(f.ok && f.gender === "P" && f.day === 3, "perempuan: tanggal + 40");
  for (const [bad, why] of [["9973010302010031", /provinsi/], ["3200010302010031", /kabupaten/], ["3273013202010031", /Tanggal/], ["3273013013010031", /Bulan/], ["3273010302010000", /urut/], ["32730103020100", /16 digit/]] as const) {
    const r = parseNik(bad); assert.ok(!r.ok && why.test(r.reason), `${bad}: ${JSON.stringify(r)}`);
  }
  assert.deepEqual(codes(deterministicFindings(NIK, P)), []);
  assert.deepEqual(codes(deterministicFindings(NIK, { ...P, birthDate: "2001-03-02", gender: "P" })), ["NIK_BIRTHDATE_MISMATCH:fix", "NIK_GENDER_MISMATCH:fix"]);
  assert.deepEqual(codes(deterministicFindings("9973010302010031", P)), ["NIK_INVALID:hard"]);
  assert.deepEqual(codes(deterministicFindings(NIK, { ...P, fullName: "asdf", motivation: "aaaaaa", address: "-" })), ["TEXT_PLACEHOLDER:fix", "TEXT_PLACEHOLDER:fix", "TEXT_PLACEHOLDER:fix"]);
  assert.equal(compareNames("Pemuda Sintetis", "PEMUDA SINTETIS"), "match");
  assert.equal(compareNames("Siti Aminah, S.Pd.", "SITI AMINAH"), "match", "gelar di belakang koma diabaikan");
  assert.equal(compareNames("Muhammad Rizki", "MUHAMAD RIZKI"), "match", "salah eja kecil");
  assert.equal(compareNames("Rizki", "MUHAMMAD RIZKI PRATAMA"), "partial");
  assert.equal(compareNames("Budi Santoso", "SITI AMINAH"), "mismatch");
});

test("bacaan AI → temuan → hasil: cocok = lolos (tetap admin), beda = minta perbaikan, ragu = admin, aturan pasti = tolak, batas 3 putaran", () => {
  const ok = aiFindings(NIK, P, reading());
  assert.deepEqual(codes(ok), []); assert.equal(decideOutcome(ok, { aiRan: true, autoRevisions: 0 }).outcome, "pass");
  assert.equal(decideOutcome([], { aiRan: false, autoRevisions: 0 }).outcome, "manual", "tanpa AI tidak pernah 'lolos'");
  const mis = aiFindings(NIK, P, reading({ nik: "3273010302019999", fullName: "BUDI SANTOSO" }));
  assert.deepEqual(codes(mis), ["KTP_NIK_MISMATCH:fix", "KTP_NAME_MISMATCH:fix"]);
  assert.deepEqual(decideOutcome(mis, { aiRan: true, autoRevisions: 0 }), { outcome: "revise", fields: ["idPhoto", "fullName"], reason: decideOutcome(mis, { aiRan: true, autoRevisions: 0 }).reason });
  assert.deepEqual(codes(aiFindings(NIK, P, reading({ nik: "3273010302010032" }))), ["KTP_NIK_NEAR:review"], "beda 1 digit = mungkin salah baca → admin");
  assert.deepEqual(codes(aiFindings(NIK, P, reading({ documentType: "bukan-dokumen-identitas", confidence: 0.5 }))), ["KTP_NOT_KTP:review"], "keyakinan rendah → admin, bukan minta perbaikan");
  assert.deepEqual(codes(aiFindings(NIK, P, reading({ legibility: "tidak-terbaca" }))), ["KTP_UNREADABLE:fix"]);
  assert.deepEqual(codes(aiFindings(NIK, P, reading({ editingSigns: "ada-indikasi" }))), ["KTP_EDITING_SIGNS:review"], "indikasi suntingan tidak menuduh: admin");
  assert.deepEqual(codes(aiFindings(NIK, P, reading({}, { kind: "dokumen" }))), ["PROFILE_NOT_FACE:fix"]);
  assert.equal(decideOutcome(deterministicFindings("9973010302010031", P), { aiRan: true, autoRevisions: 0 }).outcome, "reject");
  const det = deterministicFindings(NIK, { ...P, birthDate: "2001-03-02" });
  assert.equal(decideOutcome(det, { aiRan: false, autoRevisions: 2 }).outcome, "revise");
  assert.equal(decideOutcome(det, { aiRan: false, autoRevisions: 3 }).outcome, "reject", "aturan pasti masih dilanggar setelah 3 putaran → tolak");
  assert.equal(decideOutcome(mis, { aiRan: true, autoRevisions: 3 }).outcome, "manual", "masalah dari bacaan AI setelah 3 putaran → admin, bukan tolak");
});

function aiWorld(handler: (req: AiRequest) => unknown) {
  return makeWorld({ provider: new ScriptedProvider(handler), env: { AI_MODEL_REGISTRATION: "test-model-reg" } });
}
const stOf = (w: Awaited<ReturnType<typeof makeWorld>>, id: string) => q.one<{ status: string; revision_fields_json: string | null; public_note: string | null }>(w.d.db, "SELECT status, revision_fields_json, public_note FROM youth_registrations WHERE id = ?", id)!;
const idOf = (w: Awaited<ReturnType<typeof makeWorld>>, n: string) => q.one<{ id: string }>(w.d.db, "SELECT id FROM youth_registrations WHERE registration_number = ?", n)!.id;
const notified = (w: Awaited<ReturnType<typeof makeWorld>>, kind: string) => q.all(w.d.db, "SELECT 1 FROM notifications WHERE kind = ? AND user_id = ?", kind, w.pa.id).length;

test("REG-CHECK: AI cocok → lolos & admin diberi tahu setelah pemeriksaan; AI hanya menerima gambar (tanpa isian), hasil terenkripsi tanpa NIK lengkap", async () => {
  let next: unknown = reading();
  const w = await aiWorld(() => next); const api = await startApi(w); const prov = w.provider as ScriptedProvider;
  try {
    const s = await api.call("POST", "/ipit/registrations", { form: await regForm(NIK, "pemuda.ok@contoh.invalid") });
    assert.equal(s.status, 201); const id = idOf(w, s.json.registrationNumber);
    assert.equal(q.one<{ status: string }>(w.d.db, "SELECT status FROM registration_checks WHERE registration_id = ?", id)!.status, "queued");
    assert.equal(notified(w, "registration.submitted"), 0, "admin belum diberi tahu sebelum pemeriksaan selesai");
    assert.equal(await processRegistrationChecks(w.d), 1);
    assert.equal(stOf(w, id).status, "menunggu-verifikasi", "lolos TIDAK berarti disetujui");
    assert.equal(notified(w, "registration.submitted"), 1);
    const req = prov.calls.find((c) => c.task === "registration")!;
    assert.equal(req.model, "test-model-reg"); assert.equal(req.images?.length, 2);
    assert.ok(!req.user.includes(NIK) && !req.user.includes("Sintetis") && !req.system.includes(NIK), "isian formulir tidak dikirim ke AI");
    const row = q.one<{ findings_enc: string; outcome: string; ai_used: number; prompt_version: string }>(w.d.db, "SELECT findings_enc, outcome, ai_used, prompt_version FROM registration_checks WHERE registration_id = ?", id)!;
    assert.deepEqual([row.outcome, row.ai_used, row.prompt_version], ["pass", 1, "registration-ktp/1.0.0"]);
    assert.ok(!row.findings_enc.includes("PEMUDA") && !row.findings_enc.includes(NIK), "temuan tersimpan terenkripsi");
    const det = (await api.call("GET", `/ipit/registrations/${id}`, { token: await api.as("sa@t.id") })).json;
    assert.equal(det.check.outcome, "pass"); assert.equal(det.aiCheckConsent, true);
    assert.ok(det.check.findings.some((f: { code: string }) => f.code === "KTP_NIK_MATCH"));
    assert.equal(det.check.reading.nikMasked.includes(NIK), false); assert.ok(!JSON.stringify(det.check).includes(NIK), "NIK hasil bacaan tidak ditampilkan lengkap");
    const list = (await api.call("GET", "/ipit/registrations", { token: await api.as("sa@t.id") })).json;
    assert.equal(list.items[0].checkOutcome, "pass");
    void next;
  } finally { await api.close(); }
});

test("REG-CHECK: KTP orang lain → minta perbaikan otomatis (keputusan sistem) → pendaftar unggah KTP sendiri → lolos", async () => {
  let next: KtpReading = reading({ nik: "3507010101900001", fullName: "ORANG LAIN" });
  const w = await aiWorld(() => next); const api = await startApi(w);
  try {
    const s = await api.call("POST", "/ipit/registrations", { form: await regForm(NIK, "pemuda.rev@contoh.invalid") }); const id = idOf(w, s.json.registrationNumber);
    await processRegistrationChecks(w.d);
    const st = stOf(w, id);
    assert.equal(st.status, "perlu-perbaikan"); assert.deepEqual(JSON.parse(st.revision_fields_json!), ["idPhoto", "fullName"]);
    assert.match(st.public_note!, /Pemeriksaan otomatis/); assert.match(st.public_note!, /NIK pada foto KTP/);
    assert.equal(notified(w, "registration.submitted"), 0, "tidak membebani admin");
    const dec = { ...q.one<{ action: string; by_system: number; actor_id: string | null }>(w.d.db, "SELECT action, by_system, actor_id FROM youth_registration_decisions WHERE registration_id = ?", id)! };
    assert.deepEqual(dec, { action: "revise", by_system: 1, actor_id: null });
    assert.ok(q.one(w.d.db, "SELECT 1 FROM audit_logs WHERE action = 'registration.auto_revise' AND entity_id = ?", id));
    const pub = (await api.call("POST", "/ipit/registrations/status", { body: { registrationNumber: s.json.registrationNumber, birthDate: BIRTH } })).json;
    assert.deepEqual(pub.revisionFields, ["idPhoto", "fullName"]);
    // Perbaikan
    next = reading();
    const img = await jpeg(9); const f = new FormData();
    f.set("registrationNumber", s.json.registrationNumber); f.set("birthDate", BIRTH); f.set("value.fullName", "Pemuda Sintetis");
    f.set("file.idPhoto", new Blob([new Uint8Array(img)], { type: "image/jpeg" }), "ktp-baru.jpg");
    const rs = await api.call("POST", "/ipit/registrations/resubmit", { form: f });
    assert.equal(rs.status, 200, JSON.stringify(rs.json)); assert.equal(rs.json.status, "menunggu-verifikasi");
    await processRegistrationChecks(w.d);
    assert.equal(stOf(w, id).status, "menunggu-verifikasi"); assert.equal(notified(w, "registration.resubmitted"), 1);
    assert.equal(q.all(w.d.db, "SELECT 1 FROM registration_checks WHERE registration_id = ?", id).length, 2);
  } finally { await api.close(); }
});

test("REG-CHECK: NIK mustahil → tolak otomatis seketika (tanpa AI); NIK ↔ tanggal lahir beda → minta perbaikan; 3 putaran gagal → tolak", async () => {
  const w = await aiWorld(() => reading()); const api = await startApi(w); const prov = w.provider as ScriptedProvider;
  try {
    const bad = await api.call("POST", "/ipit/registrations", { form: await regForm("9973010302010031", "palsu@contoh.invalid") });
    assert.equal(bad.status, 201); const idb = idOf(w, bad.json.registrationNumber);
    assert.equal(stOf(w, idb).status, "ditolak"); assert.match(stOf(w, idb).public_note!, /provinsi/);
    assert.equal(prov.calls.filter((c) => c.task === "registration").length, 0, "aturan pasti tidak perlu AI");
    const pub = (await api.call("POST", "/ipit/registrations/status", { body: { registrationNumber: bad.json.registrationNumber, birthDate: BIRTH } })).json;
    assert.equal(pub.status, "ditolak");

    // Tanggal lahir tidak sesuai NIK → lapis 1 langsung minta perbaikan, AI belum dipanggil (hemat biaya)
    const wrong = "2001-03-04";
    const s = await api.call("POST", "/ipit/registrations", { form: await regForm("3273010302010041", "typo@contoh.invalid", { birthDate: wrong }) });
    const id = idOf(w, s.json.registrationNumber);
    assert.equal(stOf(w, id).status, "perlu-perbaikan"); assert.deepEqual(JSON.parse(stOf(w, id).revision_fields_json!), ["birthDate"]);
    // Pendaftar mengirim tanggal yang tetap salah 3x → putaran ke-4 ditolak
    let birth = wrong;
    for (let i = 0; i < 3; i++) {
      const f = new FormData(); const nb = `2001-03-0${5 + i}`;
      f.set("registrationNumber", s.json.registrationNumber); f.set("birthDate", birth); f.set("value.birthDate", nb);
      const rs = await api.call("POST", "/ipit/registrations/resubmit", { form: f }); assert.equal(rs.status, 200, JSON.stringify(rs.json)); birth = nb;
      assert.equal(rs.json.status, i < 2 ? "perlu-perbaikan" : "ditolak", `putaran ${i + 1}`);
    }
    assert.match(stOf(w, id).public_note!, /3 kali perbaikan/);
    assert.equal(prov.calls.filter((c) => c.task === "registration").length, 0, "isian salah diperbaiki dulu sebelum KTP dibaca AI");
  } finally { await api.close(); }
});

test("REG-CHECK: AI gagal/menolak → antrean admin; AI ragu → admin; keputusan admin lebih dulu → hasil tidak dipakai", async () => {
  let mode: "ok" | "refusal" | "ratelimit" | "lowconf" = "ok";
  const w = await aiWorld(() => {
    if (mode === "refusal") throw new AiError("refusal", "Model menolak menjawab.");
    if (mode === "ratelimit") throw new AiError("rate_limit", "429", 429);
    return mode === "lowconf" ? reading({ documentType: "bukan-dokumen-identitas", confidence: 0.4 }) : reading();
  });
  const api = await startApi(w); const prov = w.provider as ScriptedProvider; const sa = await api.as("sa@t.id");
  try {

    mode = "refusal";
    const n2 = await api.call("POST", "/ipit/registrations", { form: await regForm("3273010302010051", "refusal@contoh.invalid") }); const id2 = idOf(w, n2.json.registrationNumber);
    await processRegistrationChecks(w.d);
    assert.deepEqual({ ...q.one(w.d.db, "SELECT status, outcome FROM registration_checks WHERE registration_id = ?", id2) }, { status: "failed", outcome: "manual" });
    assert.equal(stOf(w, id2).status, "menunggu-verifikasi"); assert.equal(notified(w, "registration.submitted"), 1);

    mode = "ratelimit";
    const n3 = await api.call("POST", "/ipit/registrations", { form: await regForm("3273010302010061", "rl@contoh.invalid") }); const id3 = idOf(w, n3.json.registrationNumber);
    await processRegistrationChecks(w.d, 1);
    assert.deepEqual({ ...q.one(w.d.db, "SELECT status, attempts FROM registration_checks WHERE registration_id = ?", id3) }, { status: "queued", attempts: 1 }, "429 → antre ulang");
    await processRegistrationChecks(w.d);
    assert.deepEqual({ ...q.one(w.d.db, "SELECT status, outcome, attempts FROM registration_checks WHERE registration_id = ?", id3) }, { status: "failed", outcome: "manual", attempts: 3 });

    mode = "lowconf";
    const n4 = await api.call("POST", "/ipit/registrations", { form: await regForm("3273010302010071", "ragu@contoh.invalid") }); const id4 = idOf(w, n4.json.registrationNumber);
    await processRegistrationChecks(w.d);
    assert.equal(q.one<{ outcome: string }>(w.d.db, "SELECT outcome FROM registration_checks WHERE registration_id = ?", id4)!.outcome, "manual");
    assert.equal(stOf(w, id4).status, "menunggu-verifikasi");

    // Admin memutuskan saat pemeriksaan masih antre → hasil AI tidak menimpa keputusan admin
    mode = "ok";
    const n5 = await api.call("POST", "/ipit/registrations", { form: await regForm("3273010302010081", "balapan@contoh.invalid") }); const id5 = idOf(w, n5.json.registrationNumber);
    assert.equal((await api.call("POST", `/ipit/registrations/${id5}/decision`, { token: sa, body: { decision: "reject", note: "Ditolak admin sebelum AI selesai." } })).status, 200);
    await processRegistrationChecks(w.d);
    assert.equal(stOf(w, id5).status, "ditolak");
    assert.equal(q.one<{ applied: number }>(w.d.db, "SELECT applied FROM registration_checks WHERE registration_id = ?", id5)!.applied, 0);
  } finally { await api.close(); }
});

test("REG-CHECK: persetujuan pemeriksaan AI wajib (tanpa centang → 422); pendaftaran lama tanpa persetujuan tidak pernah dikirim ke AI", async () => {
  const w = await aiWorld(() => reading()); const api = await startApi(w); const prov = w.provider as ScriptedProvider; const sa = await api.as("sa@t.id");
  try {
    // Persetujuan pemeriksaan AI WAJIB: tanpa centang → 422, tidak ada yang tersimpan
    const n0 = await api.call("POST", "/ipit/registrations", { form: await regForm(NIK, "tanpa.ai@contoh.invalid", {}, false) });
    assert.equal(n0.status, 422); assert.ok(n0.json.fieldErrors.consentAiCheck);
    assert.equal(q.all(w.d.db, "SELECT 1 FROM youth_registrations").length, 0);
    // Pendaftaran lama (sebelum diwajibkan, ai_check_consent=0) → tidak pernah dikirim ke AI, antrean admin
    const n1 = await api.call("POST", "/ipit/registrations", { form: await regForm(NIK, "lama@contoh.invalid") }); const id1 = idOf(w, n1.json.registrationNumber);
    q.run(w.d.db, "UPDATE youth_registrations SET ai_check_consent = 0 WHERE id = ?", id1);
    await processRegistrationChecks(w.d); const before = prov.calls.length;
    q.run(w.d.db, "DELETE FROM registration_checks WHERE registration_id = ?", id1);
    q.run(w.d.db, "UPDATE youth_registrations SET status = 'menunggu-verifikasi' WHERE id = ?", id1);
    assert.equal((await api.call("POST", `/ipit/registrations/${id1}/recheck`, { token: sa })).status, 200);
    const c1 = { ...q.one<{ status: string; outcome: string }>(w.d.db, "SELECT status, outcome FROM registration_checks WHERE registration_id = ?", id1)! };
    assert.deepEqual(c1, { status: "unavailable", outcome: "manual" }); assert.equal(prov.calls.length, before);
    const d1 = (await api.call("GET", `/ipit/registrations/${id1}`, { token: sa })).json;
    assert.match(d1.check.skipReason, /sebelum pemeriksaan AI diwajibkan/);
  } finally { await api.close(); }
});

test("REG-CHECK: periksa ulang oleh admin (cakupan provinsi, tidak dobel, hanya status menunggu)", async () => {
  const w = await aiWorld(() => reading()); const api = await startApi(w);
  try {
    w.d.cfg.ai.models.registration = null; // AI sempat belum siap
    const s = await api.call("POST", "/ipit/registrations", { form: await regForm(NIK, "ulang@contoh.invalid") }); const id = idOf(w, s.json.registrationNumber);
    assert.equal(q.one<{ outcome: string }>(w.d.db, "SELECT outcome FROM registration_checks WHERE registration_id = ?", id)!.outcome, "manual");
    w.d.cfg.ai.models.registration = "test-model-reg";
    assert.equal((await api.call("POST", `/ipit/registrations/${id}/recheck`, { token: await api.as("rv@t.id") })).status, 403);
    const r1 = await api.call("POST", `/ipit/registrations/${id}/recheck`, { token: await api.as("pa@t.id") });
    assert.equal(r1.status, 200, JSON.stringify(r1.json)); assert.equal(r1.json.status, "queued");
    assert.equal((await api.call("POST", `/ipit/registrations/${id}/recheck`, { token: await api.as("pa@t.id") })).json.code, "CHECK_RUNNING");
    await processRegistrationChecks(w.d);
    assert.equal(notified(w, "registration.checked"), 1);
    assert.equal((await api.call("GET", `/ipit/registrations/${id}`, { token: await api.as("sa@t.id") })).json.check.outcome, "pass");
  } finally { await api.close(); }
});

test("AnthropicProvider (SDK resmi, fetch palsu): permintaan structured outputs + gambar/PDF + fallback; refusal & 429 dipetakan", async () => {
  const bodies: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];
  let reply: () => Response = () => new Response(JSON.stringify({ id: "msg_1", type: "message", role: "assistant", model: "claude-opus-5-5", stop_reason: "end_turn", stop_sequence: null,
    content: [{ type: "text", text: JSON.stringify({ ok: true }) }], usage: { input_tokens: 1200, output_tokens: 80 } }), { status: 200, headers: { "content-type": "application/json" } });
  const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => { bodies.push({ url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) }); return reply(); }) as typeof fetch;
  const cfg = { provider: "anthropic", apiKey: "sk-ant-uji", baseUrl: "", models: {}, timeoutMs: 5000, maxRetries: 0, pricing: {}, sendImages: true } as never;
  const p = new AnthropicProvider(cfg, { fetch: fakeFetch });
  const schema = { type: "object", properties: { ok: { type: "string", maxLength: 5 }, n: { type: "number", minimum: 0, maximum: 1 } }, required: ["ok", "n"], additionalProperties: false };
  const r = await p.complete({ task: "registration", model: "claude-opus-5-5", system: "S", user: "U", schemaName: "x", jsonSchema: schema, timeoutMs: 5000,
    images: [{ mime: "image/jpeg", base64: "AAAA" }, { mime: "application/pdf", base64: "JVBE" }] });
  assert.deepEqual(r.json, { ok: true }); assert.equal(r.inputTokens, 1200); assert.equal(r.model, "claude-opus-5-5");
  const b = bodies[0]!;
  assert.match(b.url, /\/v1\/messages/); assert.match(b.headers.get("anthropic-beta") ?? "", /server-side-fallback-2026-07-01/);
  assert.equal(b.body.model, "claude-opus-5-5"); assert.equal(b.body.fallbacks, "default"); assert.equal(b.body.system, "S");
  const oc = b.body.output_config as { effort: string; format: { type: string; schema: Record<string, unknown> } };
  assert.equal(oc.effort, "medium"); assert.equal(oc.format.type, "json_schema");
  assert.ok(!JSON.stringify(oc.format.schema).includes("maxLength") && !JSON.stringify(oc.format.schema).includes("minimum"), "batas numerik/panjang dibuang dari skema kirim");
  const content = (b.body.messages as { content: { type: string }[] }[])[0]!.content.map((c) => c.type);
  assert.deepEqual(content, ["image", "document", "text"]);

  reply = () => new Response(JSON.stringify({ id: "msg_2", type: "message", role: "assistant", model: "claude-opus-5-5", stop_reason: "refusal", stop_sequence: null, content: [], usage: { input_tokens: 10, output_tokens: 0 } }), { status: 200, headers: { "content-type": "application/json" } });
  await assert.rejects(p.complete({ task: "registration", model: "m", system: "S", user: "U", schemaName: "x", jsonSchema: schema, timeoutMs: 5000 }), (e: unknown) => e instanceof AiError && e.kind === "refusal");
  reply = () => new Response(JSON.stringify({ type: "error", error: { type: "rate_limit_error", message: "slow down" } }), { status: 429, headers: { "content-type": "application/json" } });
  await assert.rejects(p.complete({ task: "registration", model: "m", system: "S", user: "U", schemaName: "x", jsonSchema: schema, timeoutMs: 5000 }), (e: unknown) => e instanceof AiError && e.kind === "rate_limit");
  await assert.rejects(new AnthropicProvider({ ...(cfg as object), apiKey: null } as never).complete({ task: "registration", model: "m", system: "S", user: "U", schemaName: "x", jsonSchema: schema, timeoutMs: 5000 }), (e: unknown) => e instanceof AiError && e.kind === "not_configured");
});
