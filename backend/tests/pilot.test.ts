// Controlled Pilot: workflow, evidence capture, integritas, sign-off, laporan — lewat HTTP nyata (server in-process, SQLite asli, data sintetis).
// Membuktikan: status hanya dari evidence nyata + verifikasi pihak kedua; centang manual / lokal / otomasi / tanpa bukti TIDAK menjadi PASS.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { makeWorld, q, PW, enrollMfa, otpFor, envFor, BACKEND_DIR } from "./helpers";
import { startApi } from "./http-helper";
import { createUser } from "../src/auth";
import { openDb } from "../src/db";
import { checkIntegrity } from "../src/maintenance";
import { PILOT_STAGES, PILOT_TESTS, SIGNOFF_AREAS, pilotPlanMarkdown } from "../src/pilot-plan";
import { PILOT_STATUSES, findSensitive, verifyPilotChain, computeWorkflow } from "../src/pilot";

const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
const NOW = "2026-06-10T07:30:00Z";
const diag = (o: { android?: boolean; webdriver?: boolean; geoOk?: number; camera?: boolean; idb?: boolean; battery?: boolean } = {}) => Buffer.from(JSON.stringify({
  kind: "IPIT-DEVICE-DIAGNOSTIC/1", createdAt: NOW, deviceLabel: "HP-01", release: "rc1",
  env: { userAgent: o.android === false ? "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140" : "Mozilla/5.0 (Linux; Android 14; SM-A145F) Chrome/140", isAndroid: o.android !== false, webdriver: o.webdriver ?? false,
    battery: o.battery === false ? null : { levelPct: 80, charging: false } },
  geo: { summary: { okCount: o.geoOk ?? 5, medianM: 8 }, samples: [] }, camera: o.camera === false ? null : { freshFromCamera: true, sizeKb: 3000 }, idb: { ok: o.idb !== false },
}));

async function world() {
  const w = await makeWorld();
  // Pilot Terkendali hanya Super Admin: verifikator pihak kedua = Super Admin LAIN (fixture uji, bukan data operasional).
  await createUser(w.d.db, { email: "sa2@t.id", name: "Super Admin Dua", password: PW, role: "super_admin" }, w.clock.t);
  const api = await startApi(w);
  const tok = (e: string) => api.as(e);
  const post = async (e: string, path: string, body: Record<string, unknown>) => api.call("POST", path, { token: await tok(e), body });
  const get = async (e: string, path: string) => api.call("GET", path, { token: await tok(e) });
  const attach = async (e: string, bytes: Buffer, name = "bukti.json", mime = "application/json") => { const f = new FormData(); f.set("file", new Blob([new Uint8Array(bytes)], { type: mime }), name); return api.call("POST", "/ipit/pilot/attachments", { token: await tok(e), form: f }); };
  const ev = async (e: string, testId: string, over: Record<string, unknown> = {}, files: Buffer[] = [Buffer.from(`log sintetis ${testId} ${Math.random()}`)]) => {
    const ids: string[] = []; for (const f of files) { const r = await attach(e, f, "bukti.txt", "text/plain"); assert.equal(r.status, 201, JSON.stringify(r.json)); ids.push(r.json.id); }
    return post(e, "/ipit/pilot/evidence", { testId, environment: "staging", target: "stg-host-01", operator: "Operator Uji", executedAt: NOW, actual: "Teramati sesuai langkah uji (sintetis).", result: "PASS", appVersion: "rc1", attachments: ids, ...over });
  };
  const status = async (id: string) => (await get("sa@t.id", `/ipit/pilot/tests/${id}`)).json.state;
  const wf = async () => (await get("sa@t.id", "/ipit/pilot/workflow")).json;
  const stage = async (id: string) => (await wf()).stages.find((s: { id: string }) => s.id === id);
  return { w, api, post, get, attach, ev, status, wf, stage };
}

test("PILOT-PLAN: S-01..S-15, RA-01..RA-13, D1..D15 lengkap; 9 tahap; 6 area sign-off; dokumen rencana sinkron", () => {
  const ids = PILOT_TESTS.map((t) => t.id);
  assert.deepEqual(ids.filter((x) => /^S-/.test(x)).sort(), Array.from({ length: 15 }, (_, i) => `S-${String(i + 1).padStart(2, "0")}`));
  assert.deepEqual(ids.filter((x) => /^RA-/.test(x)), Array.from({ length: 13 }, (_, i) => `RA-${String(i + 1).padStart(2, "0")}`));
  assert.deepEqual(ids.filter((x) => /^D\d/.test(x)), Array.from({ length: 15 }, (_, i) => `D${i + 1}`));
  assert.equal(new Set(ids).size, ids.length); assert.deepEqual(PILOT_STAGES.map((s) => s.n), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  for (const t of PILOT_TESTS) { assert.ok(PILOT_STAGES.some((s) => s.tests.includes(t.id)), t.id); assert.ok(!t.req.envs.includes("local") && !t.req.envs.includes("ci"), `${t.id}: lokal tidak boleh jadi bukti`); assert.ok(t.req.minEvidence >= 1); }
  for (const t of PILOT_TESTS.filter((x) => /^(D\d|RA-)/.test(x.id))) assert.ok(t.req.device, `${t.id} wajib perangkat`);
  for (const t of PILOT_TESTS.filter((x) => /^RA-/.test(x.id))) assert.ok(t.req.authenticator);
  assert.equal(SIGNOFF_AREAS.length, 6);
  assert.equal(readFileSync(join(BACKEND_DIR, "..", "docs", "PILOT-TEST-PLAN.md"), "utf8"), pilotPlanMarkdown(), "jalankan npm run pilot:plan-doc");
});

test("PILOT-DEFAULT: tanpa evidence semua uji NOT VERIFIED; tahap MFA BLOCKED (penanda tangan ber-MFA kurang); tidak ada tahap DEC; reward produksi DISABLED", async () => {
  const x = await world();
  try {
    const wf = await x.wf();
    const tests = wf.stages.flatMap((s: { tests: { status: string }[] }) => s.tests);
    assert.equal(tests.length, PILOT_TESTS.length); assert.ok(tests.every((t: { status: string }) => t.status === "NOT VERIFIED"));
    const st = Object.fromEntries(wf.stages.map((s: { id: string; status: string }) => [s.id, s.status]));
    assert.deepEqual(st, { infra: "READY", staging: "NOT STARTED", mfa: "BLOCKED", backup: "NOT STARTED", authenticator: "NOT STARTED", android: "NOT STARTED", field: "NOT STARTED", evidence: "NOT STARTED", signoff: "NOT STARTED" });
    for (const s of wf.stages) assert.ok(PILOT_STATUSES.includes(s.status));
    assert.match(wf.stages[2].reasons[0], /Penanda tangan .* 0\/2/); assert.equal(wf.decisions, undefined); assert.deepEqual([wf.signerReadiness.required, wf.signerReadiness.ready], [2, 0]);
    assert.ok(!wf.areas.some((a: { id: string }) => a.id === "owner-decisions")); assert.doesNotMatch(JSON.stringify(wf), /DEC-\d/);
    assert.equal(wf.rewardProduction.status, "DISABLED"); assert.equal(wf.pilotComplete, false);
    // Pilot hanya Super Admin: peran lain ditolak di setiap endpoint (akses langsung via API)
    for (const e of ["pa@t.id", "c1@t.id", "rv@t.id"]) for (const p of ["/ipit/pilot/workflow", "/ipit/pilot/tests/S-01", "/ipit/pilot/report", "/ipit/pilot/integrity"]) assert.equal((await x.get(e, p)).status, 403, `${e} ${p}`);
    for (const e of ["pa@t.id", "c1@t.id"]) assert.equal((await x.post(e, "/ipit/pilot/evidence", { testId: "S-01" })).status, 403, e);
  } finally { await x.api.close(); }
});

test("PILOT-EVIDENCE: lokal/tanpa bukti/tanpa verifikasi ≠ PASS; verifikasi pihak kedua wajib; FAIL/BLOCKED wajib alasan; evidence terakhir menentukan", async () => {
  const x = await world();
  try {
    // lokal + lampiran + verifikasi → tetap NOT VERIFIED
    let r = await x.ev("sa@t.id", "S-01", { environment: "local" }); assert.equal(r.status, 201);
    assert.equal((await x.post("sa2@t.id", `/ipit/pilot/evidence/${r.json.id}/review`, { decision: "accept" })).status, 200);
    let s = await x.status("S-01"); assert.equal(s.status, "NOT VERIFIED"); assert.match(s.reasons.join(), /bukan lingkungan nyata/);
    // staging tanpa lampiran (centang manual) → NOT VERIFIED
    r = await x.ev("sa@t.id", "S-01", {}, []); await x.post("sa2@t.id", `/ipit/pilot/evidence/${r.json.id}/review`, { decision: "accept" });
    s = await x.status("S-01"); assert.equal(s.status, "NOT VERIFIED"); assert.match(s.reasons.join(), /centang manual/);
    // staging + lampiran, belum diverifikasi → NOT VERIFIED; verifikasi sendiri → 403 (API & trigger DB)
    r = await x.ev("sa@t.id", "S-01", { expected: "PALSU", description: "PALSU" });
    s = await x.status("S-01"); assert.equal(s.status, "NOT VERIFIED"); assert.match(s.reasons.join(), /pihak kedua/);
    assert.equal((await x.post("sa@t.id", `/ipit/pilot/evidence/${r.json.id}/review`, { decision: "accept" })).json.code, "PILOT_SELF_REVIEW");
    assert.throws(() => q.run(x.w.d.db, "INSERT INTO pilot_records(id,kind,test_id,ref_id,actor_id,actor_role,at,body_json,prev_hash,hash) VALUES ('x','review','S-01',?,?, 'super_admin','t','{}','p',?)", r.json.id, x.w.sa.id, "a".repeat(64)), /review tidak sah/);
    assert.equal((await x.post("rv@t.id", `/ipit/pilot/evidence/${r.json.id}/review`, { decision: "accept" })).status, 403, "reviewer bukan verifikator pilot");
    assert.equal((await x.post("sa2@t.id", `/ipit/pilot/evidence/${r.json.id}/review`, { decision: "accept" })).status, 200);
    assert.equal((await x.post("sa2@t.id", `/ipit/pilot/evidence/${r.json.id}/review`, { decision: "accept" })).json.code, "PILOT_ALREADY_REVIEWED");
    s = await x.status("S-01"); assert.equal(s.status, "PASS");
    const detail = (await x.get("sa@t.id", "/ipit/pilot/tests/S-01")).json;
    assert.notEqual(detail.history[0].evidence.expected, "PALSU", "expected/deskripsi diisi server dari rencana"); assert.equal(detail.history[0].evidence.planVersion.startsWith("pilot-plan/"), true);
    assert.equal((await x.stage("infra")).status, "IN PROGRESS");
    // ditolak verifikator → NOT VERIFIED
    r = await x.ev("sa2@t.id", "S-04"); await x.post("sa@t.id", `/ipit/pilot/evidence/${r.json.id}/review`, { decision: "reject", note: "Bukti enkripsi tidak menunjukkan volume backup." });
    s = await x.status("S-04"); assert.equal(s.status, "NOT VERIFIED"); assert.match(s.reasons.join(), /Ditolak verifikator/);
    // FAIL/BLOCKED wajib alasan
    assert.equal((await x.ev("sa@t.id", "S-05", { result: "FAIL" })).status, 422);
    assert.equal((await x.ev("sa@t.id", "S-05", { result: "FAIL", reason: "Izin berkas kunci 0644 (harus 0440)." })).status, 201);
    assert.equal((await x.status("S-05")).status, "FAIL"); assert.equal((await x.stage("infra")).status, "FAIL");
    assert.equal((await x.ev("sa@t.id", "INF-02", { result: "BLOCKED", reason: "Domain staging belum disediakan pemilik." })).status, 201);
    assert.equal((await x.status("INF-02")).status, "BLOCKED");
    // evidence terbaru menggantikan (riwayat tetap)
    r = await x.ev("sa@t.id", "S-05"); await x.post("sa2@t.id", `/ipit/pilot/evidence/${r.json.id}/review`, { decision: "accept" });
    assert.equal((await x.status("S-05")).status, "PASS"); assert.equal((await x.get("sa@t.id", "/ipit/pilot/tests/S-05")).json.history.length, 2);
    // validasi & peran
    assert.equal((await x.ev("sa@t.id", "S-06", { executedAt: "2027-01-01T00:00:00Z" })).status, 422, "masa depan");
    assert.equal((await x.ev("sa@t.id", "S-06", { appVersion: "" })).status, 422, "versi wajib");
    assert.equal((await x.post("c1@t.id", "/ipit/pilot/evidence", { testId: "S-06" })).status, 403, "pendamping tidak dapat mengakses modul pilot");
    assert.equal((await x.ev("sa2@t.id", "D2", { environment: "field", device: { model: "SM-A145F", os: "Android 14", browser: "Chrome 140" } })).status, 201);
    assert.equal((await x.get("sa@t.id", "/ipit/pilot/tests/X-99")).status, 404);
  } finally { await x.api.close(); }
});

test("PILOT-SENSITIVE: rahasia MFA, QR, kode pemulihan, NIK, kata sandi, OTP, token ditolak di isian & lampiran; tidak tersimpan, tidak dipantulkan", async () => {
  const x = await world();
  try {
    const secret = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
    const bad = [`otpauth://totp/GENTANI%20IPIT:a?secret=${secret}`, `kunci ${secret}`, "JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP", "kode pemulihan 3F9A2-B71C0", "NIK 3273010101900001", "password: Rahasia123", "otp 123456", "Authorization: Bearer abcdefghijklmnopqrstuvwxyz0123", "data:image/svg+xml;base64,PHN2Zz4=", "HMAC_KEY=0123456789abcdef0123"];
    for (const b of bad) assert.ok(findSensitive(b).length > 0, b);
    for (const ok of ["Login & logout sesuai TTL; rilis 9f3c2ab", "nilai acak 0.4398217762133971", "epoch-ns 1749542400000000", "sha256 " + "a".repeat(64), "UUID 1b4e28ba-2fa1-11d2-883f-0016d3cca427", "Akurasi median 8,2 m; 5/5 sampel"]) assert.deepEqual(findSensitive(ok), [], ok);
    const before = q.one<{ n: number }>(x.w.d.db, "SELECT COUNT(*) AS n FROM pilot_records")!.n;
    for (const b of bad.slice(0, 7)) {
      const r = await x.ev("sa@t.id", "RA-13", { actual: `Teramati: ${b}` }); assert.equal(r.status, 422, b); assert.equal(r.json.code, "PILOT_SENSITIVE_DATA");
      assert.ok(!r.raw.toString().includes(secret) && !r.raw.toString().includes("3273010101900001") && !r.raw.toString().includes("Rahasia123"), "nilai tidak dipantulkan");
    }
    assert.equal((await x.ev("sa@t.id", "RA-13", { device: { model: "Pixel", os: "Android 15", browser: secret } })).status, 422, "di field perangkat");
    const atts = q.one<{ n: number }>(x.w.d.db, "SELECT COUNT(*) AS n FROM pilot_attachments")!.n;
    for (const body of [JSON.stringify({ step: "RA-03", otp: "123456" }), `log enroll\nqr=data:image/svg+xml;base64,PHN2Zz4=\n`, `recovery: 3F9A2-B71C0\n`]) {
      const r = await x.attach("sa@t.id", Buffer.from(body), "log.txt", "text/plain"); assert.equal(r.status, 422); assert.equal(r.json.code, "PILOT_SENSITIVE_DATA");
    }
    assert.equal(q.one<{ n: number }>(x.w.d.db, "SELECT COUNT(*) AS n FROM pilot_attachments")!.n, atts, "lampiran sensitif tidak tersimpan");
    assert.equal(q.one<{ n: number }>(x.w.d.db, "SELECT COUNT(*) AS n FROM pilot_records")!.n, before, "evidence sensitif tidak tersimpan");
    assert.equal((await x.attach("sa@t.id", Buffer.from([0x4d, 0x5a, 0, 1, 2]), "x.exe", "application/octet-stream")).status, 415);
    const dump = q.all<{ body_json: string }>(x.w.d.db, "SELECT body_json FROM pilot_records").map((r) => r.body_json).join() + q.all<{ detail_json: string }>(x.w.d.db, "SELECT detail_json FROM audit_logs").map((r) => r.detail_json).join();
    assert.ok(!dump.includes(secret) && !dump.includes("3F9A2-B71C0"));
  } finally { await x.api.close(); }
});

test("PILOT-DEVICE: D-tests wajib diagnostik Android NYATA (webdriver/desktop ditolak), GPS/kamera nyata, perangkat; RA wajib autentikator", async () => {
  const x = await world();
  try {
    const dev = { environment: "field", device: { model: "SM-A145F", os: "Android 14", browser: "Chrome 140" } };
    const verify = async (id: string) => { const r = await x.post("sa2@t.id", `/ipit/pilot/evidence/${id}/review`, { decision: "accept" }); assert.equal(r.status, 200); };
    const run = async (testId: string, files: Buffer[], over: Record<string, unknown> = dev) => { const ids: string[] = []; for (const f of files) { const a = await x.attach("sa@t.id", f); assert.equal(a.status, 201, JSON.stringify(a.json)); ids.push(a.json.id); }
      const r = await x.post("sa@t.id", "/ipit/pilot/evidence", { testId, target: "HP-01", operator: "Pendamping Uji", executedAt: NOW, actual: "Diuji di ponsel fisik (sintetis untuk tes otomatis).", result: "PASS", appVersion: "rc1", attachments: ids, ...over });
      assert.equal(r.status, 201, JSON.stringify(r.json)); await verify(r.json.id); return x.status(testId); };
    let s = await run("D4", [diag({ webdriver: true })]); assert.equal(s.status, "NOT VERIFIED"); assert.match(s.reasons.join(), /otomasi\/webdriver/);
    s = await run("D4", [diag({ android: false })]); assert.match(s.reasons.join(), /bukan dari perangkat Android/);
    s = await run("D4", [diag({ geoOk: 0 })]); assert.match(s.reasons.join(), /GPS/);
    s = await run("D4", [Buffer.from("catatan tanpa diagnostik")]); assert.match(s.reasons.join(), /Diagnostik Perangkat/);
    s = await run("D4", [diag()], { environment: "field" }); assert.match(s.reasons.join(), /model & OS/);
    s = await run("D3", [diag({ camera: false })]); assert.match(s.reasons.join(), /kamera/);
    s = await run("D4", [diag()]); assert.equal(s.status, "PASS");
    const up = await x.attach("sa@t.id", diag()); assert.equal(up.json.diagnostic.isAndroid, true); assert.equal(up.json.diagnostic.webdriver, false); assert.equal(up.json.diagnostic.geoOk, 5);
    // RA tanpa autentikator → NOT VERIFIED; dengan → PASS
    const ra = async (over: Record<string, unknown>) => { const r = await x.ev("sa@t.id", "RA-02", { device: { model: "Pixel 7", os: "Android 15", browser: "-" }, ...over }); await x.post("sa2@t.id", `/ipit/pilot/evidence/${r.json.id}/review`, { decision: "accept" }); return x.status("RA-02"); };
    assert.match((await ra({})).reasons.join(), /autentikator/);
    assert.equal((await ra({ authenticator: { app: "Aegis", version: "3.2" } })).status, "PASS");
  } finally { await x.api.close(); }
});

test("PILOT-INTEGRITY: append-only (trigger), perubahan isi terdeteksi rantai hash, lampiran diubah terdeteksi; lampiran ikut cek integritas/backup; akses unduh dibatasi", async () => {
  const x = await world();
  try {
    const r = await x.ev("sa@t.id", "S-01"); await x.post("sa2@t.id", `/ipit/pilot/evidence/${r.json.id}/review`, { decision: "accept" });
    assert.throws(() => q.run(x.w.d.db, "UPDATE pilot_records SET body_json = '{}'"), /append-only/); assert.throws(() => q.run(x.w.d.db, "DELETE FROM pilot_records"), /append-only/);
    assert.throws(() => q.run(x.w.d.db, "UPDATE pilot_attachments SET sha256 = ?", "b".repeat(64)), /append-only/); assert.throws(() => q.run(x.w.d.db, "DELETE FROM pilot_attachments"), /append-only/);
    const attId = (await x.get("sa@t.id", "/ipit/pilot/tests/S-01")).json.history[0].evidence.attachments[0].id as string;
    const dl = await x.get("sa2@t.id", `/ipit/pilot/attachments/${attId}`); assert.equal(dl.status, 200); assert.equal(dl.headers.get("x-content-sha256"), sha(dl.raw)); assert.equal(dl.headers.get("cache-control"), "private, no-store");
    assert.equal((await x.get("c1@t.id", `/ipit/pilot/attachments/${attId}`)).status, 403, "bukan pengunggah/verifikator");
    assert.ok(q.one(x.w.d.db, "SELECT 1 FROM stored_files WHERE source = 'pilot_evidence' AND id = ?", attId), "ikut backup/cek integritas/rotasi kunci");
    assert.equal((await x.get("sa@t.id", "/ipit/pilot/integrity")).json.chain.intact, true);
    assert.equal((await x.get("rv@t.id", "/ipit/pilot/integrity")).status, 403);
    // lampiran diubah di penyimpanan
    const key = q.one<{ storage_key: string }>(x.w.d.db, "SELECT storage_key FROM pilot_attachments WHERE id = ?", attId)!.storage_key;
    await x.w.d.store.put(key, Buffer.from("diubah"), "text/plain");
    const integ = (await x.get("sa@t.id", "/ipit/pilot/integrity")).json; assert.equal(integ.attachments.ok, false); assert.deepEqual(integ.attachments.mismatch, [attId]);
    assert.equal((await x.get("sa2@t.id", `/ipit/pilot/attachments/${attId}`)).status, 500);
    assert.ok((await checkIntegrity(x.w.d)).attachments.hashMismatch.includes(attId), "db:check juga mendeteksi");
    const wf1 = await computeWorkflow(x.w.d); assert.equal(wf1.stages.find((s) => s.id === "evidence")!.status, "FAIL");
    // isi catatan diubah (trigger dilepas = penyerang dengan akses DB) → rantai rusak
    x.w.d.db.exec("DROP TRIGGER trg_pilot_records_no_update");
    q.run(x.w.d.db, "UPDATE pilot_records SET body_json = replace(body_json, '\"result\":\"PASS\"', '\"result\":\"PASS\" ') WHERE seq = 1");
    const ch = verifyPilotChain(x.w.d.db); assert.equal(ch.intact, false); assert.equal(ch.firstBrokenSeq, 1);
  } finally { await x.api.close(); }
});

test("PILOT-SIGNOFF: hanya bila hasil aktual area PASS; kata sandi + MFA; hanya Super Admin; kuorum; terikat potret (kedaluwarsa saat evidence berubah)", async () => {
  const x = await world();
  try {
    const ap = q.one<{ id: string; email: string }>(x.w.d.db, "SELECT id, email FROM users WHERE email = 'sa2@t.id'")!;
    await enrollMfa(x.w, x.w.sa); await enrollMfa(x.w, ap); await enrollMfa(x.w, x.w.pa);
    const so = (e: string, u: { id: string }, body: Record<string, unknown>) => x.post(e, "/ipit/pilot/signoffs", { password: PW, otp: otpFor(x.w, u), note: "Hasil aktual area ditinjau lengkap.", decision: "approve", ...body });
    let r = await so("sa@t.id", x.w.sa, { area: "sop" }); assert.equal(r.status, 409); assert.equal(r.json.code, "PILOT_AREA_NOT_PASS");
    for (const id of ["OPS-01", "OPS-02"]) { const e = await x.ev("sa2@t.id", id); await x.post("sa@t.id", `/ipit/pilot/evidence/${e.json.id}/review`, { decision: "accept" }); }
    assert.equal((await x.post("sa@t.id", "/ipit/pilot/signoffs", { area: "sop", decision: "approve", note: "Hasil aktual area ditinjau lengkap.", password: PW })).status, 403, "tanpa OTP");
    assert.equal((await x.post("sa@t.id", "/ipit/pilot/signoffs", { area: "sop", decision: "approve", note: "Hasil aktual area ditinjau lengkap.", password: "salah", otp: "000000" })).json.code, "REAUTH_FAILED");
    assert.equal((await x.post("rv@t.id", "/ipit/pilot/signoffs", { area: "sop", decision: "approve", note: "Hasil aktual area ditinjau lengkap.", password: PW })).json.code, "PILOT_SIGNER");
    assert.equal((await so("pa@t.id", x.w.pa, { area: "sop" })).json.code, "PILOT_SIGNER", "Admin Provinsi ber-MFA pun bukan penanda tangan");
    r = await so("sa@t.id", x.w.sa, { area: "sop" }); assert.equal(r.status, 201, JSON.stringify(r.json)); assert.equal(r.json.area.signed, false); assert.equal(r.json.area.approvals.length, 1);
    assert.equal((await so("sa@t.id", x.w.sa, { area: "sop" })).json.code, "PILOT_ALREADY_SIGNED");
    r = await so("sa2@t.id", ap, { area: "sop" }); assert.equal(r.status, 201); assert.equal(r.json.area.signed, true);
    let wf = await x.wf(); assert.equal(wf.areas.find((a: { id: string }) => a.id === "sop").signed, true); assert.notEqual(wf.stages[8].status, "PASS", "area lain & tahap 1–8 belum PASS"); assert.equal(wf.pilotComplete, false);
    // evidence berubah → sign-off lama kedaluwarsa
    await x.ev("sa2@t.id", "OPS-01", { result: "FAIL", reason: "SOP backup belum mencakup restore lintas host." });
    wf = await x.wf(); const sop = wf.areas.find((a: { id: string }) => a.id === "sop"); assert.equal(sop.status, "FAIL"); assert.equal(sop.signed, false); assert.equal(sop.staleSignoffs, 2);
    // area keputusan pemilik sudah tidak ada
    assert.equal((await so("sa@t.id", x.w.sa, { area: "owner-decisions" })).status, 404);
    // reject selalu boleh (tercatat) dan membuat tahap sign-off FAIL
    r = await so("sa2@t.id", ap, { area: "android", decision: "reject", note: "Belum ada uji di ponsel fisik." }); assert.equal(r.status, 201);
    assert.equal((await x.stage("signoff")).status, "FAIL");
    assert.equal(q.one<{ n: number }>(x.w.d.db, "SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'pilot.signoff'")!.n, 3);
  } finally { await x.api.close(); }
});

test("PILOT-REPORT: ekspor JSON & Markdown (verifikator saja), memuat evidence + hash + status reward; tanpa rahasia; tercatat di audit; emergency stop menolak pencatatan", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ipit-pilot-es-")); const stop = join(dir, "STOP");
  const w = await makeWorld({ env: { EMERGENCY_STOP_FILE: stop } });
  await createUser(w.d.db, { email: "sa2@t.id", name: "Super Admin Dua", password: PW, role: "super_admin" }, w.clock.t);
  const api = await startApi(w);
  try {
    const t = await api.as("sa@t.id");
    const f = new FormData(); f.set("file", new Blob([new TextEncoder().encode("preflight: 0 FAIL teknis (sintetis)")], { type: "text/plain" }), "preflight.txt");
    const a = await api.call("POST", "/ipit/pilot/attachments", { token: t, form: f });
    const e = await api.call("POST", "/ipit/pilot/evidence", { token: t, body: { testId: "S-07", environment: "staging", target: "stg-host-01", operator: "Operator Uji", executedAt: NOW, actual: "Preflight tanpa FAIL teknis; ready=false.", result: "PASS", appVersion: "rc1", attachments: [a.json.id] } });
    assert.equal(e.status, 201);
    const j = await api.call("GET", "/ipit/pilot/report", { token: await api.as("sa2@t.id") }); assert.equal(j.status, 200);
    assert.equal(j.json.kind, "IPIT-PILOT-REPORT/1"); assert.equal(j.json.rewardProduction.status, "DISABLED"); assert.equal(j.json.chain.intact, true);
    const s07 = j.json.evidence.find((x: { id: string }) => x.id === "S-07"); assert.equal(s07.history[0].attachments[0].sha256, a.json.sha256); assert.equal(s07.state.status, "NOT VERIFIED");
    for (const k of ["testId", "description", "environment", "target", "operator", "executedAt", "expected", "actual", "result", "attachments", "appVersion"]) assert.ok(k in s07.history[0], k);
    const m = await api.call("GET", "/ipit/pilot/report?format=md", { token: t }); assert.equal(m.status, 200); assert.match(m.headers.get("content-type")!, /text\/markdown/);
    const md = m.raw.toString("utf8"); assert.match(md, /\| S-07 \| Preflight mode produksi \| \*\*NOT VERIFIED\*\*/); assert.match(md, /Reward produksi: \*\*DISABLED\*\*/); assert.match(md, new RegExp(a.json.sha256)); assert.match(md, /Pilot selesai: TIDAK/);
    assert.deepEqual(findSensitive(md), []); assert.ok(!md.includes(PW));
    assert.equal((await api.call("GET", "/ipit/pilot/report", { token: await api.as("c1@t.id") })).status, 403);
    assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'pilot.report'")!.n, 2);
    writeFileSync(stop, "{}");
    await new Promise((r) => setTimeout(r, 2100)); // cache status darurat ≤ 2 dtk
    const blocked = await api.call("POST", "/ipit/pilot/evidence", { token: t, body: { testId: "S-12" } }); assert.equal(blocked.status, 503); assert.equal(blocked.json.code, "EMERGENCY_STOP");
    assert.equal((await api.call("GET", "/ipit/pilot/workflow", { token: t })).status, 200, "baca tetap");
  } finally { await api.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("PILOT-CLI: pilot-status/pilot-report/pilot-verify membaca DB nyata; pilot-verify exit 1 bila rantai diubah", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ipit-pilot-cli-"));
  try {
    const env = envFor({ DATABASE_PATH: join(dir, "ipit.sqlite"), DATA_DIR: join(dir, "files"), AI_PROVIDER: "none" });
    const w = await makeWorld({ env: env as Record<string, string>, db: openDb(join(dir, "ipit.sqlite")) });
    const { recordEvidence } = await import("../src/pilot");
    recordEvidence(w.d, w.sa, { testId: "INF-01", environment: "staging", target: "host-b", operator: "Operator Uji", executedAt: NOW, actual: "Host kedua belum tersedia dari penyedia.", result: "BLOCKED", reason: "Menunggu pengadaan host kedua.", appVersion: "rc1" });
    w.d.db.close();
    const run = (...a: string[]) => spawnSync(process.execPath, ["--import", "tsx", "src/maintenance-cli.ts", ...a], { cwd: BACKEND_DIR, env: { PATH: process.env.PATH ?? "", SYSTEMROOT: process.env.SYSTEMROOT ?? "", ...env, IPIT_OPERATOR: "uji-cli" } as NodeJS.ProcessEnv, encoding: "utf8" });
    const st = run("pilot-status", "--json"); assert.equal(st.status, 0, st.stderr); const j = JSON.parse(st.stdout);
    assert.equal(j.stages[0].status, "BLOCKED"); assert.equal(j.pilotComplete, false); assert.equal(j.rewardProduction, "DISABLED");
    const out = join(dir, "laporan.md"); const rp = run("pilot-report", "--md", "--out", out); assert.equal(rp.status, 0, rp.stderr); assert.match(readFileSync(out, "utf8"), /INF-01.*BLOCKED/);
    assert.equal(run("pilot-verify").status, 0);
    const db = openDb(join(dir, "ipit.sqlite")); db.exec("DROP TRIGGER trg_pilot_records_no_update"); db.exec("UPDATE pilot_records SET at = '2026-01-01T00:00:00.000Z'"); db.close();
    const v = run("pilot-verify"); assert.equal(v.status, 1); assert.equal(JSON.parse(v.stdout).chain.intact, false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
