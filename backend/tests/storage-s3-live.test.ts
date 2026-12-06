// UJI INTEGRASI S3 NYATA (MinIO lokal atau bucket STAGING Biznet Gio NEO). DILEWATI bila S3_IT_ENDPOINT kosong.
// JANGAN arahkan ke bucket produksi. Semua objek uji ditulis di bawah S3_IT_PREFIX + "it-<acak>/" dan dihapus lagi.
// Contoh (kredensial lewat berkas, tidak pernah di argv/log):
//   S3_IT_ENDPOINT=https://nos.wjv-1.neo.id S3_IT_REGION=<hasil uji> S3_IT_BUCKET=<bucket-staging> S3_IT_PREFIX=ipit-it/ \
//   S3_IT_FORCE_PATH_STYLE=<true|false> S3_IT_ACCESS_KEY_ID_FILE=/run/secrets/s3_ak S3_IT_SECRET_ACCESS_KEY_FILE=/run/secrets/s3_sk \
//   npx tsx --tsconfig tsconfig.json --test tests/storage-s3-live.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { loadS3Config } from "../src/config";
import { S3FileStore } from "../src/storage-s3";
import { EncryptedFileStore, StorageUnavailableError } from "../src/storage";
import { KeyRing } from "../src/keys";
import { storageCheck } from "../src/storage-ops";

const enabled = !!process.env.S3_IT_ENDPOINT?.trim();
const live = () => { const c = loadS3Config(process.env, "S3_IT_"); return { ...c, prefix: `${c.prefix}it-${randomBytes(4).toString("hex")}/` }; };

test("S3 NYATA: storage-check (HeadBucket, versioning, put/head/get/delete)", { skip: !enabled && "S3_IT_ENDPOINT kosong — uji S3 nyata dilewati" }, async () => {
  const r = await storageCheck(new S3FileStore(live()));
  console.log(JSON.stringify({ target: r.target, versioning: r.versioning, steps: r.steps }, null, 2));
  assert.equal(r.ok, true, JSON.stringify(r.steps));
});
test("S3 NYATA: kontrak terenkripsi (ciphertext di penyedia, SHA-256 cocok, hapus idempoten, objek hilang = null)", { skip: !enabled && "S3_IT_ENDPOINT kosong" }, async () => {
  const raw = new S3FileStore(live()); const ring = new KeyRing(new Map([["it", randomBytes(32)]]), "it"); const store = new EncryptedFileStore(raw, ring);
  const plain = randomBytes(300_000); const key = "reports/it-report/it-att-0001";
  try {
    await store.put(key, plain, "image/jpeg");
    const stored = (await raw.get(key))!; assert.equal(KeyRing.blobKid(stored), "it"); assert.equal(stored.includes(plain.subarray(1000, 1064)), false);
    assert.deepEqual(await store.get(key), plain);
    const h = (await raw.head(key))!; assert.equal(h.size, stored.length);
    assert.equal(await store.get("reports/it-report/tidak-ada"), null);
  } finally { await store.delete(key); await store.delete(key); }
  assert.equal(await store.get(key), null);
});
test("S3 NYATA: kredensial salah ditolak sebagai galat 'auth' tanpa membocorkan kunci", { skip: !enabled && "S3_IT_ENDPOINT kosong" }, async () => {
  const c = live(); const bad = new S3FileStore({ ...c, secretAccessKey: `${c.secretAccessKey}x`, maxAttempts: 1 });
  const e = await bad.ping().then(() => null, (x: unknown) => x);
  assert.ok(e instanceof StorageUnavailableError); assert.equal(e.reason, "auth"); assert.ok(!String(e).includes(c.secretAccessKey));
});
