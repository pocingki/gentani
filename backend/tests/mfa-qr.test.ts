// QR code pendaftaran MFA (TOTP) — lewat HTTP nyata (server in-process, SQLite asli, data SINTETIS).
// Encoder QR diverifikasi silang dengan dekoder independen (OpenCV) lewat scripts/qr-crosscheck.py; tes di sini memastikan QR yang dikirim
// server = QR dari otpauth URI yang sama, hanya muncul sekali, tidak bocor ke log/audit/status, dan aturan OTP tetap berlaku.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeWorld, q, PW } from "./helpers";
import { startApi } from "./http-helper";
import { encodeQr, qrSvg } from "../src/qr";
import { totp } from "../src/mfa";
import { verifyAuditChain } from "../src/audit";

const svgOf = (dataUri: string) => { assert.match(dataUri, /^data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+$/); return Buffer.from(dataUri.split(",")[1]!, "base64").toString("utf8"); };
async function setup() {
  const w = await makeWorld(); const api = await startApi(w);
  const post = async (path: string, body: Record<string, unknown>, email = "rv@t.id") => api.call("POST", path, { token: await api.as(email), body });
  const get = async (path: string, email = "rv@t.id") => api.call("GET", path, { token: await api.as(email) });
  const step = () => { w.clock.t = new Date(w.clock.t.getTime() + 30_000); };
  return { w, api, post, get, step };
}
/** Menangkap semua keluaran console selama fn (log server tidak boleh memuat rahasia/QR). */
async function captureConsole<T>(fn: () => Promise<T>): Promise<{ out: string; value: T }> {
  const orig = { log: console.log, error: console.error, warn: console.warn, info: console.info }; let out = "";
  const cap = (...a: unknown[]) => { out += a.map(String).join(" ") + "\n"; };
  Object.assign(console, { log: cap, error: cap, warn: cap, info: cap });
  try { return { out, value: await fn() }; } finally { Object.assign(console, orig); }
}

test("QR-UNIT: matriks QR sah secara struktur (ukuran, finder, timing, deterministik); SVG tanpa teks/skrip", () => {
  const uri = "otpauth://totp/GENTANI%20IPIT%3Aa%40t.id?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=GENTANI%20IPIT&algorithm=SHA1&digits=6&period=30";
  const m = encodeQr(uri); assert.equal(m.size, 17 + 4 * m.version); assert.ok(m.version >= 6 && m.version <= 10, `versi ${m.version}`);
  const finderOk = (x0: number, y0: number) => { for (let dy = 0; dy < 7; dy++) for (let dx = 0; dx < 7; dx++) { const d = Math.max(Math.abs(dx - 3), Math.abs(dy - 3)); if (m.modules[y0 + dy]![x0 + dx] !== (d !== 2)) return false; } return true; };
  assert.ok(finderOk(0, 0) && finderOk(m.size - 7, 0) && finderOk(0, m.size - 7), "tiga pola finder");
  for (let i = 8; i < m.size - 8; i++) { assert.equal(m.modules[6]![i], i % 2 === 0); assert.equal(m.modules[i]![6], i % 2 === 0); }
  assert.equal(m.modules[m.size - 8]![8], true, "modul gelap tetap");
  assert.deepEqual(encodeQr(uri), m, "deterministik");
  const svg = qrSvg(uri);
  assert.ok(!svg.includes("JBSWY3DP") && !/<script|<text|<foreignObject|href=|on[a-z]+=/i.test(svg), "SVG tanpa teks rahasia / skrip / tautan");
  assert.throws(() => encodeQr("x".repeat(3000)), /terlalu panjang/);
});

test("QR-ENROLL: QR hanya di respons pendaftaran yang sah (kata sandi), = otpauth URI yang sama, no-store; rahasia & QR tidak di log, audit, atau status", async () => {
  const { w, api, post, get } = await setup();
  try {
    const bad = await post("/ipit/auth/mfa/enroll", { password: "salah-sandi" }); assert.equal(bad.json.code, "REAUTH_FAILED"); assert.ok(!("qrCodeDataUri" in (bad.json ?? {})), "tanpa kata sandi sah → tidak ada QR");
    const anon = await api.call("POST", "/ipit/auth/mfa/enroll", { body: { password: PW } }); assert.equal(anon.status, 401, "tanpa sesi → 401");
    const { out, value: st } = await captureConsole(() => post("/ipit/auth/mfa/enroll", { password: PW }));
    assert.equal(st.status, 200, JSON.stringify(st.json)); assert.equal(st.headers.get("cache-control"), "no-store", "respons tidak boleh di-cache");
    const svg = svgOf(st.json.qrCodeDataUri); assert.equal(svg, qrSvg(st.json.otpauthUri), "QR = otpauth URI yang dikembalikan (rahasia dari backend)");
    assert.ok(st.json.otpauthUri.includes(`secret=${st.json.secret}`)); assert.ok(!svg.includes(st.json.secret), "rahasia tidak muncul sebagai teks di SVG");
    assert.ok(Date.parse(st.json.expiresAt) - w.clock.t.getTime() === 15 * 60000, "kedaluwarsa 15 menit");
    assert.ok(!out.includes(st.json.secret) && !out.includes(st.json.qrCodeDataUri.slice(30, 90)), "log server tanpa rahasia/QR");
    const status = await get("/ipit/auth/mfa"); const sj = JSON.stringify(status.json);
    assert.equal(status.json.pending, true); assert.ok(!sj.includes(st.json.secret) && !/qr|otpauth|secret/i.test(Object.keys(status.json).join(",")), "status tidak memuat rahasia/QR");
    const audit = q.all<{ detail_json: string }>(w.d.db, "SELECT detail_json FROM audit_logs").map((r) => r.detail_json).join("\n");
    assert.ok(!audit.includes(st.json.secret) && !audit.includes("otpauth") && !audit.includes("data:image"), "audit tanpa rahasia/QR");
    const row = q.one<{ secret_enc: string }>(w.d.db, "SELECT secret_enc FROM user_mfa WHERE user_id = ?", w.rv.id)!; assert.ok(row.secret_enc.startsWith("v2.") && !row.secret_enc.includes(st.json.secret), "tersimpan terenkripsi");
    assert.equal(verifyAuditChain(w.d.db), null);
  } finally { await api.close(); }
});

test("QR-INVALID-OTP: kode salah / kode dari rahasia lain / format salah → MFA_INVALID dan MFA TIDAK aktif; kedaluwarsa → MFA_ENROLL_EXPIRED", async () => {
  const { w, api, post, get } = await setup();
  try {
    const st = await post("/ipit/auth/mfa/enroll", { password: PW });
    const right = totp(st.json.secret, w.clock.t); const wrong = String((Number(right) + 1) % 1_000_000).padStart(6, "0");
    const other = totp("JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP", w.clock.t);
    for (const code of [wrong, ...(other !== right ? [other] : []), "12345", "abcdef"]) { // ≤ 4 (batas kunci = 5)
      const r = await post("/ipit/auth/mfa/activate", { code }); assert.equal(r.status, 403, code); assert.equal(r.json.code, "MFA_INVALID");
    }
    const s = await get("/ipit/auth/mfa"); assert.equal(s.json.enrolled, false, "belum aktif sebelum OTP sah"); assert.equal(s.json.pending, true);
    assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM user_mfa_recovery_codes WHERE user_id = ?", w.rv.id)!.n, 0, "tidak ada kode pemulihan sebelum aktif");
    w.clock.t = new Date(w.clock.t.getTime() + 16 * 60000);
    const exp = await post("/ipit/auth/mfa/activate", { code: totp(st.json.secret, w.clock.t) }); assert.equal(exp.json.code, "MFA_ENROLL_EXPIRED", "QR/rahasia kedaluwarsa tidak dapat diaktifkan");
  } finally { await api.close(); }
});

test("QR-REPLAY & NO-REACCESS: kode aktivasi tidak dapat dipakai ulang; setelah aktif QR/rahasia tidak dapat diambil lagi (enroll 409, activate 409, status tanpa rahasia)", async () => {
  const { w, api, post, get, step } = await setup();
  try {
    const st = await post("/ipit/auth/mfa/enroll", { password: PW }); const code = totp(st.json.secret, w.clock.t);
    const act = await post("/ipit/auth/mfa/activate", { code }); assert.equal(act.status, 200); assert.equal(act.json.recoveryCodes.length, 10);
    assert.ok(!JSON.stringify(act.json).includes(st.json.secret) && !("qrCodeDataUri" in act.json), "aktivasi tidak mengulang rahasia/QR");
    const replay = await post("/ipit/auth/mfa/disable", { password: PW, code }); assert.equal(replay.status, 403); assert.equal(replay.json.code, "MFA_INVALID", "kode aktivasi tidak dapat dipakai ulang");
    assert.ok(q.all<{ detail_json: string }>(w.d.db, "SELECT detail_json FROM audit_logs WHERE action = 'mfa.verify_failed'").some((r) => JSON.parse(r.detail_json).possibleReplay === true), "replay tercatat");
    const again = await post("/ipit/auth/mfa/enroll", { password: PW }); assert.equal(again.status, 409); assert.equal(again.json.code, "MFA_ALREADY_ACTIVE"); assert.ok(!("qrCodeDataUri" in again.json));
    assert.equal((await post("/ipit/auth/mfa/activate", { code: totp(st.json.secret, w.clock.t) })).json.code, "MFA_NOT_PENDING");
    const s = await get("/ipit/auth/mfa"); assert.equal(s.json.enrolled, true); assert.ok(!JSON.stringify(s.json).includes(st.json.secret));
    for (const path of ["/ipit/auth/mfa/qr", "/ipit/auth/mfa/secret", "/ipit/auth/mfa/enroll"]) assert.ok([404, 405].includes((await get(path)).status), `${path} tidak tersedia`);
    step(); assert.equal((await post("/ipit/auth/mfa/disable", { password: PW, code: totp(st.json.secret, w.clock.t) })).status, 200, "kode baru (langkah berikutnya) sah");
  } finally { await api.close(); }
});

test("QR-REENROLL: pendaftaran ulang saat pending → rahasia & QR BARU, rahasia lama tidak berlaku; setelah pemulihan → wajib rahasia baru + masa tahan tetap", async () => {
  const { w, api, post, get, step } = await setup();
  try {
    const a = await post("/ipit/auth/mfa/enroll", { password: PW }); const b = await post("/ipit/auth/mfa/enroll", { password: PW });
    assert.notEqual(a.json.secret, b.json.secret); assert.notEqual(a.json.qrCodeDataUri, b.json.qrCodeDataUri);
    assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM user_mfa WHERE user_id = ?", w.rv.id)!.n, 1, "hanya satu pendaftaran pending");
    const oldCode = totp(a.json.secret, w.clock.t);
    if (oldCode !== totp(b.json.secret, w.clock.t)) assert.equal((await post("/ipit/auth/mfa/activate", { code: oldCode })).json.code, "MFA_INVALID", "QR lama tidak berlaku");
    const act = await post("/ipit/auth/mfa/activate", { code: totp(b.json.secret, w.clock.t) }); assert.equal(act.status, 200);
    step();
    const rec = await post("/ipit/auth/mfa/recover", { password: PW, recoveryCode: act.json.recoveryCodes[0] }); assert.equal(rec.status, 200, JSON.stringify(rec.json)); assert.ok(rec.json.holdUntil);
    const c = await post("/ipit/auth/mfa/enroll", { password: PW }); assert.equal(c.status, 200);
    assert.ok(![a.json.secret, b.json.secret].includes(c.json.secret), "rahasia baru setelah pemulihan"); assert.equal(svgOf(c.json.qrCodeDataUri), qrSvg(c.json.otpauthUri));
    assert.equal((await post("/ipit/auth/mfa/activate", { code: totp(b.json.secret, w.clock.t) === totp(c.json.secret, w.clock.t) ? "000000" : totp(b.json.secret, w.clock.t) })).json.code, "MFA_INVALID", "faktor lama tidak berlaku");
    assert.equal((await post("/ipit/auth/mfa/activate", { code: totp(c.json.secret, w.clock.t) })).status, 200);
    assert.ok((await get("/ipit/auth/mfa")).json.holdUntil, "masa tahan pemulihan tetap berlaku walau sudah daftar ulang lewat QR");
  } finally { await api.close(); }
});
