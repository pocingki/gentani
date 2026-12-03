import { test } from "node:test";
import assert from "node:assert/strict";
import { createMemoryStore } from "../../src/features/ipit/land/offline/draft-store";
import { buildSubmitPayload, createSyncEngine, payloadSignature } from "../../src/features/ipit/land/offline/sync";
import type { DraftRecord, LocalPhoto } from "../../src/features/ipit/land/offline/types";
import { buildPolygon, makeProjection } from "../../src/features/ipit/land/geometry";
import type { LandMutationResult, SurveySubmitInput } from "../../src/features/ipit/land/types";

const P = makeProjection([100, -2]);
const verts = [[0, 0], [60, 0], [60, 60], [0, 60]].map(([x, y], i) => { const [lng, lat] = P.toLngLat(x, y); return { lng, lat, accuracyM: 5, recordedAt: `2026-12-01T00:0${i}:00Z`, lowAccuracy: false }; });
const poly = buildPolygon(verts.map((v) => [v.lng, v.lat]));
if (!poly.valid) throw new Error("fixture");
const photo = (id: string): LocalPhoto => ({ id, category: "batas-1", description: "", fileName: id + ".jpg", mimeType: "image/jpeg", sizeBytes: 3, capturedAt: "2026-12-01T00:00:00Z", location: null, blob: new Blob(["abc"]), uploadStatus: "lokal" });
const draft = (o: Partial<DraftRecord> = {}): DraftRecord => ({ draftId: "d1", parcelId: "p1", baseRevision: 0, vertices: verts, closed: true, reason: "", lowAccuracyAcknowledged: false, photos: [], createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z", ...o });
const payloadOf = (d: DraftRecord) => buildSubmitPayload(d, poly.geometry, poly.areaM2, poly.centroid, new Date("2026-12-01T01:00:00Z"));
const ok = (): LandMutationResult<unknown> => ({ kind: "ok", data: {}, demo: false, persisted: true });
let n = 0;
type Upload = (parcelId: string, photo: LocalPhoto) => Promise<LandMutationResult<null>>;
const okUpload: Upload = async () => ({ kind: "ok", data: null, demo: false, persisted: true });
const mk = (submit: (p: SurveySubmitInput, k: string) => Promise<LandMutationResult<unknown>>, upload: Upload = okUpload) => {
  const store = createMemoryStore();
  return { store, engine: createSyncEngine({ store, submit, upload, newKey: () => `key-${++n}` }) };
};

test("draf: simpan, muat ulang (restore), dan ambil draf terbaru per lahan", async () => {
  const store = createMemoryStore();
  await store.putDraft(draft({ draftId: "a", updatedAt: "2026-12-01T00:00:00Z" }));
  await store.putDraft(draft({ draftId: "b", updatedAt: "2026-12-02T00:00:00Z", photos: [photo("f1")] }));
  const restored = await store.getDraftForParcel("p1");
  assert.equal(restored?.draftId, "b"); assert.equal(restored?.vertices.length, 4); assert.equal(restored?.photos[0].blob.size, 3);
  assert.equal(await store.getDraftForParcel("lain"), null);
  await store.clearAll();
  assert.equal(await store.getDraft("b"), null);
});
test("antrean: entri tersimpan lokal SEBELUM dikirim; jaringan putus tidak menghapus apa pun", async () => {
  let seenInStoreBeforeSend = false;
  const { store, engine } = mk(async () => { seenInStoreBeforeSend = (await store.listQueue()).length === 1; return { kind: "error", message: "net" }; });
  const d = draft(); await store.putDraft(d);
  await engine.enqueue(d, payloadOf(d));
  const [r] = await engine.syncAll();
  assert.ok(seenInStoreBeforeSend);
  assert.equal(r.state, "error"); assert.equal(r.retryable, true); assert.equal(r.attempts, 1);
  assert.ok(await store.getDraft("d1")); assert.equal((await store.listQueue()).length, 1); // tidak dibuang diam-diam
});
test("retry sinkronisasi memakai kunci idempotensi yang SAMA lalu bersih setelah sukses", async () => {
  const keys: string[] = []; let calls = 0;
  const { store, engine } = mk(async (_p, k) => { keys.push(k); return ++calls === 1 ? { kind: "error", message: "net" } : ok(); });
  const d = draft(); await store.putDraft(d);
  const p = payloadOf(d);
  await engine.enqueue(d, p); await engine.syncAll();
  await engine.enqueue(d, p); // enqueue ulang isi sama
  const [r] = await engine.syncAll();
  assert.equal(r.state, "synced"); assert.deepEqual(new Set(keys).size, 1);
  assert.equal(await store.getDraft("d1"), null); assert.equal((await store.listQueue()).length, 0); // data lokal dibersihkan
});
test("perubahan isi menghasilkan kunci idempotensi baru", async () => {
  const { store, engine } = mk(async () => ({ kind: "error", message: "x" }));
  const d = draft(); await store.putDraft(d);
  const a = await engine.enqueue(d, payloadOf(d));
  const d2 = draft({ reason: "alasan berbeda" });
  const b = await engine.enqueue(d2, payloadOf(d2));
  assert.notEqual(a.idempotencyKey, b.idempotencyKey);
  assert.notEqual(payloadSignature(payloadOf(d)), payloadSignature(payloadOf(d2)));
});
test("syncAll bersamaan tidak mengirim ganda", async () => {
  let calls = 0;
  const { store, engine } = mk(async () => { calls++; await new Promise((r) => setTimeout(r, 20)); return ok(); });
  const d = draft(); await store.putDraft(d); await engine.enqueue(d, payloadOf(d));
  await Promise.all([engine.syncAll(), engine.syncAll(), engine.syncAll()]);
  assert.equal(calls, 1);
});
test("konflik geometri: berhenti di 'conflict', tidak menimpa, tidak dikirim ulang otomatis", async () => {
  let calls = 0;
  const { store, engine } = mk(async () => { calls++; return { kind: "rejected", code: "GEOMETRY_CONFLICT", message: "x", serverRevision: 4 }; });
  const d = draft(); await store.putDraft(d); await engine.enqueue(d, payloadOf(d));
  const [r] = await engine.syncAll();
  assert.equal(r.state, "conflict"); assert.equal(r.serverRevision, 4);
  await engine.syncAll(); await engine.syncAll();
  assert.equal(calls, 1);
  assert.ok(await store.getDraft("d1"));
});
test("konflik: rebase eksplisit → revisi dasar baru + kunci baru; discard menghapus eksplisit", async () => {
  let rev = 0;
  const { store, engine } = mk(async (p) => (p.baseRevision === 4 ? ok() : { kind: "rejected", code: "GEOMETRY_CONFLICT", message: "x", serverRevision: 4 }));
  const d = draft(); await store.putDraft(d);
  const first = await engine.enqueue(d, payloadOf(d)); await engine.syncAll();
  const next = await engine.resolveConflict("d1", "rebase", 4);
  assert.equal(next?.state, "pending"); assert.equal(next?.payload.baseRevision, 4); assert.notEqual(next?.idempotencyKey, first.idempotencyKey);
  assert.equal((await store.getDraft("d1"))?.baseRevision, 4);
  const [r] = await engine.syncAll(); assert.equal(r.state, "synced"); void rev;
  const e2 = mk(async () => ({ kind: "rejected", code: "GEOMETRY_CONFLICT", message: "x", serverRevision: 2 }));
  await e2.store.putDraft(d); await e2.engine.enqueue(d, payloadOf(d)); await e2.engine.syncAll();
  await assert.rejects(() => e2.engine.resolveConflict("d1", "rebase")); // rebase wajib menyebut revisi baru
  assert.equal(await e2.engine.resolveConflict("d1", "discard"), null);
  assert.equal(await e2.store.getDraft("d1"), null); assert.equal((await e2.store.listQueue()).length, 0);
});
test("validasi ditolak/dilarang: tidak diulang otomatis (non-retryable)", async () => {
  let calls = 0;
  const { store, engine } = mk(async () => { calls++; return { kind: "invalid", message: "Geometri tidak valid" }; });
  const d = draft(); await store.putDraft(d); await engine.enqueue(d, payloadOf(d));
  const [r] = await engine.syncAll();
  assert.equal(r.state, "error"); assert.equal(r.retryable, false); assert.equal(r.lastError, "Geometri tidak valid");
  await engine.syncAll(); assert.equal(calls, 1);
  const s = mk(async () => ({ kind: "unauthenticated" }));
  await s.store.putDraft(d); await s.engine.enqueue(d, payloadOf(d));
  const [u] = await s.engine.syncAll(); assert.equal(u.retryable, true); assert.match(u.lastError ?? "", /login/i);
});
test("foto: survei diterima tetapi unggah foto gagal → retry hanya mengunggah foto yang gagal (tanpa kirim ulang survei)", async () => {
  let submits = 0; const uploads: string[] = []; let failB = true;
  const e2 = mk(async () => { submits++; return ok(); }, async (_pid, ph) => { uploads.push(ph.id); return ph.id === "B" && failB ? { kind: "error", message: "net" } : { kind: "ok", data: null, demo: false, persisted: true }; });
  const d = draft({ photos: [photo("A"), photo("B")] }); await e2.store.putDraft(d); await e2.engine.enqueue(d, payloadOf(d));
  const [r1] = await e2.engine.syncAll();
  assert.equal(r1.state, "error"); assert.equal(r1.submitted, true); assert.deepEqual(uploads, ["A", "B"]); assert.match(r1.lastError ?? "", /1 foto/);
  failB = false;
  const [r2] = await e2.engine.syncAll();
  assert.equal(r2.state, "synced"); assert.equal(submits, 1); assert.deepEqual(uploads, ["A", "B", "B"]);
});
test("payload memuat metadata foto tanpa blob", () => {
  const d = draft({ photos: [photo("A")] });
  const p = payloadOf(d);
  assert.equal(p.photos.length, 1); assert.ok(!("blob" in p.photos[0])); assert.ok(!("uploadStatus" in p.photos[0]));
  assert.equal(p.method, "gps-keliling");
});
