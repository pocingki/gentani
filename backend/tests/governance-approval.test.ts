// Integritas persetujuan keputusan pemilik program — uji NEGATIF & positif lewat HTTP nyata (server in-process, SQLite asli, data sintetis),
// CLI sebagai proses terpisah, dan manipulasi DB langsung (penyerang dengan akses tulis DB tetapi tanpa kunci MAC).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { makeWorld, q, PW, approveDecision, enrollMfa, otpFor, mfaSecrets, type World } from "./helpers";
import { startApi } from "./http-helper";
import { createUser, type User } from "../src/auth";
import { openDb, migrate } from "../src/db";
import { loadConfig } from "../src/config";
import { approvedValue, effectiveDecision, invalidApprovals } from "../src/decisions";
import { designateApprover, revokeApprover, contentHash } from "../src/governance-approval";
import { pilotPreflight } from "../src/preflight";
import { verifyAuditChain } from "../src/audit";
import { createFarmer } from "../src/farmers";
import { createPolicy, approvePolicy } from "../src/governance";

const MIG = join(import.meta.dirname, "..", "migrations");
const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");

async function govWorld(o: Parameters<typeof makeWorld>[0] = {}) {
  const w = await makeWorld(o);
  const mk = (e: string) => createUser(w.d.db, { email: e, name: e.split("@")[0]!, password: PW, role: "reviewer", province: "Jawa Barat" }, w.clock.t);
  const a1 = await mk("a1@t.id"), a2 = await mk("a2@t.id"), a3 = await mk("a3@t.id");
  const desig = (email: string, decisions: string[] | "*") => designateApprover(w.d, { userEmail: email, decisions, title: "Pemilik Program (sintetis)", appointmentRef: "SK-SINTETIS-01", appointmentSha256: sha(`sk-${email}`) }, "cli:uji");
  const g1 = desig("a1@t.id", "*"), g2 = desig("a2@t.id", "*"); desig("a3@t.id", ["DEC-06"]); desig("sa@t.id", "*"); // super admin juga ditunjuk → uji larangan menyetujui proposal sendiri
  for (const u of [a1, a2, a3, w.sa]) await enrollMfa(w, u); // approver wajib MFA
  return { w, a1, a2, a3, g1, g2 };
}
async function client(w: World) {
  const api = await startApi(w);
  const propose = async (id: string, payload: Record<string, unknown>, bytes: Buffer | null, as = "sa@t.id") => {
    const f = new FormData(); f.set("payload", JSON.stringify(payload)); if (bytes) f.set("file", new Blob([new Uint8Array(bytes)], { type: "application/pdf" }), "keputusan.pdf");
    return api.call("POST", `/ipit/governance/decisions/${id}/proposals`, { token: await api.as(as), form: f });
  };
  // Kode TOTP sah disisipkan otomatis untuk pengguna yang ber-MFA kecuali tes menetapkan `otp` sendiri (uji negatif).
  const withOtp = (email: string, body: Record<string, unknown>) => {
    const id = q.one<{ id: string }>(w.d.db, "SELECT id FROM users WHERE email = ?", email)?.id;
    return "otp" in body || !id || !mfaSecrets.has(id) ? body : { ...body, otp: otpFor(w, { id }) };
  };
  const act = async (email: string, path: string, body: Record<string, unknown>) => api.call("POST", path, { token: await api.as(email), body: withOtp(email, body) });
  return { api, propose, act, approve: (email: string, pid: string, body: Record<string, unknown>) => act(email, `/ipit/governance/proposals/${pid}/approve`, body) };
}
const P = (value: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ value, summary: "Keputusan sintetis untuk uji integritas", decidedOn: "2026-06-01", evidenceRef: "NOTULEN-SINTETIS-9", ...extra });

test("GA-AUTHZ: hanya approver yang DITUNJUK yang dapat menyetujui; peran (termasuk Super Admin) tidak otomatis berwenang; pengusul ≠ approver; di luar cakupan ditolak", async () => {
  const { w, a1 } = await govWorld(); const { api, propose, approve } = await client(w);
  try {
    assert.equal((await api.call("GET", "/ipit/governance/decisions", { token: await api.as("c1@t.id") })).status, 403, "pendamping tidak dapat membaca register");
    assert.equal((await propose("DEC-10", P({ maxActiveFarmers: 25 }), Buffer.from("dok-a"), "pa@t.id")).status, 403, "admin provinsi tidak dapat mengajukan");
    const pr = await propose("DEC-10", P({ maxActiveFarmers: 25 }), Buffer.from("dok-a")); assert.equal(pr.status, 201, JSON.stringify(pr.json));
    { // notifikasi usulan: approver yang cakupannya mencakup DEC-10 menerima; approver DEC-06 saja & pengusul tidak
      const n = async (e: string) => (await api.call("GET", "/ipit/notifications", { token: await api.as(e) })).json as { items: { link: string }[] };
      assert.ok((await n("a1@t.id")).items.some((x) => x.link === "/ipit/dashboard/keputusan/DEC-10"));
      assert.equal((await n("a3@t.id")).items.length, 0); assert.equal((await n("sa@t.id")).items.length, 0);
    }
    const pid = pr.json.id as string; const ok = { contentSha256: pr.json.contentSha256, password: PW, confirmOwnerApproved: true };
    assert.equal(pr.json.evidenceSha256, sha("dok-a"), "hash bukti dihitung SERVER dari dokumen");
    for (const [email, code] of [["c1@t.id", "NOT_DESIGNATED_APPROVER"], ["pa@t.id", "NOT_DESIGNATED_APPROVER"], ["rv@t.id", "NOT_DESIGNATED_APPROVER"], ["a3@t.id", "NOT_DESIGNATED_APPROVER"], ["sa@t.id", "SELF_APPROVAL"]] as const) {
      const r = await approve(email, pid, ok); assert.equal(r.status, 403, email); assert.equal(r.json.code, code, email);
    }
    // super admin lain (TIDAK ditunjuk) juga tidak berwenang
    await createUser(w.d.db, { email: "sa2@t.id", name: "sa2", password: PW, role: "super_admin", province: null }, w.clock.t);
    assert.equal((await approve("sa2@t.id", pid, ok)).json.code, "NOT_DESIGNATED_APPROVER");
    assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM decision_approvals")!.n, 0);
    // identitas tidak dapat dipalsukan lewat isi permintaan
    const r1 = await approve("a1@t.id", pid, { ...ok, approverUserId: w.sa.id, approverName: "Palsu", approverTitle: "Menteri" });
    assert.equal(r1.status, 200, JSON.stringify(r1.json)); assert.equal(r1.json.finalized, false);
    assert.deepEqual(q.all<{ approver_user_id: string; approver_title: string }>(w.d.db, "SELECT approver_user_id, approver_title FROM decision_approvals").map((r) => ({ ...r })), [{ approver_user_id: a1.id, approver_title: "Pemilik Program (sintetis)" }]);
    assert.equal(approvedValue(w.d, "DEC-10"), null, "1 dari 2 persetujuan → belum berlaku");
  } finally { await api.close(); }
});

test("GA-FLOW: re-autentikasi, konfirmasi, hash isi yang dilihat approver; kuorum 2 → APPROVED; audit lengkap; proposal tertutup", async () => {
  const { w, a1, a2 } = await govWorld(); const { api, propose, approve } = await client(w);
  try {
    const pr = await propose("DEC-10", P({ maxActiveFarmers: 25 }, { evidenceSha256: "0".repeat(64) }), Buffer.from("dok-flow")); const pid = pr.json.id as string;
    assert.equal(pr.json.evidenceSha256, sha("dok-flow"), "hash dari klien diabaikan"); assert.equal(pr.json.requiredApprovals, 2);
    const ok = { contentSha256: pr.json.contentSha256, password: PW, confirmOwnerApproved: true };
    const wrong = await approve("a1@t.id", pid, { ...ok, password: "salah-sandi" }); assert.equal(wrong.status, 403); assert.equal(wrong.json.code, "REAUTH_FAILED");
    assert.ok(q.one(w.d.db, "SELECT 1 FROM audit_logs WHERE action = 'governance.reauth_failed' AND actor_id = ?", a1.id), "percobaan gagal teraudit");
    assert.equal((await approve("a1@t.id", pid, { ...ok, password: undefined })).json.code, "REAUTH_FAILED");
    assert.equal((await approve("a1@t.id", pid, { ...ok, confirmOwnerApproved: false })).status, 422);
    assert.equal((await approve("a1@t.id", pid, { ...ok, contentSha256: "f".repeat(64) })).json.code, "CONTENT_MISMATCH", "approver menyetujui isi yang BERBEDA dari yang tersimpan");
    assert.equal((await approve("a1@t.id", pid, ok)).status, 200);
    assert.equal((await approve("a1@t.id", pid, ok)).json.code, "ALREADY_APPROVED");
    const fin = await approve("a2@t.id", pid, ok); assert.equal(fin.status, 200); assert.equal(fin.json.finalized, true); assert.equal(fin.json.state, "approved");
    assert.deepEqual(approvedValue(w.d, "DEC-10"), { maxActiveFarmers: 25 }); assert.equal(effectiveDecision(w.d, "DEC-10").status, "approved");
    assert.equal((await approve("a1@t.id", pid, ok)).json.code, "PROPOSAL_CLOSED");
    const ev = q.one<{ actor_id: string; actor_role: string; detail_json: string }>(w.d.db, "SELECT actor_id, actor_role, detail_json FROM audit_logs WHERE action = 'governance.approve' AND actor_id = ?", a2.id)!;
    const det = JSON.parse(ev.detail_json) as Record<string, unknown>;
    assert.equal(ev.actor_role, "reviewer");
    for (const k of ["decisionId", "version", "contentSha256", "evidenceSha256", "approverUserId", "approverTitle", "approverAppRole", "approvedAt", "statusBefore", "statusAfter", "approvals", "requiredApprovals", "ipHash"]) assert.ok(k in det, `audit memuat ${k}`);
    assert.equal(det.statusBefore, "none"); assert.equal(det.statusAfter, "approved"); assert.match(String(det.approvedAt), /Z$/, "UTC");
    assert.ok(!ev.detail_json.includes("127.0.0.1") && !ev.detail_json.includes(PW), "tanpa IP mentah / kata sandi");
    assert.equal(verifyAuditChain(w.d.db), null);
    const reg = await api.call("GET", "/ipit/governance/decisions/DEC-10", { token: await api.as("a1@t.id") });
    assert.equal(reg.status, 200); assert.equal(reg.json.effectiveStatus, "approved"); assert.equal(reg.json.proposals[0].approvals.length, 2);
  } finally { await api.close(); }
});

test("GA-EVIDENCE: bukti tidak dapat dipakai ulang untuk keputusan lain / versi baru; satu proposal terbuka per keputusan; tarik oleh pengusul", async () => {
  const { w } = await govWorld(); const { api, propose, act } = await client(w);
  try {
    const p1 = await propose("DEC-06", P({ days: 365 }), Buffer.from("dok-sama"));
    assert.equal((await propose("DEC-06", P({ days: 200 }), Buffer.from("dok-lain"))).json.code, "PROPOSAL_OPEN");
    assert.equal((await propose("DEC-07", P({ days: 30 }), Buffer.from("dok-sama"))).json.code, "EVIDENCE_REUSED", "dokumen yang sama untuk keputusan LAIN");
    assert.equal((await propose("DEC-07", P({ days: 30 }), null)).status, 422, "tanpa dokumen");
    assert.equal((await act("a1@t.id", `/ipit/governance/proposals/${p1.json.id}/withdraw`, { reason: "Salah nilai" })).status, 403, "hanya pengusul yang dapat menarik");
    assert.equal((await act("sa@t.id", `/ipit/governance/proposals/${p1.json.id}/withdraw`, { reason: "Salah nilai (sintetis)" })).json.state, "withdrawn");
    await approveDecision(w, "DEC-06", { days: 365 }, { evidence: "dok-disetujui" });
    assert.equal((await propose("DEC-06", P({ days: 100 }), Buffer.from("dok-disetujui"))).json.code, "EVIDENCE_REUSED", "dokumen yang sudah mengesahkan versi lama tidak dapat mengesahkan isi baru");
  } finally { await api.close(); }
});

test("GA-TAMPER: perubahan isi setelah approved, status approved disisipkan langsung, persetujuan palsu tanpa kunci MAC → TIDAK berlaku & preflight FAIL", async () => {
  const { w, a1, g1 } = await govWorld(); const db = w.d.db;
  const { proposal } = await approveDecision(w, "DEC-06", { days: 365 });
  assert.throws(() => q.run(db, "UPDATE decision_proposals SET value_json = '{\"days\":1}' WHERE id = ?", proposal.id), /append-only/);
  assert.throws(() => q.run(db, "DELETE FROM decision_approvals"), /append-only/);
  assert.throws(() => q.run(db, "UPDATE decision_approvals SET approver_title = 'x'"), /append-only/);
  assert.throws(() => q.run(db, "INSERT INTO decision_proposal_closures(proposal_id,outcome,closed_by,closed_at) VALUES (?, 'rejected', 'sql', 'x')", proposal.id), /UNIQUE|PRIMARY/);
  // Penyerang dengan akses tulis penuh ke berkas DB: mematikan trigger lalu mengubah isi yang sudah disetujui.
  db.exec("DROP TRIGGER trg_decision_proposals_no_update");
  q.run(db, "UPDATE decision_proposals SET value_json = '{\"days\":1}' WHERE id = ?", proposal.id);
  assert.equal(effectiveDecision(w.d, "DEC-06").status, "invalid"); assert.equal(approvedValue(w.d, "DEC-06"), null, "nilai manipulasi tidak pernah dipakai retensi");
  assert.match(invalidApprovals(w.d)[0]!.problems.join(";"), /isi proposal berubah/);
  // Rantai persetujuan palsu lengkap (proposal + 2 persetujuan + penutupan + approved) tanpa kunci MAC.
  for (const t of ["trg_decision_approvals_valid", "trg_decision_closures_quorum", "trg_owner_decision_approved_quorum"]) db.exec(`DROP TRIGGER ${t}`);
  const c = { decisionId: "DEC-08", version: 1, value: { days: 1 }, summary: "palsu", decidedOn: "2026-06-01", evidenceRef: "x", evidenceSha256: "d".repeat(64) }; const h = contentHash(c);
  q.run(db, "INSERT INTO decision_proposals(id,decision_id,version,value_json,summary,decided_on,evidence_ref,evidence_sha256,content_sha256,required_approvals,proposed_by,proposed_at) VALUES ('fp','DEC-08',1,'{\"days\":1}','palsu','2026-06-01','x',?,?,2,?,'2026-06-01')", "d".repeat(64), h, w.sa.id);
  q.run(db, "INSERT INTO decision_approvals VALUES ('fa1','fp','DEC-08',?,?,?,'t','reviewer','2026-06-02T00:00:00.000Z','test',?)", h, a1.id, g1, "0".repeat(64));
  q.run(db, "INSERT INTO decision_approvals VALUES ('fa2','fp','DEC-08',?,?,?,'t','reviewer','2026-06-02T00:00:00.000Z','test',?)", h, w.sa.id, g1, "0".repeat(64));
  q.run(db, "INSERT INTO decision_proposal_closures VALUES ('fp','approved','sql','','2026-06-02')");
  q.run(db, "INSERT INTO owner_decision_records(id,decision_id,status,value_json,approver_name,approver_role,decided_on,evidence_ref,evidence_sha256,recorded_by,recorded_at,proposal_id,content_sha256) VALUES ('fr','DEC-08','approved','{\"days\":1}','a','b','2026-06-01','x',?,'sql','2026-06-02',?,?)", "d".repeat(64), "fp", h);
  const e8 = effectiveDecision(w.d, "DEC-08"); assert.equal(e8.status, "invalid"); assert.match(e8.problems.join(";"), /MAC tidak valid/);
  const r = await pilotPreflight(w.d, { migrationsDir: MIG }); const by = (id: string) => r.checks.find((x) => x.id === id);
  assert.equal(by("GOV-APPROVAL-INTEGRITY")?.status, "FAIL"); assert.equal(by("GOV-AUDIT")?.status, "FAIL", "trigger dihapus & catatan tanpa audit terdeteksi");
  assert.equal(by("DEC-08")?.status, "DECISION"); assert.match(by("DEC-08")!.detail, /INVALID/);
});

test("GA-DB-DIRECT: dengan trigger utuh, SQL langsung tidak dapat membuat persetujuan (penunjukan dicabut, pengusul, proposal ditutup, approved tanpa kuorum)", async () => {
  const { w, a2, g2 } = await govWorld(); const db = w.d.db;
  const f = await client(w);
  try {
    const pr = await f.propose("DEC-11", P({}), Buffer.from("dok-db")); const h = pr.json.contentSha256 as string;
    revokeApprover(w.d, g2, "Masa jabatan selesai (sintetis)", "cli:uji");
    assert.throws(() => q.run(db, "INSERT INTO decision_approvals VALUES ('x1',?,'DEC-11',?,?,?,'t','reviewer','2026-06-10T00:00:00.000Z','test',?)", pr.json.id, h, a2.id, g2, "0".repeat(64)), /tidak sah/);
    assert.throws(() => q.run(db, "INSERT INTO decision_proposal_closures VALUES (?,'approved','sql','','x')", pr.json.id), /belum memenuhi/);
    assert.throws(() => q.run(db, "UPDATE governance_approvers SET revoked_at = NULL, revoked_by = NULL WHERE id = ?", g2), /pencabutan/);
    assert.throws(() => q.run(db, "UPDATE governance_approvers SET decision_scope = '*'"), /pencabutan/);
    assert.throws(() => q.run(db, "DELETE FROM governance_approvers"), /tidak dapat dihapus/);
    assert.equal((await f.approve("a2@t.id", pr.json.id, { contentSha256: h, password: PW, confirmOwnerApproved: true })).json.code, "NOT_DESIGNATED_APPROVER", "penunjukan dicabut → tidak berwenang");
  } finally { await f.api.close(); }
});

test("GA-APPROVER-REVOKE: persetujuan yang SUDAH sah tetap sah setelah penunjukan dicabut; persetujuan baru oleh approver itu ditolak", async () => {
  const { w, g1, g2 } = await govWorld();
  const pr = await client(w);
  try {
    const p = await pr.propose("DEC-12", P({}), Buffer.from("dok-12")); const ok = { contentSha256: p.json.contentSha256, password: PW, confirmOwnerApproved: true };
    await pr.approve("a1@t.id", p.json.id, ok); await pr.approve("a2@t.id", p.json.id, ok);
    w.clock.t = new Date(w.clock.t.getTime() + 60_000); revokeApprover(w.d, g1, "Diganti (sintetis)", "cli:uji"); revokeApprover(w.d, g2, "Diganti (sintetis)", "cli:uji");
    assert.equal(effectiveDecision(w.d, "DEC-12").status, "approved", "kewenangan dinilai pada saat persetujuan");
  } finally { await pr.api.close(); }
});

test("GA-CONCURRENT: persetujuan serentak → tepat satu penutupan & satu catatan approved; pengajuan serentak → satu proposal", async () => {
  const { w } = await govWorld(); const { api, propose, approve } = await client(w);
  try {
    const pr = await propose("DEC-16", P({}), Buffer.from("dok-16")); const ok = { contentSha256: pr.json.contentSha256, password: PW, confirmOwnerApproved: true };
    for (const e of ["a1@t.id", "a2@t.id"]) await api.as(e);
    const res = await Promise.all([approve("a1@t.id", pr.json.id, ok), approve("a2@t.id", pr.json.id, ok), approve("a1@t.id", pr.json.id, ok)]);
    // Duplikat serentak ditolak: OTP yang sama dipakai ulang (403 MFA_INVALID, anti-replay) atau 409 ALREADY_APPROVED — keduanya penolakan.
    const st = res.map((r) => r.status).sort(); assert.deepEqual(st.slice(0, 2), [200, 200], JSON.stringify(res.map((r) => r.json)));
    const dup = res.find((r) => r.status !== 200)!; assert.ok((dup.status === 403 && dup.json.code === "MFA_INVALID") || (dup.status === 409 && dup.json.code === "ALREADY_APPROVED"), JSON.stringify(dup.json));
    assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM decision_approvals")!.n, 2);
    assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM decision_proposal_closures WHERE outcome = 'approved'")!.n, 1);
    assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM owner_decision_records WHERE decision_id = 'DEC-16' AND status = 'approved'")!.n, 1);
    const two = await Promise.all([propose("DEC-04", P({}), Buffer.from("dok-04a")), propose("DEC-04", P({}), Buffer.from("dok-04b"))]);
    assert.deepEqual(two.map((r) => r.status).sort(), [201, 409]);
  } finally { await api.close(); }
});

test("GA-REVOKE-API: pencabutan keputusan oleh approver (re-auth + alasan) menonaktifkan nilainya; non-approver ditolak", async () => {
  const { w } = await govWorld(); const { api, act } = await client(w);
  try {
    await approveDecision(w, "DEC-14", { provider: "none" });
    assert.equal((await act("sa@t.id", "/ipit/governance/decisions/DEC-14/revoke", { reason: "Dicabut pemilik program", password: PW })).status, 200, "sa ditunjuk di dunia ini");
    await approveDecision(w, "DEC-14", { provider: "none" }, { evidence: "dok-14b" });
    assert.equal((await act("pa@t.id", "/ipit/governance/decisions/DEC-14/revoke", { reason: "Bukan approver mencoba", password: PW })).json.code, "NOT_DESIGNATED_APPROVER");
    assert.equal((await act("a1@t.id", "/ipit/governance/decisions/DEC-14/revoke", { reason: "Dicabut pemilik program", password: "salah" })).json.code, "REAUTH_FAILED");
    const r = await act("a1@t.id", "/ipit/governance/decisions/DEC-14/revoke", { reason: "Dicabut pemilik program (sintetis)", password: PW });
    assert.equal(r.status, 200); assert.equal(r.json.effectiveStatus, "revoked"); assert.equal(approvedValue(w.d, "DEC-14"), null);
  } finally { await api.close(); }
});

test("GA-CSRF & EMERGENCY: mutasi governance dengan cookie tanpa header CSRF → 403; emergency stop → 503 untuk propose/approve/revoke, baca tetap", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ipit-ga-")); const stop = join(dir, "STOP");
  const { w } = await govWorld({ env: { EMERGENCY_STOP_FILE: stop } }); const { api, propose, approve } = await client(w);
  try {
    const pr = await propose("DEC-02", P({}), Buffer.from("dok-02")); const ok = { contentSha256: pr.json.contentSha256, password: PW, confirmOwnerApproved: true };
    const lg = await api.call("POST", "/ipit/auth/login", { body: { email: "a1@t.id", password: PW } }); const cookie = lg.headers.get("set-cookie")!.split(";")[0]!;
    const csrf = await api.call("POST", `/ipit/governance/proposals/${pr.json.id}/approve`, { headers: { cookie }, body: ok }); assert.equal(csrf.status, 403); assert.equal(csrf.json.code, "CSRF");
    writeFileSync(stop, "uji"); await new Promise((r) => setTimeout(r, 2100));
    assert.equal((await approve("a1@t.id", pr.json.id, ok)).status, 503);
    assert.equal((await propose("DEC-03", P({ noticeVersion: "v1" }), Buffer.from("dok-03"))).status, 503);
    assert.equal((await api.call("POST", "/ipit/governance/decisions/DEC-02/revoke", { token: await api.as("a1@t.id"), body: { reason: "x".repeat(12), password: PW } })).status, 503);
    assert.equal((await api.call("GET", "/ipit/governance/decisions", { token: await api.as("a1@t.id") })).status, 200);
    assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM decision_approvals")!.n, 0);
  } finally { await api.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("GA-CLI: CLI tidak dapat menyetujui (decision-record ditutup); approver-grant wajib surat & akun aktif; ditolak saat emergency stop; decision-verify", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ipit-ga-cli-")); const stop = join(dir, "STOP"); const k = Buffer.alloc(32, 6).toString("base64");
  const env = { ...process.env, NODE_ENV: "development", DATABASE_PATH: join(dir, "db.sqlite"), DATA_DIR: join(dir, "files"), AI_PROVIDER: "none", NIK_ENC_KEY: k, HMAC_KEY: k, DATA_ENC_KEYS: `t:${k}`, EMERGENCY_STOP_FILE: stop };
  const run = (...a: string[]) => spawnSync(process.execPath, ["--import", "tsx", "src/maintenance-cli.ts", ...a], { cwd: join(import.meta.dirname, ".."), env, encoding: "utf8" });
  try {
    const db = openDb(env.DATABASE_PATH); migrate(db); await createUser(db, { email: "owner@t.id", name: "Owner", password: PW, role: "reviewer", province: "Jawa Barat" }); db.close();
    const rec = run("decision-record", "--id", "DEC-06", "--status", "approved", "--value", '{"days":365}', "--approver", "Operator", "--approver-role", "Pemilik", "--decided-on", "2026-06-01", "--evidence-ref", "X", "--confirm-owner-approved");
    assert.equal(rec.status, 1); assert.match(rec.stderr, /tidak lagi tersedia/);
    const sk = join(dir, "sk.pdf"); writeFileSync(sk, "surat penunjukan sintetis");
    assert.equal(run("approver-grant", "--email", "owner@t.id", "--decisions", "ALL", "--title", "Pemilik Program", "--appointment-ref", "SK-1").status, 1, "tanpa berkas surat");
    assert.equal(run("approver-grant", "--email", "tidak-ada@t.id", "--decisions", "ALL", "--title", "Pemilik Program", "--appointment-ref", "SK-1", "--appointment-file", sk).status, 1, "akun tidak ada");
    const g = run("approver-grant", "--email", "owner@t.id", "--decisions", "DEC-06,DEC-07", "--title", "Pemilik Program", "--appointment-ref", "SK-1", "--appointment-file", sk); assert.equal(g.status, 0, g.stderr);
    const list = JSON.parse(run("approver-list").stdout) as { decisions: string[]; appointmentSha256: string }[]; assert.deepEqual(list[0]!.decisions, ["DEC-06", "DEC-07"]); assert.equal(list[0]!.appointmentSha256, sha("surat penunjukan sintetis"));
    const v = run("decision-verify"); assert.equal(v.status, 0, v.stdout);
    assert.notEqual(run("mfa-reset", "--email", "owner@t.id", "--reason", "pendek").status, 0, "reset MFA wajib alasan");
    const rs = run("mfa-reset", "--email", "owner@t.id", "--reason", "Perangkat & kode pemulihan hilang (sintetis)"); assert.equal(rs.status, 0, rs.stderr); assert.match(rs.stdout, /MFA direset/);
    writeFileSync(stop, "uji");
    assert.equal(run("approver-grant", "--email", "owner@t.id", "--decisions", "ALL", "--title", "Pemilik Program", "--appointment-ref", "SK-2", "--appointment-file", sk).status, 3, "darurat");
    assert.equal(run("decision-record", "--id", "DEC-06", "--status", "pending-owner").status, 3);
    assert.equal(run("mfa-reset", "--email", "owner@t.id", "--reason", "Perangkat hilang (sintetis)").status, 3, "reset MFA ditolak saat darurat");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("GA-CONFIG & REWARD: produksi wajib kuorum ≥ 2; kebijakan reward tidak dapat diaktifkan di produksi sebelum DEC-01/02/17 APPROVED", async () => {
  const base = { NODE_ENV: "production", AI_PROVIDER: "none", NIK_ENC_KEY: Buffer.alloc(32, 1).toString("base64"), HMAC_KEY: Buffer.alloc(32, 2).toString("base64"), DATA_ENC_KEYS: `k1:${Buffer.alloc(32, 3).toString("base64")}`, VOLUME_ENCRYPTION_ATTESTED: "true" };
  assert.throws(() => loadConfig({ ...base, GOVERNANCE_REQUIRED_APPROVALS: "1" }), /minimal 2/);
  assert.throws(() => loadConfig({ ...base, GOVERNANCE_REQUIRED_APPROVALS: "abc" }), /1\.\.5/);
  assert.equal(loadConfig(base).governance.requiredApprovals, 2);
  const w = await makeWorld({ cfg: loadConfig(base) });
  const sa2 = await createUser(w.d.db, { email: "sa2@t.id", name: "sa2", password: PW, role: "super_admin", province: null }, w.clock.t);
  const pol = createPolicy(w.d, w.sa, { policyKey: "uji-prod", title: "Kebijakan uji produksi", effectiveFrom: "2026-06-01", evidenceRequirements: ["Foto kegiatan"], eligibilityText: "Laporan final yang memenuhi syarat (sintetis)." });
  assert.throws(() => approvePolicy(w.d, sa2, pol.id, { ownerApprovalRef: "SK-1", ownerApprovedOn: "2026-06-01", confirmOwnerApproved: true }), /DEC-01, DEC-02, DEC-17/);
});

test("SEC-SCOPE-NULL: akun non-super-admin tanpa provinsi tidak dapat membuat data di provinsi mana pun; admin tidak dapat mengosongkan provinsi; perubahan cakupan mencabut sesi", async () => {
  const w = await makeWorld(); const api = await startApi(w);
  try {
    const noProv: User = { ...w.pa, province: null };
    assert.throws(() => createFarmer(w.d, noProv, { fullName: "Petani Lintas", nik: "3201000000009999", provinceName: "Papua", regencyName: "Jayapura", birthDate: "1980-01-01", consents: [] } as never), /luar wilayah/);
    const sa = await api.as("sa@t.id");
    const clr = await api.call("PATCH", `/ipit/admin/users/${w.pa.id}`, { token: sa, body: { province: null } }); assert.equal(clr.status, 422, JSON.stringify(clr.json));
    assert.equal((await api.call("PATCH", `/ipit/admin/users/${w.sa.id}`, { token: sa, body: { role: "reviewer" } })).status, 409, "ubah peran sendiri ditolak");
    const t = await api.as("c1@t.id");
    assert.equal((await api.call("PATCH", `/ipit/admin/users/${w.c1.id}`, { token: sa, body: { province: "Jawa Timur" } })).status, 200);
    assert.equal((await api.call("GET", "/ipit/auth/session", { token: t })).status, 401, "sesi lama dicabut saat cakupan berubah");
    assert.equal((await api.call("PATCH", `/ipit/admin/users/${w.c2.id}`, { token: await api.as("pa@t.id"), body: { role: "super_admin" } })).status, 403, "admin provinsi tidak dapat menaikkan hak");
  } finally { await api.close(); }
});
