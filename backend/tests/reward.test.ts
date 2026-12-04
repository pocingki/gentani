import { test } from "node:test";
import assert from "node:assert/strict";
import { makeWorld, farmerFor, baseInput, jpeg, demoRule, type World } from "./helpers";
import * as A from "../src/activity";
import { q } from "../src/db";
import { HttpError } from "../src/http";
import { runPostSubmit } from "../src/pipeline";
import { processPending } from "../src/ai/queue";
import { reviewReport, reviewDetail } from "../src/review";
import { adjustReward, createRule, evaluateEligibility, findRule, listLedger, listRules, periodOf, reverseReward, reviewReward, setRuleActive } from "../src/reward";
import { verifyAuditChain } from "../src/audit";
import type { User } from "../src/auth";

const code = (fn: () => unknown) => { try { fn(); } catch (e) { return (e as HttpError).code ?? "ERR"; } return null; };
async function report(w: World, c: User, s: ReturnType<typeof farmerFor>, over: Record<string, unknown> = {}, seed = 1) {
  const r = A.createReport(w.d, c, baseInput(s.f.id, { landParcelId: s.land.id, coordinates: { lat: -6.9, lng: 107.6, accuracyM: 9 }, ...over }));
  const v = await A.addAttachment(w.d, c, r.id, { data: await jpeg(seed), name: "a.jpg", claimedMime: "image/jpeg" }, `att-rw-${seed}-${r.id.slice(0, 6)}`);
  A.submitReport(w.d, c, r.id, { expectedVersion: v.version }); runPostSubmit(w.d, r.id, c); await processPending(w.d); return r.id;
}
const approveReport = (w: World, id: string, by = w.rv) => reviewReport(w.d, by, id, { action: "approve", reason: "Bukti memadai", expectedVersion: A.getReport(w.d, w.sa, id).version });
const ledgerOf = (w: World, id: string) => listLedger(w.d, w.sa, { reportId: id }).items;

test("aturan: validasi, versi naik per rule_key, hanya super_admin, nilai demo berlabel", async () => {
  const w = await makeWorld(); const r1 = demoRule(w); assert.equal(r1.version, 1); assert.equal(r1.isDemo, true);
  const r2 = demoRule(w, { amountIdr: 30000 }); assert.equal(r2.version, 2); assert.equal(findRule(w.d, "pendampingan-budidaya", "2026-06-09")!.amount_idr, 30000, "versi terbaru dipakai");
  assert.equal(code(() => createRule(w.d, w.pa, { ruleKey: "x-y-z" })), "FORBIDDEN"); assert.equal(code(() => createRule(w.d, w.rv, { ruleKey: "x-y-z" })), "FORBIDDEN");
  assert.equal(code(() => createRule(w.d, w.sa, { ruleKey: "!!", activityType: "ngawur", amountIdr: -1 })), "VALIDATION");
  assert.equal(listRules(w.d, w.rv).length, 2); assert.equal(code(() => listRules(w.d, w.c1)), "FORBIDDEN");
  assert.ok(q.one(w.d.db, "SELECT 1 FROM audit_logs WHERE action = 'rule.create'"));
  setRuleActive(w.d, w.sa, r2.id, false, "uji nonaktifkan"); assert.equal(findRule(w.d, "pendampingan-budidaya", "2026-06-09")!.amount_idr, 25000);
});
test("tanggal efektif: aturan tidak berlaku di luar rentang", async () => {
  const w = await makeWorld(); demoRule(w, { effectiveFrom: "2026-07-01" }); assert.equal(findRule(w.d, "pendampingan-budidaya", "2026-06-09"), null);
  demoRule(w, { ruleKey: "uji-lain", effectiveFrom: "2026-01-01", effectiveTo: "2026-06-01" }); assert.equal(findRule(w.d, "pendampingan-budidaya", "2026-06-09"), null);
  assert.equal(findRule(w.d, "pendampingan-budidaya", "2026-07-02")!.rule_key, "uji-budidaya");
});
test("periode: hari/pekan(ISO)/bulan", () => { assert.equal(periodOf("day", "2026-06-09"), "2026-06-09"); assert.equal(periodOf("month", "2026-06-09"), "2026-06"); assert.equal(periodOf("week", "2026-06-09"), "2026-W24"); assert.equal(periodOf("week", "2026-01-01"), "2026-W01"); assert.equal(periodOf("week", "2025-12-29"), "2026-W01"); });
test("kelayakan: tanpa aturan → ineligible; dengan aturan & bukti baik → needs-review/eligible oleh mesin, nominal dari aturan, bukan AI", async () => {
  const w = await makeWorld(); const s = farmerFor(w, w.c1); const id1 = await report(w, w.c1, s);
  const none = evaluateEligibility(w.d, id1); assert.equal(none.status, "ineligible"); assert.match(none.missing[0]!, /Tidak ada aturan/); assert.equal(none.amountIdr, 0);
  demoRule(w); const el = evaluateEligibility(w.d, id1); assert.ok(["eligible", "needs-review"].includes(el.status)); assert.equal(el.amountIdr, 25000); assert.equal(el.isDemoRule, true); assert.equal(el.period, "2026-W24");
});
test("skor rendah/risiko → needs-review (skor tidak menentukan sendiri); syarat keras (dokumentasi) → ineligible", async () => {
  const w = await makeWorld(); demoRule(w, { minEvidenceScore: 100, minAttachments: 1 }); const s = farmerFor(w, w.c1); const id = await report(w, w.c1, s);
  const el = evaluateEligibility(w.d, id); assert.equal(el.status, "needs-review"); assert.match(el.reasons.join(" "), /skor tidak menentukan sendiri/i);
  const w2 = await makeWorld(); demoRule(w2, { minAttachments: 3 }); const s2 = farmerFor(w2, w2.c1); const id2 = await report(w2, w2.c1, s2);
  const el2 = evaluateEligibility(w2.d, id2); assert.equal(el2.status, "ineligible"); assert.match(el2.missing.join(" "), /minimal 3/);
});
test("alur reward: approve laporan → ledger pending; approve reward → approved dengan pengesah & waktu; keputusan tercatat", async () => {
  const w = await makeWorld(); demoRule(w); const s = farmerFor(w, w.c1); const id = await report(w, w.c1, s);
  approveReport(w, id); const [l] = ledgerOf(w, id); assert.ok(l); assert.equal(l.approvalStatus, "pending"); assert.equal(l.amountIdr, 25000); assert.equal(l.entryType, "reward"); assert.equal(l.isDemoRule, true); assert.ok(l.ruleId && l.period === "2026-W24" && l.companionId === w.c1.id);
  const ap = reviewReward(w.d, w.rv, l.id, { action: "approve", reason: "Sesuai aturan demo" }); assert.equal(ap.approvalStatus, "approved"); assert.equal(ap.approvedByName, w.rv.name); assert.ok(ap.approvedAt);
  const dec = reviewDetail(w.d, w.rv, id).decisions; assert.deepEqual(dec.map((x) => x.action).sort(), ["report-approve", "reward-approve"]);
  const rd = dec.find((x) => x.action === "reward-approve")!; assert.equal(rd.byUserId, w.rv.id); assert.equal(rd.prevStatus, "pending"); assert.equal(rd.newStatus, "approved"); assert.equal(rd.reason, "Sesuai aturan demo"); assert.ok(rd.at);
});
test("duplikasi reward dicegah: satu reward per laporan+aturan (indeks unik) dan persetujuan ulang tidak menggandakan", async () => {
  const w = await makeWorld(); demoRule(w); const s = farmerFor(w, w.c1); const id = await report(w, w.c1, s); approveReport(w, id);
  const l = ledgerOf(w, id)[0]!; assert.throws(() => q.run(w.d.db, "INSERT INTO reward_ledger(id,companion_id,farmer_id,report_id,rule_id,entry_type,amount_idr,eligibility_status,review_status,approval_status,period,reason,created_at) VALUES ('dup',?,?,?,?,'reward',1,'eligible','approved','pending','2026-W24','x','t')", w.c1.id, s.f.id, id, l.ruleId), /UNIQUE/);
  reviewReward(w.d, w.rv, l.id, { action: "approve", reason: "Sesuai aturan demo" });
  assert.equal(code(() => reviewReward(w.d, w.rv, l.id, { action: "approve", reason: "Sekali lagi mengesahkan" })), "INVALID_TRANSITION"); assert.equal(ledgerOf(w, id).length, 1);
});
test("batas periode: melewati batas → ineligible untuk laporan berikutnya", async () => {
  const w = await makeWorld(); demoRule(w, { periodLimit: 2 }); const s = farmerFor(w, w.c1); const ids: string[] = [];
  for (let i = 0; i < 3; i++) { const id = await report(w, w.c1, s, { startTime: `${8 + i * 2}:00`.padStart(5, "0"), endTime: `${9 + i * 2}:00`.padStart(5, "0"), title: `Kegiatan periode nomor ${i}`, description: `Uraian unik nomor ${i} tentang pendampingan budidaya untuk uji batas periode.` }, i + 1); ids.push(id); if (i < 2) approveReport(w, id); }
  assert.equal(evaluateEligibility(w.d, ids[2]!).status, "ineligible"); assert.match(evaluateEligibility(w.d, ids[2]!).missing.join(" "), /Batas 2 reward per minggu/);
  assert.equal(code(() => approveReport(w, ids[2]!)), null, "laporan boleh disahkan, tetapi tidak menghasilkan reward"); assert.equal(ledgerOf(w, ids[2]!).length, 0);
});
test("risiko tinggi → reward DITAHAN otomatis; hanya admin provinsi/super yang dapat mengesahkan; reviewer ditolak", async () => {
  const w = await makeWorld(); demoRule(w); const s1 = farmerFor(w, w.c1, 1); const s2 = farmerFor(w, w.c2, 2);
  await report(w, w.c1, s1, {}, 1); const id = await report(w, w.c2, s2, {}, 1); // foto identik → bendera tinggi
  approveReport(w, id); const l = ledgerOf(w, id)[0]!; assert.equal(l.approvalStatus, "on-hold"); assert.match(l.reason, /Ditahan otomatis/);
  assert.equal(code(() => reviewReward(w.d, w.rv, l.id, { action: "approve", reason: "Mencoba mengesahkan" })), "ROLE_NOT_SUFFICIENT");
  const ap = reviewReward(w.d, w.pa, l.id, { action: "approve", reason: "Sudah diverifikasi manual" }); assert.equal(ap.approvalStatus, "approved");
});
test("hold & reject reward: alasan wajib, status tercatat; reward ditolak tidak dapat diubah lagi", async () => {
  const w = await makeWorld(); demoRule(w); const s = farmerFor(w, w.c1); const id = await report(w, w.c1, s); approveReport(w, id); const l = ledgerOf(w, id)[0]!;
  assert.equal(code(() => reviewReward(w.d, w.rv, l.id, { action: "hold", reason: "x" })), "VALIDATION");
  assert.equal(reviewReward(w.d, w.rv, l.id, { action: "hold", reason: "Menunggu verifikasi lapangan" }).approvalStatus, "on-hold");
  assert.equal(reviewReward(w.d, w.rv, l.id, { action: "reject", reason: "Verifikasi tidak mendukung" }).approvalStatus, "rejected");
  assert.equal(code(() => reviewReward(w.d, w.rv, l.id, { action: "approve", reason: "Ubah pikiran" })), "INVALID_TRANSITION");
});
test("batas pengesahan & peran: reviewer melewati batas nominal ditolak; pengesah sendiri ditolak; aturan butuh peran lebih tinggi", async () => {
  const w = await makeWorld(); demoRule(w, { amountIdr: 150000 }); const s = farmerFor(w, w.c1); const id = await report(w, w.c1, s); approveReport(w, id); const l = ledgerOf(w, id)[0]!;
  assert.equal(code(() => reviewReward(w.d, w.rv, l.id, { action: "approve", reason: "Melebihi batas akun" })), "REVIEW_LIMIT_EXCEEDED"); // rv batas 100000
  assert.equal(code(() => reviewReward(w.d, w.rv2, l.id, { action: "approve", reason: "Luar provinsi" })), "NOT_FOUND");
  assert.equal(code(() => reviewReward(w.d, w.c1, l.id, { action: "approve", reason: "Pendamping sendiri" })), "FORBIDDEN");
  const w2 = await makeWorld(); demoRule(w2, { requiredReviewerRole: "provincial_admin" }); const s2 = farmerFor(w2, w2.c1); const id2 = await report(w2, w2.c1, s2); approveReport(w2, id2); const l2 = ledgerOf(w2, id2)[0]!;
  assert.equal(code(() => reviewReward(w2.d, w2.rv, l2.id, { action: "approve", reason: "Peran kurang cukup" })), "ROLE_NOT_SUFFICIENT"); assert.equal(reviewReward(w2.d, w2.pa, l2.id, { action: "approve", reason: "Admin provinsi mengesahkan" }).approvalStatus, "approved");
});
test("ledger tidak dapat diubah diam-diam: record disahkan immutable; tidak dapat dihapus; inti tidak dapat diubah", async () => {
  const w = await makeWorld(); demoRule(w); const s = farmerFor(w, w.c1); const id = await report(w, w.c1, s); approveReport(w, id); const l = ledgerOf(w, id)[0]!;
  assert.throws(() => q.run(w.d.db, "UPDATE reward_ledger SET amount_idr = 999999 WHERE id = ?", l.id), /inti ledger/);
  assert.throws(() => q.run(w.d.db, "DELETE FROM reward_ledger WHERE id = ?", l.id), /tidak boleh dihapus/);
  reviewReward(w.d, w.rv, l.id, { action: "approve", reason: "Sesuai aturan demo" });
  assert.throws(() => q.run(w.d.db, "UPDATE reward_ledger SET approval_status = 'rejected' WHERE id = ?", l.id), /disahkan tidak boleh diubah/);
  assert.throws(() => q.run(w.d.db, "UPDATE reward_ledger SET reason = 'diam-diam' WHERE id = ?", l.id));
});
test("koreksi lewat reversal (negatif) & penyesuaian; satu reversal per entri; saldo = jumlah record", async () => {
  const w = await makeWorld(); demoRule(w); const s = farmerFor(w, w.c1); const id = await report(w, w.c1, s); approveReport(w, id); const l = ledgerOf(w, id)[0]!;
  assert.equal(code(() => reverseReward(w.d, w.rv, l.id, { reason: "Belum disahkan" })), "ROLE_NOT_SUFFICIENT");
  assert.equal(code(() => reverseReward(w.d, w.pa, l.id, { reason: "Belum disahkan" })), "INVALID_TRANSITION");
  reviewReward(w.d, w.rv, l.id, { action: "approve", reason: "Sesuai aturan demo" });
  const rev = reverseReward(w.d, w.pa, l.id, { reason: "Ditemukan kesalahan data" }); assert.equal(rev.entryType, "reversal"); assert.equal(rev.amountIdr, -25000); assert.equal(rev.reversesId, l.id); assert.equal(rev.approvalStatus, "approved");
  assert.equal(code(() => reverseReward(w.d, w.sa, l.id, { reason: "Dua kali membalik" })), "ALREADY_REVERSED"); assert.throws(() => q.run(w.d.db, "INSERT INTO reward_ledger(id,companion_id,farmer_id,report_id,rule_id,entry_type,amount_idr,eligibility_status,review_status,approval_status,period,reason,reverses_id,created_at) VALUES ('r2',?,?,?,?,'reversal',-1,'x','x','approved','p','r',?,'t')", w.c1.id, s.f.id, id, l.ruleId, l.id), /UNIQUE/);
  const adj = adjustReward(w.d, w.sa, l.id, { amountIdr: 5000, reason: "Penyesuaian selisih" }); assert.equal(adj.entryType, "adjustment");
  const all = listLedger(w.d, w.sa, { reportId: id }); assert.equal(all.items.length, 3); assert.equal(all.totals.approvedIdr, 25000 - 25000 + 5000);
  assert.equal(q.one<{ amount_idr: number }>(w.d.db, "SELECT amount_idr FROM reward_ledger WHERE id = ?", l.id)!.amount_idr, 25000, "record asli tidak berubah");
});
test("eskalasi: reviewer tidak dapat memutuskan laporan eskalasi; admin provinsi dapat", async () => {
  const w = await makeWorld(); demoRule(w); const s = farmerFor(w, w.c1); const id = await report(w, w.c1, s);
  const v = A.getReport(w.d, w.rv, id); reviewReport(w.d, w.rv, id, { action: "escalate", reason: "Perlu keputusan admin", expectedVersion: v.version });
  const v2 = A.getReport(w.d, w.rv, id); assert.equal(code(() => reviewReport(w.d, w.rv, id, { action: "approve", reason: "Mencoba menyetujui", expectedVersion: v2.version })), "ROLE_NOT_SUFFICIENT");
  reviewReport(w.d, w.pa, id, { action: "approve", reason: "Admin menyetujui eskalasi", expectedVersion: v2.version }); assert.equal(ledgerOf(w, id).length, 1);
});
test("tolak laporan: status & keputusan tercatat, tidak ada reward, tidak dapat dikoreksi; laporan yang sudah disahkan tidak dapat ditolak", async () => {
  const w = await makeWorld(); demoRule(w); const s = farmerFor(w, w.c1); const id = await report(w, w.c1, s);
  const v = A.getReport(w.d, w.rv, id); const out = reviewReport(w.d, w.rv, id, { action: "reject", reason: "Tidak memenuhi syarat program", expectedVersion: v.version });
  assert.equal(q.one<{ review_status: string }>(w.d.db, "SELECT review_status FROM activity_reports WHERE id = ?", id)!.review_status, "rejected"); assert.equal(out.version, v.version + 1);
  const d = reviewDetail(w.d, w.rv, id).decisions[0]!; assert.deepEqual([d.action, d.prevStatus, d.newStatus, d.reason], ["report-reject", "pending", "rejected", "Tidak memenuhi syarat program"]);
  assert.equal(ledgerOf(w, id).length, 0);
  const cur = A.getReport(w.d, w.c1, id); assert.equal(code(() => A.correctReport(w.d, w.c1, id, { expectedVersion: cur.version, reason: "Mencoba memperbaiki", changes: { title: "Judul diperbaiki lagi" } })), "REPORT_LOCKED");
  assert.equal(code(() => reviewReport(w.d, w.rv, id, { action: "approve", reason: "Menyetujui setelah ditolak", expectedVersion: cur.version })), "INVALID_TRANSITION");
  const w2 = await makeWorld(); demoRule(w2); const s2 = farmerFor(w2, w2.c1); const id2 = await report(w2, w2.c1, s2); approveReport(w2, id2);
  assert.equal(code(() => reviewReport(w2.d, w2.rv, id2, { action: "reject", reason: "Menolak setelah disahkan", expectedVersion: A.getReport(w2.d, w2.sa, id2).version })), "INVALID_TRANSITION");
});
test("tinjauan laporan: alasan wajib, versi usang → konflik, di luar cakupan → 404, pendamping/ditolak → 403, tidak dapat meninjau laporan sendiri", async () => {
  const w = await makeWorld(); demoRule(w); const s = farmerFor(w, w.c1); const id = await report(w, w.c1, s); const v = A.getReport(w.d, w.rv, id);
  assert.equal(code(() => reviewReport(w.d, w.rv, id, { action: "approve", reason: "", expectedVersion: v.version })), "VALIDATION");
  assert.equal(code(() => reviewReport(w.d, w.rv, id, { action: "approve", reason: "Alasan cukup", expectedVersion: v.version - 1 })), "VERSION_CONFLICT");
  assert.equal(code(() => reviewReport(w.d, w.rv2, id, { action: "approve", reason: "Alasan cukup", expectedVersion: v.version })), "NOT_FOUND");
  assert.equal(code(() => reviewReport(w.d, w.c1, id, { action: "approve", reason: "Alasan cukup", expectedVersion: v.version })), "FORBIDDEN");
  assert.equal(code(() => reviewReport(w.d, w.rv, id, { action: "terserah", reason: "Alasan cukup", expectedVersion: v.version })), "VALIDATION");
  const r = reviewReport(w.d, w.rv, id, { action: "request-correction", reason: "Foto kurang jelas", expectedVersion: v.version }); assert.equal(r.status, "needs-correction");
  assert.equal(reviewDetail(w.d, w.rv, id).decisions[0]!.action, "report-request-correction");
});
test("rantai audit: setiap keputusan tercatat; rantai hash utuh; manipulasi terdeteksi; append-only", async () => {
  const w = await makeWorld(); demoRule(w); const s = farmerFor(w, w.c1); const id = await report(w, w.c1, s); approveReport(w, id); const l = ledgerOf(w, id)[0]!; reviewReward(w.d, w.rv, l.id, { action: "approve", reason: "Sesuai aturan demo" });
  const acts = q.all<{ action: string }>(w.d.db, "SELECT action FROM audit_logs").map((x) => x.action);
  for (const a of ["report.create", "attachment.add", "report.submit", "evidence.assess", "ai.job.succeeded", "reward.eligibility", "review.report_approve", "ledger.create", "reward.approve", "rule.create"]) assert.ok(acts.includes(a), `audit hilang: ${a}`);
  assert.equal(verifyAuditChain(w.d.db), null);
  assert.throws(() => q.run(w.d.db, "UPDATE audit_logs SET action = 'x' WHERE seq = 1"), /append-only/); assert.throws(() => q.run(w.d.db, "DELETE FROM audit_logs WHERE seq = 1"), /append-only/);
  w.d.db.exec("DROP TRIGGER trg_audit_no_update"); q.run(w.d.db, "UPDATE audit_logs SET detail_json = '{\"x\":1}' WHERE seq = 3"); assert.equal(verifyAuditChain(w.d.db), 3, "manipulasi terdeteksi pada seq yang diubah");
});
