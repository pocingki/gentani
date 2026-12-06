import { loadConfig } from "./config";
import { createDeps } from "./bootstrap";
import { backupEncrypted, checkIntegrity, compareSnapshot, dbSnapshot, restoreEncrypted, verifyBackup } from "./maintenance";
import { keyFingerprint } from "./keys";
import { readdirSync } from "node:fs";
import { MIGRATIONS_DIR } from "./db";
import { migrateDown, openDb, migrate } from "./db";
import { assertSeparateLocation, verifyAnchors, writeAnchor } from "./anchor";
import { runRetention } from "./retention";
import { keyStatus, rotateKeys } from "./keyops";
import { EncryptedFileStore, LocalFileStore } from "./storage";
import { createFileStore, storeFromSpec, S3FileStore } from "./storage-s3";
import { localPrune, migrateFiles, mirrorFiles, storageCheck } from "./storage-ops";
import { userInfo } from "node:os";
import { audit } from "./audit";
import { join } from "node:path";
import { pilotPreflight } from "./preflight";
import { emergencyStoppedNow } from "./emergency";
import { operatorResetMfa } from "./mfa";
import { activeHolds, placeHold, releaseHold, type HoldScope } from "./legal-hold";
import { retentionReport } from "./retention";
import { buildPilotReport, computeWorkflow, reportMarkdown, verifyPilotAttachments, verifyPilotChain } from "./pilot";
import { writeFileSync, unlinkSync, existsSync } from "node:fs";

const [cmd, ...rest] = process.argv.slice(2); const arg = rest.find((a) => !a.startsWith("--")); const has = (f: string) => rest.includes(f);
const flag = (f: string) => { const i = rest.indexOf(f); return i >= 0 && rest[i + 1] !== undefined && !rest[i + 1]!.startsWith("--") ? rest[i + 1] : undefined; };
const cfg = loadConfig();
const actor = `cli:${process.env.IPIT_OPERATOR?.trim() || (() => { try { return userInfo().username; } catch { return "unknown"; } })()}`;
const USAGE = `Perintah:
  pilot-status [--json]               status workflow Controlled Pilot (dihitung dari evidence; tidak mengubah apa pun)
  pilot-report [--md] [--out <berkas>] laporan pilot (JSON/Markdown) termasuk evidence + hash
  pilot-verify                        verifikasi rantai evidence + hash lampiran (exit 1 bila rusak)
  backup <dir-tujuan>                 backup TERENKRIPSI (DB + manifest ber-MAC; berkas ikut bila BACKUP_FILES_MODE=inline)
  verify-backup <dir>                 verifikasi backup tanpa memulihkan
  restore <dir> <db-tujuan> <dir-berkas-tujuan>|--target s3 [--files-from dir:<p>|s3mirror|s3] [--files-in-place]
                                      pulihkan ke lokasi BARU lalu cek integritas (objek yang sudah ada di target tidak pernah ditimpa)
  storage-check [--target s3|s3mirror]   uji koneksi bucket NYATA (HeadBucket, versioning, put/head/get/delete objek uji)
  storage-migrate [--from local] [--to s3] [--execute] [--report <berkas>]   salin berkas terenkripsi apa adanya + verifikasi (bawaan dry-run)
  storage-verify [--target s3|local|dir:<p>|s3mirror]   setiap berkas hidup: ada, terdekripsi, SHA-256 cocok DB
  files-mirror --to s3mirror|dir:<p> [--execute] [--verify] [--keep-purged]   cermin inkremental berkas (bawaan dry-run)
  storage-local-prune --backup <dir> --restore-tested --staging-read-ok [--apply --confirm HAPUS-LOKAL-<n>]   hapus salinan lokal (bawaan dry-run)
  migrate [--status]                  terapkan migrasi tertunda (eksplisit, untuk pipeline deploy) | --status: daftar tertunda (exit 2 bila ada)
  keys-fingerprint                    sidik jari kunci (bukan kunci) untuk kustodi & pencocokan restore lintas host
  check                               cek integritas DB, rantai audit, berkas (dekripsi + hash)
  anchor [berkas]                     tulis jangkar audit (default AUDIT_ANCHOR_FILE; cermin AUDIT_ANCHOR_MIRROR_FILE)
  verify-anchor [berkas] [--restore]  verifikasi jangkar (berkas hilang, basi, cermin, potong/tulis ulang)
  retention [--execute]               purge sesuai RETENTION_*_DAYS (default dry-run)
  keys-status                         jumlah data per kunci enkripsi
  keys-rotate [--rehash-nik]          enkripsi ulang ke kunci aktif (DATA_ENC_ACTIVE_KID)
  rollback --yes-delete-data          batalkan migrasi terakhir (MENGHAPUS DATA)
  retention-report [--assume land_photo=365,...]   inventaris retensi READ-ONLY + jumlah terdampak (nilai --assume ditandai HIPOTETIS)
  mfa-reset --email <akun> --reason ".."   (perangkat & kode pemulihan hilang; sesi dicabut; masa tahan step-up berlaku)
  legal-hold-place --scope farmer|land|report|registration|file --scope-id <id> --reason ".." [--ref ..]
  legal-hold-release --hold-id <id> --reason ".."  |  legal-hold-list
  emergency-stop on --reason ".." | off --reason ".." | status   (butuh EMERGENCY_STOP_FILE)
  pilot-preflight [--verify-files] [--json]   pemeriksaan pra-pilot READ-ONLY (konfigurasi, data demo, kebijakan, integritas)`;

const fingerprints = () => ({ ...Object.fromEntries(cfg.keyring.kids().map((k) => [`data:${k}`, cfg.keyring.fingerprint(k)])), hmac: keyFingerprint("hmac", cfg.hmacKey), nik: keyFingerprint("nik", cfg.nikEncKey) });
if (cmd === "migrate") {
  // Dipanggil pipeline deploy SEBELUM kontainer baru menerima trafik (server juga bermigrasi saat start; ini membuat langkahnya eksplisit & tercatat).
  const db = openDb(cfg.databasePath);
  try {
    db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)");
    const done = new Set((db.prepare("SELECT name FROM schema_migrations").all() as { name: string }[]).map((r) => r.name));
    const pending = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql") && !f.endsWith(".down.sql") && !done.has(f)).sort();
    const unknown = [...done].filter((n) => !readdirSync(MIGRATIONS_DIR).includes(n)); // DB lebih baru dari kode (mis. setelah rollback aplikasi)
    if (has("--status")) { console.log(JSON.stringify({ applied: done.size, pending, unknownInDb: unknown }, null, 2)); process.exitCode = pending.length ? 2 : 0; }
    else {
      if (emergencyStoppedNow(cfg) && !has("--allow-during-emergency")) { console.error("Ditolak: mode darurat aktif. Tambah --allow-during-emergency bila migrasi adalah bagian remediasi."); process.exit(3); }
      const applied = migrate(db);
      if (applied.length) audit(db, null, "system.migrate", "system", null, { applied, actor }, new Date());
      console.log(JSON.stringify({ applied, unknownInDb: unknown }, null, 2));
    }
  } catch (e) { console.error((e as Error).message); process.exitCode = 1; } finally { db.close(); }
  process.exit();
}
if (cmd === "keys-fingerprint") { console.log(JSON.stringify({ activeKid: cfg.keyring.activeKid, fingerprints: fingerprints(), note: "Sidik jari, BUKAN kunci. Catat di register kustodi; host restore harus menghasilkan nilai yang sama." }, null, 2)); process.exit(); }

if (cmd === "pilot-preflight") {
  // READ-ONLY: tidak menjalankan migrasi (migrasi yang belum diterapkan justru dilaporkan) dan tidak mengubah data.
  const db = openDb(cfg.databasePath); const store = createFileStore(cfg);
  try {
    const r = await pilotPreflight({ db, store, cfg }, { verifyFiles: has("--verify-files"), migrationsDir: join(import.meta.dirname, "..", "migrations") });
    if (has("--json")) console.log(JSON.stringify(r, null, 2));
    else { for (const c of r.checks) console.log(`${c.status.padEnd(8)} ${c.category.padEnd(9)} ${c.id.padEnd(20)} ${c.title} — ${c.detail}`); console.log(`
Ringkasan: ${JSON.stringify(r.summary)} → ${r.ready ? "tanpa FAIL (MANUAL tetap wajib dibuktikan)" : "BELUM SIAP: ada FAIL"}`); }
    process.exitCode = r.ready ? 0 : 1;
  } finally { db.close(); }
  process.exit();
}

if (cmd === "restore") {
  // Restore TIDAK membuka basis produksi: menulis ke lokasi baru, lalu memeriksa hasilnya.
  const valued = new Set(["--files-from", "--target"]);
  const [dir, dbOut, filesOut] = rest.filter((a, i) => !a.startsWith("--") && !valued.has(rest[i - 1] ?? ""));
  try {
    const toS3 = flag("--target") === "s3";
    if (!dir || !dbOut || (!filesOut && !toS3)) throw new Error("Pemakaian: npm run db:restore -- <dir-backup> <db-tujuan.sqlite> <dir-berkas-tujuan> | --target s3  [--files-from dir:<p>|s3mirror|s3] [--files-in-place]");
    const t0 = Date.now();
    const store = new EncryptedFileStore(toS3 ? storeFromSpec("s3", cfg) : new LocalFileStore(filesOut!), cfg.keyring);
    const fromSpec = flag("--files-from"); const filesFrom = fromSpec ? storeFromSpec(fromSpec, cfg, { mustExist: true }) : undefined;
    const r = await restoreEncrypted(cfg.keyring, dir, dbOut, store, { filesFrom, filesInPlace: has("--files-in-place") });
    const db = openDb(dbOut);
    // Potret SEBELUM migrasi lokal (hasil restore = isi backup persis), lalu migrasi bila kode target lebih baru.
    const snap = r.manifest.snapshot ? compareSnapshot(r.manifest.snapshot, dbSnapshot(db)) : null;
    migrate(db); const rep = await checkIntegrity({ db, store });
    const fp = fingerprints(); const want = r.manifest.keyFingerprints ?? {};
    const keyCheck = Object.fromEntries(Object.entries(want).map(([k, v]) => [k, fp[k as keyof typeof fp] === v ? "match" : fp[k as keyof typeof fp] ? "MISMATCH" : "MISSING"]));
    const keysOk = Object.values(keyCheck).every((v) => v === "match");
    const anchorFile = cfg.anchor.file; const anc = anchorFile ? verifyAnchors(db, anchorFile, { restoreMode: true, mirrorFile: cfg.anchor.mirrorFile }) : null;
    const head = db.prepare("SELECT hash FROM audit_logs WHERE seq = ?").get(r.manifest.counts.auditHeadSeq ?? -1) as { hash: string } | undefined;
    const headOk = r.manifest.counts.auditHeadSeq === null || head?.hash === r.manifest.counts.auditHeadHash;
    db.close();
    const holds = r.manifest.snapshot ? { expectedActive: r.manifest.snapshot.activeLegalHolds.length, missing: snap!.missingHolds, extra: snap!.extraHolds } : "backup lama tanpa potret (tidak dapat dibandingkan)";
    const filesOk = !r.files.conflicts.length && !r.files.missing.length && !r.files.unverified.length;
    console.log(JSON.stringify({ restoredFiles: r.restoredFiles, filesMode: r.filesMode, files: r.files, target: store.describe(), backupCreatedAt: r.manifest.createdAt, integrity: rep, auditHeadMatchesManifest: headOk, anchors: anc,
      snapshot: snap ?? "backup lama tanpa potret", legalHolds: holds, keys: keyCheck, durationMs: Date.now() - t0 }, null, 2));
    // HMAC/NIK berbeda = pencarian & deduplikasi NIK rusak diam-diam → gagal keras.
    process.exitCode = rep.ok && filesOk && headOk && (!anc || anc.ok) && (!snap || snap.ok) && keysOk ? 0 : 1;
  } catch (e) { console.error((e as Error).message); process.exitCode = 1; }
} else if (cmd === "verify-backup") {
  if (!arg) { console.error("Pemakaian: npm run db:verify-backup -- <dir-backup>"); process.exitCode = 1; }
  else { const v = verifyBackup(cfg.keyring, arg); console.log(JSON.stringify({ ok: v.ok, problems: v.problems, createdAt: v.manifest?.createdAt, files: v.manifest?.files.length, filesMode: v.manifest?.filesMode ?? "inline", externalFiles: v.manifest?.externalFiles?.length ?? 0, keyId: v.manifest?.keyId }, null, 2)); process.exitCode = v.ok ? 0 : 1; }
} else {
  // Emergency stop: perintah yang mengubah data/kebijakan ditolak selama mode darurat (keys-rotate & legal hold tetap: remediasi/protektif).
  const BLOCKED_IN_EMERGENCY = (c: string | undefined) => c === "mfa-reset" || c === "rollback" || (c === "retention" && has("--execute"));
  if (BLOCKED_IN_EMERGENCY(cmd) && emergencyStoppedNow(cfg)) { console.error(`Ditolak: mode darurat aktif (${cfg.emergencyStopFile}). Matikan dulu: npm run ops:emergency-stop -- off --reason "..."`); process.exit(3); }
  const d = createDeps(cfg);
  try {
    if (cmd === "backup") { if (!arg) throw new Error("Pemakaian: npm run db:backup -- <dir-tujuan>"); const m = await backupEncrypted(d, cfg.keyring, arg, { keyFingerprints: { hmac: keyFingerprint("hmac", cfg.hmacKey), nik: keyFingerprint("nik", cfg.nikEncKey) }, filesMode: cfg.storage.backupFilesMode }); console.log(JSON.stringify({ dir: arg, keyId: m.keyId, format: m.format, filesMode: m.filesMode ?? "inline", files: m.files.length, externalFiles: m.externalFiles?.length ?? 0, purgedNotIncluded: m.counts.purged, auditHeadSeq: m.counts.auditHeadSeq, activeLegalHolds: m.snapshot?.activeLegalHolds.length, createdAt: m.createdAt, note: "Kunci TIDAK ikut ke backup. Simpan DATA_ENC_KEYS/NIK_ENC_KEY/HMAC_KEY terpisah dari backup." }, null, 2)); }
    else if (cmd === "check") { const r = await checkIntegrity(d); console.log(JSON.stringify(r, null, 2)); process.exitCode = r.ok ? 0 : 1; }
    else if (cmd === "rollback") { if (arg !== "--yes-delete-data" && !has("--yes-delete-data")) throw new Error("Rollback MENGHAPUS DATA. Backup dahulu, lalu: npm run db:rollback -- --yes-delete-data"); console.log("Dibatalkan:", migrateDown(d.db, 1).join(", ") || "(tidak ada)"); }
    else if (cmd === "anchor") { const f = arg ?? cfg.anchor.file; if (!f) throw new Error("Isi AUDIT_ANCHOR_FILE atau: npm run db:anchor -- <berkas-jangkar.jsonl>"); assertSeparateLocation(cfg, f, cfg.anchor.mirrorFile); console.log(JSON.stringify(writeAnchor(d.db, f, new Date(), cfg.anchor.mirrorFile), null, 2)); }
    else if (cmd === "verify-anchor") { const f = arg ?? cfg.anchor.file; if (!f) throw new Error("Isi AUDIT_ANCHOR_FILE atau: npm run db:verify-anchor -- <berkas-jangkar.jsonl>"); const r = verifyAnchors(d.db, f, { mirrorFile: cfg.anchor.mirrorFile, maxAgeMin: cfg.anchor.maxAgeMin, restoreMode: has("--restore") }); console.log(JSON.stringify(r, null, 2)); process.exitCode = r.ok ? 0 : 1; }
    else if (cmd === "retention") { const r = await runRetention(d, { execute: has("--execute"), actor }); console.log(JSON.stringify({ runId: r.runId, mode: r.mode, policy: r.plan.policy, wouldPurge: { attachments: r.plan.attachments.length, aiResults: r.plan.aiResults.length, sessions: r.plan.sessions, idempotencyKeys: r.plan.idempotencyKeys, files: r.plan.files.length }, fileSources: r.plan.fileSources, notes: r.plan.notes, purged: r.purged, fileDeleteErrors: r.fileDeleteErrors }, null, 2)); process.exitCode = r.fileDeleteErrors.length ? 1 : 0; }
    else if (cmd === "retention-report") {
      const assume: Record<string, number> = {}; const a = flag("--assume");
      if (a) for (const part of a.split(",")) { const [k, v] = part.split("="); if (k && Number(v) > 0) assume[k.trim()] = Math.floor(Number(v)); }
      console.log(JSON.stringify(retentionReport(d, assume), null, 2));
    }
    else if (cmd === "mfa-reset") { const r = operatorResetMfa(d, flag("--email") ?? "", flag("--reason") ?? "", actor); console.log(`MFA direset untuk pengguna ${r.userId}. Semua sesi dicabut; tindakan ber-step-up (sign-off pilot) ditahan ${cfg.mfa.recoveryHoldHours} jam. Pengguna wajib mendaftar ulang.`); }
    else if (cmd === "legal-hold-place") { console.log(JSON.stringify({ holdId: placeHold(d.db, { scope: (flag("--scope") ?? "") as HoldScope, scopeId: flag("--scope-id") ?? "", reason: flag("--reason") ?? "", reference: flag("--ref") }, actor, d.now()) })); }
    else if (cmd === "legal-hold-release") { releaseHold(d.db, flag("--hold-id") ?? "", flag("--reason") ?? "", actor, d.now()); console.log("Hold dilepas (tercatat di audit)."); }
    else if (cmd === "legal-hold-list") { console.log(JSON.stringify(activeHolds(d.db), null, 2)); }
    else if (cmd === "emergency-stop") {
      const f = cfg.emergencyStopFile; if (!f) throw new Error("EMERGENCY_STOP_FILE belum dikonfigurasi.");
      const sub = arg; const reason = flag("--reason") ?? "";
      if (sub === "status") console.log(JSON.stringify({ file: f, active: existsSync(f) }));
      else if (sub === "on" || sub === "off") {
        if (reason.trim().length < 5) throw new Error("--reason wajib (min. 5 karakter).");
        if (sub === "on") writeFileSync(f, JSON.stringify({ at: d.now().toISOString(), actor, reason })); else if (existsSync(f)) unlinkSync(f);
        audit(d.db, null, `emergency_stop.${sub}`, "system", null, { actor, reason: reason.slice(0, 500) }, d.now());
        console.log(`Emergency stop ${sub === "on" ? "AKTIF (penulisan ditolak 503 dalam ≤2 detik)" : "DIMATIKAN"}; tercatat di audit.`);
      } else throw new Error("Pemakaian: emergency-stop on|off --reason .. | status");
    }
    else if (cmd === "pilot-status") {
      const wf = await computeWorkflow(d, { verifyFiles: false });
      if (has("--json")) console.log(JSON.stringify({ planVersion: wf.planVersion, pilotComplete: wf.pilotComplete, stages: wf.stages.map((s) => ({ n: s.n, id: s.id, status: s.status, reasons: s.reasons })), areas: wf.areas.map((a) => ({ id: a.id, status: a.status, signed: a.signed })), rewardProduction: wf.rewardProduction.status }, null, 2));
      else { for (const s of wf.stages) console.log(`${String(s.n).padStart(2)}. ${s.status.padEnd(12)} ${s.title}${s.reasons[0] ? " — " + s.reasons[0] : ""}`); console.log(`Pilot selesai: ${wf.pilotComplete ? "YA" : "TIDAK"} · Reward produksi: ${wf.rewardProduction.status}`); }
    }
    else if (cmd === "pilot-report") {
      const r = await buildPilotReport(d, actor); const out = flag("--out"); const text = has("--md") ? reportMarkdown(r) : JSON.stringify(r, null, 2);
      audit(d.db, null, "pilot.report", "pilot", null, { actor, chainHead: r.chain.headHash, entries: r.chain.entries }, d.now());
      if (out) { writeFileSync(out, text); console.log(JSON.stringify({ out, chainIntact: r.chain.intact, attachmentsOk: r.attachments?.ok ?? null, pilotComplete: r.pilotComplete })); } else process.stdout.write(text);
    }
    else if (cmd === "pilot-verify") { const r = { chain: verifyPilotChain(d.db), attachments: await verifyPilotAttachments(d) }; console.log(JSON.stringify(r, null, 2)); process.exitCode = r.chain.intact && r.attachments.ok ? 0 : 1; }
    else if (cmd === "keys-status") { console.log(JSON.stringify(await keyStatus(d), null, 2)); }
    else if (cmd === "keys-rotate") { const r = await rotateKeys(d, { rehashNik: has("--rehash-nik"), actor }); console.log(JSON.stringify(r, null, 2)); process.exitCode = r.complete ? 0 : 1; }
    else if (cmd === "storage-check") {
      const t = flag("--target") ?? "s3"; if (t !== "s3" && t !== "s3mirror") throw new Error("--target harus s3 | s3mirror");
      const r = await storageCheck(storeFromSpec(t, cfg) as S3FileStore); console.log(JSON.stringify(r, null, 2)); process.exitCode = r.ok ? 0 : 1;
    }
    else if (cmd === "storage-migrate") {
      const from = flag("--from") ?? "local", to = flag("--to") ?? "s3"; if (from === to) throw new Error("--from dan --to tidak boleh sama");
      const out = flag("--report"); const save = (x: unknown) => { if (out) writeFileSync(out, JSON.stringify(x, null, 2), { mode: 0o600 }); };
      const r = await migrateFiles(d.db, cfg.keyring, storeFromSpec(from, cfg, { mustExist: true }), storeFromSpec(to, cfg), { dryRun: !has("--execute"), checkpoint: save });
      audit(d.db, null, "storage.migrate", "system", null, { actor, mode: r.mode, from: r.from, to: r.to, counts: r.counts, totalLive: r.totalLive }, d.now());
      console.log(JSON.stringify(r, null, 2)); process.exitCode = r.ok ? 0 : 1;
    }
    else if (cmd === "storage-verify") {
      const t = flag("--target") ?? (cfg.storage.driver === "s3" ? "s3" : "local");
      const r = await checkIntegrity({ db: d.db, store: new EncryptedFileStore(storeFromSpec(t, cfg, { mustExist: true }), cfg.keyring) });
      const a = r.attachments; const ok = !a.missingFile.length && !a.hashMismatch.length && !a.decryptFailed.length;
      console.log(JSON.stringify({ target: t, ok, files: a }, null, 2)); process.exitCode = ok ? 0 : 1;
    }
    else if (cmd === "files-mirror") {
      const to = flag("--to"); if (!to || to === "s3" || to === "local") throw new Error("Pemakaian: files-mirror --to s3mirror|dir:<path> [--execute] [--verify] [--keep-purged]");
      const r = await mirrorFiles(d.db, cfg.keyring, storeFromSpec(cfg.storage.driver === "s3" ? "s3" : "local", cfg), storeFromSpec(to, cfg), { dryRun: !has("--execute"), verify: has("--verify"), keepPurged: has("--keep-purged") });
      if (!r.ok || r.mode === "execute") audit(d.db, null, "storage.mirror", "system", null, { actor, mode: r.mode, mirror: r.mirror, counts: r.counts }, d.now());
      console.log(JSON.stringify(r, null, 2)); process.exitCode = r.ok ? 0 : 1;
    }
    else if (cmd === "storage-local-prune") {
      const r = await localPrune(d.db, cfg.keyring, new LocalFileStore(cfg.dataDir), storeFromSpec("s3", cfg), { apply: has("--apply"), confirm: flag("--confirm"), driverIsS3: cfg.storage.driver === "s3",
        stagingReadOk: has("--staging-read-ok"), restoreTested: has("--restore-tested"), backupDir: flag("--backup") });
      if (r.mode === "apply") audit(d.db, null, "storage.local_prune", "system", null, { actor, ok: r.ok, deleted: r.deleted, deleteErrors: r.deleteErrors.length, problems: r.problems }, d.now());
      console.log(JSON.stringify(r, null, 2)); process.exitCode = r.ok ? 0 : 1;
    }
    else throw new Error(USAGE);
  } catch (e) { console.error((e as Error).message); process.exitCode = 1; } finally { d.db.close(); }
}
