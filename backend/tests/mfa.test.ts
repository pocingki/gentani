// MFA (TOTP) + step-up untuk tindakan berisiko — lewat HTTP nyata (server in-process, SQLite asli, data sintetis).
// Tindakan ber-step-up yang dipakai di sini: sign-off area pilot (kata sandi + OTP). UI memanggil API yang SAMA.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { makeWorld, q, PW, enrollMfa, otpFor, mfaSecrets, envFor, type World } from "./helpers";
import { startApi } from "./http-helper";
import { createUser } from "../src/auth";
import { loadConfig } from "../src/config";
import { base32Decode, hotp, operatorResetMfa, totp, totpStep } from "../src/mfa";
import { keyStatus, rotateKeys } from "../src/keyops";
import { verifyAuditChain } from "../src/audit";



async function world(o: Parameters<typeof makeWorld>[0] = {}, enroll = true) {
  const w = await makeWorld(o);
  // Penanda tangan sign-off pilot = Super Admin (Pilot Terkendali hanya Super Admin).
  const mk = (e: string) => createUser(w.d.db, { email: e, name: e.split("@")[0]!, password: PW, role: "super_admin", province: null }, w.clock.t);
  const a1 = await mk("a1@t.id"), a2 = await mk("a2@t.id"), a3 = await mk("a3@t.id");
  if (enroll) for (const u of [a1, a2]) await enrollMfa(w, u);
  const api = await startApi(w);
  const uid = (email: string) => q.one<{ id: string }>(w.d.db, "SELECT id FROM users WHERE email = ?", email)!.id;
  const withOtp = (email: string, body: Record<string, unknown>) => ("otp" in body || !mfaSecrets.has(uid(email)) ? body : { ...body, otp: otpFor(w, { id: uid(email) }) });
  const post = async (email: string, path: string, body: Record<string, unknown>) => api.call("POST", path, { token: await api.as(email), body: withOtp(email, body) });
  const get = async (email: string, path: string) => api.call("GET", path, { token: await api.as(email) });
  /** Sign-off "tolak" (tidak mensyaratkan area PASS) sebagai tindakan ber-step-up. */
  const signoff = (email: string, area: string, extra: Record<string, unknown> = {}) =>
    post(email, "/ipit/pilot/signoffs", { area, decision: "reject", note: "Uji step-up MFA (data sintetis)", password: PW, ...extra });
  return { w, a1, a2, a3, api, uid, post, get, signoff };
}
const audits = (w: World, action: string) => q.all<{ detail_json: string; actor_id: string }>(w.d.db, "SELECT detail_json, actor_id FROM audit_logs WHERE action = ? ORDER BY seq", action);
const signoffs = (w: World) => q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM pilot_records WHERE kind = 'signoff'")!.n;

test("MFA-ENROLL: login → pendaftaran (kata sandi wajib) → kode pertama → kode pemulihan; rahasia terenkripsi, tidak ditampilkan ulang, tidak masuk audit", async () => {
  const { w, a3, api, post, get } = await world();
  try {
    assert.equal((await api.call("POST", "/ipit/auth/token", { body: { email: "a3@t.id", password: PW } })).status, 200);
    const s0 = await get("a3@t.id", "/ipit/auth/mfa"); assert.equal(s0.status, 200); assert.equal(s0.json.enrolled, false); assert.equal(s0.json.required, true);
    assert.equal(s0.json.isApprover, undefined, "tidak ada lagi konsep approver");
    assert.equal((await post("a3@t.id", "/ipit/auth/mfa/enroll", { password: "salah-sandi" })).json.code, "REAUTH_FAILED");
    const st = await post("a3@t.id", "/ipit/auth/mfa/enroll", { password: PW }); assert.equal(st.status, 200, JSON.stringify(st.json));
    assert.match(st.json.secret, /^[A-Z2-7]{32}$/); assert.match(st.json.otpauthUri, /^otpauth:\/\/totp\/GENTANI%20IPIT%3Aa3%40t\.id\?secret=[A-Z2-7]+&issuer=GENTANI%20IPIT&algorithm=SHA1&digits=6&period=30$/);
    assert.equal((await get("a3@t.id", "/ipit/auth/mfa")).json.pending, true);
    assert.equal((await post("a3@t.id", "/ipit/auth/mfa/activate", { code: "000000" === totp(st.json.secret, w.clock.t) ? "111111" : "000000" })).json.code, "MFA_INVALID", "kode salah ditolak");
    const act = await post("a3@t.id", "/ipit/auth/mfa/activate", { code: totp(st.json.secret, w.clock.t) }); assert.equal(act.status, 200, JSON.stringify(act.json));
    assert.equal(act.json.recoveryCodes.length, 10); assert.match(act.json.recoveryCodes[0], /^[0-9A-F]{5}-[0-9A-F]{5}$/);
    const s1 = await get("a3@t.id", "/ipit/auth/mfa"); assert.equal(s1.json.enrolled, true); assert.equal(s1.json.recoveryCodesRemaining, 10);
    assert.ok(!JSON.stringify(s1.json).includes(st.json.secret), "status tidak memuat rahasia");
    assert.equal((await post("a3@t.id", "/ipit/auth/mfa/enroll", { password: PW })).json.code, "MFA_ALREADY_ACTIVE", "tidak dapat menimpa faktor aktif");
    const row = q.one<{ secret_enc: string }>(w.d.db, "SELECT secret_enc FROM user_mfa WHERE user_id = ?", a3.id)!;
    assert.ok(row.secret_enc.startsWith("v2.") && !row.secret_enc.includes(st.json.secret), "rahasia tersimpan terenkripsi (AES-GCM keyring)");
    assert.ok(q.all<{ code_hash: string }>(w.d.db, "SELECT code_hash FROM user_mfa_recovery_codes WHERE user_id = ?", a3.id).every((r) => /^[0-9a-f]{64}$/.test(r.code_hash) && !act.json.recoveryCodes.includes(r.code_hash)), "kode pemulihan hanya hash");
    assert.equal(audits(w, "mfa.enroll_start").length, 1 + 2, "a1/a2 (helper) + a3"); assert.equal(audits(w, "mfa.enroll").length, 3); assert.ok(audits(w, "mfa.verify_failed").length >= 1);
    const allAudit = q.all<{ detail_json: string }>(w.d.db, "SELECT detail_json FROM audit_logs").map((r) => r.detail_json).join("\n");
    assert.ok(!allAudit.includes(st.json.secret) && !act.json.recoveryCodes.some((c: string) => allAudit.includes(c)), "rahasia & kode pemulihan tidak masuk audit");
    assert.equal(verifyAuditChain(w.d.db), null);
  } finally { await api.close(); }
});

test("MFA-OTP: penanda tangan tanpa MFA → MFA_ENROLLMENT_REQUIRED; OTP kosong/salah → MFA_INVALID; OTP sah → 201; OTP yang sama dipakai ulang → ditolak (anti-replay)", async () => {
  const { w, a1, api, signoff } = await world();
  try {
    const noMfa = await signoff("a3@t.id", "sop"); assert.equal(noMfa.status, 403); assert.equal(noMfa.json.code, "MFA_ENROLLMENT_REQUIRED", "penanda tangan belum MFA");
    for (const otp of ["", "12345", null]) /* 3 + 1 salah = 4 (< batas kunci 5) */ { const r = await signoff("a1@t.id", "sop", { otp }); assert.equal(r.status, 403, String(otp)); assert.equal(r.json.code, "MFA_INVALID"); }
    const right = otpFor(w, a1); const wrong = String((Number(right) + 1) % 1_000_000).padStart(6, "0");
    assert.equal((await signoff("a1@t.id", "sop", { otp: wrong })).json.code, "MFA_INVALID");
    assert.equal(signoffs(w), 0, "tidak ada sign-off tanpa OTP sah");
    const good = await signoff("a1@t.id", "sop", { otp: right }); assert.equal(good.status, 201, JSON.stringify(good.json));
    const replay = await signoff("a1@t.id", "operator", { otp: right }); assert.equal(replay.status, 403); assert.equal(replay.json.code, "MFA_INVALID", "kode langkah yang sama tidak dapat dipakai dua kali");
    assert.ok(audits(w, "mfa.verify").some((a) => JSON.parse(a.detail_json).purpose === "pilot.signoff"));
    assert.ok(audits(w, "mfa.verify_failed").some((a) => JSON.parse(a.detail_json).possibleReplay === true), "replay tercatat");
    // OTP sah dari langkah waktu yang terlalu jauh (di luar ±1) ditolak
    const far = hotp(base32Decode(mfaSecrets.get(a1.id)!), totpStep(w.clock.t) + 5);
    assert.equal((await signoff("a1@t.id", "operator", { otp: far })).json.code, "MFA_INVALID");
    // Verifikasi kata sandi tetap wajib walau OTP sah
    assert.equal((await signoff("a1@t.id", "operator", { password: "salah" })).json.code, "REAUTH_FAILED");
    // Peran tanpa wewenang sign-off ditolak sebelum step-up
    assert.equal((await signoff("rv@t.id", "operator")).json.code, "PILOT_SIGNER");
  } finally { await api.close(); }
});

test("MFA-BRUTE: 5 OTP salah → MFA dikunci 15 menit (OTP sah pun ditolak); pembatas laju per akun → 429; pulih setelah masa kunci", async () => {
  const { w, a1, api, signoff } = await world();
  try {
    const codes: string[] = [];
    for (let i = 0; i < 5; i++) codes.push((await signoff("a1@t.id", "sop", { otp: String(100000 + i) })).json.code);
    assert.deepEqual(codes.slice(0, 4), ["MFA_INVALID", "MFA_INVALID", "MFA_INVALID", "MFA_INVALID"]); assert.equal(codes[4], "MFA_LOCKED");
    const lockedValid = await signoff("a1@t.id", "sop"); assert.equal(lockedValid.status, 429); assert.equal(lockedValid.json.code, "MFA_LOCKED", "OTP sah ditolak selama terkunci");
    assert.ok(audits(w, "mfa.verify_failed").some((a) => JSON.parse(a.detail_json).locked === true));
    // pembatas laju per akun (10/menit) di atas penguncian
    let last = 0; let code = "";
    for (let i = 0; i < 6; i++) { const r = await signoff("a1@t.id", "sop", { otp: "000001" }); last = r.status; code = r.json.code; }
    assert.equal(last, 429); assert.equal(code, "RATE_LIMITED");
    assert.equal(signoffs(w), 0);
    // setelah 15 menit kunci MFA lepas (pembatas laju memakai jam nyata; dipakai klien baru)
    await api.close(); w.clock.t = new Date(w.clock.t.getTime() + 16 * 60000);
    const api2 = await startApi(w);
    try {
      const r = await api2.call("POST", "/ipit/pilot/signoffs", { token: await api2.as("a1@t.id"), body: { area: "sop", decision: "reject", note: "Uji step-up MFA (data sintetis)", password: PW, otp: otpFor(w, a1) } });
      assert.equal(r.status, 201, JSON.stringify(r.json));
    } finally { await api2.close(); }
  } finally { await api.close().catch(() => undefined); }
});

test("MFA-RECOVERY: kode pemulihan + kata sandi → faktor dihapus, sesi lain dicabut, masa tahan (tetap berlaku walau daftar ulang); kode sekali pakai; bukan bypass", async () => {
  const { w, api, post, get } = await world({}, false);
  try {
    const st = await post("a1@t.id", "/ipit/auth/mfa/enroll", { password: PW });
    const act = await post("a1@t.id", "/ipit/auth/mfa/activate", { code: totp(st.json.secret, w.clock.t) }); const codes: string[] = act.json.recoveryCodes;
    const other = (await api.call("POST", "/ipit/auth/token", { body: { email: "a1@t.id", password: PW } })).json.token as string; // sesi kedua (perangkat lain)
    assert.equal((await post("a1@t.id", "/ipit/auth/mfa/recover", { password: PW, recoveryCode: "AAAAA-BBBBB" })).json.code, "MFA_RECOVERY_INVALID");
    assert.equal((await post("a1@t.id", "/ipit/auth/mfa/recover", { password: "salah", recoveryCode: codes[0] })).json.code, "REAUTH_FAILED", "kode pemulihan saja tidak cukup");
    const rec = await post("a1@t.id", "/ipit/auth/mfa/recover", { password: PW, recoveryCode: codes[0]!.toLowerCase() }); assert.equal(rec.status, 200, JSON.stringify(rec.json));
    assert.equal(rec.json.reenrollRequired, true); assert.ok(rec.json.holdUntil);
    assert.equal((await api.call("GET", "/ipit/auth/session", { token: other })).status, 401, "sesi lain dicabut");
    assert.equal((await get("a1@t.id", "/ipit/auth/session")).status, 200, "sesi saat ini tetap");
    assert.equal((await get("a1@t.id", "/ipit/auth/mfa")).json.enrolled, false);
    assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM user_mfa_recovery_codes WHERE user_id = (SELECT id FROM users WHERE email='a1@t.id')")!.n, 0, "semua kode lama hangus");
    assert.equal((await post("a1@t.id", "/ipit/auth/mfa/recover", { password: PW, recoveryCode: codes[1] })).json.code, "MFA_NOT_ACTIVE");
    // daftar ulang → tetap ditahan
    const st2 = await post("a1@t.id", "/ipit/auth/mfa/enroll", { password: PW }); w.clock.t = new Date(w.clock.t.getTime() + 31000);
    assert.equal((await post("a1@t.id", "/ipit/auth/mfa/activate", { code: totp(st2.json.secret, w.clock.t) })).status, 200);
    w.clock.t = new Date(w.clock.t.getTime() + 31000);
    const body = (otp: string) => ({ area: "sop", decision: "reject", note: "Uji step-up MFA (data sintetis)", password: PW, otp });
    const held = await post("a1@t.id", "/ipit/pilot/signoffs", body(totp(st2.json.secret, w.clock.t)));
    assert.equal(held.status, 403); assert.equal(held.json.code, "MFA_RECOVERY_HOLD", "pemulihan tidak langsung memberi wewenang step-up");
    assert.equal(audits(w, "mfa.recovery").length, 1); assert.equal(audits(w, "mfa.recovery_failed").length, 1);
    // setelah masa tahan (24 jam) → boleh, dengan faktor BARU
    w.clock.t = new Date(w.clock.t.getTime() + 25 * 3600_000);
    const tok = (await api.call("POST", "/ipit/auth/token", { body: { email: "a1@t.id", password: PW } })).json.token as string; // sesi lama kedaluwarsa (12 jam)
    const after = await api.call("POST", "/ipit/pilot/signoffs", { token: tok, body: body(totp(st2.json.secret, w.clock.t)) });
    assert.equal(after.status, 201, JSON.stringify(after.json));
  } finally { await api.close(); }
});

test("MFA-DISABLE & RESET: menonaktifkan MFA wajib sandi + OTP; reset operator mencabut sesi & menahan step-up", async () => {
  const { w, a1, api, post } = await world();
  try {
    await api.as("a1@t.id"); // sesi a1 yang harus dicabut oleh reset operator
    await enrollMfa(w, w.rv);
    assert.equal((await post("rv@t.id", "/ipit/auth/mfa/disable", { password: PW, otp: "", code: "000000" === otpFor(w, w.rv) ? "000001" : "000000" })).json.code, "MFA_INVALID");
    const off = await post("rv@t.id", "/ipit/auth/mfa/disable", { password: PW, otp: "", code: otpFor(w, w.rv) }); assert.equal(off.status, 200, JSON.stringify(off.json));
    assert.equal(audits(w, "mfa.disable").length, 1);
    assert.throws(() => operatorResetMfa(w.d, "a1@t.id", "pendek", "cli:uji"), /Alasan/);
    operatorResetMfa(w.d, "a1@t.id", "Perangkat & kode pemulihan hilang (sintetis)", "cli:uji");
    assert.equal((await api.call("GET", "/ipit/auth/session", { token: await api.as("a1@t.id") })).status, 401, "semua sesi dicabut");
    const reset = audits(w, "mfa.reset"); assert.equal(reset.length, 1); assert.equal(JSON.parse(reset[0]!.detail_json).operator, "cli:uji");
    mfaSecrets.delete(a1.id); await enrollMfa(w, a1);
    const tok = (await api.call("POST", "/ipit/auth/token", { body: { email: "a1@t.id", password: PW } })).json.token as string;
    const r = await api.call("POST", "/ipit/pilot/signoffs", { token: tok, body: { area: "sop", decision: "reject", note: "Uji step-up MFA (data sintetis)", password: PW, otp: otpFor(w, a1) } });
    assert.equal(r.json.code, "MFA_RECOVERY_HOLD");
  } finally { await api.close(); }
});

test("MFA-SESSION, CSRF & EMERGENCY: sesi kedaluwarsa → 401; cookie tanpa header CSRF → 403; emergency stop → 503 untuk MFA & sign-off, baca tetap", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ipit-mfa-")); const stop = join(dir, "STOP");
  const { w, a1, api, get, signoff } = await world({ env: { EMERGENCY_STOP_FILE: stop } });
  try {
    const lg = await api.call("POST", "/ipit/auth/login", { body: { email: "a1@t.id", password: PW } }); const cookie = lg.headers.get("set-cookie")!.split(";")[0]!;
    const csrf = await api.call("POST", "/ipit/pilot/signoffs", { headers: { cookie }, body: { area: "sop", decision: "reject", note: "Uji step-up MFA (data sintetis)", password: PW, otp: otpFor(w, a1) } });
    assert.equal(csrf.status, 403); assert.equal(csrf.json.code, "CSRF");
    assert.equal((await api.call("POST", "/ipit/auth/mfa/enroll", { headers: { cookie }, body: { password: PW } })).json.code, "CSRF");
    await get("a1@t.id", "/ipit/auth/mfa");
    const t0 = w.clock.t; w.clock.t = new Date(t0.getTime() + 13 * 3600_000);
    assert.equal((await signoff("a1@t.id", "sop")).status, 401, "sesi kedaluwarsa"); w.clock.t = t0;
    writeFileSync(stop, "uji"); await new Promise((r) => setTimeout(r, 2100));
    assert.equal((await signoff("a1@t.id", "sop")).status, 503);
    assert.equal((await api.call("POST", "/ipit/auth/mfa/enroll", { token: await api.as("rv@t.id"), body: { password: PW } })).status, 503);
    assert.equal((await get("a1@t.id", "/ipit/auth/mfa")).status, 200); assert.equal((await get("a1@t.id", "/ipit/pilot/workflow")).status, 200);
    assert.equal(signoffs(w), 0);
  } finally { await api.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("MFA-CONFIG & KEYS: produksi menolak MFA nonaktif/masa tahan 0; rotasi kunci mengenkripsi ulang rahasia TOTP dan kode tetap sah", async () => {
  const k = Buffer.alloc(32, 9).toString("base64"); const prod = { NODE_ENV: "production", AI_PROVIDER: "none", NIK_ENC_KEY: k, HMAC_KEY: k, DATA_ENC_KEYS: `p:${k}`, VOLUME_ENCRYPTION_ATTESTED: "true", CORS_ORIGINS: "https://x.example" };
  assert.throws(() => loadConfig({ ...prod, MFA_REQUIRED: "false" }), /MFA_REQUIRED/);
  assert.throws(() => loadConfig({ ...prod, MFA_RECOVERY_HOLD_HOURS: "0" }), /MFA_RECOVERY_HOLD_HOURS/);
  assert.throws(() => loadConfig({ ...prod, PILOT_SIGNOFFS_REQUIRED: "1" }), /PILOT_SIGNOFFS_REQUIRED/);
  assert.equal(loadConfig(prod).mfa.required, true); assert.equal(loadConfig(prod).pilotSignoffsRequired, 2);
  assert.equal(loadConfig(envFor()).mfa.required, true, "default wajib juga di luar produksi");
  const k1 = Buffer.alloc(32, 1).toString("base64"), k2 = Buffer.alloc(32, 2).toString("base64");
  const w = await makeWorld({ env: { DATA_ENC_KEYS: `k1:${k1}` } }); await enrollMfa(w, w.rv);
  w.d.cfg = loadConfig(envFor({ DATA_ENC_KEYS: `k1:${k1},k2:${k2}`, DATA_ENC_ACTIVE_KID: "k2" }));
  assert.equal((await keyStatus(w.d)).fields["user_mfa.secret_enc:v2:k1"], 1);
  await rotateKeys(w.d, { actor: "cli:uji" });
  assert.equal((await keyStatus(w.d)).fields["user_mfa.secret_enc:v2:k2"], 1, "rahasia TOTP dienkripsi ulang ke kunci aktif");
  const { verifyTotpFor } = await import("../src/mfa");
  assert.doesNotThrow(() => verifyTotpFor(w.d, w.rv, otpFor(w, w.rv), "uji"), "aplikasi autentikator tetap berlaku setelah rotasi");
  w.d.cfg = loadConfig(envFor({ DATA_ENC_KEYS: `k3:${Buffer.alloc(32, 3).toString("base64")}` }));
  assert.throws(() => verifyTotpFor(w.d, w.rv, otpFor(w, w.rv), "uji"), /tidak dapat dibaca/, "kunci hilang → gagal tertutup, bukan lolos");
});

test("MFA-PREFLIGHT: SEC-MFA FAIL bila penanda tangan ber-MFA < jumlah sign-off wajib; PASS setelah cukup", async () => {
  const w = await makeWorld();
  const { pilotPreflight } = await import("../src/preflight");
  const item = async () => (await pilotPreflight(w.d, {})).checks.find((c: { id: string }) => c.id === "SEC-MFA")!;
  const before = await item(); assert.equal(before.status, "FAIL"); assert.match(before.detail, /0 akun .* dibutuhkan 2/);
  await enrollMfa(w, w.sa); assert.equal((await item()).status, "FAIL");
  await enrollMfa(w, w.pa); assert.equal((await item()).status, "FAIL", "Admin Provinsi bukan penanda tangan pilot");
  const sa2 = await createUser(w.d.db, { email: "sa2@t.id", name: "SA2", password: PW, role: "super_admin" }, w.clock.t);
  await enrollMfa(w, sa2); assert.equal((await item()).status, "PASS");

});
