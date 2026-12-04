// Mesin aturan reward DETERMINISTIK + ledger append-only. AI tidak pernah menetapkan reward; semua angka berasal dari aturan terkonfigurasi.
// Nilai aturan bawaan/seed bertanda is_demo=1: contoh konfigurasi, BUKAN kebijakan program resmi.
import type { Deps } from "./types";
import { q, tx } from "./db";
import { uuid } from "./crypto";
import { audit } from "./audit";
import { bad, conflict, forbidden, notFound, HttpError } from "./http";
import { require_, type Role, type User } from "./auth";
import { getActivityType } from "@/config/activity";
import { latestAssessment } from "./evidence";
import { farmerInScope } from "./scope";
import { assertPolicyOpen, parseReasonCode } from "./governance";

export const DEMO_POLICY_LABEL = "DEMO POLICY — NOT OFFICIAL PROGRAM POLICY";
export type RuleRow = { id: string; rule_key: string; version: number; activity_type: string; min_attachments: number; min_evidence_score: number; amount_idr: number; period_unit: "day" | "week" | "month"; period_limit: number; risk_hold_threshold: number; required_reviewer_role: Role; effective_from: string; effective_to: string | null; active: number; is_demo: number; created_by: string; created_at: string };
const ROLE_RANK: Record<Role, number> = { youth_companion: 0, reviewer: 1, provincial_admin: 2, super_admin: 3 };
export const roleRank = (r: Role) => ROLE_RANK[r];
const ruleView = (r: RuleRow) => ({ id: r.id, policyLabel: r.is_demo ? DEMO_POLICY_LABEL : null, ruleKey: r.rule_key, version: r.version, activityType: r.activity_type, minAttachments: r.min_attachments, minEvidenceScore: r.min_evidence_score, amountIdr: r.amount_idr, periodUnit: r.period_unit, periodLimit: r.period_limit, riskHoldThreshold: r.risk_hold_threshold, requiredReviewerRole: r.required_reviewer_role, effectiveFrom: r.effective_from, effectiveTo: r.effective_to, active: !!r.active, isDemo: !!r.is_demo, createdAt: r.created_at });

const isDate = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const int = (v: unknown, min: number, max: number) => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

export function createRule(d: Deps, user: User | null, b: Record<string, unknown>) {
  const u = require_(user, "rules:manage");
  const e: Record<string, string> = {};
  const ruleKey = typeof b.ruleKey === "string" ? b.ruleKey.trim() : ""; if (!/^[a-z0-9][a-z0-9-]{2,60}$/.test(ruleKey)) e.ruleKey = "Kunci aturan: huruf kecil, angka, dan tanda hubung (3–61 karakter).";
  const type = typeof b.activityType === "string" ? b.activityType : ""; if (type !== "*" && !getActivityType(type)) e.activityType = "Tipe aktivitas tidak dikenal.";
  if (!int(b.minAttachments, 0, 8)) e.minAttachments = "0–8.";
  if (!int(b.minEvidenceScore, 0, 100)) e.minEvidenceScore = "0–100.";
  if (!int(b.amountIdr, 0, 1_000_000_000)) e.amountIdr = "Nominal bilangan bulat ≥ 0.";
  if (!["day", "week", "month"].includes(b.periodUnit as string)) e.periodUnit = "day | week | month.";
  if (!int(b.periodLimit, 1, 10000)) e.periodLimit = "1–10000.";
  if (!int(b.riskHoldThreshold, 0, 100)) e.riskHoldThreshold = "0–100.";
  if (!["reviewer", "provincial_admin", "super_admin"].includes(b.requiredReviewerRole as string)) e.requiredReviewerRole = "reviewer | provincial_admin | super_admin.";
  if (!isDate(b.effectiveFrom)) e.effectiveFrom = "Tanggal YYYY-MM-DD.";
  if (b.effectiveTo != null && b.effectiveTo !== "" && !isDate(b.effectiveTo)) e.effectiveTo = "Tanggal YYYY-MM-DD.";
  if (isDate(b.effectiveTo) && isDate(b.effectiveFrom) && b.effectiveTo < b.effectiveFrom) e.effectiveTo = "Tidak boleh sebelum tanggal mulai.";
  if (Object.keys(e).length) throw bad("Aturan reward belum valid.", e);
  const policyId = assertPolicyOpen(d, b.policyId);
  return tx(d.db, () => {
    const prev = q.one<{ v: number | null }>(d.db, "SELECT MAX(version) AS v FROM reward_rules WHERE rule_key = ?", ruleKey)!.v ?? 0;
    const id = uuid();
    q.run(d.db, "INSERT INTO reward_rules(id,rule_key,version,activity_type,min_attachments,min_evidence_score,amount_idr,period_unit,period_limit,risk_hold_threshold,required_reviewer_role,effective_from,effective_to,active,is_demo,created_by,created_at,policy_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,?,?)",
      id, ruleKey, prev + 1, type, b.minAttachments, b.minEvidenceScore, b.amountIdr, b.periodUnit, b.periodLimit, b.riskHoldThreshold, b.requiredReviewerRole, b.effectiveFrom, b.effectiveTo || null, b.isDemo === false && !policyId ? 0 : 1, u.id, d.now().toISOString(), policyId);
    audit(d.db, u, "rule.create", "reward_rule", id, { ruleKey, version: prev + 1, amountIdr: b.amountIdr, isDemo: b.isDemo !== false || !!policyId, policyId }, d.now());
    return ruleView(q.one<RuleRow>(d.db, "SELECT * FROM reward_rules WHERE id = ?", id)!);
  });
}
export function setRuleActive(d: Deps, user: User | null, id: string, active: boolean, reason: string) {
  const u = require_(user, "rules:manage");
  if (reason.trim().length < 5) throw bad("Alasan wajib (min. 5 karakter).", { reason: "Alasan wajib." });
  const r = q.one<RuleRow>(d.db, "SELECT * FROM reward_rules WHERE id = ?", id); if (!r) throw notFound("Aturan");
  q.run(d.db, "UPDATE reward_rules SET active = ? WHERE id = ?", active ? 1 : 0, id);
  audit(d.db, u, active ? "rule.activate" : "rule.deactivate", "reward_rule", id, { reason: reason.trim() }, d.now());
  return ruleView({ ...r, active: active ? 1 : 0 });
}
export function listRules(d: Deps, user: User | null) { require_(user, "rules:read"); return q.all<RuleRow>(d.db, "SELECT * FROM reward_rules ORDER BY rule_key, version DESC").map(ruleView); }

export function findRule(d: Deps, type: string, date: string): RuleRow | null {
  // Gerbang kebijakan (default AKTIF di produksi): hanya aturan di bawah kebijakan yang persetujuan pemilik programnya tercatat & berlaku pada tanggal laporan.
  const gate = d.cfg.reward.requireApprovedPolicy ? " AND policy_id IN (SELECT id FROM reward_policies WHERE status = 'approved' AND effective_from <= ? AND (effective_to IS NULL OR effective_to >= ?))" : "";
  const gp = d.cfg.reward.requireApprovedPolicy ? [date, date] : [];
  return q.one<RuleRow>(d.db, "SELECT * FROM reward_rules WHERE active = 1 AND (activity_type = ? OR activity_type = '*') AND effective_from <= ? AND (effective_to IS NULL OR effective_to >= ?)" + gate + " ORDER BY CASE WHEN activity_type = ? THEN 0 ELSE 1 END, version DESC, created_at DESC LIMIT 1", type, date, date, ...gp, type);
}
export function periodOf(unit: "day" | "week" | "month", date: string): string {
  if (unit === "day") return date; if (unit === "month") return date.slice(0, 7);
  const t = new Date(`${date}T00:00:00Z`); const day = (t.getUTCDay() + 6) % 7; t.setUTCDate(t.getUTCDate() - day + 3);
  const y = t.getUTCFullYear(); const first = new Date(Date.UTC(y, 0, 4)); const wk = 1 + Math.round(((t.getTime() - first.getTime()) / 86400000 - 3 + ((first.getUTCDay() + 6) % 7)) / 7);
  return `${y}-W${String(wk).padStart(2, "0")}`;
}

export type Eligibility = { id?: string; reportId: string; reportVersion: number; ruleId: string | null; ruleKey: string | null; ruleVersion: number | null; status: "eligible" | "ineligible" | "needs-review"; amountIdr: number; period: string | null; reasons: string[]; missing: string[]; isDemoRule: boolean; holdRecommended: boolean };
type RepRow = { id: string; farmer_id: string; companion_id: string; type: string; date: string; status: string; review_status: string; version: number };

/** Evaluasi deterministik. Syarat keras → ineligible; skor/risiko rendah → needs-review (manusia memutuskan). */
export function evaluateEligibility(d: Deps, reportId: string): Eligibility {
  const r = q.one<RepRow>(d.db, "SELECT id, farmer_id, companion_id, type, date, status, review_status, version FROM activity_reports WHERE id = ?", reportId)!;
  const base = { reportId, reportVersion: r.version, ruleId: null, ruleKey: null, ruleVersion: null, amountIdr: 0, period: null, reasons: [] as string[], missing: [] as string[], isDemoRule: false, holdRecommended: false };
  if (r.status === "draft" || r.status === "archived") return { ...base, status: "ineligible", missing: ["Laporan belum dikirim atau sudah diarsipkan."] };
  const rule = findRule(d, r.type, r.date);
  if (!rule) return { ...base, status: "ineligible", missing: ["Tidak ada aturan reward aktif untuk tipe aktivitas dan tanggal ini."] };
  const out: Eligibility = { ...base, ruleId: rule.id, ruleKey: rule.rule_key, ruleVersion: rule.version, amountIdr: rule.amount_idr, period: periodOf(rule.period_unit, r.date), isDemoRule: !!rule.is_demo, status: "eligible" };
  const nAtt = q.one<{ n: number }>(d.db, "SELECT COUNT(*) AS n FROM activity_attachments WHERE report_id = ?", reportId)!.n;
  if (nAtt < rule.min_attachments) out.missing.push(`Dokumentasi minimal ${rule.min_attachments} berkas (ada ${nAtt}).`);
  const dup = q.one<{ id: string; approval_status: string }>(d.db, "SELECT id, approval_status FROM reward_ledger WHERE report_id = ? AND rule_id = ? AND entry_type = 'reward' AND approval_status IN ('approved','pending','on-hold')", reportId, rule.id);
  const reversed = dup ? q.one(d.db, "SELECT 1 FROM reward_ledger WHERE reverses_id = ?", dup.id) : null;
  if (dup && !reversed && dup.approval_status === "approved") out.missing.push("Reward untuk laporan dan aturan ini sudah disahkan (duplikasi dicegah).");
  const used = q.one<{ n: number }>(d.db, `SELECT COUNT(*) AS n FROM reward_ledger l JOIN reward_rules ru ON ru.id = l.rule_id WHERE l.companion_id = ? AND ru.rule_key = ? AND l.entry_type = 'reward' AND l.period = ? AND l.report_id <> ? AND l.approval_status IN ('approved','pending','on-hold')
    AND NOT EXISTS (SELECT 1 FROM reward_ledger x WHERE x.reverses_id = l.id)`, r.companion_id, rule.rule_key, out.period, reportId)!.n;
  if (used >= rule.period_limit) out.missing.push(`Batas ${rule.period_limit} reward per ${rule.period_unit === "day" ? "hari" : rule.period_unit === "week" ? "minggu" : "bulan"} untuk aturan ini sudah tercapai (${used}).`);
  if (out.missing.length) { out.status = "ineligible"; out.amountIdr = 0; return out; }
  const a = latestAssessment(d, reportId);
  if (!a || a.reportVersion !== r.version) { out.status = "needs-review"; out.reasons.push("Penilaian bukti untuk versi laporan ini belum tersedia."); return out; }
  out.reasons.push(`Syarat dokumentasi terpenuhi; aturan ${rule.rule_key} v${rule.version}${rule.is_demo ? " (nilai contoh demo)" : ""}.`);
  const highFlag = a.flags.some((f) => f.severity === "high");
  if (a.evidenceScore < rule.min_evidence_score) { out.status = "needs-review"; out.reasons.push(`Skor bukti ${a.evidenceScore} di bawah ambang ${rule.min_evidence_score}; skor tidak menentukan sendiri, reviewer yang memutuskan.`); }
  if (a.riskScore >= rule.risk_hold_threshold || highFlag) { out.status = "needs-review"; out.holdRecommended = true; out.reasons.push(`Risiko ${a.riskScore} (ambang tahan ${rule.risk_hold_threshold})${highFlag ? " atau ada indikasi tingkat tinggi" : ""}: reward ditahan sampai ditinjau.`); }
  return out;
}
export function saveEligibility(d: Deps, e: Eligibility, actor: { id: string; role: string } | null): Eligibility {
  const id = uuid();
  q.run(d.db, "INSERT INTO reward_eligibility(id,report_id,report_version,rule_id,status,amount_idr,reasons_json,missing_json,created_at) VALUES (?,?,?,?,?,?,?,?,?)", id, e.reportId, e.reportVersion, e.ruleId, e.status, e.amountIdr, JSON.stringify(e.reasons), JSON.stringify(e.missing), d.now().toISOString());
  audit(d.db, actor, "reward.eligibility", "activity_report", e.reportId, { status: e.status, ruleId: e.ruleId, amountIdr: e.amountIdr, holdRecommended: e.holdRecommended }, d.now());
  return { ...e, id };
}
export function latestEligibility(d: Deps, reportId: string): Eligibility | null {
  const x = q.one<{ id: string; report_version: number; rule_id: string | null; status: Eligibility["status"]; amount_idr: number; reasons_json: string; missing_json: string }>(d.db, "SELECT * FROM reward_eligibility WHERE report_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1", reportId);
  if (!x) return null;
  const rule = x.rule_id ? q.one<RuleRow>(d.db, "SELECT * FROM reward_rules WHERE id = ?", x.rule_id) : null;
  const rep = q.one<{ date: string }>(d.db, "SELECT date FROM activity_reports WHERE id = ?", reportId)!;
  return { id: x.id, reportId, reportVersion: x.report_version, ruleId: x.rule_id, ruleKey: rule?.rule_key ?? null, ruleVersion: rule?.version ?? null, status: x.status, amountIdr: x.amount_idr, period: rule ? periodOf(rule.period_unit, rep.date) : null, reasons: JSON.parse(x.reasons_json), missing: JSON.parse(x.missing_json), isDemoRule: !!rule?.is_demo, holdRecommended: x.reasons_json.includes("ditahan") };
}

export type LedgerRow = { id: string; companion_id: string; farmer_id: string; report_id: string; rule_id: string; entry_type: "reward" | "reversal" | "adjustment"; amount_idr: number; eligibility_status: string; review_status: string; approval_status: "pending" | "approved" | "rejected" | "on-hold"; period: string; reason: string; reverses_id: string | null; version: number; created_at: string; approved_at: string | null; approved_by: string | null };
export const ledgerView = (d: Deps, l: LedgerRow) => {
  const c = q.one<{ name: string }>(d.db, "SELECT name FROM users WHERE id = ?", l.companion_id); const f = q.one<{ full_name: string }>(d.db, "SELECT full_name FROM farmers WHERE id = ?", l.farmer_id);
  const rep = q.one<{ report_number: string | null; title: string; type: string }>(d.db, "SELECT report_number, title, type FROM activity_reports WHERE id = ?", l.report_id);
  const rule = q.one<RuleRow>(d.db, "SELECT * FROM reward_rules WHERE id = ?", l.rule_id); const by = l.approved_by ? q.one<{ name: string }>(d.db, "SELECT name FROM users WHERE id = ?", l.approved_by) : null;
  return { id: l.id, policyLabel: rule?.is_demo ? DEMO_POLICY_LABEL : null, companionId: l.companion_id, companionName: c?.name ?? "", farmerId: l.farmer_id, farmerName: f?.full_name ?? "", reportId: l.report_id, reportNumber: rep?.report_number ?? null, reportTitle: rep?.title ?? "", activityType: rep?.type ?? "", ruleId: l.rule_id, ruleKey: rule?.rule_key ?? "", ruleVersion: rule?.version ?? 0, isDemoRule: !!rule?.is_demo, entryType: l.entry_type, amountIdr: l.amount_idr, eligibilityStatus: l.eligibility_status, reviewStatus: l.review_status, approvalStatus: l.approval_status, period: l.period, reason: l.reason, reversesId: l.reverses_id, version: l.version, createdAt: l.created_at, approvedAt: l.approved_at, approvedByName: by?.name ?? null };
};

/** Dipanggil saat laporan disahkan reviewer. Membuat/menyegarkan baris ledger pending atau on-hold (otomatis ditahan bila berisiko). */
export function upsertPendingReward(d: Deps, reportId: string, e: Eligibility, actor: User) {
  if (e.status === "ineligible" || !e.ruleId || !e.period) return null;
  const r = q.one<RepRow>(d.db, "SELECT id, farmer_id, companion_id, type, date, status, review_status, version FROM activity_reports WHERE id = ?", reportId)!;
  const hold = e.holdRecommended;
  const status = hold ? "on-hold" : "pending";
  const reason = hold ? `Ditahan otomatis: ${e.reasons.join(" ")}` : `Menunggu pengesahan reward. ${e.reasons.join(" ")}`;
  const ex = q.one<LedgerRow>(d.db, "SELECT * FROM reward_ledger WHERE report_id = ? AND rule_id = ? AND entry_type = 'reward'", reportId, e.ruleId);
  if (ex) {
    if (ex.approval_status === "approved") return ex; // tidak pernah diubah diam-diam
    q.run(d.db, "UPDATE reward_ledger SET approval_status = ?, review_status = 'approved', eligibility_status = ?, reason = ?, version = version + 1 WHERE id = ?", status, e.status, reason, ex.id);
    audit(d.db, actor, "ledger.refresh", "reward_ledger", ex.id, { approvalStatus: status }, d.now());
    return q.one<LedgerRow>(d.db, "SELECT * FROM reward_ledger WHERE id = ?", ex.id)!;
  }
  const id = uuid();
  q.run(d.db, "INSERT INTO reward_ledger(id,companion_id,farmer_id,report_id,rule_id,entry_type,amount_idr,eligibility_status,review_status,approval_status,period,reason,created_at) VALUES (?,?,?,?,?,'reward',?,?,'approved',?,?,?,?)", id, r.companion_id, r.farmer_id, reportId, e.ruleId, e.amountIdr, e.status, status, e.period, reason, d.now().toISOString());
  audit(d.db, actor, "ledger.create", "reward_ledger", id, { amountIdr: e.amountIdr, approvalStatus: status, ruleId: e.ruleId, period: e.period }, d.now());
  return q.one<LedgerRow>(d.db, "SELECT * FROM reward_ledger WHERE id = ?", id)!;
}

function ledgerScopeCheck(d: Deps, u: User, l: LedgerRow) {
  const f = q.one<{ id: string; province: string }>(d.db, "SELECT id, province FROM farmers WHERE id = ?", l.farmer_id)!;
  if (u.role === "youth_companion") { if (l.companion_id !== u.id) throw notFound("Reward"); return; }
  if (!farmerInScope(d.db, u, f)) throw notFound("Reward");
}
function decide(d: Deps, u: User, targetType: "report" | "reward", targetId: string, reportId: string, action: string, reason: string, prev: string, next: string, reasonCode: string | null = null) {
  q.run(d.db, "INSERT INTO review_decisions(id,target_type,target_id,report_id,action,by_user,at,reason,prev_status,new_status,reason_code) VALUES (?,?,?,?,?,?,?,?,?,?,?)", uuid(), targetType, targetId, reportId, action, u.id, d.now().toISOString(), reason, prev, next, reasonCode);
}
const needReason = (b: Record<string, unknown>) => { const r = typeof b.reason === "string" ? b.reason.trim() : ""; if (r.length < 5) throw bad("Alasan wajib diisi (min. 5 karakter).", { reason: "Alasan wajib diisi (min. 5 karakter)." }); return r; };

export function reviewReward(d: Deps, user: User | null, ledgerId: string, b: Record<string, unknown>) {
  const u = require_(user, "review:reward");
  const l = q.one<LedgerRow>(d.db, "SELECT * FROM reward_ledger WHERE id = ?", ledgerId); if (!l) throw notFound("Reward");
  ledgerScopeCheck(d, u, l);
  const action = b.action as string; if (!["approve", "reject", "hold"].includes(action)) throw bad("Aksi tidak dikenal.", { action: "approve | reject | hold" });
  const reason = needReason(b); const reasonCode = parseReasonCode(d, b, "reward", false);
  if (typeof b.expectedVersion === "number" && b.expectedVersion !== l.version) throw conflict("VERSION_CONFLICT", "Reward sudah berubah di tempat lain.", { serverVersion: l.version });
  if (l.entry_type !== "reward") throw conflict("INVALID_TRANSITION", "Hanya entri reward yang dapat ditinjau di sini.");
  if (l.approval_status === "approved" || l.approval_status === "rejected") throw conflict("INVALID_TRANSITION", `Reward berstatus ${l.approval_status}; perubahan harus melalui reversal/penyesuaian.`);
  const rule = q.one<RuleRow>(d.db, "SELECT * FROM reward_rules WHERE id = ?", l.rule_id)!;
  const rep = q.one<{ review_status: string; id: string }>(d.db, "SELECT id, review_status FROM activity_reports WHERE id = ?", l.report_id)!;
  if (action === "approve") {
    if (roleRank(u.role) < roleRank(rule.required_reviewer_role)) throw forbidden(`Aturan ini memerlukan pengesah minimal berperan ${rule.required_reviewer_role}.`, "ROLE_NOT_SUFFICIENT");
    if (u.role === "reviewer" && u.reviewLimitIdr !== null && l.amount_idr > u.reviewLimitIdr) throw forbidden(`Nominal melebihi batas pengesahan akun Anda (Rp ${u.reviewLimitIdr}).`, "REVIEW_LIMIT_EXCEEDED");
    if (rep.review_status !== "approved") throw conflict("REPORT_NOT_APPROVED", "Laporan terkait belum disahkan reviewer (atau sedang ditinjau ulang).");
    if (l.companion_id === u.id) throw forbidden("Tidak dapat mengesahkan reward milik sendiri.", "SELF_APPROVAL");
    const ev = latestEligibility(d, l.report_id);
    const ass = latestAssessment(d, l.report_id);
    const hi = ass && (ass.riskScore >= rule.risk_hold_threshold || ass.flags.some((f) => f.severity === "high"));
    if (hi && l.approval_status === "on-hold" && roleRank(u.role) < roleRank("provincial_admin")) throw forbidden("Reward yang ditahan karena risiko tinggi hanya dapat disahkan Admin Provinsi atau Super Admin.", "ROLE_NOT_SUFFICIENT");
    if (!ev) throw conflict("NO_ELIGIBILITY", "Belum ada evaluasi kelayakan.");
  }
  const next = action === "approve" ? "approved" : action === "reject" ? "rejected" : "on-hold";
  if (next === l.approval_status) throw conflict("INVALID_TRANSITION", `Reward sudah berstatus ${next}.`);
  return tx(d.db, () => {
    if (action === "approve") q.run(d.db, "UPDATE reward_ledger SET approval_status = 'approved', approved_at = ?, approved_by = ?, reason = ?, version = version + 1 WHERE id = ?", d.now().toISOString(), u.id, reason, l.id);
    else q.run(d.db, "UPDATE reward_ledger SET approval_status = ?, reason = ?, version = version + 1 WHERE id = ?", next, reason, l.id);
    decide(d, u, "reward", l.id, l.report_id, action === "approve" ? "reward-approve" : action === "reject" ? "reward-reject" : "reward-hold", reason, l.approval_status, next, reasonCode);
    audit(d.db, u, `reward.${action}`, "reward_ledger", l.id, { reason, reasonCode, from: l.approval_status, to: next, amountIdr: l.amount_idr }, d.now());
    return ledgerView(d, q.one<LedgerRow>(d.db, "SELECT * FROM reward_ledger WHERE id = ?", l.id)!);
  });
}

/** Koreksi record yang sudah disahkan: SELALU lewat record baru (reversal negatif atau penyesuaian), tidak pernah mengubah yang lama. */
export function reverseReward(d: Deps, user: User | null, ledgerId: string, b: Record<string, unknown>) {
  const u = require_(user, "review:reward");
  if (roleRank(u.role) < roleRank("provincial_admin")) throw forbidden("Reversal hanya dapat dilakukan Admin Provinsi atau Super Admin.", "ROLE_NOT_SUFFICIENT");
  const l = q.one<LedgerRow>(d.db, "SELECT * FROM reward_ledger WHERE id = ?", ledgerId); if (!l) throw notFound("Reward");
  ledgerScopeCheck(d, u, l);
  const reason = needReason(b);
  if (l.entry_type !== "reward" || l.approval_status !== "approved") throw conflict("INVALID_TRANSITION", "Hanya reward yang sudah disahkan yang dapat di-reversal.");
  if (q.one(d.db, "SELECT 1 FROM reward_ledger WHERE reverses_id = ?", l.id)) throw conflict("ALREADY_REVERSED", "Reward ini sudah pernah di-reversal.");
  return tx(d.db, () => {
    const id = uuid(); const now = d.now().toISOString();
    q.run(d.db, "INSERT INTO reward_ledger(id,companion_id,farmer_id,report_id,rule_id,entry_type,amount_idr,eligibility_status,review_status,approval_status,period,reason,reverses_id,created_at,approved_at,approved_by) VALUES (?,?,?,?,?,'reversal',?,?,?,'approved',?,?,?,?,?,?)", id, l.companion_id, l.farmer_id, l.report_id, l.rule_id, -l.amount_idr, l.eligibility_status, l.review_status, l.period, reason, l.id, now, now, u.id);
    decide(d, u, "reward", id, l.report_id, "reward-reverse", reason, "approved", "reversed");
    audit(d.db, u, "reward.reverse", "reward_ledger", id, { reverses: l.id, amountIdr: -l.amount_idr, reason }, d.now());
    return ledgerView(d, q.one<LedgerRow>(d.db, "SELECT * FROM reward_ledger WHERE id = ?", id)!);
  });
}
export function adjustReward(d: Deps, user: User | null, ledgerId: string, b: Record<string, unknown>) {
  const u = require_(user, "review:reward");
  if (roleRank(u.role) < roleRank("provincial_admin")) throw forbidden("Penyesuaian hanya dapat dilakukan Admin Provinsi atau Super Admin.", "ROLE_NOT_SUFFICIENT");
  const l = q.one<LedgerRow>(d.db, "SELECT * FROM reward_ledger WHERE id = ?", ledgerId); if (!l) throw notFound("Reward");
  ledgerScopeCheck(d, u, l);
  const reason = needReason(b);
  const delta = b.amountIdr; if (typeof delta !== "number" || !Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 1_000_000_000) throw bad("Nominal penyesuaian harus bilangan bulat bukan nol.", { amountIdr: "Bilangan bulat bukan nol." });
  if (l.entry_type !== "reward" || l.approval_status !== "approved") throw conflict("INVALID_TRANSITION", "Penyesuaian hanya untuk reward yang sudah disahkan.");
  return tx(d.db, () => {
    const id = uuid(); const now = d.now().toISOString();
    q.run(d.db, "INSERT INTO reward_ledger(id,companion_id,farmer_id,report_id,rule_id,entry_type,amount_idr,eligibility_status,review_status,approval_status,period,reason,reverses_id,created_at,approved_at,approved_by) VALUES (?,?,?,?,?,'adjustment',?,?,?,'approved',?,?,NULL,?,?,?)", id, l.companion_id, l.farmer_id, l.report_id, l.rule_id, delta, l.eligibility_status, l.review_status, l.period, reason, now, now, u.id);
    decide(d, u, "reward", id, l.report_id, "reward-adjust", reason, "approved", "adjusted");
    audit(d.db, u, "reward.adjust", "reward_ledger", id, { adjusts: l.id, amountIdr: delta, reason }, d.now());
    return ledgerView(d, q.one<LedgerRow>(d.db, "SELECT * FROM reward_ledger WHERE id = ?", id)!);
  });
}

export function listLedger(d: Deps, user: User | null, p: { status?: string; companionId?: string; period?: string; reportId?: string; page?: number; pageSize?: number }) {
  if (!user) throw new HttpError(401, "UNAUTHENTICATED", "Sesi Anda telah berakhir. Silakan login kembali.");
  const own = user.role === "youth_companion"; require_(user, own ? "reward:read:own" : "reward:read:all");
  const where: string[] = []; const params: unknown[] = [];
  if (own) { where.push("l.companion_id = ?"); params.push(user.id); }
  else if (user.role !== "super_admin") { where.push("f.province = ?"); params.push(user.province ?? "\u0000"); }
  if (p.status) { where.push("l.approval_status = ?"); params.push(p.status); }
  if (p.companionId && !own) { where.push("l.companion_id = ?"); params.push(p.companionId); }
  if (p.period) { where.push("l.period = ?"); params.push(p.period); }
  if (p.reportId) { where.push("l.report_id = ?"); params.push(p.reportId); }
  const w = where.length ? `WHERE ${where.join(" AND ")}` : ""; const base = `FROM reward_ledger l JOIN farmers f ON f.id = l.farmer_id ${w}`;
  const total = q.one<{ n: number }>(d.db, `SELECT COUNT(*) AS n ${base}`, ...params)!.n;
  const size = Math.min(100, Math.max(1, p.pageSize ?? 20)); const page = Math.max(1, p.page ?? 1);
  const rows = q.all<LedgerRow>(d.db, `SELECT l.* ${base} ORDER BY l.created_at DESC, l.rowid DESC LIMIT ? OFFSET ?`, ...params, size, (page - 1) * size);
  const sums = q.all<{ approval_status: string; s: number; n: number }>(d.db, `SELECT l.approval_status, SUM(l.amount_idr) AS s, COUNT(*) AS n ${base} GROUP BY l.approval_status`, ...params);
  const g = (s: string) => sums.find((x) => x.approval_status === s);
  return { items: rows.map((r) => ledgerView(d, r)), total, page, pageSize: size, totals: { approvedIdr: g("approved")?.s ?? 0, pendingIdr: g("pending")?.s ?? 0, onHoldIdr: g("on-hold")?.s ?? 0, counts: { pending: g("pending")?.n ?? 0, approved: g("approved")?.n ?? 0, onHold: g("on-hold")?.n ?? 0, rejected: g("rejected")?.n ?? 0 } } };
}
