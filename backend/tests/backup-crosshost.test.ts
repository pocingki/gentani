// Backup → restore "lintas host" lewat CLI NYATA (proses terpisah, berkas di disk, data SINTETIS).
// "Host" A dan B = dua akar direktori & dua konfigurasi berbeda di mesin yang sama; backup DISALIN (bukan dibaca di tempat).
// Ini membuktikan tooling & pemeriksaannya, BUKAN pemulihan di host fisik lain (lihat docs/CROSS-HOST-BACKUP-RESTORE.md).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { makeWorld, farmerFor, baseInput, jpeg } from "./helpers";
import { loadConfig } from "../src/config";
import { openDb } from "../src/db";
import { EncryptedFileStore, LocalFileStore } from "../src/storage";
import * as A from "../src/activity";
import { placeHold } from "../src/legal-hold";
import { compareSnapshot, dbSnapshot } from "../src/maintenance";

const BACKEND = join(import.meta.dirname, "..");
const k = () => randomBytes(32).toString("base64");
const run = (env: Record<string, string>, ...a: string[]) => {
  const r = spawnSync(process.execPath, ["--import", "tsx", "src/maintenance-cli.ts", ...a], { cwd: BACKEND, env: { PATH: process.env.PATH ?? "", SYSTEMROOT: process.env.SYSTEMROOT ?? "", ...env }, encoding: "utf8" });
  let json: any = null; try { json = JSON.parse(r.stdout); } catch { /* bukan JSON */ }
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, json };
};

test("XHOST-RESTORE: backup host A → salin → restore host B: integritas, kepala audit, potret tabel, legal hold, sidik jari kunci, jangkar; negatif: kunci HMAC/data berbeda & manifest diubah", async () => {
  const root = mkdtempSync(join(tmpdir(), "ipit-xhost-"));
  try {
    const keys = { NIK_ENC_KEY: k(), HMAC_KEY: k(), DATA_ENC_KEYS: `xh1:${k()}` };
    const A_ = join(root, "hostA"), B_ = join(root, "hostB"); mkdirSync(join(A_, "anchor"), { recursive: true }); mkdirSync(join(B_, "anchor"), { recursive: true });
    const envA = { NODE_ENV: "test", AI_PROVIDER: "none", ...keys, DATABASE_PATH: join(A_, "data", "ipit.sqlite"), DATA_DIR: join(A_, "data", "files"), AUDIT_ANCHOR_FILE: join(A_, "anchor", "a.jsonl"), IPIT_OPERATOR: "uji-xhost" };

    // ---- Host A: data sintetis lewat alur domain (petani, lahan, laporan + 2 foto), legal hold pada petani
    const cfgA = loadConfig(envA); const dbA = openDb(envA.DATABASE_PATH); const storeA = new EncryptedFileStore(new LocalFileStore(envA.DATA_DIR), cfgA.keyring);
    const w = await makeWorld({ db: dbA, store: storeA, provider: null, cfg: { keyring: cfgA.keyring, hmacKey: cfgA.hmacKey, nikEncKey: cfgA.nikEncKey } });
    const s = farmerFor(w, w.c1, 1); const r = A.createReport(w.d, w.c1, baseInput(s.f.id, { landParcelId: s.land.id, title: "Laporan sintetis lintas host" }));
    for (let i = 0; i < 2; i++) await A.addAttachment(w.d, w.c1, r.id, { data: await jpeg(700 + i), name: `b${i}.jpg`, claimedMime: "image/jpeg" }, `att-xhost-${i}-00000001`);
    const holdId = placeHold(dbA, { scope: "farmer", scopeId: s.f.id, reason: "Sengketa sintetis (uji)", reference: "REF-SINTETIS" }, "uji", w.clock.t);
    const before = dbSnapshot(dbA); dbA.close();

    assert.equal(run(envA, "migrate", "--status").status, 0, "tidak ada migrasi tertunda di A");
    const fpA = run(envA, "keys-fingerprint"); assert.equal(fpA.status, 0); assert.match(fpA.json.fingerprints.hmac, /^[0-9a-f]{16}$/);
    assert.ok(!fpA.stdout.includes(keys.HMAC_KEY) && !fpA.stdout.includes(keys.DATA_ENC_KEYS.split(":")[1]!), "sidik jari tidak membocorkan kunci");
    assert.equal(run(envA, "anchor").status, 0);
    const bk = run(envA, "backup", join(A_, "backup", "b1")); assert.equal(bk.status, 0, bk.stderr); assert.equal(bk.json.files, 2); assert.equal(bk.json.activeLegalHolds, 1);
    const man = JSON.parse(readFileSync(join(A_, "backup", "b1", "manifest.json"), "utf8"));
    assert.deepEqual(man.snapshot.tables, before.tables, "potret backup = isi DB sumber"); assert.equal(Object.keys(man.keyFingerprints).length, 3);
    assert.ok(!JSON.stringify(man).includes(keys.HMAC_KEY), "manifest tanpa kunci");

    // ---- "Transfer" ke host B (salinan backup + salinan jangkar; host B tidak dapat membaca direktori A)
    cpSync(join(A_, "backup", "b1"), join(B_, "incoming", "b1"), { recursive: true }); cpSync(envA.AUDIT_ANCHOR_FILE, join(B_, "anchor", "a.jsonl"));
    const envB = { ...envA, DATABASE_PATH: join(B_, "restored", "ipit.sqlite"), DATA_DIR: join(B_, "restored", "files"), AUDIT_ANCHOR_FILE: join(B_, "anchor", "a.jsonl") };
    assert.equal(run(envB, "verify-backup", join(B_, "incoming", "b1")).status, 0);
    const rs = run(envB, "restore", join(B_, "incoming", "b1"), envB.DATABASE_PATH, envB.DATA_DIR);
    assert.equal(rs.status, 0, rs.stdout + rs.stderr);
    assert.equal(rs.json.integrity.ok, true); assert.equal(rs.json.auditHeadMatchesManifest, true); assert.equal(rs.json.restoredFiles, 2);
    assert.equal(rs.json.snapshot.ok, true, JSON.stringify(rs.json.snapshot)); assert.deepEqual(rs.json.legalHolds, { expectedActive: 1, missing: [], extra: [] });
    assert.ok(Object.values(rs.json.keys).every((v) => v === "match"), JSON.stringify(rs.json.keys)); assert.equal(rs.json.anchors.ok, true);
    assert.ok(typeof rs.json.durationMs === "number");
    // Instance B berdiri sendiri: hold aktif, integritas lulus, tanpa migrasi tertunda
    const holds = run(envB, "legal-hold-list"); assert.equal(holds.status, 0); assert.deepEqual(holds.json.map((h: { id: string }) => h.id), [holdId], "legal hold ikut terpulihkan & tetap aktif");
    assert.equal(run(envB, "check").status, 0); assert.equal(run(envB, "migrate", "--status").status, 0);
    const dbB = openDb(envB.DATABASE_PATH); try { assert.equal(compareSnapshot(before, dbSnapshot(dbB)).ok, true); } finally { dbB.close(); }
    assert.ok(readFileSync(join(A_, "data", "ipit.sqlite")).length > 0, "restore tidak menyentuh sumber");

    // ---- NEGATIF
    const envHmac = { ...envB, HMAC_KEY: k(), DATABASE_PATH: join(B_, "r2", "ipit.sqlite"), DATA_DIR: join(B_, "r2", "files") };
    const bad1 = run(envHmac, "restore", join(B_, "incoming", "b1"), envHmac.DATABASE_PATH, envHmac.DATA_DIR);
    assert.equal(bad1.status, 1, "HMAC_KEY berbeda → gagal (indeks NIK akan rusak diam-diam)"); assert.equal(bad1.json.keys.hmac, "MISMATCH");
    const envData = { ...envB, DATA_ENC_KEYS: `xh1:${k()}`, DATABASE_PATH: join(B_, "r3", "ipit.sqlite"), DATA_DIR: join(B_, "r3", "files") };
    const bad2 = run(envData, "restore", join(B_, "incoming", "b1"), envData.DATABASE_PATH, envData.DATA_DIR);
    assert.equal(bad2.status, 1); assert.match(bad2.stderr, /tidak lolos verifikasi/, "kunci data salah → ditolak sebelum menulis");
    const exist = run(envB, "restore", join(B_, "incoming", "b1"), envB.DATABASE_PATH, envB.DATA_DIR); assert.equal(exist.status, 1, "tidak menimpa DB yang sudah ada");
    const tampered = { ...man, snapshot: { ...man.snapshot, activeLegalHolds: [] } }; writeFileSync(join(B_, "incoming", "b1", "manifest.json"), JSON.stringify(tampered));
    const vt = run(envB, "verify-backup", join(B_, "incoming", "b1")); assert.equal(vt.status, 1); assert.ok(vt.json.problems.some((p: string) => /MAC manifest/.test(p)), "menghapus legal hold dari manifest terdeteksi (MAC)");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("MIGRATE CLI: --status pada DB kosong → exit 2 + daftar tertunda; migrate → diterapkan & tercatat di audit; --status → 0", () => {
  const root = mkdtempSync(join(tmpdir(), "ipit-mig-"));
  try {
    const env = { NODE_ENV: "test", AI_PROVIDER: "none", NIK_ENC_KEY: k(), HMAC_KEY: k(), DATA_ENC_KEYS: `m1:${k()}`, DATABASE_PATH: join(root, "ipit.sqlite"), DATA_DIR: join(root, "files"), IPIT_OPERATOR: "uji-migrasi" };
    const st = run(env, "migrate", "--status"); assert.equal(st.status, 2); assert.ok(st.json.pending.includes("001_init.sql") && st.json.pending.includes("010_mfa_governance_ui.sql"));
    const m = run(env, "migrate"); assert.equal(m.status, 0, m.stderr); assert.equal(m.json.applied.length, st.json.pending.length);
    assert.equal(run(env, "migrate", "--status").status, 0); assert.deepEqual(run(env, "migrate").json.applied, [], "idempoten");
    const db = openDb(env.DATABASE_PATH); try { assert.equal((db.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'system.migrate'").get() as { n: number }).n, 1); } finally { db.close(); }
    writeFileSync(join(root, "STOP"), "x");
    assert.equal(run({ ...env, EMERGENCY_STOP_FILE: join(root, "STOP") }, "migrate").status, 3, "migrasi ditolak saat emergency stop (kecuali --allow-during-emergency)");
  } finally { rmSync(root, { recursive: true, force: true }); }
});
