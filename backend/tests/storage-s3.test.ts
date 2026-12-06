// PENYIMPANAN OBJEK S3 + CAKUPAN BERKAS. Data sintetis; S3 = SERVER TIRUAN in-process (tests/fake-s3.ts) yang memverifikasi SigV4 —
// bukan MinIO dan bukan Biznet Gio. Tes terhadap endpoint nyata: lihat tests/storage-s3-live.test.ts (dijalankan hanya bila S3_IT_* diisi).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, existsSync, readdirSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NodeHttpHandler } from "@smithy/node-http-handler";
import { startFakeS3, type FakeS3, type FakeS3Opts } from "./fake-s3";
import { makeWorld, farmerFor, baseInput, jpeg, q, type World } from "./helpers";
import { startApi, upload } from "./http-helper";
import * as A from "../src/activity";
import * as CR from "../src/contributions";
import { S3FileStore, storeFromSpec, assertObjectKey } from "../src/storage-s3";
import { EncryptedFileStore, LocalFileStore, MemoryFileStore, StorageUnavailableError, type FileStore } from "../src/storage";
import { KeyRing } from "../src/keys";
import { loadConfig, loadS3Config, type S3Config } from "../src/config";
import { backupEncrypted, verifyBackup, restoreEncrypted, checkIntegrity } from "../src/maintenance";
import { migrateFiles, mirrorFiles, localPrune, storageCheck } from "../src/storage-ops";
import { rotateKeys, keyStatus } from "../src/keyops";
import { runRetention } from "../src/retention";
import { openDb } from "../src/db";
import { envFor } from "./helpers";

const AK = "AKIAIPITUJI0001", SK = "rahasia-uji-s3-JANGAN-BOCOR-0123456789", REGION = "id-uji-1", BUCKET = "ipit-uji";
const T = "2026-06-10T07:30:00.000Z";
const cam = { source: "camera", lat: -6.8995, lng: 107.6005, accuracyM: 4, capturedAt: T };
const cfgFor = (f: { endpoint: string }, over: Partial<S3Config> = {}): S3Config => ({ endpoint: f.endpoint, region: REGION, bucket: BUCKET, prefix: "ipit/", forcePathStyle: true,
  accessKeyId: AK, secretAccessKey: SK, timeoutMs: 3000, maxAttempts: 2, checksum: "when_required", ...over });
async function withS3<T>(fn: (f: FakeS3) => Promise<T>, o: Partial<FakeS3Opts> = {}): Promise<T> {
  const f = await startFakeS3({ accessKeyId: AK, secretAccessKey: SK, region: REGION, bucket: BUCKET, ...o });
  try { return await fn(f); } finally { await f.close(); }
}
const tmp = () => mkdtempSync(join(tmpdir(), "ipit-s3-"));
const errOf = async (p: Promise<unknown>) => { try { await p; } catch (e) { return e as Error; } return null; };
const noSecret = (x: unknown) => { const s = typeof x === "string" ? x : JSON.stringify(x, Object.getOwnPropertyNames(x ?? {})); assert.ok(!s.includes(SK) && !s.includes(AK), "kredensial tidak boleh muncul"); };

/** Dunia uji dengan 1 lampiran laporan + 1 foto kontribusi petani + 1 foto kontribusi unit, pada store terenkripsi yang diberikan. */
async function worldWithFiles(raw: FileStore) {
  const w = await makeWorld(); w.d.store = new EncryptedFileStore(raw, w.d.cfg.keyring);
  const s = farmerFor(w, w.c1); const r = A.createReport(w.d, w.c1, baseInput(s.f.id, { landParcelId: s.land.id }));
  await A.addAttachment(w.d, w.c1, r.id, { data: await jpeg(31), name: "a.jpg", claimedMime: "image/jpeg" }, "att-s3-00001");
  const pf = await CR.uploadContributionPhoto(w.d, w.c1, "farmer", s.f.id, { data: await jpeg(32), name: "f.jpg" }, { id: "ph-s3-farmer-1", capture: cam });
  const pu = await CR.uploadContributionPhoto(w.d, w.c1, "unit", s.unit.id, { data: await jpeg(33), name: "u.jpg" }, { id: "ph-s3-unit-1", capture: cam });
  const keys = q.all<{ source: string; storage_key: string }>(w.d.db, "SELECT source, storage_key FROM stored_files ORDER BY storage_key");
  return { w, s, r, pf, pu, keys, contribKeys: keys.filter((k) => k.source === "contribution_photo").map((k) => k.storage_key) };
}

// ================================================================ PHASE 1 — cakupan contribution_photos
test("COVERAGE: view stored_files memuat foto kontribusi petani & unit (migrasi 021)", async () => {
  const { keys, contribKeys } = await worldWithFiles(new MemoryFileStore());
  assert.equal(contribKeys.length, 2); assert.ok(contribKeys.every((k) => k.startsWith("contrib/")));
  assert.deepEqual([...new Set(keys.map((k) => k.source))].sort(), ["activity_attachment", "contribution_photo"]);
});
test("COVERAGE: integritas mendeteksi foto kontribusi hilang/rusak; backup + restore membawa foto kontribusi", async () => {
  const mem = new MemoryFileStore(); const { w, contribKeys } = await worldWithFiles(mem);
  assert.equal((await checkIntegrity(w.d)).ok, true);
  const orig = mem.m.get(contribKeys[0]!)!;
  mem.m.delete(contribKeys[0]!); assert.equal((await checkIntegrity(w.d)).attachments.missingFile.length, 1, "foto kontribusi hilang terdeteksi");
  mem.m.set(contribKeys[0]!, Buffer.concat([orig.subarray(0, -1), Buffer.from([orig.at(-1)! ^ 1])])); assert.equal((await checkIntegrity(w.d)).attachments.decryptFailed.length, 1, "foto kontribusi rusak terdeteksi");
  mem.m.set(contribKeys[0]!, orig);
  const dir = tmp();
  try {
    const m = await backupEncrypted(w.d, w.d.cfg.keyring, join(dir, "b")); assert.equal(m.files.length, 3, "lampiran + 2 foto kontribusi ikut backup inline");
    assert.ok(contribKeys.every((k) => m.files.some((f) => f.key === k)));
    const target = new MemoryFileStore();
    const r = await restoreEncrypted(w.d.cfg.keyring, join(dir, "b"), join(dir, "r.sqlite"), new EncryptedFileStore(target, w.d.cfg.keyring));
    assert.equal(r.files.copied, 3); assert.ok(contribKeys.every((k) => target.m.has(k)));
    const db = openDb(join(dir, "r.sqlite")); try { assert.equal((await checkIntegrity({ db, store: new EncryptedFileStore(target, w.d.cfg.keyring) })).ok, true); } finally { db.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test("COVERAGE: rotasi kunci mengenkripsi ulang foto kontribusi; retensi menghapus objek foto kontribusi yang di-purge (percobaan ulang)", async () => {
  const mem = new MemoryFileStore(); const { w, contribKeys } = await worldWithFiles(mem);
  // Tambah kunci baru "k2" sebagai kunci aktif lalu rotasi: foto kontribusi harus ikut (sebelumnya terlewat karena tidak ada di stored_files).
  const old = w.d.cfg.keyring; const oldKeys = (old as unknown as { keys: Map<string, Buffer> }).keys;
  w.d.cfg = { ...w.d.cfg, keyring: new KeyRing(new Map([...oldKeys, ["k2", Buffer.alloc(32, 2)]]), "k2") };
  w.d.store = new EncryptedFileStore(mem, w.d.cfg.keyring);
  assert.ok(contribKeys.every((k) => KeyRing.blobKid(mem.m.get(k)!) === old.activeKid));
  const r = await rotateKeys(w.d, { actor: "uji" });
  assert.equal(r.files, 3); assert.equal(r.filesFailed, 0); assert.equal(r.complete, true);
  assert.ok(contribKeys.every((k) => KeyRing.blobKid(mem.m.get(k)!) === "k2"), "foto kontribusi dirotasi ke kunci aktif");
  assert.equal((await keyStatus(w.d)).notOnActiveKey, 0);
  // Retensi: metadata sudah purged tetapi objek tertinggal (penghapusan sebelumnya gagal) → run berikutnya menghapus objeknya.
  q.run(w.d.db, "UPDATE contribution_photos SET purged_at = ? WHERE storage_key = ?", "2026-06-01T00:00:00Z", contribKeys[0]);
  assert.ok(mem.m.has(contribKeys[0]!));
  const ret = await runRetention(w.d, { execute: true, actor: "uji" });
  assert.deepEqual(ret.fileDeleteErrors, []); assert.equal(mem.m.has(contribKeys[0]!), false, "objek yatim foto kontribusi dihapus");
  assert.equal((await checkIntegrity(w.d)).attachments.purgedButPresent.length, 0);
});

// ================================================================ PHASE 2 — S3FileStore
test("S3: kontrak put/get/head/delete + SigV4 terverifikasi + prefix + hanya ciphertext yang sampai ke penyedia", () => withS3(async (f) => {
  const raw = new S3FileStore(cfgFor(f)); const ring = new KeyRing(new Map([["k1", Buffer.alloc(32, 7)]]), "k1");
  const store = new EncryptedFileStore(raw, ring); const plain = Buffer.from("FOTO-RAHASIA-PETANI ".repeat(50));
  await store.put("reports/r1/a1-abcd", plain, "image/jpeg");
  assert.deepEqual([...f.objects.keys()], ["ipit/reports/r1/a1-abcd"], "kunci objek = S3_PREFIX + storage_key");
  const stored = f.objects.get("ipit/reports/r1/a1-abcd")!;
  assert.equal(stored.body.includes(Buffer.from("FOTO-RAHASIA")), false, "penyedia tidak menerima plaintext"); assert.equal(KeyRing.blobKid(stored.body), "k1");
  assert.match(stored.meta.sha256!, /^[0-9a-f]{64}$/, "SHA-256 ciphertext disimpan sebagai metadata");
  const put = f.requests.find((r) => r.method === "PUT")!;
  assert.match(String(put.headers.authorization), /^AWS4-HMAC-SHA256 Credential=AKIAIPITUJI0001\/\d{8}\/id-uji-1\/s3\/aws4_request/);
  assert.ok(put.headers["content-md5"], "Content-MD5 dikirim (integritas unggahan diperiksa server)");
  assert.equal(put.headers["content-type"], "application/octet-stream", "jenis berkas asli tidak dibocorkan");
  assert.equal(f.ctl.signatureFailures, 0);
  assert.deepEqual(await store.get("reports/r1/a1-abcd"), plain);
  assert.equal((await raw.head("reports/r1/a1-abcd"))!.size, stored.body.length);
  assert.equal(await store.get("reports/tidak/ada"), null); assert.equal(await raw.head("reports/tidak/ada"), null);
  await store.delete("reports/r1/a1-abcd"); await store.delete("reports/r1/a1-abcd"); // idempoten
  assert.equal(await store.get("reports/r1/a1-abcd"), null);
  for (const bad of ["/abs", "a/../b", "a//b", "a\\b", "", "x/./y"]) assert.throws(() => assertObjectKey(bad));
  await assert.rejects(store.put("../keluar", plain, "image/jpeg"));
}));
test("S3: gaya alamat dari konfigurasi — path-style vs virtual-hosted (bucket di host)", () => withS3(async (f) => {
  const seen: string[] = []; const inner = new NodeHttpHandler();
  const recorder = { handle: (req: { hostname: string; path: string }, o?: unknown) => { seen.push(`${req.hostname}${req.path}`); return inner.handle(Object.assign(Object.create(Object.getPrototypeOf(req)), req, { hostname: "127.0.0.1" }), o as never); },
    updateHttpClientConfig: () => undefined, httpHandlerConfigs: () => ({}) };
  const vh = new S3FileStore(cfgFor({ endpoint: `http://s3.uji.local:${f.port}` }, { forcePathStyle: false }), { requestHandler: recorder as never });
  await vh.put("k/1", Buffer.from("x")); assert.deepEqual(await vh.get("k/1"), Buffer.from("x"));
  assert.equal(seen[0], "ipit-uji.s3.uji.local/ipit/k/1", "virtual-hosted: bucket sebagai subdomain");
  seen.length = 0;
  const ps = new S3FileStore(cfgFor({ endpoint: `http://s3.uji.local:${f.port}` }, { forcePathStyle: true }), { requestHandler: recorder as never });
  assert.deepEqual(await ps.get("k/1"), Buffer.from("x"));
  assert.equal(seen[0], "s3.uji.local/ipit-uji/ipit/k/1", "path-style: bucket di path");
  assert.equal(f.ctl.signatureFailures, 0, "SigV4 valid di kedua gaya");
}));
test("S3: checksum — penyedia yang menolak CRC32: when_required berhasil, when_supported ditolak (alasan opsi S3_CHECKSUM)", () => withS3(async (f) => {
  await new S3FileStore(cfgFor(f)).put("c/1", Buffer.from("isi"));
  const e = await errOf(new S3FileStore(cfgFor(f, { checksum: "when_supported" })).put("c/2", Buffer.from("isi")));
  assert.ok(e instanceof StorageUnavailableError); assert.equal(f.objects.has("ipit/c/2"), false);
}, { rejectChecksumHeaders: true }));
test("S3: kegagalan terkendali — kredensial salah, region salah, bucket salah, jaringan putus, waktu habis, 5xx (retry); tanpa kebocoran kredensial", () => withS3(async (f) => {
  const chk = async (p: Promise<unknown>, reason: string) => { const e = await errOf(p); assert.ok(e instanceof StorageUnavailableError, `${reason}: ${e}`); assert.equal(e.reason, reason); assert.equal(e.status, 503); assert.equal(e.code, "STORAGE_UNAVAILABLE"); noSecret(e); noSecret(String(e)); return e; };
  await chk(new S3FileStore(cfgFor(f, { secretAccessKey: "salah-salah-salah" })).get("a/b"), "auth");
  await chk(new S3FileStore(cfgFor(f, { accessKeyId: "AKTIDAKADA" })).put("a/b", Buffer.from("x")), "auth");
  await chk(new S3FileStore(cfgFor(f, { region: "region-lain" })).ping(), "config");
  await chk(new S3FileStore(cfgFor(f, { bucket: "bucket-lain" })).ping(), "bucket");
  await chk(new S3FileStore(cfgFor(f, { bucket: "bucket-lain" })).get("a/b"), "bucket");
  f.ctl.failNext = 1; await new S3FileStore(cfgFor(f)).put("r/1", Buffer.from("x")); // 503 sekali → retry SDK berhasil
  assert.equal(f.objects.has("ipit/r/1"), true);
  f.ctl.failNext = 5; await chk(new S3FileStore(cfgFor(f, { maxAttempts: 2 })).get("r/1"), "provider"); f.ctl.failNext = 0;
  f.ctl.delayMs = 1500; await chk(new S3FileStore(cfgFor(f, { timeoutMs: 1000, maxAttempts: 1 })).get("r/1"), "timeout"); f.ctl.delayMs = 0;
  await chk(new S3FileStore(cfgFor({ endpoint: "http://127.0.0.1:9" }, { maxAttempts: 1 })).get("r/1"), "network");
}));

test("S3: konfigurasi — wajib eksplisit (region, gaya alamat), kredensial via berkas, https di produksi, prefix aman", () => {
  const dir = tmp();
  try {
    writeFileSync(join(dir, "ak"), `${AK}\n`); writeFileSync(join(dir, "sk"), `${SK}\n`);
    const base = { S3_ENDPOINT: "https://nos.wjv-1.neo.id", S3_REGION: "ap-southeast-1", S3_BUCKET: "ipit-staging", S3_PREFIX: "/ipit", S3_FORCE_PATH_STYLE: "true", S3_ACCESS_KEY_ID_FILE: join(dir, "ak"), S3_SECRET_ACCESS_KEY_FILE: join(dir, "sk") };
    const c = loadS3Config(base);
    assert.equal(c.prefix, "ipit/"); assert.equal(c.accessKeyId, AK); assert.equal(c.secretAccessKey, SK); assert.equal(c.checksum, "when_required"); assert.equal(c.forcePathStyle, true);
    for (const k of ["S3_REGION", "S3_FORCE_PATH_STYLE", "S3_BUCKET", "S3_ENDPOINT", "S3_SECRET_ACCESS_KEY_FILE"]) assert.throws(() => loadS3Config({ ...base, [k]: "" }), new RegExp(k.replace("_FILE", "")));
    assert.throws(() => loadS3Config({ ...base, S3_FORCE_PATH_STYLE: "ya" }), /true atau false/);
    assert.throws(() => loadS3Config({ ...base, S3_PREFIX: "a/../b" }), /PREFIX/);
    assert.throws(() => loadS3Config({ ...base, S3_ENDPOINT: "http://nos.wjv-1.neo.id" }, "S3_", undefined, true), /https/);
    assert.throws(() => loadS3Config({ ...base, S3_ENDPOINT: "https://nos.wjv-1.neo.id/bucket" }), /tanpa path/);
    assert.throws(() => loadS3Config({ ...base, S3_SECRET_ACCESS_KEY_FILE: "", S3_SECRET_ACCESS_KEY: SK }, "S3_", undefined, true), /berkas/);
    assert.equal(loadS3Config({ ...base, S3_ENDPOINT: "http://127.0.0.1:9000" }).endpoint, "http://127.0.0.1:9000", "http hanya di luar produksi (MinIO lokal)");
    // Melalui loadConfig: driver s3 aktif + mode backup external bawaan; driver default tetap local.
    assert.equal(loadConfig(envFor()).storage.driver, "local"); assert.equal(loadConfig(envFor()).storage.backupFilesMode, "inline");
    const sc = loadConfig({ ...envFor(), STORAGE_DRIVER: "s3", ...base }).storage; assert.equal(sc.driver, "s3"); assert.equal(sc.backupFilesMode, "external");
    assert.throws(() => loadConfig({ ...envFor(), STORAGE_DRIVER: "ftp" }), /STORAGE_DRIVER/);
    const mirror = storeFromSpec("s3mirror", { dataDir: dir, env: "test" }, { env: { S3_MIRROR_ENDPOINT: "https://cermin.example", S3_MIRROR_REGION: "eu-1", S3_MIRROR_BUCKET: "ipit-cermin", S3_MIRROR_FORCE_PATH_STYLE: "false", S3_MIRROR_ACCESS_KEY_ID_FILE: join(dir, "ak"), S3_MIRROR_SECRET_ACCESS_KEY_FILE: join(dir, "sk") } });
    assert.match(mirror.describe!(), /^s3:ipit-cermin\/ @ cermin\.example/); noSecret(mirror.describe!());
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("S3 + API: unggah laporan → unduh via tautan bertanda (otentikasi, cakupan, SHA-256, audit tetap); S3 down → 503 tanpa metadata yatim", () => withS3(async (f) => {
  const w = await makeWorld(); w.d.store = new EncryptedFileStore(new S3FileStore(cfgFor(f, { maxAttempts: 1, timeoutMs: 2000 })), w.d.cfg.keyring);
  const api = await startApi(w); const s = farmerFor(w, w.c1);
  try {
    const t = await api.as("c1@t.id"); const r = (await api.call("POST", "/ipit/activity-reports", { token: t, body: baseInput(s.f.id) })).json; const img = await jpeg(41);
    const up = await api.call("POST", `/ipit/activity-reports/${r.id}/attachments`, { token: t, form: upload(img, "foto.jpg", "image/jpeg", "att-s3-http-01") }); assert.equal(up.status, 201);
    const objKey = [...f.objects.keys()].find((k) => k.startsWith("ipit/reports/"))!; assert.ok(objKey); assert.equal(f.objects.get(objKey)!.body.includes(img.subarray(100, 200)), false, "hanya ciphertext di penyedia");
    const url = up.json.attachments[0].url as string; assert.doesNotMatch(url, /X-Amz-|127\.0\.0\.1/, "tautan = tautan bertanda aplikasi, bukan presigned S3");
    const ok = await api.call("GET", url, { token: t }); assert.equal(ok.status, 200); assert.deepEqual(ok.raw, img);
    assert.equal((await api.call("GET", url)).status, 401, "tanpa sesi ditolak");
    assert.equal((await api.call("GET", url, { token: await api.as("c2@t.id") })).status, 404, "di luar cakupan ditolak (keberadaan berkas tidak diungkap)");
    assert.ok(q.one(w.d.db, "SELECT 1 AS x FROM audit_logs WHERE action = 'file.download'"));
    // Objek di penyedia diubah → integritas gagal (bukan menyajikan berkas rusak).
    const good = f.objects.get(objKey)!; f.objects.set(objKey, { ...good, body: Buffer.concat([good.body.subarray(0, -2), Buffer.from("zz")]) });
    assert.equal((await api.call("GET", url, { token: t })).status, 500); f.objects.set(objKey, good);
    // Penyedia mati: unduh → 503; unggah → 503 dan TIDAK ada baris lampiran baru (objek ditulis sebelum DB).
    await f.close();
    const dl = await api.call("GET", url, { token: t }); assert.equal(dl.status, 503); assert.equal(dl.json.code, "STORAGE_UNAVAILABLE"); noSecret(dl.json);
    const before = q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM activity_attachments")!.n;
    const up2 = await api.call("POST", `/ipit/activity-reports/${r.id}/attachments`, { token: t, form: upload(await jpeg(42), "b.jpg", "image/jpeg", "att-s3-http-02") });
    assert.equal(up2.status, 503); assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM activity_attachments")!.n, before, "tanpa metadata yatim");
  } finally { await api.close(); }
}));
test("S3 + readiness: storage ok saat bucket terjangkau, fail (503) saat penyedia mati", async () => {
  const f = await startFakeS3({ accessKeyId: AK, secretAccessKey: SK, region: REGION, bucket: BUCKET });
  const w = await makeWorld(); w.d.cfg = { ...w.d.cfg, storage: { driver: "s3", s3: cfgFor(f), backupFilesMode: "external" } };
  w.d.store = new EncryptedFileStore(new S3FileStore(cfgFor(f, { maxAttempts: 1, timeoutMs: 1000 })), w.d.cfg.keyring);
  const api = await startApi(w);
  try {
    const up = await api.call("GET", "/ipit/ready"); assert.equal(up.json.checks.storage, "ok");
    await f.close();
    const api2 = await startApi(w); // instance baru = tembolok readiness baru
    try { const down = await api2.call("GET", "/ipit/ready"); assert.equal(down.status, 503); assert.equal(down.json.checks.storage, "fail"); noSecret(down.json); } finally { await api2.close(); }
  } finally { await api.close(); await f.close().catch(() => undefined); }
});

// ================================================================ PHASE 3 — migrasi lokal → S3
test("MIGRASI: dry-run tanpa tulis; execute salin byte-per-byte + verifikasi; ulang = dilewati; foto kontribusi ikut; lokal tidak dihapus", () => withS3(async (f) => {
  const dir = tmp();
  try {
    const local = new LocalFileStore(join(dir, "files")); const { w, keys, contribKeys } = await worldWithFiles(local); const ring = w.d.cfg.keyring;
    const s3 = new S3FileStore(cfgFor(f));
    const dry = await migrateFiles(w.d.db, ring, local, s3, { dryRun: true });
    assert.equal(dry.counts["would-copy"], 3); assert.equal(f.objects.size, 0, "dry-run tidak menulis"); assert.equal(dry.bySource.contribution_photo, 2);
    const ex = await migrateFiles(w.d.db, ring, local, s3, { dryRun: false });
    assert.equal(ex.ok, true, JSON.stringify(ex.problems)); assert.equal(ex.counts.copied, 3);
    for (const k of keys) assert.deepEqual(f.objects.get(`ipit/${k.storage_key}`)!.body, await local.get(k.storage_key), "byte identik (tanpa enkripsi ulang)");
    assert.ok(contribKeys.every((k) => f.objects.has(`ipit/${k}`)));
    assert.equal(readdirSync(join(dir, "files"), { recursive: true }).filter((p) => !String(p).includes(".tmp-")).length > 0, true);
    for (const k of keys) assert.ok(await local.get(k.storage_key), "berkas lokal tetap ada");
    const again = await migrateFiles(w.d.db, ring, local, s3, { dryRun: false });
    assert.equal(again.counts["skipped-valid"], 3); assert.equal(again.ok, true);
    // Aplikasi membaca dari S3 → integritas penuh lolos.
    assert.equal((await checkIntegrity({ db: w.d.db, store: new EncryptedFileStore(s3, ring) })).ok, true);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}));
test("MIGRASI: dapat dilanjutkan setelah gangguan; objek target rusak diperbaiki; objek target valid (sudah dirotasi) tidak ditimpa; sumber hilang dilaporkan", () => withS3(async (f) => {
  const local = new MemoryFileStore(); const { w, keys } = await worldWithFiles(local); const ring = w.d.cfg.keyring;
  const s3 = new S3FileStore(cfgFor(f, { maxAttempts: 1 }));
  f.ctl.failNext = 1; // permintaan pertama gagal (503) → berkas pertama gagal, sisanya tersalin
  const first = await migrateFiles(w.d.db, ring, local, s3, { dryRun: false });
  assert.equal(first.ok, false); assert.equal(first.counts.failed, 1); assert.equal(first.counts.copied, 2); assert.match(first.problems[0]!.reason!, /provider/);
  noSecret(first);
  const resumed = await migrateFiles(w.d.db, ring, local, s3, { dryRun: false });
  assert.equal(resumed.ok, true); assert.equal(resumed.counts.copied, 1); assert.equal(resumed.counts["skipped-valid"], 2);
  // Target rusak → diganti dari sumber.
  const k0 = `ipit/${keys[0]!.storage_key}`; f.objects.set(k0, { body: Buffer.from("terpotong"), meta: {} });
  const rep = await migrateFiles(w.d.db, ring, local, s3, { dryRun: false });
  assert.equal(rep.counts.repaired, 1); assert.deepEqual(f.objects.get(k0)!.body, await local.get(keys[0]!.storage_key));
  // Target valid dengan isi berbeda (dienkripsi ulang di target) → TIDAK ditimpa.
  const k1 = keys[1]!.storage_key; const reenc = ring.encryptBlob(ring.decryptBlob((await local.get(k1))!, `file:${k1}`), `file:${k1}`);
  f.objects.set(`ipit/${k1}`, { body: reenc, meta: {} });
  const keep = await migrateFiles(w.d.db, ring, local, s3, { dryRun: false });
  assert.deepEqual(f.objects.get(`ipit/${k1}`)!.body, reenc, "objek valid tidak ditimpa"); assert.equal(keep.ok, true);
  // Sumber hilang dan target tidak ada → failed.
  local.m.delete(keys[2]!.storage_key); f.objects.delete(`ipit/${keys[2]!.storage_key}`);
  const miss = await migrateFiles(w.d.db, ring, local, s3, { dryRun: false });
  assert.equal(miss.ok, false); assert.equal(miss.problems[0]!.reason, "berkas sumber hilang");
}));
test("HAPUS LOKAL: ditolak tanpa syarat lengkap; hanya berkas terverifikasi di S3 yang dihapus setelah frasa konfirmasi", () => withS3(async (f) => {
  const dir = tmp();
  try {
    const local = new LocalFileStore(join(dir, "files")); const { w, keys } = await worldWithFiles(local); const ring = w.d.cfg.keyring; const s3 = new S3FileStore(cfgFor(f));
    writeFileSync(join(dir, "files", "berkas-lain.txt"), "bukan milik stored_files");
    await backupEncrypted(w.d, ring, join(dir, "bk"));
    const gates = { driverIsS3: true, stagingReadOk: true, restoreTested: true, backupDir: join(dir, "bk") };
    const notYet = await localPrune(w.d.db, ring, local, s3, { apply: true, confirm: "HAPUS-LOKAL-3", ...gates });
    assert.equal(notYet.ok, false); assert.equal(notYet.deleted, 0); assert.equal(notYet.notVerified.length, 3, "belum ada di S3 → tidak ada yang dihapus");
    await migrateFiles(w.d.db, ring, local, s3, { dryRun: false });
    for (const g of ["driverIsS3", "stagingReadOk", "restoreTested", "backupDir"] as const) {
      const r = await localPrune(w.d.db, ring, local, s3, { apply: true, confirm: "HAPUS-LOKAL-3", ...gates, [g]: g === "backupDir" ? undefined : false });
      assert.equal(r.ok, false, g); assert.equal(r.deleted, 0);
    }
    const dry = await localPrune(w.d.db, ring, local, s3, { apply: false, ...gates }); assert.equal(dry.ok, true); assert.equal(dry.wouldDelete, 3); assert.equal(dry.confirmPhrase, "HAPUS-LOKAL-3");
    assert.equal((await localPrune(w.d.db, ring, local, s3, { apply: true, confirm: "HAPUS-LOKAL-2", ...gates })).deleted, 0, "frasa salah");
    const ok = await localPrune(w.d.db, ring, local, s3, { apply: true, confirm: "HAPUS-LOKAL-3", ...gates });
    assert.equal(ok.ok, true); assert.equal(ok.deleted, 3);
    for (const k of keys) assert.equal(await local.get(k.storage_key), null);
    assert.equal(existsSync(join(dir, "files", "berkas-lain.txt")), true, "berkas di luar stored_files tidak disentuh");
    assert.equal((await checkIntegrity({ db: w.d.db, store: new EncryptedFileStore(s3, ring) })).ok, true, "aplikasi tetap membaca semua berkas dari S3");
  } finally { rmSync(dir, { recursive: true, force: true }); }
}));

// ================================================================ PHASE 4 — backup external + cermin + restore
test("BACKUP external (ipit-backup/3): DB + manifest tanpa unduh berkas; berkas hilang di S3 → backup gagal; manifest diubah → ditolak", () => withS3(async (f) => {
  const dir = tmp();
  try {
    const s3 = new S3FileStore(cfgFor(f)); const { w, keys, contribKeys } = await worldWithFiles(s3); const ring = w.d.cfg.keyring;
    f.requests.length = 0;
    const m = await backupEncrypted(w.d, ring, join(dir, "b1"), { filesMode: "external" });
    assert.equal(m.format, "ipit-backup/3"); assert.equal(m.files.length, 0); assert.equal(m.externalFiles!.length, 3);
    assert.ok(contribKeys.every((k) => m.externalFiles!.some((e) => e.key === k)), "foto kontribusi tercatat di manifest");
    assert.equal(f.requests.filter((r) => r.method === "GET").length, 0, "tidak ada unduhan isi berkas"); assert.equal(f.requests.filter((r) => r.method === "HEAD").length, 3);
    assert.ok(m.externalFiles!.every((e) => e.storedSha256 && e.size));
    assert.equal(readdirSync(join(dir, "b1", "files")).length, 0);
    assert.equal(verifyBackup(ring, join(dir, "b1")).ok, true);
    const man = JSON.parse(readFileSync(join(dir, "b1", "manifest.json"), "utf8")); man.externalFiles[0].sha256 = "0".repeat(64);
    writeFileSync(join(dir, "b1", "manifest.json"), JSON.stringify(man)); assert.equal(verifyBackup(ring, join(dir, "b1")).ok, false, "MAC menolak manifest diubah");
    f.objects.delete(`ipit/${keys[0]!.storage_key}`);
    await assert.rejects(backupEncrypted(w.d, ring, join(dir, "b2"), { filesMode: "external" }), /Berkas hilang saat backup/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}));
test("CERMIN + RESTORE: cermin inkremental (rotasi → diperbarui, purge → dihapus, rusak → terdeteksi); restore ke lokal & ke S3 di host terpisah", () => withS3(async (f) => {
  const dir = tmp();
  try {
    const s3 = new S3FileStore(cfgFor(f)); const { w, keys, contribKeys } = await worldWithFiles(s3); const ring = w.d.cfg.keyring;
    const mirror = new LocalFileStore(join(dir, "cermin"));
    const m1 = await mirrorFiles(w.d.db, ring, s3, mirror, { dryRun: false }); assert.equal(m1.ok, true); assert.equal(m1.counts.copied, 3);
    f.requests.length = 0;
    const m2 = await mirrorFiles(w.d.db, ring, s3, mirror, { dryRun: false }); assert.equal(m2.counts.unchanged, 3, "inkremental: tidak ada yang disalin ulang");
    assert.equal(f.requests.filter((r) => r.method === "GET").length, 0, "perbandingan via HEAD (metadata sha256), tanpa unduh");
    // Rotasi kunci di penyimpanan utama → objek berubah → cermin diperbarui.
    const obj0 = keys[0]!.storage_key; const reenc = ring.encryptBlob(ring.decryptBlob((await s3.get(obj0))!, `file:${obj0}`), `file:${obj0}`); await s3.put(obj0, reenc);
    const m3 = await mirrorFiles(w.d.db, ring, s3, mirror, { dryRun: false }); assert.equal(m3.counts.updated, 1); assert.deepEqual(await mirror.get(obj0), reenc);
    // Kerusakan di cermin terdeteksi oleh --verify lalu diperbaiki.
    writeFileSync(join(dir, "cermin", contribKeys[0]!), "rusak");
    const m4 = await mirrorFiles(w.d.db, ring, s3, mirror, { dryRun: false, verify: true }); assert.equal(m4.ok, true); assert.equal(m4.counts.updated, 1);
    // Backup external + restore ke host terpisah: (a) direktori lokal dari cermin, (b) bucket S3 baru dari cermin.
    await backupEncrypted(w.d, ring, join(dir, "bk"), { filesMode: "external" });
    await assert.rejects(restoreEncrypted(ring, join(dir, "bk"), join(dir, "x.sqlite"), new EncryptedFileStore(new MemoryFileStore(), ring)), /files-from/);
    assert.equal(existsSync(join(dir, "x.sqlite")), false, "tanpa sumber berkas, DB tidak ditulis");
    const localTarget = new LocalFileStore(join(dir, "pulih-files"));
    const r1 = await restoreEncrypted(ring, join(dir, "bk"), join(dir, "pulih.sqlite"), new EncryptedFileStore(localTarget, ring), { filesFrom: mirror });
    assert.equal(r1.files.copied, 3); assert.deepEqual(r1.files.missing, []);
    const db1 = openDb(join(dir, "pulih.sqlite")); try { assert.equal((await checkIntegrity({ db: db1, store: new EncryptedFileStore(localTarget, ring) })).ok, true); } finally { db1.close(); }
    await withS3(async (g) => {
      const s3b = new S3FileStore(cfgFor(g, { prefix: "pulih/" }));
      await s3b.put(keys[1]!.storage_key, Buffer.from("objek lain milik bucket ini"));
      const r2 = await restoreEncrypted(ring, join(dir, "bk"), join(dir, "pulih2.sqlite"), new EncryptedFileStore(s3b, ring), { filesFrom: mirror });
      assert.equal(r2.files.copied, 2); assert.deepEqual(r2.files.conflicts, [keys[1]!.storage_key], "objek yang sudah ada TIDAK ditimpa");
      assert.deepEqual(g.objects.get(`pulih/${keys[1]!.storage_key}`)!.body, Buffer.from("objek lain milik bucket ini"));
    });
    // In-place: bucket utama masih utuh (VPS hilang, penyedia sehat) → restore hanya DB, berkas diperiksa keberadaannya.
    const r3 = await restoreEncrypted(ring, join(dir, "bk"), join(dir, "pulih3.sqlite"), new EncryptedFileStore(s3, ring), { filesInPlace: true });
    assert.equal(r3.files.alreadyPresent, 3); assert.equal(r3.files.copied, 0);
    // Cermin kehilangan objek → restore melaporkan missing (terdeteksi, bukan diam).
    rmSync(join(dir, "cermin", keys[2]!.storage_key));
    const r4 = await restoreEncrypted(ring, join(dir, "bk"), join(dir, "pulih4.sqlite"), new EncryptedFileStore(new MemoryFileStore(), ring), { filesFrom: mirror });
    assert.deepEqual(r4.files.missing, [keys[2]!.storage_key]);
    // Purge retensi → dihapus juga dari cermin.
    q.run(w.d.db, "UPDATE contribution_photos SET purged_at = ? WHERE storage_key = ?", "2026-06-01T00:00:00Z", contribKeys[1]);
    const m5 = await mirrorFiles(w.d.db, ring, s3, mirror, { dryRun: false }); assert.equal(m5.counts["deleted-purged"], 1); assert.equal(await mirror.get(contribKeys[1]!), null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}));

// ================================================================ PHASE 5 — retensi & rotasi kunci di S3
test("S3 RETENSI + ROTASI: purge menghapus objek di S3 (dicoba ulang bila penyedia gagal); rotasi gagal sebagian tidak dianggap selesai", () => withS3(async (f) => {
  const s3 = new S3FileStore(cfgFor(f, { maxAttempts: 1 })); const { w, keys, contribKeys } = await worldWithFiles(s3);
  q.run(w.d.db, "UPDATE contribution_photos SET purged_at = ? WHERE storage_key = ?", "2026-06-01T00:00:00Z", contribKeys[0]);
  f.ctl.failNext = 1; const r1 = await runRetention(w.d, { execute: true, actor: "uji" });
  assert.equal(r1.fileDeleteErrors.length, 1); assert.ok(f.objects.has(`ipit/${contribKeys[0]}`), "gagal hapus dicatat, objek masih ada"); noSecret(r1.fileDeleteErrors);
  const r2 = await runRetention(w.d, { execute: true, actor: "uji" }); assert.deepEqual(r2.fileDeleteErrors, []); assert.equal(f.objects.has(`ipit/${contribKeys[0]}`), false, "run berikutnya menghapus objek yatim");
  // Rotasi ke kunci baru dengan penyedia gagal di tengah jalan.
  const old = w.d.cfg.keyring; const kNew = Buffer.alloc(32, 9);
  const both = new KeyRing(new Map([...(old as unknown as { keys: Map<string, Buffer> }).keys, ["baru", kNew]]), "baru");
  w.d.cfg = { ...w.d.cfg, keyring: both }; w.d.store = new EncryptedFileStore(s3, both);
  f.ctl.failNext = 1;
  const rot = await rotateKeys(w.d, { actor: "uji" });
  assert.equal(rot.complete, false); assert.equal(rot.filesFailed, 1); assert.equal(rot.failures.length, 1); noSecret(rot);
  const ks = await keyStatus(w.d); assert.ok(ks.notOnActiveKey >= 1, "berkas gagal tetap tercatat belum di kunci aktif");
  const rot2 = await rotateKeys(w.d, { actor: "uji" }); assert.equal(rot2.complete, true); assert.equal(rot2.filesFailed, 0);
  for (const k of keys.filter((x) => x.storage_key !== contribKeys[0])) assert.equal(KeyRing.blobKid(f.objects.get(`ipit/${k.storage_key}`)!.body), "baru");
  assert.equal((await keyStatus(w.d)).notOnActiveKey, 0);
  assert.equal((await checkIntegrity(w.d)).ok, true);
}));
test("STORAGE-CHECK: uji bucket (HeadBucket, versioning, put/head/get/delete) — objek uji dibersihkan; status versioning dilaporkan", () => withS3(async (f) => {
  const r = await storageCheck(new S3FileStore(cfgFor(f)));
  assert.equal(r.ok, true, JSON.stringify(r.steps)); assert.equal(r.versioning, "Enabled"); assert.equal(f.objects.size, 0, "objek uji dihapus");
  assert.deepEqual(r.steps.map((s) => s.step), ["headBucket", "versioning", "put", "head", "get", "delete", "getAfterDelete"]); noSecret(r);
  const bad = await storageCheck(new S3FileStore(cfgFor(f, { secretAccessKey: "salah" }))); assert.equal(bad.ok, false); assert.match(bad.steps[0]!.detail!, /^auth/); noSecret(bad);
}, { versioning: "Enabled" }));

// ================================================================ CLI nyata (proses terpisah) terhadap S3 tiruan
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
const BACKEND = join(import.meta.dirname, "..");
type CliOut = { status: number; stdout: string; stderr: string; json: any };
const cli = (env: Record<string, string>, ...a: string[]) => new Promise<CliOut>((res) => {
  execFile(process.execPath, ["--import", "tsx", "src/maintenance-cli.ts", ...a], { cwd: BACKEND, env: { PATH: process.env.PATH ?? "", SYSTEMROOT: process.env.SYSTEMROOT ?? "", ...env }, encoding: "utf8", maxBuffer: 20e6 }, (err, stdout, stderr) => {
    let json: any = null; try { json = JSON.parse(stdout); } catch { /* bukan JSON */ }
    res({ status: err ? Number((err as NodeJS.ErrnoException & { code?: number }).code ?? 1) : 0, stdout, stderr, json });
  });
});
test("CLI: storage-check → storage-migrate (dry-run, execute) → storage-verify → backup external → files-mirror → restore host B → storage-local-prune (gerbang)", () => withS3(async (f) => {
  const root = tmp(); const k = () => randomBytes(32).toString("base64");
  try {
    writeFileSync(join(root, "ak"), AK); writeFileSync(join(root, "sk"), SK);
    const keys = { NIK_ENC_KEY: k(), HMAC_KEY: k(), DATA_ENC_KEYS: `cli1:${k()}` };
    const env = { NODE_ENV: "test", AI_PROVIDER: "none", ...keys, DATABASE_PATH: join(root, "a", "ipit.sqlite"), DATA_DIR: join(root, "a", "files"), IPIT_OPERATOR: "uji-s3-cli",
      S3_ENDPOINT: f.endpoint, S3_REGION: REGION, S3_BUCKET: BUCKET, S3_PREFIX: "ipit/", S3_FORCE_PATH_STYLE: "true", S3_ACCESS_KEY_ID_FILE: join(root, "ak"), S3_SECRET_ACCESS_KEY_FILE: join(root, "sk"), S3_MAX_ATTEMPTS: "1" };
    const cfgA = loadConfig(env); const dbA = openDb(env.DATABASE_PATH);
    const w = await makeWorld({ db: dbA, store: new EncryptedFileStore(new LocalFileStore(env.DATA_DIR), cfgA.keyring), provider: null, cfg: { keyring: cfgA.keyring, hmacKey: cfgA.hmacKey, nikEncKey: cfgA.nikEncKey } });
    const s = farmerFor(w, w.c1); const r = A.createReport(w.d, w.c1, baseInput(s.f.id, { landParcelId: s.land.id }));
    await A.addAttachment(w.d, w.c1, r.id, { data: await jpeg(51), name: "a.jpg", claimedMime: "image/jpeg" }, "att-s3-cli-0001");
    await CR.uploadContributionPhoto(w.d, w.c1, "farmer", s.f.id, { data: await jpeg(52), name: "f.jpg" }, { id: "ph-cli-f", capture: cam });
    await CR.uploadContributionPhoto(w.d, w.c1, "unit", s.unit.id, { data: await jpeg(53), name: "u.jpg" }, { id: "ph-cli-u", capture: cam });
    dbA.close();
    const outs: CliOut[] = []; const run = async (e: Record<string, string>, ...a: string[]) => { const o = await cli(e, ...a); outs.push(o); return o; };

    const chk = await run(env, "storage-check"); assert.equal(chk.status, 0, chk.stdout + chk.stderr); assert.equal(chk.json.ok, true);
    const dry = await run(env, "storage-migrate"); assert.equal(dry.status, 0, dry.stderr); assert.equal(dry.json.mode, "dry-run"); assert.equal(dry.json.counts["would-copy"], 3); assert.equal(f.objects.size, 0);
    const ex = await run(env, "storage-migrate", "--execute", "--report", join(root, "migrasi.json")); assert.equal(ex.status, 0, ex.stdout + ex.stderr); assert.equal(ex.json.counts.copied, 3);
    assert.equal(JSON.parse(readFileSync(join(root, "migrasi.json"), "utf8")).counts.copied, 3, "laporan migrasi tersimpan");
    const ver = await run(env, "storage-verify", "--target", "s3"); assert.equal(ver.status, 0, ver.stdout); assert.equal(ver.json.files.total, 3);

    const envS3 = { ...env, STORAGE_DRIVER: "s3" };
    const bk = await run(envS3, "backup", join(root, "bk", "20261206T000000Z-uji")); assert.equal(bk.status, 0, bk.stderr); assert.equal(bk.json.format, "ipit-backup/3"); assert.equal(bk.json.externalFiles, 3);
    assert.equal((await run(envS3, "verify-backup", join(root, "bk", "20261206T000000Z-uji"))).status, 0);
    const mir = await run(envS3, "files-mirror", "--to", `dir:${join(root, "cermin")}`, "--execute"); assert.equal(mir.status, 0, mir.stdout + mir.stderr); assert.equal(mir.json.counts.copied, 3);
    const envB = { ...env, DATABASE_PATH: join(root, "b", "ipit.sqlite"), DATA_DIR: join(root, "b", "files") };
    const noSrc = await run(envB, "restore", join(root, "bk", "20261206T000000Z-uji"), envB.DATABASE_PATH, envB.DATA_DIR); assert.equal(noSrc.status, 1); assert.match(noSrc.stderr, /files-from/);
    const rs = await run(envB, "restore", join(root, "bk", "20261206T000000Z-uji"), envB.DATABASE_PATH, envB.DATA_DIR, "--files-from", `dir:${join(root, "cermin")}`);
    assert.equal(rs.status, 0, rs.stdout + rs.stderr); assert.equal(rs.json.files.copied, 3); assert.equal(rs.json.integrity.ok, true); assert.equal(rs.json.keys.hmac, "match");

    const p1 = await run(envS3, "storage-local-prune"); assert.equal(p1.status, 1); assert.ok(p1.json.problems.length >= 3);
    const p2 = await run(envS3, "storage-local-prune", "--backup", join(root, "bk", "20261206T000000Z-uji"), "--restore-tested", "--staging-read-ok");
    assert.equal(p2.status, 0, p2.stdout); assert.equal(p2.json.mode, "dry-run"); assert.equal(p2.json.wouldDelete, 3); assert.equal(p2.json.confirmPhrase, "HAPUS-LOKAL-3");
    assert.equal(readdirSync(env.DATA_DIR, { recursive: true }).filter((x) => /\.jpg$|contrib|reports/.test(String(x))).length > 0, true, "dry-run tidak menghapus");
    for (const o of outs) { noSecret(o.stdout); noSecret(o.stderr); }
  } finally { rmSync(root, { recursive: true, force: true }); }
}));
