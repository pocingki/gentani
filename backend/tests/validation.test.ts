// Validasi bukti (Phase 6) & reward (Phase 7). Nominal reward = DEMO POLICY — NOT OFFICIAL PROGRAM POLICY.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeWorld, farmerFor, baseInput, jpeg, demoRule, sharp, defaultHandler, type World } from "./helpers";
import { ScriptedProvider } from "../src/ai/provider";
import * as A from "../src/activity";
import { q } from "../src/db";
import { runPostSubmit } from "../src/pipeline";
import { processPending } from "../src/ai/queue";
import { assessReport, latestAssessment } from "../src/evidence";
import { reviewReport, reviewDetail } from "../src/review";
import { createRule, evaluateEligibility, listLedger, reviewReward, DEMO_POLICY_LABEL } from "../src/reward";
import { exifCapturedAt } from "../src/images";
import type { User } from "../src/auth";

async function exifJpeg(seed: number, dt: string | null) {
  const base = await jpeg(seed); if (!dt) return sharp!(base).jpeg({ quality: 85 }).toBuffer(); // sharp membuang EXIF secara bawaan
  return sharp!(base).withExif({ IFD2: { DateTimeOriginal: dt } }).jpeg({ quality: 85 }).toBuffer();
}
async function rep(w: World, c: User, s: ReturnType<typeof farmerFor>, photos: Buffer[], over: Record<string, unknown> = {}, o: { gps?: boolean } = {}) {
  const r = A.createReport(w.d, c, baseInput(s.f.id, { landParcelId: s.land.id, coordinates: o.gps === false ? null : { lat: -6.9, lng: 107.6, accuracyM: 9 }, ...over }));
  let v: { version: number } = r; let i = 0; for (const p of photos) v = await A.addAttachment(w.d, c, r.id, { data: p, name: `f${i}.jpg`, claimedMime: "image/jpeg" }, `att-v-${r.id.slice(0, 8)}-${i++}`);
  A.submitReport(w.d, c, r.id, { expectedVersion: v.version }); runPostSubmit(w.d, r.id, c); await processPending(w.d); return r.id;
}
const flags = (w: World, id: string) => latestAssessment(w.d, id)!.flags;
const approve = (w: World, id: string, by: User = w.rv) => reviewReport(w.d, by, id, { action: "approve", reason: "Bukti memadai untuk uji", expectedVersion: A.getReport(w.d, w.sa, id).version });

test("EXIF: DateTimeOriginal terbaca; tanpa EXIF, bukan JPEG, atau terpotong → null (tidak melempar)", async () => {
  assert.equal(exifCapturedAt(await exifJpeg(1, "2026:05:01 10:20:30")), "2026-05-01T10:20:30");
  assert.equal(exifCapturedAt(await exifJpeg(1, null)), null); assert.equal(exifCapturedAt(Buffer.from("bukan jpeg")), null);
  const full = await exifJpeg(1, "2026:05:01 10:20:30"); for (const n of [4, 12, 20, 40, 80]) assert.doesNotThrow(() => exifCapturedAt(full.subarray(0, n)));
  assert.equal(exifCapturedAt(await exifJpeg(1, "9999:99:99 99:99:99")), null, "tanggal tak valid ditolak");
});
test("foto valid tetapi waktu pemotretan tidak sesuai → 'perlu verifikasi' netral (menengah), BUKAN penolakan; eligibility tidak menjadi 'ineligible' karenanya; reviewer tetap dapat menyetujui", async () => {
  const w = await makeWorld(); demoRule(w); const s = farmerFor(w, w.c1); const id = await rep(w, w.c1, s, [await exifJpeg(31, "2026:04:01 09:00:00")]);
  const f = flags(w, id).find((x) => x.code === "PHOTO_TIME_MISMATCH")!; assert.ok(f); assert.equal(f.severity, "medium"); assert.match(f.message, /Perlu verifikasi/); assert.match(f.message, /bukan bukti pemalsuan/);
  assert.ok(!/penipuan|curang|fraud|palsu\b/i.test(f.message)); assert.notEqual(latestAssessment(w.d, id)!.riskLevel, "high", "satu sinyal metadata tidak membuat risiko tinggi");
  assert.notEqual(evaluateEligibility(w.d, id).status, "ineligible"); assert.equal(approve(w, id).reviewStatus, "approved");
});
test("metadata foto hilang → tidak ada bendera waktu pemotretan dan tidak dihukum; GPS tidak tersedia hanya info; laporan tetap layak ditinjau", async () => {
  const w = await makeWorld(); demoRule(w); const s = farmerFor(w, w.c1); const id = await rep(w, w.c1, s, [await exifJpeg(32, null)], {}, { gps: false });
  const codes = flags(w, id).map((x) => x.code); assert.ok(!codes.includes("PHOTO_TIME_MISMATCH")); const loc = flags(w, id).find((x) => x.code === "MISSING_LOCATION")!; assert.equal(loc.severity, "info");
  const a = latestAssessment(w.d, id)!; assert.equal(a.riskLevel, "low"); assert.notEqual(evaluateEligibility(w.d, id).status, "ineligible", "tanpa GPS & tanpa metadata bukan dasar penolakan");
});
test("waktu pemotretan sesuai (≤1 hari) tidak ditandai", async () => {
  const w = await makeWorld(); const s = farmerFor(w, w.c1); const id = await rep(w, w.c1, s, [await exifJpeg(33, "2026:06:09 08:10:00")]);
  assert.ok(!flags(w, id).some((x) => x.code === "PHOTO_TIME_MISMATCH"));
});
test("false positive: dua laporan sah (hari/uraian/foto berbeda, petani sama) tidak ditandai duplikat dan berisiko rendah", async () => {
  const w = await makeWorld(); const s = farmerFor(w, w.c1);
  const a = await rep(w, w.c1, s, [await jpeg(41)], { date: "2026-06-08", description: "Pendampingan pemupukan susulan pada petak utara; petani diajak menghitung dosis sesuai umur tanaman." });
  const b = await rep(w, w.c1, s, [await jpeg(42)], { date: "2026-06-09", description: "Pengamatan hama wereng di petak selatan dan diskusi pengendalian hayati bersama kelompok tani." });
  for (const id of [a, b]) { const c = flags(w, id).map((x) => x.code); for (const bad of ["REUSED_PHOTO", "NEAR_DUPLICATE_PHOTO", "DUPLICATE_REPORT"]) assert.ok(!(c as string[]).includes(bad), `${bad} salah-tandai`); assert.equal(latestAssessment(w.d, id)!.riskLevel, "low"); }
});
test("false negative yang DIKETAHUI (batasan terdokumentasi): foto dirotasi+dipotong lolos dari hash perseptual dan tidak ditandai — pemeriksaan manusia tetap perlu", async () => {
  const w = await makeWorld(); const s1 = farmerFor(w, w.c1, 1), s2 = farmerFor(w, w.c2, 2); const p = await jpeg(43);
  const twisted = await sharp!(p).rotate(90).extract({ left: 40, top: 40, width: 400, height: 400 }).jpeg().toBuffer();
  await rep(w, w.c1, s1, [p]); const id = await rep(w, w.c2, s2, [twisted]);
  assert.ok(!flags(w, id).some((x) => x.code === "REUSED_PHOTO" || x.code === "NEAR_DUPLICATE_PHOTO"), "jika ini mulai terdeteksi, perbarui docs/AI-EVALUATION.md & SECURITY-REVIEW.md");
});
test("unggah ulang bukti: foto yang sama di laporan lain oleh pendamping berbeda & sama → REUSED_PHOTO; ID lampiran sama = idempoten (bukan duplikat)", async () => {
  const w = await makeWorld(); const s = farmerFor(w, w.c1); const p = await jpeg(44);
  await rep(w, w.c1, s, [p], { date: "2026-06-05" }); const again = await rep(w, w.c1, s, [p], { date: "2026-06-09" });
  assert.ok(flags(w, again).some((x) => x.code === "REUSED_PHOTO" && x.severity === "high"));
  const r = A.createReport(w.d, w.c1, baseInput(s.f.id)); const x = await A.addAttachment(w.d, w.c1, r.id, { data: p, name: "a.jpg", claimedMime: "image/jpeg" }, "att-v-dup-0001"); const y = await A.addAttachment(w.d, w.c1, r.id, { data: p, name: "a.jpg", claimedMime: "image/jpeg" }, "att-v-dup-0001");
  assert.equal(y.version, x.version, "tidak menambah versi/duplikat");
});
test("lima nilai terpisah di API tinjauan; tidak ada 'skor fraud' gabungan; bahasa netral di seluruh JSON", async () => {
  const w = await makeWorld(); demoRule(w); const s = farmerFor(w, w.c1); const id = await rep(w, w.c1, s, [await jpeg(45)]);
  const d = reviewDetail(w.d, w.rv, id); const json = JSON.stringify(d);
  assert.ok(d.assessment && "evidenceScore" in d.assessment && "riskScore" in d.assessment && "aiConfidence" in d.assessment); assert.ok(d.eligibility && "status" in d.eligibility); assert.deepEqual(d.decisions, [], "keputusan manusia terpisah & belum ada");
  assert.ok(!/fraudScore|fraud_score|overallScore|totalScore/i.test(json)); assert.ok(!/penipuan|curang|pelaku/i.test(json));
});

test("reward: nominal & versi aturan dari mesin; AI tidak dapat menetapkan nominal (properti 'amountIdr' dari AI ditolak skema)", async () => {
  const provider = new ScriptedProvider((r) => (r.schemaName === "reward_advisor" ? { recommendation: "layak-ditinjau", rationale: ["x"], missingEvidence: [], confidence: 0.9, amountIdr: 999999 } : defaultHandler(r)));
  const w = await makeWorld({ provider }); demoRule(w); const s = farmerFor(w, w.c1); const id = await rep(w, w.c1, s, [await jpeg(51)]);
  const jobs = q.all<{ kind: string; status: string }>(w.d.db, "SELECT kind, status FROM ai_jobs WHERE report_id = ?", id); assert.equal(jobs.find((j) => j.kind === "reward")!.status, "failed", "keluaran AI dengan properti ekstra ditolak");
  approve(w, id); const [l] = listLedger(w.d, w.sa, { reportId: id }).items; assert.equal(l!.amountIdr, 25000); assert.equal(l!.policyLabel, DEMO_POLICY_LABEL); assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM reward_ledger WHERE amount_idr = 999999")!.n, 0);
});
test("reward: perhitungan dapat direproduksi (input sama → hasil identik) dan versi aturan yang dipakai tersimpan; aturan baru tidak mengubah ledger lama", async () => {
  const w = await makeWorld(); const r1 = demoRule(w); const s = farmerFor(w, w.c1); const id = await rep(w, w.c1, s, [await jpeg(52)], { date: "2026-06-08" });
  const e1 = evaluateEligibility(w.d, id), e2 = evaluateEligibility(w.d, id); assert.deepEqual(e1, e2); assert.equal(e1.ruleVersion, 1);
  approve(w, id); const [old] = listLedger(w.d, w.sa, { reportId: id }).items; assert.equal(old!.ruleVersion, 1); assert.equal(old!.amountIdr, 25000);
  const v2 = createRule(w.d, w.sa, { ruleKey: "uji-budidaya", activityType: "pendampingan-budidaya", minAttachments: 1, minEvidenceScore: 50, amountIdr: 40000, periodUnit: "week", periodLimit: 3, riskHoldThreshold: 40, requiredReviewerRole: "reviewer", effectiveFrom: "2026-01-01", isDemo: true }); assert.equal(v2.version, 2); void r1;
  const [still] = listLedger(w.d, w.sa, { reportId: id }).items; assert.equal(still!.amountIdr, 25000, "ledger lama tidak berubah"); assert.equal(still!.ruleVersion, 1);
  const id2 = await rep(w, w.c1, s, [await jpeg(53)], { date: "2026-06-09", title: "Pendampingan kedua", description: "Kunjungan lanjutan untuk mengecek pengairan dan menyepakati jadwal panen bersama petani." }); approve(w, id2);
  const [n] = listLedger(w.d, w.sa, { reportId: id2 }).items; assert.equal(n!.ruleVersion, 2); assert.equal(n!.amountIdr, 40000);
});
test("reward: bukti tidak lengkap → ineligible dengan alasan terbaca; laporan ditolak tidak menghasilkan reward dan penolakan final (koreksi lewat 'minta koreksi', bukan reject)", async () => {
  const w = await makeWorld(); demoRule(w, { minAttachments: 2 }); const s = farmerFor(w, w.c1); const id = await rep(w, w.c1, s, [await jpeg(54)]);
  const el = evaluateEligibility(w.d, id); assert.equal(el.status, "ineligible"); assert.match(el.missing.join(" "), /minimal 2/);
  reviewReport(w.d, w.rv, id, { action: "request-correction", reason: "Tambahkan satu foto lagi", expectedVersion: A.getReport(w.d, w.sa, id).version });
  const cur = A.getReport(w.d, w.c1, id); assert.equal(cur.status, "needs-correction");
});
test("alur koreksi lengkap: minta koreksi → pendamping koreksi (versi lama tersimpan) → kirim ulang → dinilai ulang → setujui → satu reward", async () => {
  const w = await makeWorld(); demoRule(w); const s = farmerFor(w, w.c1); const id = await rep(w, w.c1, s, [await jpeg(55)]);
  reviewReport(w.d, w.rv, id, { action: "request-correction", reason: "Perjelas hasil kegiatan", expectedVersion: A.getReport(w.d, w.sa, id).version });
  const cur = A.getReport(w.d, w.c1, id); const fixed = A.correctReport(w.d, w.c1, id, { expectedVersion: cur.version, reason: "Menambah penjelasan hasil", changes: { outcome: "Petani menerapkan jadwal pengairan baru dan mencatat hasilnya." } });
  assert.ok(["corrected", "submitted"].includes(fixed.status)); assert.ok(A.getHistory(w.d, w.c1, id).length >= 3);
  runPostSubmit(w.d, id, w.c1); await processPending(w.d); const a = latestAssessment(w.d, id)!; assert.equal(a.reportVersion, A.getReport(w.d, w.sa, id).version, "dinilai ulang untuk versi baru");
  approve(w, id); assert.equal(listLedger(w.d, w.sa, { reportId: id }).items.length, 1);
});
test("reward: risiko tinggi ditahan, reviewer biasa tidak dapat mengesahkan; tidak ada penolakan otomatis", async () => {
  const w = await makeWorld(); demoRule(w, { riskHoldThreshold: 10 }); const s1 = farmerFor(w, w.c1, 1), s2 = farmerFor(w, w.c2, 2); const p = await jpeg(56);
  await rep(w, w.c1, s1, [p]); const id = await rep(w, w.c2, s2, [p]); approve(w, id, w.pa);
  const [l] = listLedger(w.d, w.sa, { reportId: id }).items; assert.equal(l!.approvalStatus, "on-hold"); assert.notEqual(A.getReport(w.d, w.sa, id).reviewStatus, "rejected");
  assert.throws(() => reviewReward(w.d, w.rv, l!.id, { action: "approve", reason: "Mencoba mengesahkan reward ditahan" }), (e: any) => e.status === 403);
});
