// Peninjauan manusia: keputusan laporan, detail tinjauan (AI + bukti + reward), antrean, dashboard operasional, jejak audit.
import type { Deps } from "./types";
import { q, tx } from "./db";
import { audit, verifyAuditChain, auditChainStatus } from "./audit";
import { bad, conflict, forbidden, notFound, HttpError } from "./http";
import { require_, type User } from "./auth";
import { parseReasonCode } from "./governance";
import { assertReviewScope, attachmentUrl, getRow, markNeedsCorrection, toView, type ReportRow } from "./activity";
import { assessReport, latestAssessment } from "./evidence";
import { evaluateEligibility, latestEligibility, listLedger, roleRank, saveEligibility, upsertPendingReward, ledgerView, type LedgerRow } from "./reward";
import { aiAvailability, aiResultsOfReport, jobsOfReport } from "./ai/queue";
import { farmerInScope } from "./scope";
import { getActivityType } from "@/config/activity";
import { notify } from "./notifications";

const needReason = (b: Record<string, unknown>) => { const r = typeof b.reason === "string" ? b.reason.trim() : ""; if (r.length < 5) throw bad("Alasan wajib diisi (min. 5 karakter).", { reason: "Alasan wajib diisi (min. 5 karakter)." }); return r; };
const REVIEW_NOTE: Record<string, string> = { "report-approve": "Laporan disahkan", "report-reject": "Laporan ditolak", "report-escalate": "Laporan dieskalasi ke Admin Provinsi" };
const decide = (d: Deps, u: User, reportId: string, action: string, reason: string, prev: string, next: string, reasonCode: string | null = null) => {
  const r = q.one<{ companion_id: string; title: string }>(d.db, "SELECT companion_id, title FROM activity_reports WHERE id = ?", reportId);
  if (r && REVIEW_NOTE[action]) notify(d, [r.companion_id], { kind: `review.${action}`, title: REVIEW_NOTE[action]!, body: `"${r.title}" — ${reason}`, link: `/ipit/dashboard/laporan/${reportId}`, entityType: "activity_report", entityId: reportId }, u.id);
  return q.run(d.db, "INSERT INTO review_decisions(id,target_type,target_id,report_id,action,by_user,at,reason,prev_status,new_status,reason_code) VALUES (?,?,?,?,?,?,?,?,?,?,?)", crypto.randomUUID(), "report", reportId, reportId, action, u.id, d.now().toISOString(), reason, prev, next, reasonCode);
};

export function reviewReport(d: Deps, user: User | null, id: string, b: Record<string, unknown>) {
  const u = require_(user, "review:report");
  const cur = getRow(d, id); if (!cur) throw notFound("Laporan");
  assertReviewScope(d, u, cur);
  const action = b.action as string;
  if (!["approve", "request-correction", "reject", "escalate"].includes(action)) throw bad("Aksi tidak dikenal.", { action: "approve | request-correction | reject | escalate" });
  const reason = needReason(b); const reasonCode = parseReasonCode(d, b, "report", false);
  if (b.expectedVersion !== cur.version) throw conflict("VERSION_CONFLICT", "Laporan sudah berubah di tempat lain.", { serverVersion: cur.version });
  if (action === "request-correction") {
    return tx(d.db, () => { const v = markNeedsCorrection(d, u, id, { reason, expectedVersion: b.expectedVersion }); decide(d, u, id, "report-request-correction", reason, cur.review_status, "correction-requested", reasonCode); return v; });
  }
  if (!(cur.status === "submitted" || cur.status === "corrected")) throw conflict("INVALID_TRANSITION", "Hanya laporan terkirim/terkoreksi yang dapat ditinjau.");
  if (cur.review_status !== "pending" && cur.review_status !== "escalated") throw conflict("INVALID_TRANSITION", `Laporan berstatus tinjauan "${cur.review_status}".`);
  if (cur.review_status === "escalated" && roleRank(u.role) < roleRank("provincial_admin")) throw forbidden("Laporan yang dieskalasi hanya dapat diputuskan Admin Provinsi atau Super Admin.", "ROLE_NOT_SUFFICIENT");
  if (cur.companion_id === u.id) throw forbidden("Tidak dapat meninjau laporan sendiri.", "SELF_APPROVAL");
  const next = action === "approve" ? "approved" : action === "reject" ? "rejected" : "escalated";
  return tx(d.db, () => {
    if (action === "approve") {
      const a = latestAssessment(d, id); if (!a || a.reportVersion !== cur.version) assessReport(d, id, u);
      const el = saveEligibility(d, evaluateEligibility(d, id), u);
      const led = upsertPendingReward(d, id, el, u);
      q.run(d.db, "UPDATE activity_reports SET review_status='approved', version=version+1, updated_at=? WHERE id=?", d.now().toISOString(), id);
      audit(d.db, u, "review.report_approve", "activity_report", id, { reason, eligibility: el.status, ledgerId: led?.id ?? null, ledgerStatus: led?.approval_status ?? null }, d.now());
    } else {
      if (action === "reject") q.run(d.db, "UPDATE reward_ledger SET approval_status='rejected', reason=?, version=version+1 WHERE report_id=? AND entry_type='reward' AND approval_status IN ('pending','on-hold')", `Laporan ditolak: ${reason}`, id);
      q.run(d.db, `UPDATE activity_reports SET review_status=?, version=version+1, updated_at=? WHERE id=?`, next, d.now().toISOString(), id);
      audit(d.db, u, action === "reject" ? "review.report_reject" : "review.report_escalate", "activity_report", id, { reason }, d.now());
    }
    decide(d, u, id, action === "approve" ? "report-approve" : action === "reject" ? "report-reject" : "report-escalate", reason, cur.review_status, next, reasonCode);
    return toView(d, getRow(d, id)!);
  });
}

export function reviewDetail(d: Deps, user: User | null, id: string) {
  const u = require_(user, "review:report");
  const r = getRow(d, id); if (!r) throw notFound("Laporan");
  assertReviewScope(d, u, r);
  const view = toView(d, r);
  const atts = q.all<{ id: string; sha256: string; phash: string | null; width: number | null; height: number | null }>(d.db, "SELECT id, sha256, phash, width, height FROM activity_attachments WHERE report_id = ?", id);
  const decisions = q.all<{ id: string; target_type: string; target_id: string; action: string; by_user: string; at: string; reason: string; prev_status: string; new_status: string }>(d.db, "SELECT * FROM review_decisions WHERE report_id = ? ORDER BY at DESC, rowid DESC", id)
    .map((x) => ({ id: x.id, targetType: x.target_type, targetId: x.target_id, action: x.action, byUserId: x.by_user, byName: q.one<{ name: string }>(d.db, "SELECT name FROM users WHERE id = ?", x.by_user)?.name ?? "", at: x.at, reason: x.reason, prevStatus: x.prev_status, newStatus: x.new_status }));
  const ledger = q.all<LedgerRow>(d.db, "SELECT * FROM reward_ledger WHERE report_id = ? ORDER BY created_at, rowid", id).map((l) => ledgerView(d, l));
  const ai = { photo: aiAvailability(d, "photo"), report: aiAvailability(d, "report") };
  return {
    report: view, reviewStatus: r.review_status,
    evidenceFiles: atts.map((a) => { const v = view.attachments.find((x) => x.id === a.id)!; return { ...v, sha256: a.sha256, perceptualHash: a.phash, width: a.width, height: a.height }; }),
    assessment: latestAssessment(d, id), assessmentIsCurrent: latestAssessment(d, id)?.reportVersion === r.version,
    eligibility: latestEligibility(d, id), ledger, decisions,
    ai: { configured: ai.photo.available && ai.report.available, unavailableReason: ai.photo.available ? ai.report.reason : ai.photo.reason, jobs: jobsOfReport(d, id), results: aiResultsOfReport(d, id),
      notice: "Hasil AI adalah masukan pendukung (interpretasi), bukan fakta atau bukti. Skor Bukti, Skor Risiko, Keyakinan AI, dan Kelayakan Reward adalah empat nilai terpisah; tidak ada yang memutuskan reward sendiri." },
    activityTypeLabel: getActivityType(r.type)?.label ?? r.type,
  };
}

export function reviewQueue(d: Deps, user: User | null, p: { status?: string; risk?: string; page?: number; pageSize?: number }) {
  const u = require_(user, "review:report");
  const where = ["r.status IN ('submitted','corrected')"]; const params: unknown[] = [];
  if (p.status === "escalated") where.push("r.review_status = 'escalated'"); else if (p.status === "all") where.push("r.review_status IN ('pending','escalated','approved','rejected')"); else where.push("r.review_status IN ('pending','escalated')");
  if (u.role !== "super_admin") { where.push("f.province = ?"); params.push(u.province ?? "\u0000"); }
  const lastA = "(SELECT a.id FROM evidence_assessments a WHERE a.report_id = r.id ORDER BY a.created_at DESC, a.rowid DESC LIMIT 1)";
  const join = `FROM activity_reports r JOIN farmers f ON f.id = r.farmer_id JOIN users c ON c.id = r.companion_id LEFT JOIN evidence_assessments ea ON ea.id = ${lastA}`;
  if (p.risk && ["low", "medium", "high"].includes(p.risk)) { where.push("ea.risk_level = ?"); params.push(p.risk); }
  const w = `WHERE ${where.join(" AND ")}`;
  const total = q.one<{ n: number }>(d.db, `SELECT COUNT(*) AS n ${join} ${w}`, ...params)!.n;
  const size = Math.min(50, Math.max(1, p.pageSize ?? 10)); const page = Math.max(1, p.page ?? 1);
  const rows = q.all<{ id: string; report_number: string | null; title: string; type: string; date: string; farmer_name: string; companion_name: string; province: string; review_status: string; submitted_at: string | null; risk_score: number | null; risk_level: string | null; evidence_score: number | null; nflags: number | null }>(d.db,
    `SELECT r.id, r.report_number, r.title, r.type, r.date, f.full_name AS farmer_name, c.name AS companion_name, f.province, r.review_status, r.submitted_at, ea.risk_score, ea.risk_level, ea.evidence_score, (SELECT COUNT(*) FROM evidence_flags x WHERE x.assessment_id = ea.id) AS nflags
     ${join} ${w} ORDER BY COALESCE(ea.risk_score, 0) DESC, r.submitted_at ASC LIMIT ? OFFSET ?`, ...params, size, (page - 1) * size);
  return { total, page, pageSize: size, items: rows.map((x) => ({ id: x.id, reportNumber: x.report_number, title: x.title, activityType: getActivityType(x.type)?.label ?? x.type, date: x.date, farmerName: x.farmer_name, companionName: x.companion_name, provinceName: x.province, reviewStatus: x.review_status, submittedAt: x.submitted_at, riskScore: x.risk_score, riskLevel: x.risk_level, evidenceScore: x.evidence_score, flagCount: x.nflags ?? 0 })) };
}

/** Klausa cakupan untuk agregasi (alias r=laporan, f=petani). */
function scopeWhere(u: User): { sql: string; params: unknown[] } {
  if (u.role === "super_admin") return { sql: "1=1", params: [] };
  if (u.role === "youth_companion") return { sql: "r.companion_id = ?", params: [u.id] };
  return u.province ? { sql: "f.province = ?", params: [u.province] } : { sql: "1=0", params: [] };
}
export function dashboard(d: Deps, user: User | null) {
  const u = require_(user, "dashboard:operations");
  const sc = scopeWhere(u); const rj = `FROM activity_reports r JOIN farmers f ON f.id = r.farmer_id WHERE ${sc.sql}`;
  const N = (sql: string, ...p: unknown[]) => q.one<{ n: number }>(d.db, sql, ...p)!.n;
  const farmerScope = u.role === "super_admin" ? { sql: "1=1", params: [] as unknown[] } : u.role === "youth_companion" ? { sql: "EXISTS (SELECT 1 FROM farmer_assignments a WHERE a.farmer_id = f.id AND a.status='active' AND a.companion_id = ?)", params: [u.id] } : { sql: u.province ? "f.province = ?" : "1=0", params: u.province ? [u.province] : [] };
  const farmers = N(`SELECT COUNT(*) AS n FROM farmers f WHERE ${farmerScope.sql}`, ...farmerScope.params);
  const companions = u.role === "youth_companion" ? 1 : N(`SELECT COUNT(DISTINCT a.companion_id) AS n FROM farmer_assignments a JOIN farmers f ON f.id = a.farmer_id WHERE a.status='active' AND ${farmerScope.sql}`, ...farmerScope.params);
  const byStatus = q.all<{ s: string; n: number }>(d.db, `SELECT r.status AS s, COUNT(*) AS n ${rj} GROUP BY r.status`, ...sc.params);
  const byReview = q.all<{ s: string; n: number }>(d.db, `SELECT r.review_status AS s, COUNT(*) AS n ${rj} GROUP BY r.review_status`, ...sc.params);
  const st = (s: string) => byStatus.find((x) => x.s === s)?.n ?? 0; const rv = (s: string) => byReview.find((x) => x.s === s)?.n ?? 0;
  const lastA = "(SELECT a.id FROM evidence_assessments a WHERE a.report_id = r.id ORDER BY a.created_at DESC, a.rowid DESC LIMIT 1)";
  const inQueue = "r.status IN ('submitted','corrected') AND r.review_status IN ('pending','escalated')";
  const suspicious = N(`SELECT COUNT(*) AS n ${rj} AND r.status <> 'draft' AND EXISTS (SELECT 1 FROM evidence_assessments ea WHERE ea.id = ${lastA} AND (ea.risk_level = 'high' OR EXISTS (SELECT 1 FROM evidence_flags x WHERE x.assessment_id = ea.id AND x.severity = 'high')))`, ...sc.params);
  const photoFlags = "('REUSED_PHOTO','NEAR_DUPLICATE_PHOTO','LOW_QUALITY_EVIDENCE','INCONSISTENT_ACTIVITY','AI_UNAVAILABLE','AI_NOT_YET_ASSESSED')";
  const photosNeedingReview = N(`SELECT COUNT(*) AS n FROM activity_attachments at JOIN activity_reports r ON r.id = at.report_id JOIN farmers f ON f.id = r.farmer_id WHERE ${sc.sql} AND ${inQueue} AND at.mime LIKE 'image/%' AND EXISTS (SELECT 1 FROM evidence_flags x WHERE x.assessment_id = ${lastA} AND x.code IN ${photoFlags})`, ...sc.params);
  const lj = "FROM reward_ledger l JOIN farmers f ON f.id = l.farmer_id JOIN activity_reports r ON r.id = l.report_id";
  const lw = u.role === "youth_companion" ? "l.companion_id = ?" : sc.sql; const lp = u.role === "youth_companion" ? [u.id] : sc.params;
  const rw = q.all<{ s: string; n: number; a: number }>(d.db, `SELECT l.approval_status AS s, COUNT(*) AS n, COALESCE(SUM(l.amount_idr),0) AS a ${lj} WHERE ${lw} GROUP BY l.approval_status`, ...lp);
  const g = (s: string) => rw.find((x) => x.s === s) ?? { n: 0, a: 0 };
  const byType = q.all<{ type: string; n: number }>(d.db, `SELECT r.type AS type, COUNT(*) AS n ${rj} AND r.status <> 'draft' GROUP BY r.type ORDER BY n DESC`, ...sc.params).map((x) => ({ type: x.type, label: getActivityType(x.type)?.label ?? x.type, count: x.n }));
  const byRegion = u.role === "youth_companion" ? [] : q.all<{ p: string; n: number }>(d.db, `SELECT f.province AS p, COUNT(*) AS n ${rj} AND r.status <> 'draft' GROUP BY f.province ORDER BY n DESC`, ...sc.params).map((x) => ({ province: x.p, count: x.n }));
  const byCompanion = u.role === "youth_companion" ? [] : q.all<{ id: string; name: string; n: number; sub: number }>(d.db, `SELECT c.id AS id, c.name AS name, COUNT(*) AS n, SUM(CASE WHEN r.review_status='approved' THEN 1 ELSE 0 END) AS sub FROM activity_reports r JOIN farmers f ON f.id = r.farmer_id JOIN users c ON c.id = r.companion_id WHERE ${sc.sql} AND r.status <> 'draft' GROUP BY c.id ORDER BY n DESC LIMIT 10`, ...sc.params).map((x) => ({ companionId: x.id, name: x.name, reports: x.n, approved: x.sub }));
  let ai: unknown = null;
  if (u.role !== "youth_companion") {
    const jw = u.role === "super_admin" ? "1=1" : "r.province = ?"; const jp = u.role === "super_admin" ? [] : [u.province ?? "\u0000"]; void jw; void jp;
    const jobs = q.all<{ kind: string; status: string; n: number }>(d.db, `SELECT j.kind, j.status, COUNT(*) AS n FROM ai_jobs j JOIN activity_reports r ON r.id = j.report_id JOIN farmers f ON f.id = r.farmer_id WHERE ${sc.sql} GROUP BY j.kind, j.status`, ...sc.params);
    const use = q.one<{ n: number; ti: number | null; to: number | null; c: number | null; nc: number }>(d.db, `SELECT COUNT(*) AS n, SUM(x.tokens_in) AS ti, SUM(x.tokens_out) AS "to", SUM(x.cost_usd) AS c, SUM(CASE WHEN x.cost_usd IS NULL THEN 1 ELSE 0 END) AS nc FROM ai_results x JOIN activity_reports r ON r.id = x.report_id JOIN farmers f ON f.id = r.farmer_id WHERE ${sc.sql}`, ...sc.params)!;
    const cnt = (s: string) => jobs.filter((j) => j.status === s).reduce((a, j) => a + j.n, 0);
    ai = { jobsByStatus: { queued: cnt("queued"), running: cnt("running"), succeeded: cnt("succeeded"), failed: cnt("failed"), unavailable: cnt("unavailable") }, manualFallback: cnt("failed") + cnt("unavailable"), results: use.n, tokensIn: use.ti ?? 0, tokensOut: use.to ?? 0, costUsd: use.nc === use.n ? null : use.c, costNote: use.nc ? "Biaya hanya dihitung bila tarif dikonfigurasi (AI_PRICE_*); sisanya tidak diketahui." : null, configured: aiAvailability(d, "report").available };
  }
  const demo = !!q.one(d.db, "SELECT 1 FROM users WHERE email LIKE '%@demo.ipit.local' LIMIT 1");
  return {
    source: "database", generatedAt: d.now().toISOString(), containsDemoData: demo,
    farmers, companions,
    reports: { total: st("draft") + st("submitted") + st("needs-correction") + st("corrected") + st("archived"), incoming: st("submitted") + st("corrected") + st("needs-correction") + st("archived"), draft: st("draft"), validated: rv("approved"), awaitingReview: rv("pending") + rv("escalated"), escalated: rv("escalated"), needsCorrection: st("needs-correction"), rejected: rv("rejected"), suspicious },
    photosNeedingReview,
    rewards: { pending: { count: g("pending").n, amountIdr: g("pending").a }, approved: { count: g("approved").n, amountIdr: g("approved").a }, onHold: { count: g("on-hold").n, amountIdr: g("on-hold").a }, rejected: { count: g("rejected").n } },
    byType, byRegion, byCompanion, ai,
    definitions: { suspicious: "Laporan dengan penilaian bukti terbaru berisiko tinggi atau memiliki bendera tingkat tinggi (butuh verifikasi manusia, bukan putusan).", photosNeedingReview: "Foto pada laporan yang menunggu tinjauan dan memiliki bendera foto/AI (duplikat, mirip, resolusi rendah, ketidaksesuaian, AI tidak tersedia).", validated: "Laporan yang disahkan reviewer." },
  };
}

export type AuditQuery = { entityType?: string; entityId?: string; actorId?: string; action?: string; page?: number; pageSize?: number };
export function auditList(d: Deps, user: User | null, p: AuditQuery) {
  if (!user) throw new HttpError(401, "UNAUTHENTICATED", "Sesi Anda telah berakhir. Silakan login kembali.");
  const all = user.role === "super_admin";
  if (!all) {
    require_(user, "review:report");
    if (!p.entityId || !["activity_report", "reward_ledger"].includes(p.entityType ?? "")) throw forbidden("Peran Anda hanya dapat melihat jejak audit per laporan atau reward.");
    const rep = p.entityType === "activity_report" ? getRow(d, p.entityId) : q.one<{ report_id: string }>(d.db, "SELECT report_id FROM reward_ledger WHERE id = ?", p.entityId);
    if (!rep) throw notFound("Data");
    const rid = p.entityType === "activity_report" ? (rep as ReportRow).id : (rep as { report_id: string }).report_id;
    assertReviewScope(d, user, getRow(d, rid)!);
  }
  const where: string[] = []; const params: unknown[] = [];
  if (p.entityType) { where.push("entity_type = ?"); params.push(p.entityType); } if (p.entityId) { where.push("entity_id = ?"); params.push(p.entityId); }
  if (p.actorId && all) { where.push("actor_id = ?"); params.push(p.actorId); } if (p.action) { where.push("action LIKE ?"); params.push(`${p.action}%`); }
  const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const size = Math.min(200, Math.max(1, p.pageSize ?? 50)); const page = Math.max(1, p.page ?? 1);
  const total = q.one<{ n: number }>(d.db, `SELECT COUNT(*) AS n FROM audit_logs ${w}`, ...params)!.n;
  const rows = q.all<{ seq: number; id: string; at: string; actor_id: string | null; actor_role: string | null; action: string; entity_type: string; entity_id: string | null; detail_json: string; hash: string }>(d.db, `SELECT * FROM audit_logs ${w} ORDER BY seq DESC LIMIT ? OFFSET ?`, ...params, size, (page - 1) * size);
  return { total, page, pageSize: size, items: rows.map((r) => ({ seq: r.seq, id: r.id, at: r.at, actorId: r.actor_id, actorName: r.actor_id ? q.one<{ name: string }>(d.db, "SELECT name FROM users WHERE id = ?", r.actor_id)?.name ?? null : null, actorRole: r.actor_role, action: r.action, entityType: r.entity_type, entityId: r.entity_id, detail: JSON.parse(r.detail_json), hash: r.hash })) };
}
export function auditVerify(d: Deps, user: User | null) { require_(user, "audit:read:all"); return { ...auditChainStatus(d.db), checkedAt: d.now().toISOString() }; }
export { listLedger, farmerInScope };
