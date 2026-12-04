// PHASE 4 (benchmark manusia) & PHASE 5 (tata kelola reward). Data SINTETIS; nominal adalah nilai uji, bukan kebijakan.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeWorld, farmerFor, baseInput, jpeg, PW, type World } from "./helpers";
import { createUser } from "../src/auth";
import { q } from "../src/db";
import * as A from "../src/activity";
import { runPostSubmit } from "../src/pipeline";
import { processPending } from "../src/ai/queue";
import { reviewReport } from "../src/review";
import { createRule, listLedger, reviewReward } from "../src/reward";
import * as G from "../src/governance";
import * as B from "../src/benchmark";
import { planRetention } from "../src/retention";

const code = (fn: () => unknown) => { try { fn(); return null; } catch (e) { return (e as { code?: string }).code ?? (e as Error).message; } };
const RULE = { ruleKey: "uji-kebijakan", activityType: "pendampingan-budidaya", minAttachments: 1, minEvidenceScore: 0, amountIdr: 10000, periodUnit: "week", periodLimit: 5, riskHoldThreshold: 100, requiredReviewerRole: "reviewer", effectiveFrom: "2026-01-01" };
const POLICY = { policyKey: "kebijakan-uji", title: "Kebijakan uji sintetis", effectiveFrom: "2026-01-01", evidenceRequirements: ["Minimal satu foto kegiatan di lahan"], eligibilityText: "Laporan disahkan reviewer manusia dan memenuhi aturan." };
let seq = 0;
async function submitted(w: World, n: number) {
  const s = farmerFor(w, w.c1, n); const r = A.createReport(w.d, w.c1, baseInput(s.f.id, { landParcelId: s.land.id }));
  const v = (await A.addAttachment(w.d, w.c1, r.id, { data: await jpeg(100 + n), name: "a.jpg", claimedMime: "image/jpeg" }, `att-gov-${n}-${++seq}-0000001`)).version;
  A.submitReport(w.d, w.c1, r.id, { expectedVersion: v }); runPostSubmit(w.d, r.id, w.c1); await processPending(w.d); return r.id;
}
const ver = (w: World, id: string) => A.getReport(w.d, w.sa, id).version;
const sa2 = async (w: World) => createUser(w.d.db, { email: "sa2@t.id", name: "sa2", password: PW, role: "super_admin", province: null, reviewLimitIdr: null }, w.clock.t);

test("GOV-POLICY: draf → persetujuan pemilik dicatat (empat mata, rujukan wajib) → terkunci; gerbang kebijakan menahan reward tanpa kebijakan disetujui", async () => {
  const w = await makeWorld(); const admin2 = await sa2(w); w.d.cfg.reward.requireApprovedPolicy = true;
  const r0 = await submitted(w, 1); createRule(w.d, w.sa, { ...RULE, ruleKey: "tanpa-kebijakan" });
  reviewReport(w.d, w.rv, r0, { action: "approve", reason: "Bukti memadai (sintetis)", expectedVersion: ver(w, r0) });
  assert.equal(listLedger(w.d, w.sa, { reportId: r0 }).items.length, 0, "aturan tanpa kebijakan disetujui tidak menghasilkan reward saat gerbang aktif");
  const p = G.createPolicy(w.d, w.sa, POLICY); assert.equal(p.status, "draft"); assert.match(p.label, /DRAFT/);
  assert.equal(code(() => G.approvePolicy(w.d, admin2, p.id, { ownerApprovalRef: "SK-UJI/001", ownerApprovedOn: "2026-06-01", confirmOwnerApproved: true })), "POLICY_WITHOUT_RULES");
  const rule = createRule(w.d, w.sa, { ...RULE, policyId: p.id, isDemo: false }); assert.ok(rule.policyLabel, "aturan di bawah draf tetap berlabel demo");
  assert.equal(code(() => G.approvePolicy(w.d, w.sa, p.id, { ownerApprovalRef: "SK-UJI/001", ownerApprovedOn: "2026-06-01", confirmOwnerApproved: true })), "SELF_APPROVAL");
  assert.equal(code(() => G.approvePolicy(w.d, admin2, p.id, { ownerApprovalRef: "", ownerApprovedOn: "2026-06-01" })), "VALIDATION");
  assert.equal(code(() => G.approvePolicy(w.d, admin2, p.id, { ownerApprovalRef: "SK-UJI/001", ownerApprovedOn: "2027-01-01", confirmOwnerApproved: true })), "VALIDATION", "tanggal masa depan ditolak");
  const ap = G.approvePolicy(w.d, admin2, p.id, { ownerApprovalRef: "SK-UJI/001", ownerApprovedOn: "2026-06-01", confirmOwnerApproved: true });
  assert.equal(ap.status, "approved"); assert.equal(ap.ownerApproval!.reference, "SK-UJI/001"); assert.equal(ap.rules[0]!.isDemo, false);
  assert.equal(code(() => createRule(w.d, w.sa, { ...RULE, policyId: p.id })), "POLICY_LOCKED");
  assert.throws(() => q.run(w.d.db, "UPDATE reward_policies SET title = 'diubah' WHERE id = ?", p.id), /tidak dapat diubah/);
  const r1 = await submitted(w, 2); reviewReport(w.d, w.rv, r1, { action: "approve", reason: "Bukti memadai (sintetis)", expectedVersion: ver(w, r1) });
  const l = listLedger(w.d, w.sa, { reportId: r1 }).items[0]!; assert.equal(l.ruleId, rule.id); assert.equal(l.approvalStatus, "pending", "tetap perlu pengesahan manusia");
  const rt = G.retirePolicy(w.d, w.sa, p.id, { reason: "Diganti versi baru (uji)" }); assert.equal(rt.status, "retired");
  assert.equal(q.one<{ active: number }>(w.d.db, "SELECT active FROM reward_rules WHERE id = ?", rule.id)!.active, 0);
  const v2 = G.createPolicy(w.d, w.sa, POLICY); assert.equal(v2.version, 2);
});

test("GOV-REASON: kode alasan divalidasi & tercatat pada keputusan; daftar berlabel DRAFT", async () => {
  const w = await makeWorld(); const r = await submitted(w, 1);
  assert.match(G.listReasonCodes(w.d, w.rv).notice, /DRAFT/);
  assert.equal(code(() => reviewReport(w.d, w.rv, r, { action: "reject", reason: "Foto tidak relevan (uji)", reasonCode: "NGAWUR", expectedVersion: ver(w, r) })), "VALIDATION");
  assert.equal(code(() => reviewReport(w.d, w.rv, r, { action: "reject", reason: "Foto tidak relevan (uji)", reasonCode: "DI_LUAR_PERIODE", expectedVersion: ver(w, r) })), "VALIDATION", "kode khusus reward ditolak untuk laporan");
  reviewReport(w.d, w.rv, r, { action: "reject", reason: "Foto tidak relevan (uji)", reasonCode: "FOTO_TIDAK_RELEVAN", expectedVersion: ver(w, r) });
  assert.equal(q.one<{ reason_code: string }>(w.d.db, "SELECT reason_code FROM review_decisions WHERE report_id = ? AND action = 'report-reject'", r)!.reason_code, "FOTO_TIDAK_RELEVAN");
});

test("GOV-APPEAL: banding laporan ditolak → peninjau independen → dibuka ulang; banding nominal → entri penyesuaian baru; retensi menunggu banding", async () => {
  const w = await makeWorld(); createRule(w.d, w.sa, RULE); const r = await submitted(w, 1);
  reviewReport(w.d, w.rv, r, { action: "reject", reason: "Bukti kurang (uji)", reasonCode: "BUKTI_TIDAK_CUKUP", expectedVersion: ver(w, r) });
  assert.equal(code(() => G.fileAppeal(w.d, w.c1, { reportId: r, kind: "report-decision", reason: "pendek" })), "VALIDATION");
  assert.equal(code(() => G.fileAppeal(w.d, w.c2, { reportId: r, kind: "report-decision", reason: "Bukan laporan saya tapi coba" })), "NOT_FOUND");
  const a = G.fileAppeal(w.d, w.c1, { reportId: r, kind: "report-decision", reason: "Foto tambahan tersedia di formulir fisik (uji)" });
  assert.equal(code(() => G.fileAppeal(w.d, w.c1, { reportId: r, kind: "report-decision", reason: "Banding kedua untuk laporan sama" })), "APPEAL_EXISTS");
  w.d.cfg.retentionDays = { ...w.d.cfg.retentionDays, attachments: 1 }; w.clock.t = new Date(w.clock.t.getTime() + 5 * 86_400_000);
  assert.equal(planRetention(w.d).attachments.length, 0, "bukti tidak di-purge selama banding terbuka");
  assert.equal(code(() => G.startAppeal(w.d, w.rv, a.id)), "NOT_INDEPENDENT", "pengambil keputusan awal tidak boleh menangani");
  G.startAppeal(w.d, w.pa, a.id);
  assert.equal(code(() => G.resolveAppeal(w.d, w.rv, a.id, { outcome: "overturned", resolution: "Coba putuskan sendiri" })), "ROLE_NOT_SUFFICIENT");
  const res = G.resolveAppeal(w.d, w.pa, a.id, { outcome: "overturned", resolution: "Bukti tambahan valid; tinjau ulang (uji)" });
  assert.equal(res.status, "overturned"); assert.equal(A.getReport(w.d, w.sa, r).reviewStatus, "pending", "kembali ke antrean, keputusan tetap oleh manusia");
  reviewReport(w.d, w.rv, r, { action: "approve", reason: "Setelah banding: memadai (uji)", expectedVersion: ver(w, r) });
  const l = listLedger(w.d, w.sa, { reportId: r }).items[0]!; reviewReward(w.d, w.rv, l.id, { action: "approve", reason: "Sesuai aturan uji" });
  const a2 = G.fileAppeal(w.d, w.c1, { reportId: r, kind: "reward-amount", reason: "Nominal seharusnya mengikuti aturan versi sebelumnya (uji)" });
  G.startAppeal(w.d, w.pa, a2.id);
  assert.equal(code(() => G.resolveAppeal(w.d, w.sa, a2.id, { outcome: "overturned", resolution: "Dikabulkan sebagian (uji)" })), "VALIDATION", "nominal penyesuaian wajib");
  const res2 = G.resolveAppeal(w.d, w.sa, a2.id, { outcome: "overturned", resolution: "Dikabulkan sebagian (uji)", adjustmentIdr: 5000 });
  const adj = q.one<{ entry_type: string; amount_idr: number }>(w.d.db, "SELECT entry_type, amount_idr FROM reward_ledger WHERE id = ?", res2.outcomeLedgerId)!;
  assert.deepEqual({ ...adj }, { entry_type: "adjustment", amount_idr: 5000 });
  assert.equal(q.one<{ amount_idr: number; approval_status: string }>(w.d.db, "SELECT amount_idr, approval_status FROM reward_ledger WHERE id = ?", l.id)!.amount_idr, 10000, "entri lama tidak diubah");
  assert.ok(q.one(w.d.db, "SELECT seq FROM audit_logs WHERE action = 'appeal.overturned' AND entity_id = ?", a2.id));
  const a3 = G.fileAppeal(w.d, w.c1, { reportId: r, kind: "reward-amount", reason: "Banding lain untuk diuji penarikan" });
  assert.equal(code(() => G.withdrawAppeal(w.d, w.pa, a3.id, { reason: "bukan pengaju" })), "FORBIDDEN");
  assert.equal(G.withdrawAppeal(w.d, w.c1, a3.id, { reason: "Sudah jelas" }).status, "withdrawn");
  assert.throws(() => q.run(w.d.db, "DELETE FROM appeals"));
});

test("BENCH-METRICS: perhitungan metrik diverifikasi dengan nilai tangan", () => {
  const m = B.computeMetrics([{ truth: "high", pred: "high" }, { truth: "high", pred: "low" }, { truth: "low", pred: "high" }, { truth: "low", pred: "low" }, { truth: "medium", pred: "medium" }, { truth: "medium", pred: null }],
    [{ a: "high", b: "high" }, { a: "low", b: "medium" }]);
  assert.equal(m.n, 6); assert.equal(m.scored, 5); assert.equal(m.noPrediction, 1); assert.equal(m.accuracy, 0.6);
  assert.deepEqual(m.binaryHighRisk, { positive: "high", tp: 1, fp: 1, fn: 1, tn: 2, precision: 0.5, recall: 0.5, falsePositiveRate: 0.3333, falseNegativeRate: 0.5 });
  assert.equal(m.confusionMatrix.matrix.high.low, 1); assert.equal(m.perClass.medium!.recall, 1); assert.equal(m.perClass.medium!.precision, 1);
  assert.equal(m.interRater.percentAgreement, 0.5); assert.equal(m.interRater.cohensKappa, 0.3333);
  assert.equal(B.computeMetrics([], []).accuracy, null, "tanpa data → null, bukan angka karangan");
});

test("BENCH-WORKFLOW: impor → label buta primer/sekunder independen → adjudikasi → beku (hash) → evaluasi berlabel sintetis → versi baru; manipulasi terdeteksi", async () => {
  const w = await makeWorld(); const ids = [await submitted(w, 1), await submitted(w, 2), await submitted(w, 3)];
  assert.equal(code(() => B.createDataset(w.d, w.rv, { name: "uji-sintetis", source: "synthetic", reportIds: ids })), "FORBIDDEN");
  const ds = B.createDataset(w.d, w.sa, { name: "uji-sintetis", source: "synthetic", reportIds: ids }); assert.equal(ds.items, 3); assert.match(ds.validity, /UJI TEKNIS/);
  const tasks = B.labelingTasks(w.d, w.rv, ds.id); assert.equal(tasks.items.length, 3);
  const blob = JSON.stringify(tasks); assert.ok(!/riskLevel|riskScore|evidenceScore|aiRecommendation/.test(blob), "tugas pelabelan buta terhadap keluaran sistem");
  const items = tasks.items.map((t) => t.itemId);
  assert.equal(code(() => B.addLabel(w.d, w.c1, items[0]!, { round: "primary", riskLevel: "low", evidenceSufficient: true })), "FORBIDDEN");
  assert.equal(code(() => B.addLabel(w.d, w.rv, items[0]!, { round: "secondary", riskLevel: "low", evidenceSufficient: true })), "INVALID_ROUND");
  for (const it of items) B.addLabel(w.d, w.rv, it, { round: "primary", riskLevel: "low", evidenceSufficient: true });
  assert.equal(code(() => B.addLabel(w.d, w.rv, items[0]!, { round: "secondary", riskLevel: "low", evidenceSufficient: true })), "NOT_INDEPENDENT");
  assert.equal(B.labelingTasks(w.d, w.rv, ds.id).items.length, 0, "reviewer primer tidak mendapat tugas sekunder");
  B.addLabel(w.d, w.pa, items[0]!, { round: "secondary", riskLevel: "low", evidenceSufficient: true });
  B.addLabel(w.d, w.pa, items[1]!, { round: "secondary", riskLevel: "high", evidenceSufficient: false });
  B.addLabel(w.d, w.pa, items[2]!, { round: "secondary", riskLevel: "low", evidenceSufficient: true });
  assert.equal(code(() => B.freezeDataset(w.d, w.sa, ds.id)), "LABELS_INCOMPLETE");
  assert.equal(code(() => B.addLabel(w.d, w.pa, items[1]!, { round: "adjudication", riskLevel: "high", evidenceSufficient: false })), "NOT_INDEPENDENT");
  assert.deepEqual(B.labelingTasks(w.d, w.sa, ds.id).items.map((t) => t.round), ["adjudication"]);
  B.addLabel(w.d, w.sa, items[1]!, { round: "adjudication", riskLevel: "medium", evidenceSufficient: false, notes: "Bukti sebagian (uji)" });
  const fz = B.freezeDataset(w.d, w.sa, ds.id); assert.equal(fz.status, "frozen"); assert.match(fz.contentHash!, /^[0-9a-f]{64}$/);
  assert.equal(code(() => B.addLabel(w.d, w.sa, items[0]!, { round: "adjudication", riskLevel: "high", evidenceSufficient: true })), "DATASET_FROZEN");
  assert.throws(() => q.run(w.d.db, "UPDATE benchmark_labels SET risk_level = 'high'"), /append-only/);
  const run = B.evaluateDataset(w.d, w.sa, ds.id);
  assert.equal(run.metrics.n, 3); assert.match(run.validity, /UJI TEKNIS SAJA/);
  const preds = q.all<{ system_json: string }>(w.d.db, "SELECT system_json FROM benchmark_items WHERE dataset_id = ? ORDER BY id", ds.id).map((r) => JSON.parse(r.system_json).riskLevel);
  assert.equal(Object.values(run.metrics.confusionMatrix.matrix).flatMap((r) => Object.values(r)).reduce((a, b) => a + b, 0), preds.filter((p) => p).length);
  assert.equal(run.metrics.interRater.pairs, 3); assert.equal(run.metrics.interRater.percentAgreement, 0.6667);
  assert.ok(q.one(w.d.db, "SELECT id FROM benchmark_runs WHERE id = ? AND dataset_hash = ?", run.runId, fz.contentHash));
  const v2 = B.newVersion(w.d, w.sa, ds.id, { addReportIds: [await submitted(w, 4)] }); assert.equal(v2.version, 2); assert.equal(v2.items, 4); assert.equal(v2.labelStates.unlabeled, 1); assert.equal(v2.status, "draft");
  for (const t of q.all<{ name: string }>(w.d.db, "SELECT name FROM sqlite_master WHERE type='trigger' AND tbl_name='benchmark_items'")) w.d.db.exec(`DROP TRIGGER ${t.name}`);
  q.run(w.d.db, "UPDATE benchmark_items SET system_json = replace(system_json, '\"riskLevel\":\"low\"', '\"riskLevel\":\"high\"') WHERE dataset_id = ?", ds.id);
  q.run(w.d.db, "UPDATE benchmark_items SET report_version = report_version + 1 WHERE dataset_id = ?", ds.id);
  assert.equal(code(() => B.evaluateDataset(w.d, w.sa, ds.id)), "DATASET_TAMPERED");
});
