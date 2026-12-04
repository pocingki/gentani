// MFA (TOTP) approver governance + alur persetujuan yang dipakai UI — lewat HTTP nyata (server in-process, SQLite asli, data sintetis).
// UI frontend memanggil API yang SAMA; semua tes di sini memanggil API langsung tanpa UI, sehingga kontrol terbukti di server, bukan di UI.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { makeWorld, q, PW, enrollMfa, otpFor, mfaSecrets, type World } from "./helpers";
import { startApi } from "./http-helper";
import { createUser } from "../src/auth";
import { loadConfig } from "../src/config";
import { approvedValue, effectiveDecision } from "../src/decisions";
import { designateApprover } from "../src/governance-approval";
import { base32Decode, hotp, operatorResetMfa, totp, totpStep } from "../src/mfa";
import { keyStatus, rotateKeys } from "../src/keyops";
import { MemoryFileStore } from "../src/storage";
import { verifyAuditChain } from "../src/audit";
import { envFor } from "./helpers";

const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
const P = (value: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ value, summary: "Keputusan sintetis untuk uji MFA governance", decidedOn: "2026-06-01", evidenceRef: "NOTULEN-SINTETIS-MFA", ...extra });
const PDF = (tag: string) => Buffer.from(`%PDF-1.4\n% dokumen sintetis ${tag}\n%%EOF\n`);

async function world(o: Parameters<typeof makeWorld>[0] = {}, enroll = true) {
  const w = await makeWorld(o);
  const mk = (e: string) => createUser(w.d.db, { email: e, name: e.split("@")[0]!, password: PW, role: "reviewer", province: "Jawa Barat" }, w.clock.t);
  const a1 = await mk("a1@t.id"), a2 = await mk("a2@t.id"), a3 = await mk("a3@t.id");
  for (const e of ["a1@t.id", "a2@t.id", "a3@t.id"]) designateApprover(w.d, { userEmail: e, decisions: "*", title: "Pemilik Program (sintetis)", appointmentRef: "SK-SINTETIS-MFA", appointmentSha256: sha(`sk-${e}`) }, "cli:uji");
  if (enroll) for (const u of [a1, a2]) await enrollMfa(w, u);
  const api = await startApi(w);
  const uid = (email: string) => q.one<{ id: string }>(w.d.db, "SELECT id FROM users WHERE email = ?", email)!.id;
  const withOtp = (email: string, body: Record<string, unknown>) => ("otp" in body || !mfaSecrets.has(uid(email)) ? body : { ...body, otp: otpFor(w, { id: uid(email) }) });
  const post = async (email: string, path: string, body: Record<string, unknown>) => api.call("POST", path, { token: await api.as(email), body: withOtp(email, body) });
  const get = async (email: string, path: string) => api.call("GET", path, { token: await api.as(email) });
  const propose = async (id: string, payload: Record<string, unknown>, bytes: Buffer, name = "keputusan.pdf") => {
    const f = new FormData(); f.set("payload", JSON.stringify(payload)); f.set("file", new Blob([new Uint8Array(bytes)], { type: "application/pdf" }), name);
    return api.call("POST", `/ipit/governance/decisions/${id}/proposals`, { token: await api.as("sa@t.id"), form: f });
  };
  const approve = (email: string, pid: string, body: Record<string, unknown>) => post(email, `/ipit/governance/proposals/${pid}/approve`, body);
  return { w, a1, a2, a3, api, uid, post, get, propose, approve };
}
const okBody = (h: string) => ({ contentSha256: h, password: PW, confirmOwnerApproved: true });
const audits = (w: World, action: string) => q.all<{ detail_json: string; actor_id: string }>(w.d.db, "SELECT detail_json, actor_id FROM audit_logs WHERE action = ? ORDER BY seq", action);

test("MFA-ENROLL: approver login → pendaftaran (kata sandi wajib) → kode pertama → kode pemulihan; rahasia terenkripsi, tidak ditampilkan ulang, tidak masuk audit", async () => {
  const { w, a3, api, post, get } = await world();
  try {
    assert.equal((await api.call("POST", "/ipit/auth/token", { body: { email: "a3@t.id", password: PW } })).status, 200, "approver valid login");
    const s0 = await get("a3@t.id", "/ipit/auth/mfa"); assert.equal(s0.status, 200); assert.equal(s0.json.enrolled, false); assert.equal(s0.json.isApprover, true); assert.equal(s0.json.requiredForGovernance, true);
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

test("MFA-OTP: approver tanpa MFA → MFA_ENROLLMENT_REQUIRED; OTP kosong/salah → MFA_INVALID; OTP sah → 200; OTP yang sama dipakai ulang → ditolak (anti-replay)", async () => {
  const { w, a1, api, propose, approve } = await world();
  try {
    const p1 = await propose("DEC-10", P({ maxActiveFarmers: 25 }), PDF("otp-1")); const ok = okBody(p1.json.contentSha256);
    const noMfa = await approve("a3@t.id", p1.json.id, ok); assert.equal(noMfa.status, 403); assert.equal(noMfa.json.code, "MFA_ENROLLMENT_REQUIRED", "approver ditunjuk tetapi belum MFA");
    for (const otp of ["", "12345", null]) /* 3 + 1 salah = 4 (< batas kunci 5) */ { const r = await approve("a1@t.id", p1.json.id, { ...ok, otp }); assert.equal(r.status, 403, String(otp)); assert.equal(r.json.code, "MFA_INVALID"); }
    const right = otpFor(w, a1); const wrong = String((Number(right) + 1) % 1_000_000).padStart(6, "0");
    assert.equal((await approve("a1@t.id", p1.json.id, { ...ok, otp: wrong })).json.code, "MFA_INVALID");
    assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM decision_approvals")!.n, 0, "tidak ada persetujuan tanpa OTP sah");
    const good = await approve("a1@t.id", p1.json.id, { ...ok, otp: right }); assert.equal(good.status, 200, JSON.stringify(good.json));
    const p2 = await propose("DEC-11", P({}), PDF("otp-2"));
    const replay = await approve("a1@t.id", p2.json.id, { ...okBody(p2.json.contentSha256), otp: right }); assert.equal(replay.status, 403); assert.equal(replay.json.code, "MFA_INVALID", "kode langkah yang sama tidak dapat dipakai dua kali");
    assert.ok(audits(w, "mfa.verify").some((a) => JSON.parse(a.detail_json).purpose === "governance.approve"));
    assert.ok(audits(w, "mfa.verify_failed").some((a) => JSON.parse(a.detail_json).possibleReplay === true), "replay tercatat");
    // OTP sah dari langkah waktu yang terlalu jauh (di luar ±1) ditolak
    const secret = base32Decode(mfaSecrets.get(a1.id)!); const far = hotp(secret, totpStep(w.clock.t) + 5);
    assert.equal((await approve("a1@t.id", p2.json.id, { ...okBody(p2.json.contentSha256), otp: far })).json.code, "MFA_INVALID");
    // Verifikasi kata sandi tetap wajib walau OTP sah
    assert.equal((await approve("a1@t.id", p2.json.id, { ...okBody(p2.json.contentSha256), password: "salah" })).json.code, "REAUTH_FAILED");
  } finally { await api.close(); }
});

test("MFA-BRUTE: 5 OTP salah → MFA dikunci 15 menit (OTP sah pun ditolak); pembatas laju per akun → 429; pulih setelah masa kunci", async () => {
  const { w, a1, api, propose, approve } = await world();
  try {
    const p = await propose("DEC-12", P({}), PDF("brute")); const ok = okBody(p.json.contentSha256);
    const codes: string[] = [];
    for (let i = 0; i < 5; i++) codes.push((await approve("a1@t.id", p.json.id, { ...ok, otp: String(100000 + i) })).json.code);
    assert.deepEqual(codes.slice(0, 4), ["MFA_INVALID", "MFA_INVALID", "MFA_INVALID", "MFA_INVALID"]); assert.equal(codes[4], "MFA_LOCKED");
    const lockedValid = await approve("a1@t.id", p.json.id, ok); assert.equal(lockedValid.status, 429); assert.equal(lockedValid.json.code, "MFA_LOCKED", "OTP sah ditolak selama terkunci");
    assert.ok(audits(w, "mfa.verify_failed").some((a) => JSON.parse(a.detail_json).locked === true));
    // pembatas laju per akun (10/menit) di atas penguncian
    let last = 0; let code = "";
    for (let i = 0; i < 6; i++) { const r = await approve("a1@t.id", p.json.id, { ...ok, otp: "000001" }); last = r.status; code = r.json.code; }
    assert.equal(last, 429); assert.equal(code, "RATE_LIMITED");
    assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM decision_approvals")!.n, 0);
    // setelah 15 menit kunci MFA lepas (pembatas laju memakai jam nyata; dipakai klien baru)
    await api.close(); w.clock.t = new Date(w.clock.t.getTime() + 16 * 60000);
    const api2 = await startApi(w);
    try {
      const r = await api2.call("POST", `/ipit/governance/proposals/${p.json.id}/approve`, { token: await api2.as("a1@t.id"), body: { ...ok, otp: otpFor(w, a1) } });
      assert.equal(r.status, 200, JSON.stringify(r.json));
    } finally { await api2.close(); }
  } finally { await api.close().catch(() => undefined); }
});

test("MFA-RECOVERY: kode pemulihan + kata sandi → faktor dihapus, sesi lain dicabut, masa tahan governance (tetap berlaku walau daftar ulang); kode sekali pakai; bukan bypass", async () => {
  const { w, api, post, get, propose, approve } = await world({}, false);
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
    const p = await propose("DEC-13", P({}), PDF("rec")); w.clock.t = new Date(w.clock.t.getTime() + 31000);
    const held = await approve("a1@t.id", p.json.id, { ...okBody(p.json.contentSha256), otp: totp(st2.json.secret, w.clock.t) });
    assert.equal(held.status, 403); assert.equal(held.json.code, "MFA_RECOVERY_HOLD", "pemulihan tidak langsung memberi wewenang menyetujui");
    assert.equal(audits(w, "mfa.recovery").length, 1); assert.equal(audits(w, "mfa.recovery_failed").length, 1);
    // setelah masa tahan (24 jam) → boleh, dengan faktor BARU
    w.clock.t = new Date(w.clock.t.getTime() + 25 * 3600_000);
    const tok = (await api.call("POST", "/ipit/auth/token", { body: { email: "a1@t.id", password: PW } })).json.token as string; // sesi lama kedaluwarsa (12 jam)
    const after = await api.call("POST", `/ipit/governance/proposals/${p.json.id}/approve`, { token: tok, body: { ...okBody(p.json.contentSha256), otp: totp(st2.json.secret, w.clock.t) } });
    assert.equal(after.status, 200, JSON.stringify(after.json));
  } finally { await api.close(); }
});

test("MFA-DISABLE & RESET: approver aktif tidak dapat menonaktifkan MFA; non-approver dapat (sandi + OTP); reset operator mencabut sesi & menahan governance", async () => {
  const { w, a1, api, post, propose, approve } = await world();
  try {
    assert.equal((await post("a1@t.id", "/ipit/auth/mfa/disable", { password: PW })).json.code, "MFA_REQUIRED_FOR_APPROVER");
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
    const p = await propose("DEC-13", P({}), PDF("reset"));
    const r = await api.call("POST", `/ipit/governance/proposals/${p.json.id}/approve`, { token: tok, body: { ...okBody(p.json.contentSha256), otp: otpFor(w, a1) } });
    assert.equal(r.json.code, "MFA_RECOVERY_HOLD");
    void approve;
  } finally { await api.close(); }
});

test("GOV-UI-FLOW: register & konteks (me) → baca dokumen bukti (hash diverifikasi server) → 1/2 belum berlaku → duplikat 409 → 2/2 APPROVED & terverifikasi", async () => {
  const { w, a1, a2, api, get, propose, approve } = await world();
  try {
    const me = await get("a1@t.id", "/ipit/governance/me"); assert.equal(me.json.isApprover, true); assert.equal(me.json.canPropose, false); assert.equal(me.json.requiredApprovals, 2); assert.equal(me.json.mfaRequired, true);
    const meSa = await get("sa@t.id", "/ipit/governance/me"); assert.equal(meSa.json.canPropose, true); assert.equal(meSa.json.isApprover, false, "Super Admin tidak otomatis approver");
    assert.equal((await get("c1@t.id", "/ipit/governance/me")).json.canRead, false);
    assert.equal((await get("a1@t.id", "/ipit/auth/session")).json.governanceApprover, true); assert.equal((await get("sa@t.id", "/ipit/auth/session")).json.governanceApprover, false);
    const reg = await get("a1@t.id", "/ipit/governance/decisions"); assert.equal(reg.json.items.length, 18);
    assert.ok(reg.json.items.every((x: { effectiveStatus: string }) => x.effectiveStatus !== "approved"), "tidak ada keputusan yang dianggap approved");
    const doc = PDF("flow"); const p = await propose("DEC-10", P({ maxActiveFarmers: 25 }), doc, "SK <script>.pdf"); assert.equal(p.status, 201, JSON.stringify(p.json));
    assert.deepEqual(p.json.evidence, { available: true, fileName: "SK _script_.pdf", mime: "application/pdf", size: doc.length });
    const ev = await get("a1@t.id", `/ipit/governance/proposals/${p.json.id}/evidence`); assert.equal(ev.status, 200);
    assert.ok(ev.raw.equals(doc)); assert.equal(ev.headers.get("x-content-sha256"), sha(doc)); assert.equal(sha(ev.raw), p.json.evidenceSha256);
    assert.equal(ev.headers.get("content-type"), "application/pdf"); assert.match(ev.headers.get("content-security-policy") ?? "", /sandbox/);
    assert.equal((await get("c1@t.id", `/ipit/governance/proposals/${p.json.id}/evidence`)).status, 403, "non-approver tidak dapat membaca dokumen");
    assert.ok(audits(w, "governance.evidence_read").length === 1);
    const r1 = await approve("a1@t.id", p.json.id, okBody(p.json.contentSha256)); assert.equal(r1.status, 200); assert.equal(r1.json.finalized, false);
    const d1 = await get("a2@t.id", "/ipit/governance/decisions/DEC-10");
    assert.notEqual(d1.json.effectiveStatus, "approved", "kuorum belum terpenuhi → belum berlaku"); assert.equal(approvedValue(w.d, "DEC-10"), null);
    assert.equal(d1.json.openProposal.approvals.length, 1); assert.equal(d1.json.openProposal.requiredApprovals, 2); assert.equal(d1.json.openProposal.approvals[0].approverName, "a1");
    const dup = await approve("a1@t.id", p.json.id, okBody(p.json.contentSha256)); assert.equal(dup.status, 409); assert.equal(dup.json.code, "ALREADY_APPROVED", "duplikat dengan OTP baru → 409");
    const r2 = await approve("a2@t.id", p.json.id, okBody(p.json.contentSha256)); assert.equal(r2.status, 200); assert.equal(r2.json.finalized, true);
    const e = effectiveDecision(w.d, "DEC-10"); assert.equal(e.status, "approved"); assert.deepEqual(e.problems, []); assert.equal(approvedValue(w.d, "DEC-10")?.maxActiveFarmers, 25);
    const det = await get("sa@t.id", "/ipit/governance/decisions/DEC-10"); assert.equal(det.json.proposals[0].state, "approved");
    assert.deepEqual(det.json.proposals[0].approvals.map((a: { approverName: string }) => a.approverName), ["a1", "a2"]);
    void a1; void a2;
    // dokumen tersimpan diubah di penyimpanan → ditolak dengan galat integritas, bukan disajikan
    (w.d.store as MemoryFileStore).m.set(`governance/${p.json.id}`, Buffer.from("diubah"));
    const bad = await get("a1@t.id", `/ipit/governance/proposals/${p.json.id}/evidence`); assert.equal(bad.status, 500); assert.equal(bad.json.code, "FILE_INTEGRITY");
    // dokumen non-PDF/gambar → unduhan biner, tidak pernah dirender
    const p2 = await propose("DEC-11", P({}), Buffer.from("<html><script>alert(1)</script></html>"), "x.html");
    const ev2 = await get("a1@t.id", `/ipit/governance/proposals/${p2.json.id}/evidence`); assert.equal(ev2.headers.get("content-type"), "application/octet-stream"); assert.match(ev2.headers.get("content-disposition")!, /^attachment/);
  } finally { await api.close(); }
});

test("GOV-UI-CHANGED: proposal berubah setelah dibaca (ditarik → versi baru) → hash lama ditolak; proposal lama tertutup", async () => {
  const { api, post, propose, approve } = await world();
  try {
    const v1 = await propose("DEC-12", P({}), PDF("v1")); const seen = v1.json.contentSha256; // approver membaca v1
    assert.equal((await post("sa@t.id", `/ipit/governance/proposals/${v1.json.id}/withdraw`, { reason: "Isi direvisi pemilik" })).status, 200);
    const v2 = await propose("DEC-12", P({}, { summary: "Isi keputusan yang DIREVISI setelah dibaca approver" }), PDF("v2")); assert.equal(v2.json.version, 2); assert.notEqual(v2.json.contentSha256, seen);
    const mism = await approve("a1@t.id", v2.json.id, okBody(seen)); assert.equal(mism.status, 409); assert.equal(mism.json.code, "CONTENT_MISMATCH");
    const old = await approve("a1@t.id", v1.json.id, okBody(seen)); assert.equal(old.status, 409); assert.equal(old.json.code, "PROPOSAL_CLOSED");
  } finally { await api.close(); }
});

test("GOV-UI-SUPERSEDE & REVOKE: versi baru berkuorum menggantikan versi lama; pencabutan wajib alasan + kata sandi + OTP", async () => {
  const { w, api, get, post, propose, approve } = await world();
  try {
    for (const [n, tag] of [[25, "s1"], [30, "s2"]] as const) {
      const p = await propose("DEC-10", P({ maxActiveFarmers: n }), PDF(tag));
      for (const e of ["a1@t.id", "a2@t.id"]) assert.equal((await approve(e, p.json.id, okBody(p.json.contentSha256))).status, 200);
    }
    assert.equal(approvedValue(w.d, "DEC-10")?.maxActiveFarmers, 30);
    const hist = (await get("a1@t.id", "/ipit/governance/decisions/DEC-10")).json.history.map((h: { status: string }) => h.status);
    assert.ok(hist.includes("superseded"), `riwayat memuat supersede: ${hist}`); assert.equal(hist.filter((x: string) => x === "approved").length, 2);
    assert.equal((await post("a1@t.id", "/ipit/governance/decisions/DEC-10/revoke", { reason: "pendek", password: PW })).json.code, "VALIDATION");
    assert.equal((await post("a1@t.id", "/ipit/governance/decisions/DEC-10/revoke", { reason: "Dicabut pemilik program (sintetis)", password: PW, otp: "" })).json.code, "MFA_INVALID");
    const rv = await post("a1@t.id", "/ipit/governance/decisions/DEC-10/revoke", { reason: "Dicabut pemilik program (sintetis)", password: PW }); assert.equal(rv.status, 200, JSON.stringify(rv.json));
    assert.equal(rv.json.effectiveStatus, "revoked"); assert.equal(approvedValue(w.d, "DEC-10"), null);
    assert.ok(audits(w, "mfa.verify").some((a) => JSON.parse(a.detail_json).purpose === "governance.revoke"));
  } finally { await api.close(); }
});

test("GOV-UI-SESSION, CSRF & EMERGENCY: sesi kedaluwarsa → 401; cookie tanpa header CSRF → 403; emergency stop → 503 untuk MFA & persetujuan, baca tetap", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ipit-mfa-")); const stop = join(dir, "STOP");
  const { w, a1, api, get, propose, approve } = await world({ env: { EMERGENCY_STOP_FILE: stop } });
  try {
    const p = await propose("DEC-15", P({}), PDF("sess")); const ok = okBody(p.json.contentSha256);
    const lg = await api.call("POST", "/ipit/auth/login", { body: { email: "a1@t.id", password: PW } }); const cookie = lg.headers.get("set-cookie")!.split(";")[0]!;
    const csrf = await api.call("POST", `/ipit/governance/proposals/${p.json.id}/approve`, { headers: { cookie }, body: { ...ok, otp: otpFor(w, a1) } }); assert.equal(csrf.status, 403); assert.equal(csrf.json.code, "CSRF");
    assert.equal((await api.call("POST", "/ipit/auth/mfa/enroll", { headers: { cookie }, body: { password: PW } })).json.code, "CSRF");
    await get("a1@t.id", "/ipit/governance/me");
    const t0 = w.clock.t; w.clock.t = new Date(t0.getTime() + 13 * 3600_000);
    const exp = await approve("a1@t.id", p.json.id, ok); assert.equal(exp.status, 401, "sesi kedaluwarsa"); w.clock.t = t0;
    writeFileSync(stop, "uji"); await new Promise((r) => setTimeout(r, 2100));
    assert.equal((await approve("a1@t.id", p.json.id, ok)).status, 503);
    assert.equal((await api.call("POST", "/ipit/auth/mfa/enroll", { token: await api.as("rv@t.id"), body: { password: PW } })).status, 503);
    assert.equal((await get("a1@t.id", "/ipit/auth/mfa")).status, 200); assert.equal((await get("a1@t.id", "/ipit/governance/decisions")).status, 200);
    assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM decision_approvals")!.n, 0);
  } finally { await api.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("MFA-CONFIG & KEYS: produksi menolak MFA nonaktif/masa tahan 0; rotasi kunci mengenkripsi ulang rahasia TOTP dan kode tetap sah", async () => {
  const k = Buffer.alloc(32, 9).toString("base64"); const prod = { NODE_ENV: "production", AI_PROVIDER: "none", NIK_ENC_KEY: k, HMAC_KEY: k, DATA_ENC_KEYS: `p:${k}`, VOLUME_ENCRYPTION_ATTESTED: "true", CORS_ORIGINS: "https://x.example" };
  assert.throws(() => loadConfig({ ...prod, GOVERNANCE_MFA_REQUIRED: "false" }), /GOVERNANCE_MFA_REQUIRED/);
  assert.throws(() => loadConfig({ ...prod, MFA_RECOVERY_HOLD_HOURS: "0" }), /MFA_RECOVERY_HOLD_HOURS/);
  assert.equal(loadConfig(prod).governance.mfaRequired, true);
  assert.equal(loadConfig(envFor()).governance.mfaRequired, true, "default wajib juga di luar produksi");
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

test("MFA-PREFLIGHT: GOV-APPROVER-MFA FAIL bila ada approver aktif tanpa MFA; PASS setelah semua mendaftar", async () => {
  const { w, a3, api } = await world();
  try {
    const { pilotPreflight } = await import("../src/preflight");
    const item = async () => (await pilotPreflight(w.d, {})).checks.find((c: { id: string }) => c.id === "GOV-APPROVER-MFA")!;
    const before = await item(); assert.equal(before.status, "FAIL"); assert.match(before.detail, /1 approver aktif belum/);
    await enrollMfa(w, a3);
    assert.equal((await item()).status, "PASS");
  } finally { await api.close(); }
});
