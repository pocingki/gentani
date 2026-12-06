// REWARD KONTRIBUSI pemuda pendamping (keputusan pemilik 2026-12-06): pendaftaran petani, pengukuran lahan, unit usaha.
// Nominal per jenis dari Super Admin (tanpa nominal bawaan); syarat foto kamera aplikasi; pengesahan manusia; reversal. Data sintetis.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeWorld, farmerFor, jpeg, sharp, q, type World } from "./helpers";
import * as CR from "../src/contributions";
import * as L from "../src/lands";
import { setVerification } from "../src/farmers";
import type { HttpError } from "../src/http";

const T = "2026-06-10T07:30:00.000Z";
const cam = { source: "camera", lat: -6.8995, lng: 107.6005, accuracyM: 4, capturedAt: T };
const SQUARE = { type: "Polygon", coordinates: [[[107.6, -6.9], [107.601, -6.9], [107.601, -6.899], [107.6, -6.899], [107.6, -6.9]]] };
const survey = { draftId: "d-cr-1", baseRevision: 0, geometry: SQUARE, method: "gps-keliling", surveyedAt: T, lowAccuracyAcknowledged: true, reason: "", photos: [], areaM2: 1, centroid: [0, 0],
  vertices: SQUARE.coordinates[0]!.slice(0, 4).map(([lng, lat]) => ({ lng, lat, accuracyM: 4, recordedAt: T, lowAccuracy: false })) };
const err = async (f: () => unknown) => { try { await f(); } catch (e) { return e as HttpError; } return null; };
const photo = (w: World, kind: "farmer" | "unit", id: string, seed: number, capture: unknown = cam) => jpeg(seed).then((data) => CR.uploadContributionPhoto(w.d, w.c1, kind, id, { data, name: "f.jpg" }, { id: `ph-${kind}-${seed}`, capture }));
const rewards = (w: World) => q.all<{ kind: string; status: string; amount_idr: number; companion_id: string; entry_type: string; id: string }>(w.d.db, "SELECT * FROM contribution_rewards ORDER BY created_at, rowid");
const setAmt = (w: World, kind: string, amountIdr: number | null) => CR.setContributionAmount(w.d, w.sa, { kind, amountIdr, reference: "SK-UJI-01", reason: "Penetapan nominal uji" });

async function world() { const w = await makeWorld({ env: { REPORT_FIELD_CHECKS: "true" } }); w.clock.t = new Date("2026-06-10T08:00:00Z"); return w; }

test("CONTRIB-AMOUNT: hanya Super Admin; tanpa nominal bawaan; validasi; append-only dengan riwayat", async () => {
  const w = await world();
  assert.deepEqual(CR.contributionAmounts(w.d, w.sa).kinds.map((k) => k.current), [null, null, null], "tidak ada nominal bawaan");
  assert.equal((await err(() => CR.setContributionAmount(w.d, w.pa, { kind: "farmer", amountIdr: 1000, reference: "SK-1", reason: "uji coba" })))?.status, 403);
  assert.equal((await err(() => CR.setContributionAmount(w.d, w.sa, { kind: "farmer", amountIdr: 0, reference: "", reason: "" })))?.status, 422);
  assert.equal((await err(() => CR.setContributionAmount(w.d, w.sa, { kind: "lainnya", amountIdr: 1000, reference: "SK-1", reason: "uji coba" })))?.status, 422);
  setAmt(w, "farmer", 10000); setAmt(w, "farmer", 12000);
  const v = CR.contributionAmounts(w.d, w.rv);
  assert.equal(v.kinds.find((k) => k.kind === "farmer")!.current!.amountIdr, 12000); assert.equal(v.history.length, 2);
  setAmt(w, "farmer", null);
  assert.equal(CR.contributionAmounts(w.d, w.sa).kinds.find((k) => k.kind === "farmer")!.current, null, "dihentikan");
  assert.throws(() => q.run(w.d.db, "UPDATE contribution_reward_amounts SET amount_idr = 1"), /append-only/);
});

test("CONTRIB-PHOTO: hanya jepretan kamera aplikasi (tanpa metadata/EXIF/duplikat ditolak); pendamping lain ditolak", async () => {
  const w = await world(); const s = farmerFor(w, w.c1, 1);
  const up = async (data: Buffer, capture: unknown, id: string, who = w.c1) => CR.uploadContributionPhoto(w.d, who, "farmer", s.f.id, { data, name: "f.jpg" }, { id, capture });
  assert.equal((await err(async () => up(await jpeg(1), null, "p1")))?.code, "CAMERA_PHOTO_REQUIRED");
  const exif = await sharp!(await jpeg(2)).withMetadata({ exif: { IFD0: { Make: "Galeri" } } }).jpeg().toBuffer();
  assert.equal((await err(() => up(exif, cam, "p2")))?.code, "CAMERA_PHOTO_REQUIRED");
  assert.equal((await err(async () => up(await jpeg(3), cam, "p3", w.c2)))?.status, 404, "pendamping lain: petani tidak terlihat");
  const ok = await up(await jpeg(4), cam, "p4"); assert.equal(ok.lat, cam.lat);
  assert.equal((await up(await jpeg(4), cam, "p4")).id, ok.id, "unggah ulang id sama = idempoten");
  assert.equal((await err(async () => up(await jpeg(4), cam, "p5")))?.code, "DUPLICATE_PHOTO");
  assert.equal(CR.listContributionPhotos(w.d, w.rv, "farmer", s.f.id).items.length, 1);
  assert.equal((await CR.contributionPhotoFile(w.d, w.rv, ok.id)).mime, "image/jpeg");
  assert.equal((await err(() => CR.listContributionPhotos(w.d, w.rv2, "farmer", s.f.id)))?.status, 404, "reviewer provinsi lain");
});

test("CONTRIB-REWARD: petani (verifikasi+foto), unit (foto), lahan (verifikasi poligon+foto lahan) → Menunggu; tanpa nominal = tanpa reward", async () => {
  const w = await world(); const s = farmerFor(w, w.c1, 1);
  await photo(w, "farmer", s.f.id, 11);
  setVerification(w.d, w.pa, s.f.id, { status: "terverifikasi", reason: "Data sesuai KTP" });
  assert.equal(rewards(w).length, 0, "belum ada nominal → tidak ada reward");
  // Saat nominal ditetapkan, kontribusi yang SUDAH memenuhi syarat ikut tercatat (pengisian susulan, idempoten).
  const r1 = setAmt(w, "farmer", 10000) as { created: number }; assert.equal(r1.created, 1, "petani 1 tercatat susulan");
  setAmt(w, "unit", 15000); setAmt(w, "land", 20000);
  assert.deepEqual(rewards(w).map((r) => [r.kind, r.status, r.amount_idr]), [["farmer", "pending", 10000]], "unit/lahan petani 1 belum berfoto kamera");
  assert.equal(CR.backfillContributionRewards(w.d), 0, "idempoten");
  const s2 = farmerFor(w, w.c1, 2);
  setVerification(w.d, w.pa, s2.f.id, { status: "terverifikasi", reason: "Data sesuai KTP" });
  assert.equal(rewards(w).length, 1, "terverifikasi tanpa foto kamera → belum");
  // pendamping melihat kontribusinya yang belum menghasilkan reward + syarat yang kurang
  const out = CR.outstandingContributions(w.d, w.c1).items;
  assert.ok(out.some((o) => o.sourceId === s2.f.id && /foto kamera/.test(o.missing)), "petani 2: kurang foto");
  assert.ok(out.some((o) => o.sourceId === s.land.id && /belum diukur/.test(o.missing)), "lahan 1: belum diukur");
  assert.ok(!out.some((o) => o.sourceId === s.f.id), "petani 1 sudah tercatat");
  assert.deepEqual(CR.outstandingContributions(w.d, w.c2).items.filter((o) => [s.f.id, s2.f.id].includes(o.sourceId)), [], "hanya milik sendiri");
  await photo(w, "farmer", s2.f.id, 12);
  await photo(w, "unit", s2.unit.id, 13);
  L.startSurvey(w.d, w.c1, s2.land.id); L.submitSurvey(w.d, w.c1, s2.land.id, survey);
  assert.equal((await err(async () => L.uploadLandPhoto(w.d, w.c1, s2.land.id, { data: await jpeg(14), name: "l.jpg" }, { id: "lp-1", category: "pendukung" })))?.code, "CAMERA_PHOTO_REQUIRED", "foto lahan dari galeri ditolak");
  await L.uploadLandPhoto(w.d, w.c1, s2.land.id, { data: await jpeg(15), name: "l.jpg" }, { id: "lp-2", category: "pendukung", capture: cam });
  assert.deepEqual(rewards(w).map((r) => r.kind).sort(), ["farmer", "farmer", "unit"], "lahan belum diverifikasi");
  assert.equal((await err(() => L.reviewLand(w.d, w.c1, s2.land.id, { decision: "approve" })))?.status, 403);
  L.reviewLand(w.d, w.rv, s2.land.id, { decision: "approve" });
  const all = rewards(w);
  assert.deepEqual(all.map((r) => [r.kind, r.status, r.amount_idr, r.companion_id]).sort(), [["farmer", "pending", 10000, w.c1.id], ["farmer", "pending", 10000, w.c1.id], ["land", "pending", 20000, w.c1.id], ["unit", "pending", 15000, w.c1.id]]);
  // idempoten: foto tambahan tidak membuat reward kedua
  await photo(w, "unit", s2.unit.id, 16); assert.equal(rewards(w).length, 4);
  // perubahan nominal tidak mengubah reward yang sudah tercatat
  setAmt(w, "farmer", 99000); assert.ok(rewards(w).filter((r) => r.kind === "farmer").every((r) => r.amount_idr === 10000));
});

test("CONTRIB-DECIDE: manusia mengesahkan/menolak (bukan miliknya sendiri, dalam wilayahnya); final; reversal hanya Admin Provinsi+; daftar sesuai cakupan", async () => {
  const w = await world(); const s = farmerFor(w, w.c1, 1);
  setAmt(w, "farmer", 10000); setAmt(w, "unit", 15000);
  await photo(w, "farmer", s.f.id, 21); setVerification(w.d, w.pa, s.f.id, { status: "terverifikasi", reason: "Data sesuai KTP" });
  await photo(w, "unit", s.unit.id, 22);
  const [fr, ur] = [rewards(w).find((r) => r.kind === "farmer")!, rewards(w).find((r) => r.kind === "unit")!];
  assert.equal((await err(() => CR.decideContributionReward(w.d, w.c1, fr.id, { action: "approve", reason: "milik sendiri" })))?.status, 403);
  assert.equal((await err(() => CR.decideContributionReward(w.d, w.rv2, fr.id, { action: "approve", reason: "provinsi lain" })))?.status, 404);
  assert.equal((await err(() => CR.decideContributionReward(w.d, w.rv, fr.id, { action: "approve", reason: "" })))?.status, 422);
  assert.equal(CR.decideContributionReward(w.d, w.rv, fr.id, { action: "approve", reason: "Foto & data petani sesuai" }).status, "approved");
  assert.equal(CR.decideContributionReward(w.d, w.rv, ur.id, { action: "reject", reason: "Foto bukan unit usaha" }).status, "rejected");
  assert.equal((await err(() => CR.decideContributionReward(w.d, w.pa, ur.id, { action: "approve", reason: "coba sahkan ulang" })))?.code, "INVALID_TRANSITION", "final");
  assert.equal((await err(() => CR.reverseContributionReward(w.d, w.rv, fr.id, { reason: "salah sahkan" })))?.status, 403);
  const rev = CR.reverseContributionReward(w.d, w.pa, fr.id, { reason: "Petani ternyata ganda" });
  assert.equal(rev.amountIdr, -10000); assert.equal(rev.entryType, "reversal");
  assert.equal((await err(() => CR.reverseContributionReward(w.d, w.pa, fr.id, { reason: "ulang lagi" })))?.code, "ALREADY_REVERSED");
  const own = CR.listContributionRewards(w.d, w.c1, {}); assert.equal(own.total, 3); assert.equal(own.totals.approvedIdr, 0, "10000 - 10000");
  assert.equal(CR.listContributionRewards(w.d, w.c2, {}).total, 0);
  assert.equal(CR.listContributionRewards(w.d, w.rv2, {}).total, 0, "reviewer provinsi lain");
  assert.equal(CR.listContributionRewards(w.d, w.sa, { status: "rejected" }).total, 1);
  // petani yang dibatalkan verifikasinya: reward pending tidak dapat disahkan
  const s3 = farmerFor(w, w.c1, 3); await photo(w, "farmer", s3.f.id, 23); setVerification(w.d, w.pa, s3.f.id, { status: "terverifikasi", reason: "Data sesuai KTP" });
  setVerification(w.d, w.pa, s3.f.id, { status: "ditolak", reason: "NIK tidak cocok" });
  const r3 = rewards(w).find((r) => r.kind === "farmer" && r.status === "pending")!;
  assert.equal((await err(() => CR.decideContributionReward(w.d, w.rv, r3.id, { action: "approve", reason: "sahkan saja" })))?.code, "NOT_ELIGIBLE");
});
