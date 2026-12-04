import { test } from "node:test";
import assert from "node:assert/strict";
import { makeWorld, farmerFor, baseInput, jpeg, demoRule } from "./helpers";
import * as A from "../src/activity";
import { q } from "../src/db";
import { HttpError } from "../src/http";
import { runPostSubmit } from "../src/pipeline";
import { processPending } from "../src/ai/queue";
import { reviewReport } from "../src/review";
import { reviewReward, listLedger } from "../src/reward";

const code = (fn: () => unknown) => { try { fn(); } catch (e) { return (e as HttpError).code ?? "ERR"; } return null; };
const acode = async (fn: () => Promise<unknown>) => { try { await fn(); } catch (e) { return (e as HttpError).code ?? "ERR"; } return null; };
const png = () => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]), Buffer.from("IHDR"), Buffer.from([0, 0, 2, 0x80, 0, 0, 1, 0xe0, 8, 2, 0, 0, 0]), Buffer.alloc(40)]);

async function ready() { const w = await makeWorld(); const s = farmerFor(w, w.c1); return { w, ...s }; }
const withPhoto = async (w: Awaited<ReturnType<typeof makeWorld>>, id: string, seed = 1, aid = `att-${seed}-00000000`) => A.addAttachment(w.d, w.c1, id, { data: await jpeg(seed), name: `f${seed}.jpg`, claimedMime: "image/jpeg" }, aid);

test("buat draf → ubah → kirim; nomor laporan diterbitkan server; versi naik", async () => {
  const { w, f, land } = await ready();
  const r = A.createReport(w.d, w.c1, baseInput(f.id, { landParcelId: land.id }));
  assert.equal(r.status, "draft"); assert.equal(r.version, 1); assert.equal(r.reportNumber, null);
  const u = A.updateDraft(w.d, w.c1, r.id, { expectedVersion: 1, changes: { title: "Judul baru laporan" } }); assert.equal(u.version, 2); assert.equal(u.title, "Judul baru laporan");
  const sub = A.submitReport(w.d, w.c1, r.id, { expectedVersion: 2 }); assert.equal(sub.status, "submitted", "dokumentasi opsional untuk tipe ini");
});
test("kirim: validasi lengkap; tipe yang mewajibkan dokumentasi ditolak tanpa berkas", async () => {
  const { w, f, land } = await ready();
  const r = A.createReport(w.d, w.c1, baseInput(f.id, { type: "persiapan-lahan", landParcelId: land.id }));
  assert.equal(code(() => A.submitReport(w.d, w.c1, r.id, { expectedVersion: 1 })), "ATTACHMENT_REQUIRED");
  let v = await withPhoto(w, r.id); v = A.submitReport(w.d, w.c1, r.id, { expectedVersion: v.version });
  assert.equal(v.status, "submitted"); assert.match(v.reportNumber!, /^LAP-2026-000001$/); assert.equal(v.submittedBy, w.c1.name);
  assert.equal(code(() => A.submitReport(w.d, w.c1, r.id, { expectedVersion: v.version })), "INVALID_TRANSITION");
});
test("konflik versi: expectedVersion usang → VERSION_CONFLICT dengan serverVersion", async () => {
  const { w, f } = await ready(); const r = A.createReport(w.d, w.c1, baseInput(f.id));
  A.updateDraft(w.d, w.c1, r.id, { expectedVersion: 1, changes: { title: "Perubahan pertama" } });
  try { A.updateDraft(w.d, w.c1, r.id, { expectedVersion: 1, changes: { title: "Perubahan kedua" } }); assert.fail("harus konflik"); }
  catch (e) { const h = e as HttpError; assert.equal(h.status, 409); assert.equal(h.code, "VERSION_CONFLICT"); assert.equal(h.extra?.serverVersion, 2); }
});
test("relasi divalidasi dari DB: lahan milik petani lain ditolak", async () => {
  const { w, f } = await ready(); const other = farmerFor(w, w.c2, 2);
  assert.equal(code(() => A.createReport(w.d, w.c1, baseInput(f.id, { landParcelId: other.land.id }))), "LAND_INVALID");
  assert.equal(code(() => A.createReport(w.d, w.c1, baseInput(other.f.id))), "FARMER_INVALID");
});
test("batas penugasan: pendamping non-aktif tidak dapat melapor untuk petani", async () => {
  const { w, f } = await ready();
  assert.equal(code(() => A.createReport(w.d, w.c2, baseInput(f.id))), "FARMER_INVALID");
  assert.equal(code(() => A.createReport(w.d, w.pa, baseInput(f.id))), "FORBIDDEN");
  assert.equal(code(() => A.createReport(w.d, w.rv, baseInput(f.id))), "FORBIDDEN");
});
test("koreksi: versi lama dipertahankan di riwayat dengan alasan; status 'corrected'", async () => {
  const { w, f, land } = await ready(); const r = A.createReport(w.d, w.c1, baseInput(f.id, { landParcelId: land.id }));
  let v = await withPhoto(w, r.id); v = A.submitReport(w.d, w.c1, r.id, { expectedVersion: v.version });
  const before = v.title;
  assert.equal(code(() => A.correctReport(w.d, w.c1, r.id, { expectedVersion: v.version, reason: "x", changes: { title: "Judul koreksi" } })), "VALIDATION");
  const c = A.correctReport(w.d, w.c1, r.id, { expectedVersion: v.version, reason: "Salah ketik judul", changes: { title: "Judul koreksi" } });
  assert.equal(c.status, "corrected"); assert.equal(c.version, v.version + 1);
  const h = A.getHistory(w.d, w.c1, r.id); const k = h.find((x) => x.kind === "dikoreksi")!; assert.equal(k.reason, "Salah ketik judul");
  assert.equal((k.changes as { field: string; previous: string }[])[0]!.previous, before);
  const snap = q.all<{ snapshot_json: string }>(w.d.db, "SELECT snapshot_json FROM activity_report_versions WHERE report_id = ? ORDER BY version", r.id).map((x) => JSON.parse(x.snapshot_json).title);
  assert.ok(snap.includes(before) && snap.includes("Judul koreksi"), "snapshot lama tetap tersimpan");
});
test("laporan terkirim tidak dapat dihapus (trigger DB); riwayat append-only", async () => {
  const { w, f, land } = await ready(); const r = A.createReport(w.d, w.c1, baseInput(f.id, { landParcelId: land.id }));
  let v = await withPhoto(w, r.id); v = A.submitReport(w.d, w.c1, r.id, { expectedVersion: v.version });
  assert.throws(() => q.run(w.d.db, "DELETE FROM activity_reports WHERE id = ?", r.id), /tidak boleh dihapus/);
  assert.throws(() => q.run(w.d.db, "DELETE FROM activity_attachments WHERE report_id = ?", r.id));
  assert.throws(() => q.run(w.d.db, "DELETE FROM activity_report_versions WHERE report_id = ?", r.id), /append-only/);
  assert.throws(() => q.run(w.d.db, "UPDATE activity_report_versions SET summary = 'x' WHERE report_id = ?", r.id), /append-only/);
});
test("unggah: tipe dari isi berkas, bukan klaim; ukuran, jumlah, kosong, PDF", async () => {
  const { w, f } = await ready(); const r = A.createReport(w.d, w.c1, baseInput(f.id));
  assert.equal(await acode(() => A.addAttachment(w.d, w.c1, r.id, { data: Buffer.from("MZ....exe"), name: "x.jpg", claimedMime: "image/jpeg" }, "att-aaaaaaaa")), "ATTACHMENT_INVALID");
  assert.equal(await acode(() => A.addAttachment(w.d, w.c1, r.id, { data: png(), name: "x.jpg", claimedMime: "image/jpeg" }, "att-bbbbbbbb")), "ATTACHMENT_INVALID", "mime tidak cocok isi");
  assert.equal(await acode(() => A.addAttachment(w.d, w.c1, r.id, { data: Buffer.alloc(0), name: "x.jpg", claimedMime: "image/jpeg" }, "att-cccccccc")), "ATTACHMENT_INVALID");
  const big = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(8 * 1024 * 1024 + 10)]);
  assert.equal(await acode(() => A.addAttachment(w.d, w.c1, r.id, { data: big, name: "x.jpg", claimedMime: "image/jpeg" }, "att-dddddddd")), "ATTACHMENT_INVALID");
  const pdf = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF"); const ok = await A.addAttachment(w.d, w.c1, r.id, { data: pdf, name: "dok.pdf", claimedMime: "application/pdf" }, "att-eeeeeeee"); assert.equal(ok.attachments[0]!.mimeType, "application/pdf");
  for (let i = 0; i < 7; i++) await withPhoto(w, r.id, i + 10, `att-fill-${i}-0000`);
  assert.equal(await acode(() => withPhoto(w, r.id, 99, "att-over-00000")), "ATTACHMENT_INVALID", "maks 8");
  const j5 = await jpeg(5); assert.equal(await acode(() => A.addAttachment(w.d, w.c1, r.id, { data: j5, name: "../../etc/passwd", claimedMime: "image/jpeg" }, "bad id!")), "VALIDATION");
});
test("unggah: foto disimpan di object storage, DB hanya metadata (tanpa base64); nama berkas disanitasi", async () => {
  const { w, f } = await ready(); const r = A.createReport(w.d, w.c1, baseInput(f.id));
  const data = await jpeg(3); const v = await A.addAttachment(w.d, w.c1, r.id, { data, name: "../../a b<script>.jpg", claimedMime: "image/jpeg" }, "att-store-0001");
  const row = q.one<Record<string, unknown>>(w.d.db, "SELECT * FROM activity_attachments WHERE id = 'att-store-0001'")!;
  assert.ok(!String(row.file_name).includes("/") && !String(row.file_name).includes("<")); assert.equal(row.size_bytes, data.length);
  assert.ok(Object.values(row).every((x) => typeof x !== "string" || x.length < 300), "tidak ada blob/base64 besar di DB");
  assert.deepEqual(await w.d.store.get(String(row.storage_key)), data); assert.equal(v.attachments[0]!.storage, "server");
  assert.match(v.attachments[0]!.url!, /^\/ipit\/files\/att-store-0001\?exp=\d+&sig=[0-9a-f]{64}$/);
});
test("unggah idempoten: ID lampiran sama dua kali → satu record", async () => {
  const { w, f } = await ready(); const r = A.createReport(w.d, w.c1, baseInput(f.id)); const data = await jpeg(4);
  await A.addAttachment(w.d, w.c1, r.id, { data, name: "a.jpg", claimedMime: "image/jpeg" }, "att-idem-0001");
  const again = await A.addAttachment(w.d, w.c1, r.id, { data, name: "a.jpg", claimedMime: "image/jpeg" }, "att-idem-0001");
  assert.equal(again.attachments.length, 1); assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM activity_attachments")!.n, 1);
});
test("hapus dokumentasi hanya pada draf; terkirim terkunci", async () => {
  const { w, f, land } = await ready(); const r = A.createReport(w.d, w.c1, baseInput(f.id, { landParcelId: land.id }));
  let v = await withPhoto(w, r.id, 1, "att-del-00001"); v = await A.removeAttachment(w.d, w.c1, r.id, "att-del-00001"); assert.equal(v.attachments.length, 0);
  v = await withPhoto(w, r.id, 2, "att-del-00002"); A.submitReport(w.d, w.c1, r.id, { expectedVersion: v.version });
  assert.equal(await acode(() => A.removeAttachment(w.d, w.c1, r.id, "att-del-00002")), "ATTACHMENT_LOCKED");
});
test("pendamping lain tidak dapat membaca/mengubah laporan (404)", async () => {
  const { w, f } = await ready(); const r = A.createReport(w.d, w.c1, baseInput(f.id));
  assert.equal(code(() => A.getReport(w.d, w.c2, r.id)), "NOT_FOUND");
  assert.equal(code(() => A.updateDraft(w.d, w.c2, r.id, { expectedVersion: 1, changes: { title: "Peretas judul" } })), "NOT_FOUND");
  assert.equal(A.searchReports(w.d, w.c2, {}).total, 0);
});
test("laporan terkunci setelah reward disahkan; tidak dapat dikoreksi/diubah dokumentasinya", async () => {
  const { w, f, land } = await ready(); demoRule(w);
  const r = A.createReport(w.d, w.c1, baseInput(f.id, { landParcelId: land.id, coordinates: { lat: -6.9, lng: 107.6, accuracyM: 10 } }));
  let v = await withPhoto(w, r.id); v = A.submitReport(w.d, w.c1, r.id, { expectedVersion: v.version }); runPostSubmit(w.d, r.id, w.c1); await processPending(w.d);
  v = A.getReport(w.d, w.rv, r.id) as typeof v; reviewReport(w.d, w.rv, r.id, { action: "approve", reason: "Bukti memadai", expectedVersion: v.version });
  const led = listLedger(w.d, w.rv, {}).items[0]!; reviewReward(w.d, w.rv, led.id, { action: "approve", reason: "Sesuai aturan" });
  const cur = A.getReport(w.d, w.c1, r.id);
  assert.equal(code(() => A.correctReport(w.d, w.c1, r.id, { expectedVersion: cur.version, reason: "Ubah setelah reward", changes: { title: "Mengubah setelah disahkan" } })), "REPORT_LOCKED");
  assert.equal(await acode(() => withPhoto(w, r.id, 9, "att-late-00001")), "REPORT_LOCKED");
});
test("needs-correction & archive memerlukan hak review; pendamping ditolak", async () => {
  const { w, f, land } = await ready(); const r = A.createReport(w.d, w.c1, baseInput(f.id, { landParcelId: land.id }));
  let v = await withPhoto(w, r.id); v = A.submitReport(w.d, w.c1, r.id, { expectedVersion: v.version });
  assert.equal(code(() => A.markNeedsCorrection(w.d, w.c1, r.id, { reason: "tidak berhak", expectedVersion: v.version })), "FORBIDDEN");
  assert.equal(code(() => A.markNeedsCorrection(w.d, w.rv2, r.id, { reason: "luar provinsi", expectedVersion: v.version })), "NOT_FOUND");
  const nc = A.markNeedsCorrection(w.d, w.rv, r.id, { reason: "Foto kurang jelas", expectedVersion: v.version }); assert.equal(nc.status, "needs-correction");
  assert.equal(A.getHistory(w.d, w.c1, r.id)[0]!.kind, "koreksi-diminta");
});
