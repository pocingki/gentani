import { test } from "node:test";
import assert from "node:assert/strict";
import { makeWorld, farmerFor, baseInput, jpeg, sharp, type World } from "./helpers";
import * as A from "../src/activity";
import { assessReport, latestAssessment, haversineM, EVIDENCE_CONFIG } from "../src/evidence";
import type { User } from "../src/auth";
import { hamming } from "../src/images";
import { q } from "../src/db";

type S = ReturnType<typeof farmerFor>;
async function submit(w: World, c: User, s: S, over: Record<string, unknown> = {}, photos: Buffer[] = [], opts: { noAssess?: boolean } = {}) {
  const r = A.createReport(w.d, c, baseInput(s.f.id, { landParcelId: s.land.id, coordinates: { lat: -6.9, lng: 107.6, accuracyM: 10 }, ...over }));
  let v = r; let i = 0;
  for (const p of photos) v = await A.addAttachment(w.d, c, r.id, { data: p, name: `f${i}.jpg`, claimedMime: "image/jpeg" }, `att-${r.id.slice(0, 8)}-${i++}`);
  const sub = A.submitReport(w.d, c, r.id, { expectedVersion: v.version });
  return { id: r.id, a: opts.noAssess ? null : assessReport(w.d, r.id), sub };
}
const codes = (a: { flags: { code: string }[] } | null) => a!.flags.map((f) => f.code);

test("foto identik pada laporan lain → REUSED_PHOTO (tinggi) dengan alasan yang dapat dijelaskan", async () => {
  const w = await makeWorld(); const s1 = farmerFor(w, w.c1, 1); const s2 = farmerFor(w, w.c2, 2); const p = await jpeg(1);
  await submit(w, w.c1, s1, {}, [p]); const second = await submit(w, w.c2, s2, {}, [p]);
  const f = second.a!.flags.find((x) => x.code === "REUSED_PHOTO")!;
  assert.equal(f.severity, "high"); assert.match(f.message, /Perlu verifikasi/); assert.ok((f.detail.matches as unknown[]).length === 1);
  assert.equal(second.a!.riskLevel, second.a!.riskScore >= 50 ? "high" : "medium");
  assert.ok(second.a!.riskScore >= EVIDENCE_CONFIG.flagPoints.high);
});
test("foto sangat mirip (kompresi/ukuran berbeda) → NEAR_DUPLICATE_PHOTO (menengah, tidak menuduh)", async () => {
  if (!sharp) return;
  const w = await makeWorld(); const s1 = farmerFor(w, w.c1, 1); const s2 = farmerFor(w, w.c2, 2); const p = await jpeg(2);
  const variant = await sharp(p).resize(600, 600).jpeg({ quality: 55 }).toBuffer(); assert.notDeepEqual(p, variant);
  await submit(w, w.c1, s1, {}, [p]); const second = await submit(w, w.c2, s2, {}, [variant]);
  assert.ok(codes(second.a).includes("NEAR_DUPLICATE_PHOTO"), JSON.stringify(second.a!.flags.map((f) => [f.code, f.detail])));
  assert.ok(!codes(second.a).includes("REUSED_PHOTO"));
  const m = second.a!.flags.find((x) => x.code === "NEAR_DUPLICATE_PHOTO")!; assert.match(m.message, /bukan bukti pemalsuan/); assert.ok(((m.detail.matches as { distance: number }[])[0]!).distance <= EVIDENCE_CONFIG.nearDuplicateHamming);
});
test("foto berbeda tidak ditandai; hamming dasar", async () => {
  const w = await makeWorld(); const s1 = farmerFor(w, w.c1, 1); const s2 = farmerFor(w, w.c2, 2);
  await submit(w, w.c1, s1, {}, [await jpeg(1)]); const second = await submit(w, w.c2, s2, {}, [await jpeg(7)]);
  assert.ok(!codes(second.a).some((c) => c === "REUSED_PHOTO" || c === "NEAR_DUPLICATE_PHOTO"), JSON.stringify(codes(second.a)));
  assert.equal(hamming("0000000000000000", "ffffffffffffffff"), 64); assert.equal(hamming("f0f0f0f0f0f0f0f0", "f0f0f0f0f0f0f0f1"), 1);
});
test("berkas yang sama dilampirkan dua kali dalam satu laporan → ditandai", async () => {
  const w = await makeWorld(); const s = farmerFor(w, w.c1); const p = await jpeg(3);
  const r = await submit(w, w.c1, s, {}, [p, p]); assert.ok(r.a!.flags.some((f) => f.code === "REUSED_PHOTO" && f.detail.withinReport));
});
test("laporan duplikat: isi sama → tinggi; petani+tipe+tanggal sama → menengah", async () => {
  const w = await makeWorld(); const s = farmerFor(w, w.c1);
  await submit(w, w.c1, s, {}, [await jpeg(1)]);
  const same = await submit(w, w.c1, s, {}, [await jpeg(2)]); const f = same.a!.flags.find((x) => x.code === "DUPLICATE_REPORT")!; assert.equal(f.severity, "high");
  const w2 = await makeWorld(); const s2 = farmerFor(w2, w2.c1);
  await submit(w2, w2.c1, s2, {}, [await jpeg(1)]);
  const diffText = await submit(w2, w2.c1, s2, { title: "Judul berbeda sama sekali", description: "Uraian yang benar-benar berbeda tentang kegiatan lain di lahan yang sama." }, [await jpeg(4)]);
  assert.equal(diffText.a!.flags.find((x) => x.code === "DUPLICATE_REPORT")!.severity, "medium");
});
test("GPS jauh dari titik lahan → SUSPICIOUS_LOCATION netral; GPS dekat → tidak; GPS bukan bukti mutlak", async () => {
  const w = await makeWorld(); const s = farmerFor(w, w.c1);
  const far = await submit(w, w.c1, s, { coordinates: { lat: -7.6, lng: 108.9, accuracyM: 8 } }, [await jpeg(1)]);
  const f = far.a!.flags.find((x) => x.code === "SUSPICIOUS_LOCATION")!; assert.equal(f.severity, "medium"); assert.match(f.message, /GPS bukan bukti mutlak/); assert.ok((f.detail.distanceM as number) > EVIDENCE_CONFIG.maxLandDistanceM);
  const w2 = await makeWorld(); const s2 = farmerFor(w2, w2.c1);
  const near = await submit(w2, w2.c1, s2, { coordinates: { lat: -6.9005, lng: 107.6005, accuracyM: 8 } }, [await jpeg(1)]);
  assert.ok(!codes(near.a).includes("SUSPICIOUS_LOCATION")); assert.ok(near.a!.factors.find((x) => x.key === "location")!.score! >= 0.9);
  assert.ok(Math.abs(haversineM({ lat: 0, lng: 0 }, { lat: 0, lng: 1 }) - 111195) < 200);
});
test("tanpa koordinat → MISSING_LOCATION (info); tanpa dokumentasi pada tipe wajib → MISSING_EVIDENCE", async () => {
  const w = await makeWorld(); const s = farmerFor(w, w.c1);
  const r = A.createReport(w.d, w.c1, baseInput(s.f.id, { type: "pemupukan", landParcelId: s.land.id })); A.submitReport(w.d, w.c1, r.id, { expectedVersion: 1 });
  const a = assessReport(w.d, r.id); assert.ok(codes(a).includes("MISSING_LOCATION"));
  const w2 = await makeWorld(); const s2 = farmerFor(w2, w2.c1);
  const r2 = A.createReport(w2.d, w2.c1, baseInput(s2.f.id, { type: "penanaman", landParcelId: s2.land.id })); // draf boleh tanpa dokumentasi
  const a2 = assessReport(w2.d, r2.id); assert.ok(codes(a2).includes("MISSING_EVIDENCE")); assert.equal(a2.factors.find((x) => x.key === "documentation")!.score, 0);
});
test("resolusi rendah → LOW_QUALITY_EVIDENCE; tanggal jauh sebelum kirim → SUSPICIOUS_TIMESTAMP", async () => {
  const w = await makeWorld(); const s = farmerFor(w, w.c1);
  const small = await sharp!({ create: { width: 200, height: 150, channels: 3, background: { r: 90, g: 120, b: 60 } } }).jpeg().toBuffer();
  const a = await submit(w, w.c1, s, { date: "2026-05-01" }, [small]);
  assert.ok(codes(a.a).includes("LOW_QUALITY_EVIDENCE")); assert.ok(codes(a.a).includes("SUSPICIOUS_TIMESTAMP"));
});
test("jadwal tumpang tindih & frekuensi tidak biasa", async () => {
  const w = await makeWorld(); const s1 = farmerFor(w, w.c1, 1); const s2 = farmerFor(w, w.c1, 2);
  await submit(w, w.c1, s1, {}, [await jpeg(1)]); const o = await submit(w, w.c1, s2, { title: "Kegiatan lain di waktu sama", description: "Uraian kegiatan yang berbeda tetapi pada jam yang tumpang tindih." }, [await jpeg(8)]);
  assert.ok(codes(o.a).includes("OVERLAPPING_SCHEDULE"));
  const w2 = await makeWorld(); const s = farmerFor(w2, w2.c1); let last = null as ReturnType<typeof assessReport> | null;
  for (let i = 0; i < EVIDENCE_CONFIG.maxReportsPerCompanionPerDay + 1; i++) last = (await submit(w2, w2.c1, s, { startTime: `${String(6 + i).padStart(2, "0")}:00`, endTime: `${String(6 + i).padStart(2, "0")}:30`, title: `Kegiatan nomor ${i} hari ini`, description: `Uraian kegiatan nomor ${i} yang unik dan cukup panjang untuk validasi.` }, [await jpeg(20 + i)])).a;
  assert.ok(codes(last).includes("FREQUENCY_ANOMALY"));
});
test("skor: empat nilai terpisah; bobot faktor berjumlah 1; skor risiko = poin bendera; level sesuai ambang", async () => {
  const w = await makeWorld(); const s = farmerFor(w, w.c1);
  const a = (await submit(w, w.c1, s, {}, [await jpeg(1)])).a!;
  assert.equal(Math.round(a.factors.reduce((x, f) => x + f.weight, 0) * 100) / 100, 1);
  const pts = a.flags.reduce((x, f) => x + EVIDENCE_CONFIG.flagPoints[f.severity], 0); assert.equal(a.riskScore, Math.min(100, pts));
  assert.ok(a.evidenceScore >= 0 && a.evidenceScore <= 100); assert.equal(a.aiConfidence, null, "tanpa AI, keyakinan AI tidak dikarang");
  for (const f of a.factors) assert.ok(f.label && f.note, "setiap faktor dapat dijelaskan");
  assert.equal(a.riskLevel, a.riskScore >= 50 ? "high" : a.riskScore >= 20 ? "medium" : "low");
  const stored = latestAssessment(w.d, a.reportId)!; assert.equal(stored.evidenceScore, a.evidenceScore); assert.equal(stored.flags.length, a.flags.length);
});
test("bahasa bendera netral: tidak memuat tuduhan (penipuan/palsu/curang/fraud)", async () => {
  const w = await makeWorld(); const s1 = farmerFor(w, w.c1, 1); const s2 = farmerFor(w, w.c2, 2); const p = await jpeg(1);
  await submit(w, w.c1, s1, {}, [p]); const a = (await submit(w, w.c2, s2, { coordinates: { lat: -8, lng: 110, accuracyM: 5 }, date: "2026-04-01" }, [p])).a!;
  assert.ok(a.flags.length >= 3);
  for (const f of a.flags) { assert.doesNotMatch(f.message, /penipu|palsu|curang|fraud|bohong|manipulasi/i); assert.ok(f.message.length > 20); }
});
test("penilaian ulang menyimpan riwayat (tidak menimpa)", async () => {
  const w = await makeWorld(); const s = farmerFor(w, w.c1); const x = await submit(w, w.c1, s, {}, [await jpeg(1)]);
  assessReport(w.d, x.id); assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM evidence_assessments WHERE report_id = ?", x.id)!.n, 2);
});
