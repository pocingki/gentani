// Integritas persetujuan keputusan pemilik program (DEC-01..18). Lihat docs/GOVERNANCE-APPROVAL-INTEGRITY.md.
//
// Alur: proposal (isi immutable + SHA-256 isi + SHA-256 dokumen bukti) → persetujuan oleh akun aplikasi TERAUTENTIKASI yang DITUNJUK
// sebagai approver untuk keputusan itu (re-autentikasi kata sandi) → setelah kuorum (GOVERNANCE_REQUIRED_APPROVALS, default 2) proposal
// ditutup 'approved' dan register mencatat status approved yang terikat ke proposal & hash isinya.
//
// Yang TIDAK pernah memberi wewenang menyetujui: peran super_admin, akses shell/CLI, identitas di isi permintaan, sisipan SQL langsung.
// Penunjukan approver dilakukan operator lewat CLI berdasarkan surat penunjukan (hash dicatat) — ini akar kepercayaan yang harus
// diverifikasi pemilik program (preflight GOV-APPROVERS = MANUAL). Hash membuktikan integritas dokumen, BUKAN keaslian penanda tangannya.
import type { Deps } from "./types";
import type { User } from "./auth";
import { q, tx } from "./db";
import { sha256, uuid, verifyPassword } from "./crypto";
import { audit } from "./audit";
import { requireGovernanceMfa } from "./mfa";
import { notify } from "./notifications";
import { HttpError, bad, conflict, forbidden, notFound } from "./http";
import { todayIso } from "@/lib/field-date";
import { DECISIONS, DecisionError, currentDecision, decisionHistory, decisionValueErrors, effectiveDecision, isDate, type DecisionRecord } from "./decisions";

// ------------------------------------------------------------------ Hash & MAC kanonik
const canon = (v: unknown): unknown => Array.isArray(v) ? v.map(canon) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, canon((v as Record<string, unknown>)[k])])) : v;
export type ProposalContent = { decisionId: string; version: number; value: Record<string, unknown>; summary: string; decidedOn: string; evidenceRef: string; evidenceSha256: string };
/** Hash isi keputusan yang disetujui. Mengikat ID keputusan, versi, nilai, ringkasan, tanggal, rujukan & hash bukti. */
export const contentHash = (p: ProposalContent) => sha256(JSON.stringify(["ipit-decision-v1", p.decisionId, p.version, canon(p.value), p.summary, p.decidedOn, p.evidenceRef, p.evidenceSha256]));
const MAC_PURPOSE = "gov-approval";
const approvalMsg = (a: { id: string; proposalId: string; decisionId: string; contentSha256: string; approverUserId: string; designationId: string; approvedAt: string }) =>
  ["ipit-approval-v1", a.id, a.proposalId, a.decisionId, a.contentSha256, a.approverUserId, a.designationId, a.approvedAt].join("|");

type ProposalRow = { id: string; decision_id: string; version: number; value_json: string; summary: string; decided_on: string; evidence_ref: string; evidence_sha256: string; content_sha256: string; required_approvals: number; proposed_by: string; proposed_at: string };
type ApprovalRow = { id: string; proposal_id: string; decision_id: string; content_sha256: string; approver_user_id: string; approver_designation_id: string; approver_title: string; approver_app_role: string; approved_at: string; mac_kid: string; mac: string };
type DesignationRow = { id: string; user_id: string; decision_scope: string; title: string; appointment_ref: string; appointment_sha256: string; granted_by: string; granted_at: string; revoked_by: string | null; revoked_at: string | null; revoke_reason: string | null };
type ClosureRow = { proposal_id: string; outcome: "approved" | "rejected" | "withdrawn"; closed_by: string; reason: string; closed_at: string };
const proposalContent = (p: ProposalRow): ProposalContent => ({ decisionId: p.decision_id, version: p.version, value: JSON.parse(p.value_json) as Record<string, unknown>, summary: p.summary, decidedOn: p.decided_on, evidenceRef: p.evidence_ref, evidenceSha256: p.evidence_sha256 });
const covers = (g: Pick<DesignationRow, "decision_scope">, decisionId: string) => g.decision_scope === "*" || g.decision_scope.includes(`,${decisionId},`);

/**
 * Verifikasi penuh catatan APPROVED. Daftar masalah kosong = sah. Dipakai setiap kali nilai keputusan dibaca (retensi, kapasitas, preflight),
 * sehingga perubahan DB langsung (tanpa kunci MAC) tidak menghasilkan persetujuan yang berlaku.
 */
export function verifyApprovedRecord(d: Pick<Deps, "db" | "cfg">, rec: DecisionRecord): string[] {
  const p: string[] = [];
  if (!rec.proposalId) return ["catatan approved tidak terikat proposal (catatan lama/CLI atau sisipan langsung) — ajukan ulang lewat alur persetujuan"];
  const pr = q.one<ProposalRow>(d.db, "SELECT * FROM decision_proposals WHERE id = ?", rec.proposalId);
  if (!pr || pr.decision_id !== rec.decisionId) return ["proposal tidak ditemukan / tidak cocok"];
  const h = contentHash(proposalContent(pr));
  if (h !== pr.content_sha256) p.push("isi proposal berubah setelah dibuat (hash isi tidak cocok)");
  if (rec.contentSha256 !== pr.content_sha256) p.push("hash isi pada register ≠ hash proposal");
  if (JSON.stringify(canon(rec.value)) !== JSON.stringify(canon(JSON.parse(pr.value_json)))) p.push("nilai pada register ≠ nilai proposal");
  if (rec.evidenceSha256 !== pr.evidence_sha256) p.push("hash bukti pada register ≠ proposal");
  const cl = q.one<ClosureRow>(d.db, "SELECT * FROM decision_proposal_closures WHERE proposal_id = ?", pr.id);
  if (cl?.outcome !== "approved") p.push("proposal tidak ditutup sebagai approved");
  const approvals = q.all<ApprovalRow>(d.db, "SELECT * FROM decision_approvals WHERE proposal_id = ? ORDER BY rowid", pr.id);
  const valid = new Set<string>();
  for (const a of approvals) {
    const why: string[] = [];
    let macOk = false; try { macOk = d.cfg.keyring.verifyMac(a.mac_kid, MAC_PURPOSE, approvalMsg({ id: a.id, proposalId: a.proposal_id, decisionId: a.decision_id, contentSha256: a.content_sha256, approverUserId: a.approver_user_id, designationId: a.approver_designation_id, approvedAt: a.approved_at }), a.mac); } catch { macOk = false; }
    if (!macOk) why.push("MAC tidak valid");
    if (a.content_sha256 !== pr.content_sha256) why.push("hash isi berbeda");
    if (a.approver_user_id === pr.proposed_by) why.push("approver = pengusul");
    const g = q.one<DesignationRow>(d.db, "SELECT * FROM governance_approvers WHERE id = ?", a.approver_designation_id);
    if (!g || g.user_id !== a.approver_user_id || !covers(g, pr.decision_id) || g.granted_at > a.approved_at || (g.revoked_at !== null && g.revoked_at <= a.approved_at)) why.push("penunjukan approver tidak berlaku saat persetujuan");
    if (why.length) p.push(`persetujuan ${a.id.slice(0, 8)}: ${why.join(", ")}`); else valid.add(a.approver_user_id);
  }
  if (valid.size < pr.required_approvals) p.push(`persetujuan sah ${valid.size} < syarat ${pr.required_approvals}`);
  return p;
}

// ------------------------------------------------------------------ Penunjukan approver (CLI operator, berdasar surat penunjukan)
export function designateApprover(d: Pick<Deps, "db" | "now">, i: { userEmail: string; decisions: string[] | "*"; title: string; appointmentRef: string; appointmentSha256: string }, actor: string) {
  const u = q.one<{ id: string; active: number; role: string }>(d.db, "SELECT id, active, role FROM users WHERE email = ?", i.userEmail.trim().toLowerCase());
  if (!u || !u.active) throw new DecisionError("Akun approver harus akun aplikasi yang aktif (login sendiri, tidak berbagi akun).");
  const decs = i.decisions === "*" ? "*" : i.decisions.map((x) => x.trim().toUpperCase()).filter(Boolean);
  if (decs !== "*" && (!decs.length || decs.some((x) => !DECISIONS.some((y) => y.id === x)))) throw new DecisionError("Daftar keputusan tidak valid (DEC-01..DEC-18 atau ALL).");
  if (i.title.trim().length < 3) throw new DecisionError("Jabatan approver wajib (sesuai surat penunjukan).");
  if (i.appointmentRef.trim().length < 3) throw new DecisionError("Rujukan surat penunjukan wajib.");
  if (!/^[0-9a-f]{64}$/.test(i.appointmentSha256)) throw new DecisionError("Berkas surat penunjukan wajib (--appointment-file).");
  return tx(d.db, () => {
    const id = uuid(); const now = d.now().toISOString(); const scope = decs === "*" ? "*" : `,${[...new Set(decs)].sort().join(",")},`;
    q.run(d.db, "INSERT INTO governance_approvers(id,user_id,decision_scope,title,appointment_ref,appointment_sha256,granted_by,granted_at) VALUES (?,?,?,?,?,?,?,?)", id, u.id, scope, i.title.trim().slice(0, 120), i.appointmentRef.trim().slice(0, 200), i.appointmentSha256, actor.slice(0, 80), now);
    audit(d.db, null, "governance.approver_designate", "governance_approver", id, { userId: u.id, appRole: u.role, scope, title: i.title.trim().slice(0, 120), appointmentRef: i.appointmentRef.trim().slice(0, 200), appointmentSha256: i.appointmentSha256, actor: actor.slice(0, 80) }, d.now());
    return id;
  });
}
export function revokeApprover(d: Pick<Deps, "db" | "now">, id: string, reason: string, actor: string) {
  if (reason.trim().length < 5) throw new DecisionError("Alasan pencabutan wajib (min. 5 karakter).");
  return tx(d.db, () => {
    const n = Number(q.run(d.db, "UPDATE governance_approvers SET revoked_by = ?, revoked_at = ?, revoke_reason = ? WHERE id = ? AND revoked_at IS NULL", actor.slice(0, 80), d.now().toISOString(), reason.trim().slice(0, 500), id).changes);
    if (!n) throw new DecisionError("Penunjukan tidak ditemukan atau sudah dicabut.");
    audit(d.db, null, "governance.approver_revoke", "governance_approver", id, { reason: reason.trim().slice(0, 500), actor: actor.slice(0, 80) }, d.now());
  });
}
export const listApprovers = (db: Deps["db"]) => q.all<DesignationRow & { email: string; name: string; active: number }>(db, "SELECT g.*, u.email, u.name, u.active FROM governance_approvers g JOIN users u ON u.id = g.user_id ORDER BY g.granted_at")
  .map((g) => ({ id: g.id, userId: g.user_id, email: g.email, name: g.name, accountActive: !!g.active, decisions: g.decision_scope === "*" ? "ALL" : g.decision_scope.slice(1, -1).split(","), title: g.title, appointmentRef: g.appointment_ref, appointmentSha256: g.appointment_sha256, grantedBy: g.granted_by, grantedAt: g.granted_at, revokedAt: g.revoked_at, revokeReason: g.revoke_reason }));
const activeDesignation = (db: Deps["db"], userId: string, decisionId: string) =>
  q.all<DesignationRow>(db, "SELECT * FROM governance_approvers WHERE user_id = ? AND revoked_at IS NULL ORDER BY granted_at", userId).find((g) => covers(g, decisionId)) ?? null;
const isAnyApprover = (db: Deps["db"], userId: string) => !!q.one(db, "SELECT 1 FROM governance_approvers WHERE user_id = ? AND revoked_at IS NULL", userId);

// ------------------------------------------------------------------ Re-autentikasi (step-up) untuk tindakan persetujuan
export async function reauth(d: Deps, u: User, password: unknown, action: string) {
  const r = q.one<{ password_hash: string; failed_logins: number; locked_until: string | null; active: number }>(d.db, "SELECT password_hash, failed_logins, locked_until, active FROM users WHERE id = ?", u.id);
  if (!r || !r.active) throw new HttpError(401, "UNAUTHENTICATED", "Sesi Anda telah berakhir. Silakan login kembali.");
  if (r.locked_until && r.locked_until > d.now().toISOString()) throw new HttpError(429, "ACCOUNT_LOCKED", "Terlalu banyak percobaan gagal. Coba lagi nanti.");
  if (typeof password !== "string" || !password || !(await verifyPassword(password, r.password_hash))) {
    const fails = r.failed_logins + 1; // berbagi penghitung & penguncian dengan login (mencegah tebak kata sandi lewat endpoint ini)
    q.run(d.db, "UPDATE users SET failed_logins = ?, locked_until = ? WHERE id = ?", fails, fails >= 5 ? new Date(d.now().getTime() + 15 * 60000).toISOString() : null, u.id);
    audit(d.db, u, "governance.reauth_failed", "user", u.id, { action, fails }, d.now());
    throw forbidden("Konfirmasi kata sandi salah. Persetujuan keputusan pemilik program memerlukan kata sandi akun Anda.", "REAUTH_FAILED");
  }
  q.run(d.db, "UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?", u.id);
}
const need = (user: User | null) => { if (!user) throw new HttpError(401, "UNAUTHENTICATED", "Sesi Anda telah berakhir. Silakan login kembali."); return user; };
const getProposal = (d: Deps, id: string) => { const p = q.one<ProposalRow>(d.db, "SELECT * FROM decision_proposals WHERE id = ?", id); if (!p) throw notFound("Proposal keputusan"); return p; };
const closureOf = (d: Pick<Deps, "db">, pid: string) => q.one<ClosureRow>(d.db, "SELECT * FROM decision_proposal_closures WHERE proposal_id = ?", pid);
const openProposal = (d: Pick<Deps, "db">, decisionId: string) => q.one<ProposalRow>(d.db, "SELECT p.* FROM decision_proposals p WHERE p.decision_id = ? AND NOT EXISTS (SELECT 1 FROM decision_proposal_closures c WHERE c.proposal_id = p.id) ORDER BY p.version DESC LIMIT 1", decisionId);
const txt = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Jenis dokumen dari isi (bukan nama/klaim klien). Selain PDF/PNG/JPEG disajikan sebagai unduhan biner, tidak pernah dirender. */
function sniffEvidence(b: Buffer): string {
  if (b.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf";
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  return "application/octet-stream";
}

// ------------------------------------------------------------------ Proposal
/** Pengusul (super_admin) mengajukan isi keputusan + dokumen bukti. Server menghitung SHA-256 dokumen (tidak menerima hash dari klien). */
export async function proposeDecision(d: Deps, user: User | null, decisionId: string, b: Record<string, unknown>, evidence: { data: Buffer; name?: string } | null) {
  const u = need(user); if (u.role !== "super_admin") throw forbidden("Hanya Super Admin yang dapat mengajukan proposal keputusan pemilik program. Persetujuan tetap oleh approver yang ditunjuk.");
  const def = DECISIONS.find((x) => x.id === decisionId); if (!def) throw notFound("Keputusan");
  const value = b.value && typeof b.value === "object" && !Array.isArray(b.value) ? b.value as Record<string, unknown> : {};
  const fe: Record<string, string> = {};
  const summary = txt(b.summary, 2000); if (summary.length < 10) fe.summary = "Ringkasan isi keputusan wajib (min. 10 karakter).";
  const decidedOn = b.decidedOn; if (!isDate(decidedOn) || decidedOn > todayIso(d.now())) fe.decidedOn = "Tanggal keputusan YYYY-MM-DD (WIB), tidak di masa depan.";
  const evidenceRef = txt(b.evidenceRef, 200); if (evidenceRef.length < 3) fe.evidenceRef = "Rujukan dokumen keputusan (nomor surat/notulen) wajib.";
  if (!evidence || evidence.data.length === 0) fe.file = "Dokumen bukti keputusan wajib diunggah (hanya SHA-256 yang disimpan).";
  const ve = decisionValueErrors(def, value); if (ve.length) fe.value = ve.join("; ");
  if (Object.keys(fe).length) throw bad("Proposal keputusan belum valid.", fe);
  const evidenceSha256 = sha256(evidence!.data);
  // Dokumen disimpan (terenkripsi bila enkripsi-at-rest aktif) agar approver dapat MEMBACA dokumen yang hash-nya ia setujui.
  const id = uuid(); const storageKey = `governance/${id}`; const mime = sniffEvidence(evidence!.data);
  const fileName = (evidence!.name ?? "dokumen-keputusan").replace(/[^\w.\- ()]/g, "_").slice(0, 120) || "dokumen-keputusan";
  await d.store.put(storageKey, evidence!.data, mime);
  try {
    return tx(d.db, () => {
      if (openProposal(d, def.id)) throw conflict("PROPOSAL_OPEN", "Masih ada proposal terbuka untuk keputusan ini. Tutup (tarik/tolak) dahulu.");
      const version = (q.one<{ v: number | null }>(d.db, "SELECT MAX(version) AS v FROM decision_proposals WHERE decision_id = ?", def.id)!.v ?? 0) + 1;
      const c: ProposalContent = { decisionId: def.id, version, value, summary, decidedOn: decidedOn as string, evidenceRef, evidenceSha256 };
      const h = contentHash(c); const req = d.cfg.governance.requiredApprovals;
      q.run(d.db, "INSERT INTO decision_proposals(id,decision_id,version,value_json,summary,decided_on,evidence_ref,evidence_sha256,content_sha256,required_approvals,proposed_by,proposed_at,evidence_storage_key,evidence_mime,evidence_file_name,evidence_size) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        id, def.id, version, JSON.stringify(value), summary, c.decidedOn, evidenceRef, evidenceSha256, h, req, u.id, d.now().toISOString(), storageKey, mime, fileName, evidence!.data.length);
      notify(d, q.all<DesignationRow>(d.db, "SELECT * FROM governance_approvers WHERE revoked_at IS NULL").filter((g) => covers(g, def.id)).map((g) => g.user_id),
        { kind: "governance.proposal", title: `Proposal ${def.id} menunggu persetujuan`, body: `${def.title} (versi ${version}) — tinjau dokumen lalu setujui atau tolak.`, link: `/ipit/dashboard/keputusan/${def.id}`, entityType: "decision_proposal", entityId: id }, u.id);
      audit(d.db, u, "governance.propose", "decision_proposal", id, { decisionId: def.id, version, contentSha256: h, evidenceSha256, evidenceRef, requiredApprovals: req, statusBefore: effectiveDecision(d, def.id).status }, d.now());
      return proposalView(d, getProposal(d, id));
    });
  } catch (e) {
    await d.store.delete(storageKey).catch(() => undefined); // proposal gagal → dokumen yatim dihapus
    if (/dokumen bukti sudah dipakai/.test((e as Error).message)) throw conflict("EVIDENCE_REUSED", "Dokumen bukti ini sudah dipakai untuk keputusan atau versi lain. Setiap keputusan memerlukan dokumennya sendiri.");
    throw e;
  }
}
export function withdrawProposal(d: Deps, user: User | null, pid: string, b: Record<string, unknown>) {
  const u = need(user); const p = getProposal(d, pid);
  if (p.proposed_by !== u.id) throw forbidden("Hanya pengusul yang dapat menarik proposal.");
  const reason = txt(b.reason, 500); if (reason.length < 5) throw bad("Alasan wajib.", { reason: "Min. 5 karakter." });
  return close(d, u, p, "withdrawn", reason);
}
function close(d: Deps, u: User, p: ProposalRow, outcome: "rejected" | "withdrawn", reason: string) {
  try {
    return tx(d.db, () => {
      if (closureOf(d, p.id)) throw conflict("PROPOSAL_CLOSED", "Proposal sudah ditutup.");
      q.run(d.db, "INSERT INTO decision_proposal_closures(proposal_id,outcome,closed_by,reason,closed_at) VALUES (?,?,?,?,?)", p.id, outcome, u.id, reason, d.now().toISOString());
      audit(d.db, u, outcome === "rejected" ? "governance.reject" : "governance.withdraw", "decision_proposal", p.id, { decisionId: p.decision_id, version: p.version, contentSha256: p.content_sha256, reason, statusAfter: effectiveDecision(d, p.decision_id).status }, d.now());
      return proposalView(d, p);
    });
  } catch (e) { if (/UNIQUE|PRIMARY KEY/.test((e as Error).message)) throw conflict("PROPOSAL_CLOSED", "Proposal sudah ditutup."); throw e; }
}

// ------------------------------------------------------------------ Persetujuan / penolakan / pencabutan (approver yang ditunjuk)
function approverFor(d: Deps, u: User, decisionId: string) {
  const g = activeDesignation(d.db, u.id, decisionId);
  if (!g) throw forbidden(`Akun Anda tidak ditunjuk sebagai approver untuk ${decisionId}. Peran aplikasi (termasuk Super Admin) tidak otomatis berwenang.`, "NOT_DESIGNATED_APPROVER");
  return g;
}
export async function approveProposal(d: Deps, user: User | null, pid: string, b: Record<string, unknown>, ctx: { via: string; ipHash?: string } = { via: "api" }) {
  const u = need(user); const p = getProposal(d, pid);
  approverFor(d, u, p.decision_id);
  if (p.proposed_by === u.id) throw forbidden("Pengusul tidak dapat menyetujui proposalnya sendiri.", "SELF_APPROVAL");
  if (b.confirmOwnerApproved !== true) throw bad("Konfirmasi wajib.", { confirmOwnerApproved: "Nyatakan bahwa Anda telah membaca dokumen keputusan dan menyetujuinya atas nama pemilik program." });
  if (typeof b.contentSha256 !== "string" || b.contentSha256 !== p.content_sha256) throw conflict("CONTENT_MISMATCH", "Isi proposal yang Anda setujui tidak sama dengan isi yang tersimpan. Muat ulang dan periksa kembali.", { contentSha256: p.content_sha256 });
  await reauth(d, u, b.password, "approve");
  requireGovernanceMfa(d, u, b.otp, "governance.approve");
  try {
    return tx(d.db, () => {
      if (closureOf(d, p.id)) throw conflict("PROPOSAL_CLOSED", "Proposal sudah ditutup.");
      const g = approverFor(d, u, p.decision_id); // diperiksa ULANG di dalam transaksi (pencabutan bersamaan)
      const before = effectiveDecision(d, p.decision_id).status;
      const id = uuid(); const at = d.now().toISOString(); const kid = d.cfg.keyring.activeKid;
      const mac = d.cfg.keyring.mac(kid, MAC_PURPOSE, approvalMsg({ id, proposalId: p.id, decisionId: p.decision_id, contentSha256: p.content_sha256, approverUserId: u.id, designationId: g.id, approvedAt: at }));
      q.run(d.db, "INSERT INTO decision_approvals(id,proposal_id,decision_id,content_sha256,approver_user_id,approver_designation_id,approver_title,approver_app_role,approved_at,mac_kid,mac) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
        id, p.id, p.decision_id, p.content_sha256, u.id, g.id, g.title, u.role, at, kid, mac);
      const count = q.one<{ n: number }>(d.db, "SELECT COUNT(*) AS n FROM decision_approvals WHERE proposal_id = ?", p.id)!.n;
      let finalized = false;
      if (count >= p.required_approvals) {
        q.run(d.db, "INSERT INTO decision_proposal_closures(proposal_id,outcome,closed_by,reason,closed_at) VALUES (?,?,?,?,?)", p.id, "approved", u.id, `kuorum ${count}/${p.required_approvals}`, at);
        const cur = currentDecision(d.db, p.decision_id);
        if (cur?.status === "approved") {
          const sid = uuid();
          q.run(d.db, "INSERT INTO owner_decision_records(id,decision_id,status,value_json,summary,recorded_by,recorded_at) VALUES (?,?,?,?,?,?,?)", sid, p.decision_id, "superseded", cur.value ? JSON.stringify(cur.value) : "{}", `Digantikan proposal v${p.version}`, `user:${u.id}`, at);
          audit(d.db, u, "owner_decision.record", "owner_decision", sid, { decisionId: p.decision_id, status: "superseded", supersededBy: p.id }, d.now());
        }
        const names = q.all<{ name: string; approver_title: string }>(d.db, "SELECT u.name, a.approver_title FROM decision_approvals a JOIN users u ON u.id = a.approver_user_id WHERE a.proposal_id = ? ORDER BY a.rowid", p.id);
        const rid = uuid();
        q.run(d.db, "INSERT INTO owner_decision_records(id,decision_id,status,value_json,summary,approver_name,approver_role,decided_on,evidence_ref,evidence_sha256,recorded_by,recorded_at,proposal_id,content_sha256) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
          rid, p.decision_id, "approved", p.value_json, p.summary, names.map((x) => x.name).join("; ").slice(0, 120), names.map((x) => x.approver_title).join("; ").slice(0, 120), p.decided_on, p.evidence_ref, p.evidence_sha256, `quorum:${p.id}`, at, p.id, p.content_sha256);
        audit(d.db, u, "owner_decision.record", "owner_decision", rid, { decisionId: p.decision_id, status: "approved", proposalId: p.id, version: p.version, contentSha256: p.content_sha256, evidenceSha256: p.evidence_sha256, approvals: count }, d.now());
        finalized = true;
      }
      const after = effectiveDecision(d, p.decision_id).status;
      audit(d.db, u, "governance.approve", "decision_proposal", p.id, { decisionId: p.decision_id, version: p.version, contentSha256: p.content_sha256, evidenceSha256: p.evidence_sha256,
        approverUserId: u.id, approverTitle: g.title, approverAppRole: u.role, designationId: g.id, approvedAt: at, approvals: count, requiredApprovals: p.required_approvals, finalized, statusBefore: before, statusAfter: after, via: ctx.via, ...(ctx.ipHash ? { ipHash: ctx.ipHash } : {}) }, d.now());
      return { ...proposalView(d, p), finalized };
    });
  } catch (e) {
    if (/UNIQUE constraint failed: decision_approvals/.test((e as Error).message)) throw conflict("ALREADY_APPROVED", "Anda sudah menyetujui proposal ini.");
    if (/decision_approvals: persetujuan tidak sah/.test((e as Error).message)) throw conflict("APPROVAL_REJECTED", "Persetujuan ditolak oleh pemeriksaan integritas (proposal ditutup / penunjukan dicabut).");
    if (/PRIMARY KEY|decision_proposal_closures/.test((e as Error).message)) throw conflict("PROPOSAL_CLOSED", "Proposal sudah ditutup.");
    throw e;
  }
}
export async function rejectProposal(d: Deps, user: User | null, pid: string, b: Record<string, unknown>) {
  const u = need(user); const p = getProposal(d, pid); approverFor(d, u, p.decision_id);
  const reason = txt(b.reason, 500); if (reason.length < 10) throw bad("Alasan penolakan wajib.", { reason: "Min. 10 karakter." });
  await reauth(d, u, b.password, "reject");
  requireGovernanceMfa(d, u, b.otp, "governance.reject");
  return close(d, u, p, "rejected", reason);
}
/** Pencabutan keputusan APPROVED (fail-safe: cukup SATU approver yang ditunjuk; efeknya menonaktifkan, bukan memberi wewenang). */
export async function revokeDecision(d: Deps, user: User | null, decisionId: string, b: Record<string, unknown>) {
  const u = need(user); if (!DECISIONS.some((x) => x.id === decisionId)) throw notFound("Keputusan"); approverFor(d, u, decisionId);
  const reason = txt(b.reason, 2000); if (reason.length < 10) throw bad("Alasan pencabutan wajib.", { reason: "Min. 10 karakter." });
  await reauth(d, u, b.password, "revoke");
  requireGovernanceMfa(d, u, b.otp, "governance.revoke");
  return tx(d.db, () => {
    const cur = currentDecision(d.db, decisionId); if (cur?.status !== "approved") throw conflict("NOT_APPROVED", "Keputusan tidak sedang berstatus APPROVED.");
    const id = uuid();
    q.run(d.db, "INSERT INTO owner_decision_records(id,decision_id,status,value_json,summary,recorded_by,recorded_at,proposal_id) VALUES (?,?,?,?,?,?,?,?)", id, decisionId, "revoked", "{}", reason, `user:${u.id}`, d.now().toISOString(), cur.proposalId);
    audit(d.db, u, "owner_decision.record", "owner_decision", id, { decisionId, status: "revoked", statusBefore: "approved", revokedProposalId: cur.proposalId, reason }, d.now());
    return registerItem(d, decisionId);
  });
}

// ------------------------------------------------------------------ Baca
function proposalView(d: Pick<Deps, "db">, p: ProposalRow & { evidence_storage_key?: string | null; evidence_mime?: string | null; evidence_file_name?: string | null; evidence_size?: number | null }) {
  const cl = closureOf(d, p.id);
  const approvals = q.all<ApprovalRow & { name: string }>(d.db, "SELECT a.*, u.name FROM decision_approvals a JOIN users u ON u.id = a.approver_user_id WHERE a.proposal_id = ? ORDER BY a.rowid", p.id);
  return { id: p.id, decisionId: p.decision_id, version: p.version, value: JSON.parse(p.value_json) as unknown, summary: p.summary, decidedOn: p.decided_on, evidenceRef: p.evidence_ref, evidenceSha256: p.evidence_sha256,
    contentSha256: p.content_sha256, requiredApprovals: p.required_approvals, proposedBy: p.proposed_by, proposedAt: p.proposed_at,
    state: cl ? cl.outcome : "open", closedAt: cl?.closed_at ?? null, closeReason: cl?.reason ?? null, closedBy: cl?.closed_by ?? null,
    proposedByName: q.one<{ name: string }>(d.db, "SELECT name FROM users WHERE id = ?", p.proposed_by)?.name ?? null,
    evidence: p.evidence_storage_key ? { available: true, fileName: p.evidence_file_name, mime: p.evidence_mime, size: p.evidence_size } : { available: false, fileName: null, mime: null, size: null },
    approvals: approvals.map((a) => ({ approverUserId: a.approver_user_id, approverName: a.name, approverTitle: a.approver_title, approvedAt: a.approved_at })) };
}
function registerItem(d: Deps, id: string) {
  const def = DECISIONS.find((x) => x.id === id)!; const e = effectiveDecision(d, id); const op = openProposal(d, id);
  return { id: def.id, title: def.title, gateB: def.gateB, question: def.question, valueKind: def.value?.kind ?? null, effectiveStatus: e.status, problems: e.problems, current: e.record, openProposal: op ? proposalView(d, op) : null };
}
const requireReader = (d: Deps, user: User | null) => { const u = need(user); if (u.role !== "super_admin" && !isAnyApprover(d.db, u.id)) throw forbidden(); return u; };
export function governanceRegister(d: Deps, user: User | null) { requireReader(d, user); return { items: DECISIONS.map((x) => registerItem(d, x.id)), requiredApprovals: d.cfg.governance.requiredApprovals }; }
export function governanceDecision(d: Deps, user: User | null, id: string) {
  requireReader(d, user); if (!DECISIONS.some((x) => x.id === id)) throw notFound("Keputusan");
  return { ...registerItem(d, id), history: decisionHistory(d.db, id), proposals: q.all<ProposalRow>(d.db, "SELECT * FROM decision_proposals WHERE decision_id = ? ORDER BY version", id).map((p) => proposalView(d, p)) };
}

/** Dokumen bukti proposal untuk dibaca approver/Super Admin. Integritas diverifikasi terhadap SHA-256 yang tercatat SEBELUM dikirim. */
export async function proposalEvidence(d: Deps, user: User | null, pid: string) {
  const u = requireReader(d, user);
  const p = q.one<ProposalRow & { evidence_storage_key: string | null; evidence_mime: string | null; evidence_file_name: string | null }>(d.db, "SELECT * FROM decision_proposals WHERE id = ?", pid);
  if (!p) throw notFound("Proposal keputusan");
  if (!p.evidence_storage_key) throw new HttpError(404, "EVIDENCE_NOT_STORED", "Dokumen proposal ini tidak disimpan di server (proposal lama); hanya SHA-256 yang tercatat.");
  let data: Buffer | null = null; try { data = await d.store.get(p.evidence_storage_key); } catch { data = null; }
  if (!data || sha256(data) !== p.evidence_sha256) {
    audit(d.db, u, "governance.evidence_integrity_failed", "decision_proposal", p.id, { decisionId: p.decision_id, version: p.version }, d.now());
    throw new HttpError(500, "FILE_INTEGRITY", "Dokumen bukti gagal pemeriksaan integritas (SHA-256 tidak cocok) dan tidak dapat ditampilkan.");
  }
  audit(d.db, u, "governance.evidence_read", "decision_proposal", p.id, { decisionId: p.decision_id, version: p.version, evidenceSha256: p.evidence_sha256 }, d.now());
  return { data, mime: p.evidence_mime ?? "application/octet-stream", fileName: p.evidence_file_name ?? "dokumen-keputusan", sha256: p.evidence_sha256 };
}
/** Konteks UI pengguna saat ini. HANYA untuk menampilkan/menyembunyikan aksi; setiap aksi tetap diotorisasi ulang di server. */
export function governanceMe(d: Deps, user: User | null) {
  const u = need(user);
  const designations = q.all<DesignationRow>(d.db, "SELECT * FROM governance_approvers WHERE user_id = ? AND revoked_at IS NULL ORDER BY granted_at", u.id)
    .map((g) => ({ id: g.id, title: g.title, decisions: g.decision_scope === "*" ? "ALL" as const : g.decision_scope.slice(1, -1).split(","), grantedAt: g.granted_at }));
  return { userId: u.id, canRead: u.role === "super_admin" || designations.length > 0, canPropose: u.role === "super_admin", isApprover: designations.length > 0, designations,
    requiredApprovals: d.cfg.governance.requiredApprovals, mfaRequired: d.cfg.governance.mfaRequired };
}
