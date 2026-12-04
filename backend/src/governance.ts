import { todayIso } from "@/lib/field-date";
// PHASE 5 — Tata kelola reward yang dapat dikonfigurasi TANPA nominal resmi:
// kebijakan berversi (draft → disetujui pemilik program → dipensiunkan), kode alasan keputusan, dan banding/koreksi dengan penyesuaian ledger.
// Sistem MENCATAT persetujuan pemilik program (rujukan dokumen); sistem tidak pernah "menyetujui" kebijakan sendiri dan tidak menetapkan nominal.
import type { Deps } from "./types";
import { q, tx } from "./db";
import { uuid } from "./crypto";
import { audit } from "./audit";
import { bad, conflict, forbidden, notFound } from "./http";
import { require_, type User } from "./auth";
import { roleRank, adjustReward, ledgerView, type LedgerRow } from "./reward";
import { assertReviewScope, getRow } from "./activity";
import { approvedValue } from "./decisions";

const isDate = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const txt = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
export const POLICY_NOTICE = "Kebijakan berstatus DRAFT sampai pemilik program menyetujui dan rujukan dokumen persetujuannya dicatat. Sistem tidak menetapkan nominal resmi.";

// ------------------------------------------------------------------ Kebijakan
type PolicyRow = { id: string; policy_key: string; version: number; title: string; status: "draft" | "approved" | "retired"; effective_from: string; effective_to: string | null; evidence_requirements_json: string; eligibility_text: string; owner_approval_ref: string | null; owner_approved_on: string | null; approval_recorded_by: string | null; approval_recorded_at: string | null; retired_at: string | null; created_by: string; created_at: string };
const policyView = (d: Pick<Deps, "db">, p: PolicyRow) => ({
  id: p.id, policyKey: p.policy_key, version: p.version, title: p.title, status: p.status, label: p.status === "draft" ? "DRAFT — belum disetujui pemilik program" : p.status === "approved" ? "DISETUJUI (rujukan tercatat)" : "DIPENSIUNKAN",
  effectiveFrom: p.effective_from, effectiveTo: p.effective_to, evidenceRequirements: JSON.parse(p.evidence_requirements_json) as unknown, eligibilityText: p.eligibility_text,
  ownerApproval: p.owner_approval_ref ? { reference: p.owner_approval_ref, approvedOn: p.owner_approved_on, recordedBy: p.approval_recorded_by, recordedAt: p.approval_recorded_at } : null,
  retiredAt: p.retired_at, createdBy: p.created_by, createdAt: p.created_at,
  rules: q.all<{ id: string; rule_key: string; version: number; amount_idr: number; is_demo: number }>(d.db, "SELECT id, rule_key, version, amount_idr, is_demo FROM reward_rules WHERE policy_id = ? ORDER BY rule_key, version", p.id).map((r) => ({ id: r.id, ruleKey: r.rule_key, version: r.version, amountIdr: r.amount_idr, isDemo: !!r.is_demo })),
});
const getPolicy = (d: Pick<Deps, "db">, id: string) => { const p = q.one<PolicyRow>(d.db, "SELECT * FROM reward_policies WHERE id = ?", id); if (!p) throw notFound("Kebijakan"); return p; };

export function createPolicy(d: Deps, user: User | null, b: Record<string, unknown>) {
  const u = require_(user, "rules:manage"); const e: Record<string, string> = {};
  const key = txt(b.policyKey, 61); if (!/^[a-z0-9][a-z0-9-]{2,60}$/.test(key)) e.policyKey = "Huruf kecil, angka, tanda hubung (3–61).";
  const title = txt(b.title, 200); if (title.length < 5) e.title = "Judul wajib (min. 5 karakter).";
  if (!isDate(b.effectiveFrom)) e.effectiveFrom = "Tanggal YYYY-MM-DD.";
  if (b.effectiveTo != null && b.effectiveTo !== "" && (!isDate(b.effectiveTo) || (isDate(b.effectiveFrom) && b.effectiveTo < b.effectiveFrom))) e.effectiveTo = "Tanggal YYYY-MM-DD, tidak sebelum tanggal mulai.";
  const ev = b.evidenceRequirements; if (!Array.isArray(ev) || ev.length === 0 || ev.length > 30 || !ev.every((x) => typeof x === "string" && x.trim().length >= 3 && x.length <= 300)) e.evidenceRequirements = "Daftar persyaratan bukti (1–30 butir teks).";
  const elig = txt(b.eligibilityText, 4000); if (elig.length < 10) e.eligibilityText = "Uraian kelayakan wajib (min. 10 karakter).";
  if (Object.keys(e).length) throw bad("Kebijakan belum valid.", e);
  return tx(d.db, () => {
    const prev = q.one<{ v: number | null }>(d.db, "SELECT MAX(version) AS v FROM reward_policies WHERE policy_key = ?", key)!.v ?? 0; const id = uuid();
    q.run(d.db, "INSERT INTO reward_policies(id,policy_key,version,title,status,effective_from,effective_to,evidence_requirements_json,eligibility_text,created_by,created_at) VALUES (?,?,?,?,'draft',?,?,?,?,?,?)",
      id, key, prev + 1, title, b.effectiveFrom, b.effectiveTo || null, JSON.stringify((ev as string[]).map((x) => x.trim())), elig, u.id, d.now().toISOString());
    audit(d.db, u, "policy.create", "reward_policy", id, { policyKey: key, version: prev + 1 }, d.now());
    return policyView(d, getPolicy(d, id));
  });
}
/** Mencatat persetujuan pemilik program. Empat-mata: pencatat persetujuan ≠ pembuat draf. Aturan di bawah kebijakan menjadi tidak-demo dan terkunci. */
export function approvePolicy(d: Deps, user: User | null, id: string, b: Record<string, unknown>) {
  const u = require_(user, "rules:manage"); const p = getPolicy(d, id);
  if (p.status !== "draft") throw conflict("INVALID_TRANSITION", `Kebijakan berstatus ${p.status}.`);
  if (p.created_by === u.id) throw forbidden("Pencatat persetujuan harus berbeda dari pembuat draf (prinsip empat mata).", "SELF_APPROVAL");
  const ref = txt(b.ownerApprovalRef, 120); const on = b.ownerApprovedOn;
  const e: Record<string, string> = {}; if (ref.length < 3) e.ownerApprovalRef = "Rujukan dokumen persetujuan pemilik program wajib (nomor surat/notulen)."; if (!isDate(on) || on > todayIso(d.now())) e.ownerApprovedOn = "Tanggal persetujuan YYYY-MM-DD, tidak di masa depan.";
  if (b.confirmOwnerApproved !== true) e.confirmOwnerApproved = "Konfirmasi bahwa dokumen persetujuan pemilik program benar-benar ada.";
  if (Object.keys(e).length) throw bad("Persetujuan belum lengkap.", e);
  // Produksi: reward tidak dapat diaktifkan sebelum keputusan pemilik program terkait APPROVED dan terverifikasi (kuorum approver yang ditunjuk).
  if (d.cfg.env === "production") { const missing = ["DEC-01", "DEC-02", "DEC-17"].filter((x) => !approvedValue(d, x)); if (missing.length) throw conflict("OWNER_DECISION_REQUIRED", `Kebijakan reward tidak dapat diaktifkan di produksi sebelum ${missing.join(", ")} disetujui pemilik program (register keputusan).`, { missing }); }
  const rules = q.one<{ n: number }>(d.db, "SELECT COUNT(*) AS n FROM reward_rules WHERE policy_id = ?", id)!.n; if (!rules) throw conflict("POLICY_WITHOUT_RULES", "Kebijakan belum memiliki aturan reward.");
  return tx(d.db, () => {
    q.run(d.db, "UPDATE reward_policies SET status='approved', owner_approval_ref=?, owner_approved_on=?, approval_recorded_by=?, approval_recorded_at=? WHERE id=?", ref, on, u.id, d.now().toISOString(), id);
    q.run(d.db, "UPDATE reward_rules SET is_demo = 0 WHERE policy_id = ?", id);
    audit(d.db, u, "policy.approve_recorded", "reward_policy", id, { ownerApprovalRef: ref, ownerApprovedOn: on, rules }, d.now());
    return policyView(d, getPolicy(d, id));
  });
}
export function retirePolicy(d: Deps, user: User | null, id: string, b: Record<string, unknown>) {
  const u = require_(user, "rules:manage"); const p = getPolicy(d, id); const reason = txt(b.reason, 500);
  if (reason.length < 5) throw bad("Alasan wajib.", { reason: "Alasan wajib (min. 5 karakter)." });
  if (p.status !== "approved") throw conflict("INVALID_TRANSITION", "Hanya kebijakan disetujui yang dapat dipensiunkan (draf cukup tidak dipakai).");
  return tx(d.db, () => {
    q.run(d.db, "UPDATE reward_policies SET status='retired', retired_at=? WHERE id=?", d.now().toISOString(), id);
    q.run(d.db, "UPDATE reward_rules SET active = 0 WHERE policy_id = ?", id);
    audit(d.db, u, "policy.retire", "reward_policy", id, { reason }, d.now());
    return policyView(d, getPolicy(d, id));
  });
}
export function listPolicies(d: Deps, user: User | null) { require_(user, "rules:read"); return { items: q.all<PolicyRow>(d.db, "SELECT * FROM reward_policies ORDER BY policy_key, version DESC").map((p) => policyView(d, p)), notice: POLICY_NOTICE }; }
/** Dipanggil createRule: aturan hanya boleh ditambahkan ke kebijakan DRAFT (kebijakan disetujui terkunci). */
export function assertPolicyOpen(d: Pick<Deps, "db">, policyId: unknown): string | null {
  if (policyId == null || policyId === "") return null; if (typeof policyId !== "string") throw bad("policyId tidak valid.", { policyId: "ID kebijakan." });
  const p = getPolicy(d, policyId); if (p.status !== "draft") throw conflict("POLICY_LOCKED", "Kebijakan sudah disetujui/dipensiunkan; buat versi kebijakan baru untuk mengubah aturan.");
  return p.id;
}

// ------------------------------------------------------------------ Kode alasan
export function listReasonCodes(d: Deps, user: User | null) {
  require_(user, "report:read");
  return { items: q.all<{ code: string; label: string; applies_to: string; is_draft: number }>(d.db, "SELECT code, label, applies_to, is_draft FROM review_reason_codes WHERE active = 1 ORDER BY code").map((r) => ({ code: r.code, label: r.label, appliesTo: r.applies_to, draft: !!r.is_draft })), notice: "Daftar kode alasan berstatus DRAFT sampai disetujui pemilik program." };
}
/** Kode alasan opsional pada keputusan; bila diisi harus terdaftar & berlaku untuk target. reasonCodeRequired: wajib untuk penolakan. */
export function parseReasonCode(d: Pick<Deps, "db">, b: Record<string, unknown>, target: "report" | "reward", required: boolean): string | null {
  const c = b.reasonCode; if (c == null || c === "") { if (required) throw bad("Kode alasan wajib untuk penolakan.", { reasonCode: "Pilih kode alasan." }); return null; }
  const row = typeof c === "string" ? q.one<{ applies_to: string }>(d.db, "SELECT applies_to FROM review_reason_codes WHERE code = ? AND active = 1", c) : null;
  if (!row || (row.applies_to !== "both" && row.applies_to !== target)) throw bad("Kode alasan tidak dikenal untuk keputusan ini.", { reasonCode: "Kode tidak valid." });
  return c as string;
}

// ------------------------------------------------------------------ Banding / koreksi
type AppealRow = { id: string; report_id: string; ledger_id: string | null; kind: "report-decision" | "reward-decision" | "reward-amount"; filed_by: string; reason: string; status: string; handled_by: string | null; resolution: string | null; resolved_by: string | null; resolved_at: string | null; outcome_ledger_id: string | null; created_at: string; version: number };
const appealView = (a: AppealRow) => ({ id: a.id, reportId: a.report_id, ledgerId: a.ledger_id, kind: a.kind, filedBy: a.filed_by, reason: a.reason, status: a.status, handledBy: a.handled_by, resolution: a.resolution, resolvedBy: a.resolved_by, resolvedAt: a.resolved_at, outcomeLedgerId: a.outcome_ledger_id, createdAt: a.created_at, version: a.version });
const getAppeal = (d: Pick<Deps, "db">, id: string) => { const a = q.one<AppealRow>(d.db, "SELECT * FROM appeals WHERE id = ?", id); if (!a) throw notFound("Banding"); return a; };
const deciders = (d: Pick<Deps, "db">, reportId: string) => new Set(q.all<{ by_user: string }>(d.db, "SELECT by_user FROM review_decisions WHERE report_id = ? AND action IN ('report-reject','reward-reject','reward-approve','report-approve')", reportId).map((r) => r.by_user));
const needReason = (b: Record<string, unknown>, min = 10) => { const r = txt(b.reason, 2000); if (r.length < min) throw bad(`Alasan wajib (min. ${min} karakter).`, { reason: "Alasan wajib." }); return r; };

/** Mengajukan banding: pendamping pemilik laporan (atau admin atas nama pendamping). */
export function fileAppeal(d: Deps, user: User | null, b: Record<string, unknown>) {
  const u = require_(user, "report:read"); const reason = needReason(b);
  const kind = b.kind as AppealRow["kind"]; if (!["report-decision", "reward-decision", "reward-amount"].includes(kind)) throw bad("Jenis banding tidak dikenal.", { kind: "report-decision | reward-decision | reward-amount" });
  const r = getRow(d, String(b.reportId ?? "")); if (!r) throw notFound("Laporan");
  if (u.role === "youth_companion") { if (r.companion_id !== u.id) throw notFound("Laporan"); } else if (u.role === "reviewer") throw forbidden("Reviewer tidak mengajukan banding; banding diajukan pendamping atau admin atas namanya.");
  else assertReviewScope(d, u, r);
  let ledgerId: string | null = null;
  if (kind === "report-decision") { if (r.review_status !== "rejected") throw conflict("INVALID_TRANSITION", "Banding keputusan laporan hanya untuk laporan yang ditolak."); }
  else {
    const l = q.one<LedgerRow>(d.db, "SELECT * FROM reward_ledger WHERE report_id = ? AND entry_type = 'reward' ORDER BY created_at DESC", r.id); if (!l) throw conflict("NO_LEDGER", "Belum ada entri reward untuk laporan ini.");
    if (kind === "reward-decision" && l.approval_status !== "rejected") throw conflict("INVALID_TRANSITION", "Banding keputusan reward hanya untuk reward yang ditolak.");
    if (kind === "reward-amount" && l.approval_status !== "approved") throw conflict("INVALID_TRANSITION", "Banding nominal hanya untuk reward yang sudah disahkan.");
    ledgerId = l.id;
  }
  if (q.one(d.db, "SELECT 1 AS x FROM appeals WHERE report_id = ? AND kind = ? AND status IN ('open','in-review')", r.id, kind)) throw conflict("APPEAL_EXISTS", "Masih ada banding terbuka untuk laporan ini.");
  const id = uuid();
  tx(d.db, () => {
    q.run(d.db, "INSERT INTO appeals(id,report_id,ledger_id,kind,filed_by,reason,status,created_at) VALUES (?,?,?,?,?,?,'open',?)", id, r.id, ledgerId, kind, u.id, reason, d.now().toISOString());
    audit(d.db, u, "appeal.file", "appeal", id, { reportId: r.id, kind, ledgerId }, d.now());
  });
  return appealView(getAppeal(d, id));
}
export function listAppeals(d: Deps, user: User | null, p: { status?: string; reportId?: string }) {
  const u = require_(user, "report:read");
  const rows = q.all<AppealRow>(d.db, `SELECT * FROM appeals WHERE (? IS NULL OR status = ?) AND (? IS NULL OR report_id = ?) ORDER BY created_at DESC LIMIT 500`, p.status ?? null, p.status ?? null, p.reportId ?? null, p.reportId ?? null);
  return { items: rows.filter((a) => { const r = getRow(d, a.report_id)!; if (u.role === "youth_companion") return r.companion_id === u.id; try { assertReviewScope(d, u, r); return true; } catch { return false; } }).map(appealView) };
}
/** Mulai menangani: peninjau independen — bukan pengaju, bukan pengambil keputusan awal. */
export function startAppeal(d: Deps, user: User | null, id: string) {
  const u = require_(user, "review:report"); const a = getAppeal(d, id); const r = getRow(d, a.report_id)!; assertReviewScope(d, u, r);
  if (a.status !== "open") throw conflict("INVALID_TRANSITION", `Banding berstatus ${a.status}.`);
  if (a.filed_by === u.id || deciders(d, a.report_id).has(u.id) || r.companion_id === u.id) throw forbidden("Banding harus ditangani peninjau yang tidak terlibat dalam keputusan awal.", "NOT_INDEPENDENT");
  tx(d.db, () => { q.run(d.db, "UPDATE appeals SET status='in-review', handled_by=?, version=version+1 WHERE id=?", u.id, id); audit(d.db, u, "appeal.start", "appeal", id, {}, d.now()); });
  return appealView(getAppeal(d, id));
}
/**
 * Memutuskan banding (Admin Provinsi/Super Admin, independen). upheld: keputusan awal tetap. overturned:
 *  report-decision → laporan kembali ke antrean tinjauan (pending) untuk diputus ulang oleh manusia;
 *  reward-decision → reward dibuka kembali (pending) untuk disahkan ulang oleh manusia;
 *  reward-amount   → entri PENYESUAIAN baru di ledger (adjustReward), entri lama tidak diubah.
 */
export function resolveAppeal(d: Deps, user: User | null, id: string, b: Record<string, unknown>) {
  const u = require_(user, "review:reward"); if (roleRank(u.role) < roleRank("provincial_admin")) throw forbidden("Banding diputus Admin Provinsi atau Super Admin.", "ROLE_NOT_SUFFICIENT");
  const a = getAppeal(d, id); const r = getRow(d, a.report_id)!; assertReviewScope(d, u, r);
  if (a.status !== "in-review") throw conflict("INVALID_TRANSITION", "Banding harus berstatus in-review.");
  if (a.filed_by === u.id || deciders(d, a.report_id).has(u.id)) throw forbidden("Pemutus banding harus independen dari keputusan awal.", "NOT_INDEPENDENT");
  const outcome = b.outcome as string; if (!["upheld", "overturned"].includes(outcome)) throw bad("Hasil banding tidak dikenal.", { outcome: "upheld | overturned" });
  const resolution = needReason({ reason: b.resolution }, 10);
  if (typeof b.expectedVersion === "number" && b.expectedVersion !== a.version) throw conflict("VERSION_CONFLICT", "Banding sudah berubah.", { serverVersion: a.version });
  return tx(d.db, () => {
    let outcomeLedger: string | null = null; const now = d.now().toISOString();
    if (outcome === "overturned") {
      if (a.kind === "report-decision") {
        q.run(d.db, "UPDATE activity_reports SET review_status='pending', version=version+1, updated_at=? WHERE id=? AND review_status='rejected'", now, a.report_id);
        q.run(d.db, "INSERT INTO review_decisions(id,target_type,target_id,report_id,action,by_user,at,reason,prev_status,new_status) VALUES (?,?,?,?,?,?,?,?,?,?)", uuid(), "report", a.report_id, a.report_id, "appeal-reopen", u.id, now, resolution, "rejected", "pending");
      } else if (a.kind === "reward-decision") {
        q.run(d.db, "UPDATE reward_ledger SET approval_status='pending', reason=?, version=version+1 WHERE id=? AND approval_status='rejected'", `Dibuka kembali melalui banding: ${resolution}`, a.ledger_id);
        q.run(d.db, "INSERT INTO review_decisions(id,target_type,target_id,report_id,action,by_user,at,reason,prev_status,new_status) VALUES (?,?,?,?,?,?,?,?,?,?)", uuid(), "reward", a.ledger_id, a.report_id, "appeal-reopen", u.id, now, resolution, "rejected", "pending");
      } else {
        const delta = b.adjustmentIdr; if (typeof delta !== "number" || !Number.isInteger(delta) || delta === 0) throw bad("Banding nominal yang dikabulkan memerlukan adjustmentIdr (bilangan bulat bukan nol).", { adjustmentIdr: "Wajib." });
        outcomeLedger = (adjustReward(d, u, a.ledger_id!, { amountIdr: delta, reason: `Banding ${a.id}: ${resolution}` }) as { id: string }).id;
      }
    }
    q.run(d.db, "UPDATE appeals SET status=?, resolution=?, resolved_by=?, resolved_at=?, outcome_ledger_id=?, version=version+1 WHERE id=?", outcome, resolution, u.id, now, outcomeLedger, id);
    audit(d.db, u, `appeal.${outcome}`, "appeal", id, { kind: a.kind, reportId: a.report_id, outcomeLedgerId: outcomeLedger }, d.now());
    return appealView(getAppeal(d, id));
  });
}
export function withdrawAppeal(d: Deps, user: User | null, id: string, b: Record<string, unknown>) {
  const u = require_(user, "report:read"); const a = getAppeal(d, id);
  if (a.filed_by !== u.id) throw forbidden("Hanya pengaju yang dapat menarik banding.");
  if (!["open", "in-review"].includes(a.status)) throw conflict("INVALID_TRANSITION", `Banding berstatus ${a.status}.`);
  const reason = needReason(b, 5);
  tx(d.db, () => { q.run(d.db, "UPDATE appeals SET status='withdrawn', resolution=?, resolved_by=?, resolved_at=?, version=version+1 WHERE id=?", reason, u.id, d.now().toISOString(), id); audit(d.db, u, "appeal.withdraw", "appeal", id, {}, d.now()); });
  return appealView(getAppeal(d, id));
}
export { ledgerView };
