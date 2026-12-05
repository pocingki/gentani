// PENGATURAN NOMINAL REWARD SERAGAM (Super Admin). Keputusan pemilik program 2026-12-05:
//   - satu nominal yang sama untuk SEMUA jenis laporan aktivitas;
//   - cukup satu Super Admin (tanpa empat mata); dasar keputusan (nomor SK/notulen) wajib dan tercatat di audit;
//   - syarat: laporan disahkan reviewer + minimal 1 berkas bukti; tanpa batas jumlah per bulan; reward tetap "menunggu
//     pengesahan" manusia di Monitoring Reward (mesin tidak pernah mengesahkan sendiri).
// Implementasi memakai tabel yang sudah ada (reward_policies + reward_rules) sehingga gerbang produksi
// "hanya aturan di bawah kebijakan yang disetujui" (findRule) tetap berlaku. Setiap perubahan = kebijakan + aturan versi baru;
// versi lama dipensiunkan (tidak pernah diubah). Entri ledger yang sudah ada tidak diubah.
import type { Deps } from "./types";
import { q, tx } from "./db";
import { uuid } from "./crypto";
import { audit } from "./audit";
import { bad, conflict } from "./http";
import { require_, type User } from "./auth";

export const FLAT_KEY = "nominal-seragam";
/** Aturan berlaku untuk laporan yang DISAHKAN setelah disimpan, berapa pun tanggal aktivitasnya (tanggal laporan bisa sebelum pengaturan). */
const OPEN_FROM = "2000-01-01";
export const FLAT_RULE_DEFAULTS = { minAttachments: 1, minEvidenceScore: 0, periodUnit: "month", periodLimit: 10000, riskHoldThreshold: 40, requiredReviewerRole: "reviewer" } as const;

type Row = { rule_id: string; version: number; amount_idr: number; active: number; policy_id: string; status: string; owner_approval_ref: string | null; reason: string; created_at: string; created_by: string; retired_at: string | null };
const name = (d: Pick<Deps, "db">, id: string) => q.one<{ name: string }>(d.db, "SELECT name FROM users WHERE id = ?", id)?.name ?? "—";

export function getRewardSetting(d: Deps, user: User | null) {
  require_(user, "rules:read");
  const rows = q.all<Row>(d.db, `SELECT r.id AS rule_id, r.version, r.amount_idr, r.active, p.id AS policy_id, p.status, p.owner_approval_ref, p.eligibility_text AS reason, r.created_at, r.created_by, p.retired_at
    FROM reward_rules r JOIN reward_policies p ON p.id = r.policy_id WHERE r.rule_key = ? ORDER BY r.version DESC LIMIT 50`, FLAT_KEY);
  const cur = rows.find((r) => r.active === 1 && r.status === "approved") ?? null;
  const others = q.one<{ n: number }>(d.db, "SELECT COUNT(*) AS n FROM reward_rules WHERE active = 1 AND rule_key <> ?", FLAT_KEY)!.n;
  return {
    current: cur ? { amountIdr: cur.amount_idr, version: cur.version, reference: cur.owner_approval_ref, setBy: name(d, cur.created_by), setAt: cur.created_at } : null,
    conditions: { minAttachments: FLAT_RULE_DEFAULTS.minAttachments, needsReportApproval: true, needsHumanRewardApproval: true, perMonthLimit: null },
    otherActiveRules: others,
    history: rows.map((r) => ({ version: r.version, amountIdr: r.amount_idr, active: r.active === 1 && r.status === "approved", reference: r.owner_approval_ref, reason: r.reason, setBy: name(d, r.created_by), setAt: r.created_at, endedAt: r.retired_at })),
  };
}

function retireCurrent(d: Deps, u: User, reason: string) {
  const now = d.now().toISOString();
  for (const p of q.all<{ id: string }>(d.db, "SELECT DISTINCT p.id FROM reward_policies p JOIN reward_rules r ON r.policy_id = p.id WHERE r.rule_key = ? AND p.status = 'approved'", FLAT_KEY)) {
    q.run(d.db, "UPDATE reward_policies SET status = 'retired', retired_at = ? WHERE id = ?", now, p.id);
    audit(d.db, u, "policy.retire", "reward_policy", p.id, { reason }, d.now());
  }
  q.run(d.db, "UPDATE reward_rules SET active = 0 WHERE rule_key = ? AND active = 1", FLAT_KEY);
  // "Nominal sama untuk semua jenis laporan": aturan lain (mis. contoh/demo per jenis) dinonaktifkan agar tidak mendahului.
  for (const r of q.all<{ id: string }>(d.db, "SELECT id FROM reward_rules WHERE active = 1 AND rule_key <> ?", FLAT_KEY)) {
    q.run(d.db, "UPDATE reward_rules SET active = 0 WHERE id = ?", r.id);
    audit(d.db, u, "rule.deactivate", "reward_rule", r.id, { reason: `Diganti nominal seragam: ${reason}` }, d.now());
  }
}

export function setRewardSetting(d: Deps, user: User | null, b: Record<string, unknown>) {
  const u = require_(user, "rules:manage");
  const e: Record<string, string> = {};
  const amount = b.amountIdr;
  if (typeof amount !== "number" || !Number.isInteger(amount) || amount < 1 || amount > 100_000_000) e.amountIdr = "Nominal bilangan bulat Rp 1 – Rp 100.000.000.";
  const reference = typeof b.reference === "string" ? b.reference.trim().slice(0, 120) : "";
  if (reference.length < 3) e.reference = "Dasar keputusan wajib (mis. nomor SK atau notulen rapat).";
  const reason = typeof b.reason === "string" ? b.reason.trim().slice(0, 500) : "";
  if (reason.length < 5) e.reason = "Alasan perubahan wajib (min. 5 karakter).";
  if (Object.keys(e).length) throw bad("Pengaturan reward belum valid.", e);
  const cur = getRewardSetting(d, u).current;
  if (cur && cur.amountIdr === amount) throw conflict("UNCHANGED", "Nominal sama dengan yang sedang berlaku.");
  return tx(d.db, () => {
    retireCurrent(d, u, reason);
    const now = d.now().toISOString(); const today = now.slice(0, 10);
    const pv = (q.one<{ v: number | null }>(d.db, "SELECT MAX(version) AS v FROM reward_policies WHERE policy_key = ?", FLAT_KEY)!.v ?? 0) + 1;
    const rv = (q.one<{ v: number | null }>(d.db, "SELECT MAX(version) AS v FROM reward_rules WHERE rule_key = ?", FLAT_KEY)!.v ?? 0) + 1;
    const pid = uuid(); const rid = uuid();
    q.run(d.db, `INSERT INTO reward_policies(id,policy_key,version,title,status,effective_from,effective_to,evidence_requirements_json,eligibility_text,owner_approval_ref,owner_approved_on,approval_recorded_by,approval_recorded_at,created_by,created_at)
      VALUES (?,?,?,?,'approved',?,NULL,?,?,?,?,?,?,?,?)`, pid, FLAT_KEY, pv, `Nominal reward seragam Rp ${amount} (ditetapkan ${today})`, OPEN_FROM,
      JSON.stringify(["Laporan aktivitas disahkan reviewer", "Minimal 1 berkas bukti"]), reason, reference, today, u.id, now, u.id, now);
    const D = FLAT_RULE_DEFAULTS;
    q.run(d.db, `INSERT INTO reward_rules(id,rule_key,version,activity_type,min_attachments,min_evidence_score,amount_idr,period_unit,period_limit,risk_hold_threshold,required_reviewer_role,effective_from,effective_to,active,is_demo,created_by,created_at,policy_id)
      VALUES (?,?,?,'*',?,?,?,?,?,?,?,?,NULL,1,0,?,?,?)`, rid, FLAT_KEY, rv, D.minAttachments, D.minEvidenceScore, amount, D.periodUnit, D.periodLimit, D.riskHoldThreshold, D.requiredReviewerRole, OPEN_FROM, u.id, now, pid);
    audit(d.db, u, "reward.setting", "reward_rule", rid, { from: cur?.amountIdr ?? null, to: amount, reference, reason, policyId: pid }, d.now());
    return getRewardSetting(d, u);
  });
}

export function disableRewardSetting(d: Deps, user: User | null, b: Record<string, unknown>) {
  const u = require_(user, "rules:manage");
  const reason = typeof b.reason === "string" ? b.reason.trim().slice(0, 500) : "";
  if (reason.length < 5) throw bad("Alasan wajib (min. 5 karakter).", { reason: "Alasan wajib." });
  const cur = getRewardSetting(d, u).current;
  if (!cur) throw conflict("INVALID_TRANSITION", "Tidak ada nominal reward yang sedang berlaku.");
  return tx(d.db, () => {
    retireCurrent(d, u, reason);
    audit(d.db, u, "reward.setting", "reward_rule", null, { from: cur.amountIdr, to: null, reason }, d.now());
    return getRewardSetting(d, u);
  });
}
