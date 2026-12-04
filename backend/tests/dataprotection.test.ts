// PHASE 2 — Perlindungan data: enkripsi at-rest (field + berkas + backup), kunci & rotasi, persetujuan, retensi/purge, jangkar, pemindaian kebocoran PII.
// Semua data SINTETIS.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync, appendFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { makeWorld, farmerFor, baseInput, jpeg, demoRule, CONSENTS, type World } from "./helpers";
import { startApi, upload } from "./http-helper";
import { openDb, q } from "../src/db";
import { KeyRing, DecryptError, parseKeyList, readSecret } from "../src/keys";
import { EncryptedFileStore, LocalFileStore, MemoryFileStore, FileIntegrityError } from "../src/storage";
import { loadConfig } from "../src/config";
import { createFarmer, getFarmer } from "../src/farmers";
import { recordConsent, listConsents, hasConsent } from "../src/consent";
import * as A from "../src/activity";
import { runPostSubmit } from "../src/pipeline";
import { processPending } from "../src/ai/queue";
import { reviewReport } from "../src/review";
import { reviewReward, listLedger } from "../src/reward";
import { runRetention, planRetention } from "../src/retention";
import { keyStatus, rotateKeys } from "../src/keyops";
import { backupEncrypted, verifyBackup, restoreEncrypted, checkIntegrity } from "../src/maintenance";
import { assertSeparateLocation, verifyAnchors, writeAnchor, startAnchorScheduler } from "../src/anchor";
import { signUrlParams } from "../src/crypto";
import { ScriptedProvider, type AiRequest } from "../src/ai/provider";
import { defaultHandler } from "./helpers";

const tmp = (p = "ipit-dp-") => mkdtempSync(join(tmpdir(), p));
const ring = (...kids: string[]) => new KeyRing(new Map(kids.map((k) => [k, randomBytes(32)])), kids.at(-1)!, null);
const code = (fn: () => unknown) => { try { fn(); return null; } catch (e) { return (e as { code?: string }).code ?? (e as Error).name; } };
const acode = async (p: Promise<unknown>) => p.then(() => null, (e) => (e as { code?: string }).code ?? (e as Error).name);
// Penanda sintetis yang mudah dicari di byte mentah, log, respons, dan payload AI.
const SECRET = { nik: "3299887766554433", phone: "081299887766", address: "Jalan Penanda Rahasia No. 77" };

/** Dunia dengan DB berkas + EncryptedFileStore di disk agar byte mentah dapat dipindai. */
async function diskWorld(provider?: ScriptedProvider | null) {
  const dir = tmp(); const db = openDb(join(dir, "ipit.sqlite")); const r = ring("k1");
  const store = new EncryptedFileStore(new LocalFileStore(join(dir, "data")), r);
  const w = await makeWorld({ db, store, provider: provider === undefined ? undefined : provider }); w.d.cfg.keyring = r;
  return { w, dir, r, store };
}
function markedFarmer(w: World, consents = CONSENTS()) {
  return createFarmer(w.d, w.c1, { fullName: "Petani Penanda", nik: SECRET.nik, phone: SECRET.phone, address: SECRET.address, provinceName: "Jawa Barat", regencyName: "Bandung", birthDate: "1979-09-09", consents });
}
/** Alur lapangan lengkap sampai reward disetujui (laporan & ledger final). */
async function fullFlow(w: World, farmerId?: string, seed = 1) {
  const s = farmerFor(w, w.c1, seed); const fid = farmerId ?? s.f.id;
  const r = A.createReport(w.d, w.c1, baseInput(fid, { landParcelId: farmerId ? null : s.land.id, title: `Laporan sintetis ${seed}` }));
  const v = (await A.addAttachment(w.d, w.c1, r.id, { data: await jpeg(seed), name: "bukti.jpg", claimedMime: "image/jpeg" }, `att-dp-${seed}-00000001`)).version;
  A.submitReport(w.d, w.c1, r.id, { expectedVersion: v }); runPostSubmit(w.d, r.id, w.c1); await processPending(w.d);
  reviewReport(w.d, w.rv, r.id, { action: "approve", reason: "Bukti memadai (sintetis)", expectedVersion: A.getReport(w.d, w.sa, r.id).version });
  const l = listLedger(w.d, w.sa, { reportId: r.id }).items[0]; if (l) reviewReward(w.d, w.rv, l.id, { action: "approve", reason: "Aturan demo" });
  return r.id;
}

// ---------------------------------------------------------------- Kunci & enkripsi
test("DP-KEY: AES-256-GCM field terikat konteks (AAD); kunci salah/konteks salah/ubahan ditolak; format v2.<kid>", () => {
  const r = ring("k1"); const c = r.encryptField("rahasia", "farmers.phone:F1");
  assert.match(c, /^v2\.k1\./); assert.ok(!c.includes("rahasia")); assert.equal(r.decryptField(c, "farmers.phone:F1"), "rahasia");
  assert.throws(() => r.decryptField(c, "farmers.phone:F2"), DecryptError, "salin nilai ke baris lain harus gagal");
  assert.throws(() => ring("k1").decryptField(c, "farmers.phone:F1"), DecryptError);
  const parts = c.split("."); parts[4] = Buffer.from("x").toString("base64url"); assert.throws(() => r.decryptField(parts.join("."), "farmers.phone:F1"), DecryptError);
  assert.notEqual(r.encryptField("rahasia", "a"), r.encryptField("rahasia", "a"), "IV acak per nilai");
});
test("DP-KEY: konfigurasi kunci — produksi wajib DATA_ENC_KEYS + atestasi volume; *_FILE dari secret manager; format kunci divalidasi", () => {
  const base = { NODE_ENV: "production", AI_PROVIDER: "none", NIK_ENC_KEY: Buffer.alloc(32, 1).toString("base64"), HMAC_KEY: Buffer.alloc(32, 2).toString("base64") };
  const k = `k1:${Buffer.alloc(32, 3).toString("base64")}`;
  assert.throws(() => loadConfig(base), /DATA_ENC_KEYS/);
  assert.throws(() => loadConfig({ ...base, DATA_ENC_KEYS: k }), /VOLUME_ENCRYPTION_ATTESTED/);
  assert.equal(loadConfig({ ...base, DATA_ENC_KEYS: k, VOLUME_ENCRYPTION_ATTESTED: "true" }).keyring.activeKid, "k1");
  assert.throws(() => loadConfig({ ...base, DATA_ENC_KEYS: `${k},k2:${Buffer.alloc(32, 4).toString("base64")}`, VOLUME_ENCRYPTION_ATTESTED: "true" }), /DATA_ENC_ACTIVE_KID/);
  assert.throws(() => parseKeyList("k1:" + Buffer.alloc(16).toString("base64")), /32/);
  assert.throws(() => parseKeyList("k 1:" + Buffer.alloc(32).toString("base64")));
  const files: Record<string, string> = { "/run/secrets/keys": k + "\n" };
  assert.equal(readSecret({ DATA_ENC_KEYS_FILE: "/run/secrets/keys" }, "DATA_ENC_KEYS", (p) => files[p]!), k);
  assert.throws(() => readSecret({ DATA_ENC_KEYS: k, DATA_ENC_KEYS_FILE: "/x" }, "DATA_ENC_KEYS", () => ""));
  const c = loadConfig({ ...base, NODE_ENV: "production", DATA_ENC_KEYS_FILE: "/run/secrets/keys", VOLUME_ENCRYPTION_ATTESTED: "true" }, (p) => files[p]!);
  assert.equal(c.consent.required, true, "persetujuan selalu wajib di produksi");
  assert.throws(() => loadConfig({ ...base, DATA_ENC_KEYS: k, VOLUME_ENCRYPTION_ATTESTED: "true", REQUIRE_CONSENT: "false" }));
});
test("DP-AT-REST: NIK/telepon/alamat dan berkas bukti TIDAK tersimpan sebagai teks biasa di disk; tetap terbaca lewat API berizin", async () => {
  const { w, dir } = await diskWorld(); const f = markedFarmer(w); await fullFlow(w);
  const row = q.one<Record<string, string>>(w.d.db, "SELECT nik_enc, phone, address FROM farmers WHERE id = ?", f.id)!;
  for (const v of Object.values(row)) assert.match(v, /^v2\.k1\./);
  w.d.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  const raw = Buffer.concat(readdirSync(dir).filter((n) => n.startsWith("ipit.sqlite")).map((n) => readFileSync(join(dir, n))));
  for (const s of Object.values(SECRET)) assert.ok(!raw.includes(Buffer.from(s)), `byte DB mentah memuat ${s.slice(0, 4)}…`);
  const files = readdirSync(join(dir, "data"), { recursive: true, withFileTypes: true }).filter((e) => e.isFile());
  assert.ok(files.length >= 1); for (const e of files) { const b = readFileSync(join(e.parentPath, e.name)); assert.equal(b.subarray(0, 4).toString(), "IPE2"); assert.ok(!b.includes(Buffer.from([0xff, 0xd8, 0xff]))); }
  const v = getFarmer(w.d, w.c1, f.id) as { phone: string; address: { address: string }; nikMasked: string };
  assert.equal(v.phone, SECRET.phone); assert.equal(v.address.address, SECRET.address); assert.ok(!JSON.stringify(v).includes(SECRET.nik));
});
test("DP-STORE: berkas terenkripsi terikat kunci penyimpanan (dipindah/ubah = gagal autentikasi); teks biasa lama hanya dibaca bila diizinkan", async () => {
  const inner = new MemoryFileStore(); const r = ring("k1"); const s = new EncryptedFileStore(inner, r);
  await s.put("a/1", Buffer.from("bukti-1"), "image/jpeg"); assert.equal((await s.get("a/1"))!.toString(), "bukti-1");
  await inner.put("a/2", (await inner.get("a/1"))!); assert.equal(await acode(s.get("a/2")), "FileIntegrityError", "objek dipindah ke kunci lain");
  const b = (await inner.get("a/1"))!; b[b.length - 1]! ^= 1; await inner.put("a/1", b); await assert.rejects(s.get("a/1"), FileIntegrityError);
  await inner.put("old", Buffer.from("teks-lama")); await assert.rejects(s.get("old"), FileIntegrityError);
  assert.equal((await new EncryptedFileStore(inner, r, { allowPlaintextRead: true }).get("old"))!.toString(), "teks-lama");
});

// ---------------------------------------------------------------- Rotasi kunci
test("DP-ROTATE: rotasi mengenkripsi ulang field & berkas ke kunci aktif; setelah itu kunci lama bisa dibuang; tercatat di audit", async () => {
  const dir = tmp(); const k1 = randomBytes(32), k2 = randomBytes(32); const local = new LocalFileStore(join(dir, "data"));
  const r1 = new KeyRing(new Map([["k1", k1]]), "k1"); const w = await makeWorld({ store: new EncryptedFileStore(local, r1) }); w.d.cfg.keyring = r1;
  const f = markedFarmer(w); await fullFlow(w);
  const r12 = new KeyRing(new Map([["k1", k1], ["k2", k2]]), "k2"); w.d.cfg.keyring = r12; w.d.store = new EncryptedFileStore(local, r12);
  const before = await keyStatus(w.d); assert.ok(before.notOnActiveKey >= 4, JSON.stringify(before));
  const res = await rotateKeys(w.d, { actor: "cli:uji" }); assert.ok(res.fields >= 3 && res.files >= 1, JSON.stringify(res));
  assert.equal((await keyStatus(w.d)).notOnActiveKey, 0); assert.equal((await rotateKeys(w.d, { actor: "cli:uji" })).fields, 0, "idempoten");
  const r2 = new KeyRing(new Map([["k2", k2]]), "k2"); w.d.cfg.keyring = r2; w.d.store = new EncryptedFileStore(local, r2);
  assert.equal((getFarmer(w.d, w.c1, f.id) as { phone: string }).phone, SECRET.phone);
  assert.equal((await checkIntegrity(w.d)).ok, true, "berkas terbaca dengan kunci baru saja");
  const au = q.one<{ detail_json: string }>(w.d.db, "SELECT detail_json FROM audit_logs WHERE action = 'keys.rotate' ORDER BY seq DESC");
  assert.ok(au && !Object.values(SECRET).some((s) => au.detail_json.includes(s)));
});

// ---------------------------------------------------------------- Persetujuan
test("DP-CONSENT: pendataan tanpa persetujuan ditolak; catatan append-only; pencabutan menghentikan laporan/unggahan baru", async () => {
  const w = await makeWorld();
  assert.equal(code(() => createFarmer(w.d, w.c1, { fullName: "Tanpa Izin", nik: "3201999900000001", provinceName: "Jawa Barat", regencyName: "Bandung" })), "CONSENT_REQUIRED");
  assert.equal(code(() => createFarmer(w.d, w.c1, { fullName: "Izin Ditolak", nik: "3201999900000002", provinceName: "Jawa Barat", regencyName: "Bandung", consent: { informed: true, given: false, consentDate: "2026-06-01", method: "tertulis", textVersion: "draft-0.1" } })), "CONSENT_REQUIRED");
  const f = createFarmer(w.d, w.c1, { fullName: "Izin Wizard", nik: "3201999900000003", provinceName: "Jawa Barat", regencyName: "Bandung", consent: { informed: true, given: true, consentDate: "2026-06-01", method: "tertulis", textVersion: "draft-0.1" } });
  assert.equal(hasConsent(w.d, f.id, "data_collection"), true); assert.equal(hasConsent(w.d, f.id, "ai_processing"), false, "wizard hanya mencatat pengumpulan data");
  assert.equal(code(() => createFarmer(w.d, w.c1, { fullName: "Masa Depan", nik: "3201999900000004", provinceName: "Jawa Barat", regencyName: "Bandung", consents: [{ ...CONSENTS()[0], givenOn: "2027-01-01" }] })), "VALIDATION");
  assert.throws(() => w.d.db.exec("UPDATE consent_records SET status = 'refused'"), /append-only|tidak boleh|ABORT|constraint/i);
  assert.throws(() => w.d.db.exec("DELETE FROM consent_records"));
  const s = farmerFor(w, w.c1, 5); const r = A.createReport(w.d, w.c1, baseInput(s.f.id, { landParcelId: s.land.id }));
  assert.equal(code(() => recordConsent(w.d, w.c1, s.f.id, { purpose: "data_collection", status: "withdrawn", method: "tertulis", noticeVersion: "draft-0.1" })), "VALIDATION", "pencabutan wajib alasan");
  recordConsent(w.d, w.c1, s.f.id, { purpose: "data_collection", status: "withdrawn", method: "tertulis", noticeVersion: "draft-0.1", reason: "Petani meminta berhenti (sintetis)" });
  assert.equal(code(() => A.createReport(w.d, w.c1, baseInput(s.f.id, { landParcelId: s.land.id, startTime: "13:00", endTime: "13:30" }))), "CONSENT_REQUIRED");
  assert.equal(await acode(A.addAttachment(w.d, w.c1, r.id, { data: await jpeg(9), name: "x.jpg", claimedMime: "image/jpeg" }, "att-dp-withdrawn-0001")), "CONSENT_REQUIRED");
  assert.ok(["FORBIDDEN", "NOT_FOUND"].includes(code(() => recordConsent(w.d, w.c2, s.f.id, { ...CONSENTS()[0] }))!), "hanya pendamping aktif (pendamping lain bahkan tidak melihat petani)");
  const items = listConsents(w.d, w.sa, s.f.id).history as { status: string }[]; assert.ok(items.some((c) => c.status === "withdrawn") && items.some((c) => c.status === "granted"), "riwayat lengkap tetap ada");
});
test("DP-CONSENT-AI: tanpa persetujuan pemrosesan AI tidak ada satu pun permintaan ke penyedia; pencabutan setelah antre juga menghentikan", async () => {
  const p = new ScriptedProvider(defaultHandler); const w = await makeWorld({ provider: p });
  const f = createFarmer(w.d, w.c1, { fullName: "Tanpa AI", nik: "3201888800000001", provinceName: "Jawa Barat", regencyName: "Bandung", consents: CONSENTS(false) });
  const r = A.createReport(w.d, w.c1, baseInput(f.id)); const v = (await A.addAttachment(w.d, w.c1, r.id, { data: await jpeg(3), name: "a.jpg", claimedMime: "image/jpeg" }, "att-dp-noai-00001")).version;
  A.submitReport(w.d, w.c1, r.id, { expectedVersion: v }); runPostSubmit(w.d, r.id, w.c1); await processPending(w.d);
  assert.equal(p.calls.length, 0); assert.ok(q.all<{ status: string }>(w.d.db, "SELECT status FROM ai_jobs WHERE report_id = ?", r.id).every((j) => j.status === "unavailable"));
  const s = farmerFor(w, w.c1, 6); const r2 = A.createReport(w.d, w.c1, baseInput(s.f.id, { landParcelId: s.land.id }));
  A.submitReport(w.d, w.c1, r2.id, { expectedVersion: A.getReport(w.d, w.c1, r2.id).version }); runPostSubmit(w.d, r2.id, w.c1);
  recordConsent(w.d, w.c1, s.f.id, { purpose: "ai_processing", status: "withdrawn", method: "tertulis", noticeVersion: "draft-0.1", reason: "Menolak AI (sintetis)" });
  await processPending(w.d); assert.equal(p.calls.length, 0, "pekerjaan yang sudah antre tidak dikirim setelah pencabutan");
});

// ---------------------------------------------------------------- Retensi
test("DP-RETENTION: dry-run tidak mengubah apa pun; execute menghapus berkas bukti laporan final (metadata+hash tetap), tercatat di audit & retention_runs", async () => {
  const { w, store } = await diskWorld(); demoRule(w); const done = await fullFlow(w, undefined, 1);
  const s = farmerFor(w, w.c1, 7); const open_ = A.createReport(w.d, w.c1, baseInput(s.f.id, { landParcelId: s.land.id, startTime: "14:00", endTime: "14:30" }));
  await A.addAttachment(w.d, w.c1, open_.id, { data: await jpeg(11), name: "draf.jpg", claimedMime: "image/jpeg" }, "att-dp-draft-000001");
  assert.equal(planRetention(w.d).attachments.length, 0, "tanpa RETENTION_ATTACHMENTS_DAYS tidak ada yang dihapus");
  w.d.cfg.retentionDays = { attachments: 30, aiResults: 30, sessions: 1, idempotency: 1 }; w.clock.t = new Date(w.clock.t.getTime() + 40 * 86_400_000);
  const dry = await runRetention(w.d, { execute: false, actor: "cli:uji" });
  assert.equal(dry.plan.attachments.length, 1, "hanya laporan final; draf tidak disentuh"); assert.equal(dry.plan.attachments[0]!.reportId, done);
  assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM activity_attachments WHERE purged_at IS NOT NULL")!.n, 0);
  const key = dry.plan.attachments[0]!.storageKey; assert.ok(await store.get(key));
  const ex = await runRetention(w.d, { execute: true, actor: "cli:uji" });
  assert.equal(ex.purged.attachments, 1); assert.ok(ex.purged.aiResults >= 1); assert.equal(await store.get(key), null);
  const att = q.one<{ purged_at: string; purge_run_id: string; sha256: string }>(w.d.db, "SELECT purged_at, purge_run_id, sha256 FROM activity_attachments WHERE storage_key = ?", key)!;
  assert.ok(att.purged_at && att.purge_run_id === ex.runId && att.sha256.length === 64);
  assert.equal(q.all(w.d.db, "SELECT id FROM retention_runs WHERE finished_at IS NOT NULL").length, 2);
  assert.ok(q.one(w.d.db, "SELECT seq FROM audit_logs WHERE action = 'retention.purge' AND entity_id = ?", ex.runId));
  assert.equal((await checkIntegrity(w.d)).ok, true, "berkas ter-purge bukan 'hilang'");
  const api = await startApi(w); try {
    const t = await api.as("sa@t.id"); const id = q.one<{ id: string }>(w.d.db, "SELECT id FROM activity_attachments WHERE storage_key = ?", key)!.id; const exp = Math.floor(w.clock.t.getTime() / 1000) + 600;
    assert.equal((await api.call("GET", `/ipit/files/${id}?exp=${exp}&sig=${signUrlParams(w.d.cfg.hmacKey, id, exp)}`, { token: t })).status, 410);
  } finally { await api.close(); }
  assert.equal((await runRetention(w.d, { execute: true, actor: "cli:uji" })).purged.attachments, 0, "idempoten");
});

// ---------------------------------------------------------------- Backup terenkripsi
test("DP-BACKUP: backup terenkripsi + manifest ber-MAC; manipulasi/kunci salah ditolak; restore menolak target yang ada", async () => {
  const { w, r } = await diskWorld(); markedFarmer(w); await fullFlow(w);
  const dir = join(tmp(), "bk"); const m = await backupEncrypted(w.d, r, dir);
  for (const n of ["db.sqlite.enc", ...m.files.map((f) => f.file)]) { const b = readFileSync(join(dir, n)); for (const s of Object.values(SECRET)) assert.ok(!b.includes(Buffer.from(s))); assert.ok(!b.includes(Buffer.from("SQLite format 3"))); }
  assert.ok(!existsSync(join(dir, ".tmp-plain.sqlite")), "salinan teks biasa sementara dihapus");
  assert.equal(verifyBackup(r, dir).ok, true); assert.equal(verifyBackup(ring("k1"), dir).ok, false);
  const man = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")); man.counts.attachments = 99; writeFileSync(join(dir, "manifest.json"), JSON.stringify(man));
  assert.ok(verifyBackup(r, dir).problems.some((p) => /MAC/.test(p)));
  const dir2 = join(tmp(), "bk"); await backupEncrypted(w.d, r, dir2); const out = tmp();
  const store = new EncryptedFileStore(new LocalFileStore(join(out, "data")), r); const res = await restoreEncrypted(r, dir2, join(out, "r.sqlite"), store);
  assert.equal(res.restoredFiles, m.files.length);
  await assert.rejects(restoreEncrypted(r, dir2, join(out, "r.sqlite"), store), /sudah ada/);
  const db2 = openDb(join(out, "r.sqlite")); assert.equal((await checkIntegrity({ db: db2, store })).ok, true); db2.close();
  appendFileSync(join(dir2, "db.sqlite.enc"), "x"); await assert.rejects(restoreEncrypted(r, dir2, join(out, "r2.sqlite"), store), /verifikasi/);
});

// ---------------------------------------------------------------- Jangkar audit
test("DP-ANCHOR: lokasi terpisah wajib; cermin, berkas hilang, jangkar basi terdeteksi; mode restore membedakan jendela kehilangan data", async () => {
  const w = await makeWorld(); const s = farmerFor(w, w.c1); const d = tmp(); const f = join(d, "a.jsonl"), m = join(tmp(), "m.jsonl");
  assert.throws(() => assertSeparateLocation({ databasePath: join(d, "ipit.sqlite"), dataDir: join(d, "data") }, f), /terpisah/);
  assert.throws(() => assertSeparateLocation({ databasePath: "/srv/db/x.sqlite", dataDir: "/srv/data" }, f, f), /berbeda/);
  assert.ok(!verifyAnchors(w.d.db, f).codes.includes("NO_ANCHORS") && verifyAnchors(w.d.db, f).codes.includes("ANCHOR_FILE_MISSING"));
  A.createReport(w.d, w.c1, baseInput(s.f.id, { landParcelId: s.land.id })); writeAnchor(w.d.db, f, w.clock.t, m);
  assert.equal(verifyAnchors(w.d.db, f, { mirrorFile: m, maxAgeMin: 60, now: w.clock.t }).ok, true);
  assert.deepEqual(verifyAnchors(w.d.db, f, { mirrorFile: m, maxAgeMin: 60, now: new Date(w.clock.t.getTime() + 3 * 3600_000) }).codes, ["ANCHOR_STALE"]);
  const extra = readFileSync(m, "utf8"); writeFileSync(m, ""); assert.ok(verifyAnchors(w.d.db, f, { mirrorFile: m }).codes.includes("MIRROR_MISMATCH"));
  assert.throws(() => writeAnchor(w.d.db, f, w.clock.t, m), /cermin/); writeFileSync(m, extra);
  // Simulasi restore dari backup lama: jangkar terbaru menunjuk entri yang tidak ada di basis terpulihkan.
  const bk = join(tmp(), "old.sqlite"); w.d.db.prepare("VACUUM INTO ?").run(bk);
  A.createReport(w.d, w.c1, baseInput(s.f.id, { landParcelId: s.land.id, startTime: "11:00", endTime: "11:30" })); writeAnchor(w.d.db, f, w.clock.t, m);
  const old = openDb(bk);
  assert.ok(verifyAnchors(old, f).codes.includes("AUDIT_ENTRY_MISSING"), "tanpa mode restore: terlihat seperti pemotongan");
  const rv = verifyAnchors(old, f, { restoreMode: true, mirrorFile: m }); assert.equal(rv.ok, true, rv.problems.join()); assert.equal(rv.restoreWindow!.anchorsAfterRestorePoint, 1); assert.equal(rv.warnings.length, 1);
  old.close();
  const stop = startAnchorScheduler(w.d.db, { anchor: { file: join(tmp(), "s.jsonl"), mirrorFile: null, intervalMin: 60 }, databasePath: join(d, "x.sqlite"), dataDir: join(d, "data") }); stop();
});

// ---------------------------------------------------------------- Pemindaian kebocoran PII
test("DP-LEAK: NIK/telepon/alamat tidak muncul di log, jejak audit, payload AI, respons galat, atau daftar/antrean", async () => {
  const logs: string[] = []; const orig = { log: console.log, error: console.error, warn: console.warn, info: console.info };
  for (const k of Object.keys(orig) as (keyof typeof orig)[]) console[k] = (...a: unknown[]) => { logs.push(a.map((x) => (x instanceof Error ? x.stack : typeof x === "string" ? x : JSON.stringify(x))).join(" ")); };
  const p = new ScriptedProvider(defaultHandler); const w = await makeWorld({ provider: p }); demoRule(w);
  const api = await startApi(w); const bodies: string[] = [];
  try {
    const t = await api.as("c1@t.id"); const call = async (...a: Parameters<typeof api.call>) => { const r = await api.call(...a); bodies.push(r.raw.toString("utf8")); return r; };
    const fr = await call("POST", "/ipit/farmers", { token: t, body: { fullName: "Petani Penanda", nik: SECRET.nik, phone: SECRET.phone, address: SECRET.address, provinceName: "Jawa Barat", regencyName: "Bandung", birthDate: "1979-09-09", consents: CONSENTS() } });
    assert.equal(fr.status, 201, fr.raw.toString());
    await call("POST", "/ipit/farmers", { token: t, body: { fullName: "Duplikat", nik: SECRET.nik, provinceName: "Jawa Barat", regencyName: "Bandung", consents: CONSENTS() } });
    await call("POST", "/ipit/farmers", { token: t, body: { fullName: "Salah", nik: SECRET.nik.slice(0, 10), phone: SECRET.phone, provinceName: "Jawa Barat", regencyName: "Bandung" } });
    await call("PATCH", `/ipit/farmers/${fr.json.id}`, { token: t, body: { phone: "081200000000", address: "Alamat Baru Sintetis", expectedVersion: fr.json.version } });
    const r = (await call("POST", "/ipit/activity-reports", { token: t, body: baseInput(fr.json.id) })).json;
    const up = await call("POST", `/ipit/activity-reports/${r.id}/attachments`, { token: t, form: upload(await jpeg(4), "f.jpg", "image/jpeg", "att-dp-leak-000001") });
    await call("POST", `/ipit/activity-reports/${r.id}/submit`, { token: t, body: { expectedVersion: up.json?.version ?? r.version + 1 } });
    await processPending(w.d);
    const ta = await api.as("sa@t.id");
    for (const path of ["/ipit/farmers", "/ipit/review/queue", "/ipit/audit?pageSize=200", `/ipit/farmers/${fr.json.id}/history`, `/ipit/farmers/${fr.json.id}/consents`, `/ipit/activity-reports/${r.id}`]) await call("GET", path, { token: ta });
  } finally { await api.close(); Object.assign(console, orig); }
  assert.ok(p.calls.length >= 1, "payload AI harus benar-benar diuji");
  const aiPayload = JSON.stringify(p.calls.map((c: AiRequest) => ({ ...c, images: c.images?.map(() => "[gambar]") })));
  const audit = q.all<{ detail_json: string }>(w.d.db, "SELECT detail_json FROM audit_logs").map((x) => x.detail_json).join("\n");
  const ai = q.all<{ output_json: string }>(w.d.db, "SELECT output_json FROM ai_results").map((x) => x.output_json).join("\n");
  const sinks = { log: logs.join("\n"), audit, aiPayload, aiResults: ai, apiResponses: bodies.filter((b) => !b.includes('"phone"')).join("\n") };
  for (const [sink, text] of Object.entries(sinks)) for (const [k, v] of Object.entries({ ...SECRET, phoneBaru: "081200000000", alamatBaru: "Alamat Baru Sintetis" })) assert.ok(!text.includes(v), `${k} bocor ke ${sink}`);
  assert.ok(!aiPayload.includes("Petani Penanda"), "nama petani tidak dikirim ke AI");
  assert.ok(!bodies.join("\n").includes(SECRET.nik), "NIK lengkap tidak pernah ada di respons API mana pun (hanya tersamar)");
});

// ---------------------------------------------------------------- Backup mencakup semua sumber berkas (integrasi 006)
test("DP-BACKUP-ALL: backup/restore/integritas mencakup foto lahan, bukti persetujuan, dan dokumen pendaftaran (view stored_files)", async () => {
  const { w, r } = await diskWorld();
  const { submitRegistration } = await import("../src/registrations");
  const L = await import("../src/lands");
  const { uploadConsentEvidence } = await import("../src/farmers");
  const s = farmerFor(w, w.c1, 1);
  const land = L.createLandV2(w.d, w.c1, { farmerId: s.f.id, name: "Lahan Cadangan", location: { provinceName: "Jawa Barat", regencyName: "Bandung", districtName: "Cileunyi", villageName: "Cibiru", detail: "" }, usages: ["sawah"], mainUsage: "sawah", commodity: "", tenure: "milik-sendiri", tenureNote: "", hasFormalTitle: null, accessConditions: "", notes: "" });
  await L.uploadLandPhoto(w.d, w.c1, land.id, { data: await jpeg(61), name: "batas.jpg" }, { id: "bk-photo-1", category: "batas-1" });
  await uploadConsentEvidence(w.d, w.c1, s.f.id, { data: await jpeg(62), name: "formulir.jpg" });
  const img = await jpeg(63);
  await submitRegistration(w.d, { fullName: "Pemuda Cadangan", nik: "3273010302019999", birthPlace: "Bandung", birthDate: "2001-02-03", gender: "L", whatsapp: "081234500019", email: "cadangan@contoh.invalid",
    provinceName: "Jawa Barat", regencyName: "Bandung", districtName: "Cileunyi", villageName: "Cibiru", address: "Jl. Sintetis", postalCode: "", education: "s1", institution: "Universitas Contoh", occupation: "mahasiswa", experience: "", motivation: "Membantu petani.", consentVerification: "true" },
    [{ field: "profilePhoto", data: img, name: "foto.jpg" }, { field: "idPhoto", data: img, name: "ktp.jpg" }]);
  const sources = q.all<{ source: string; n: number }>(w.d.db, "SELECT source, COUNT(*) AS n FROM stored_files GROUP BY source").map((x) => x.source).sort();
  assert.deepEqual(sources, ["consent_evidence", "land_photo", "registration_document"]);
  const total = q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM stored_files WHERE purged_at IS NULL")!.n;
  assert.equal((await checkIntegrity(w.d, { verifyFiles: true })).ok, true);
  const dir = join(tmp(), "bk"); const m = await backupEncrypted(w.d, r, dir);
  assert.equal(m.files.length, total, "semua berkas (semua sumber) ikut dicadangkan");
  for (const f of m.files) { const b = readFileSync(join(dir, f.file)); assert.ok(!b.includes(Buffer.from([0xff, 0xd8, 0xff])), "berkas cadangan terenkripsi"); }
  assert.equal(verifyBackup(r, dir).ok, true);
  const out = tmp(); const store = new EncryptedFileStore(new LocalFileStore(join(out, "data")), r);
  const res = await restoreEncrypted(r, dir, join(out, "r.sqlite"), store); assert.equal(res.restoredFiles, total);
  const db2 = openDb(join(out, "r.sqlite")); assert.equal((await checkIntegrity({ db: db2, store }, { verifyFiles: true })).ok, true); db2.close();
});
