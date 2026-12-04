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
import { userInfo } from "node:os";
import { audit } from "./audit";
import { join } from "node:path";
import { pilotPreflight } from "./preflight";
import { emergencyStoppedNow } from "./emergency";
import { operatorResetMfa } from "./mfa";
import { activeHolds, decisionHistory, decisionRegister, invalidApprovals, placeHold, releaseHold, type HoldScope } from "./decisions";
import { designateApprover, listApprovers, revokeApprover } from "./governance-approval";
import { retentionReport } from "./retention";
import { buildPilotReport, computeWorkflow, reportMarkdown, verifyPilotAttachments, verifyPilotChain } from "./pilot";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, unlinkSync, existsSync } from "node:fs";

const [cmd, ...rest] = process.argv.slice(2); const arg = rest.find((a) => !a.startsWith("--")); const has = (f: string) => rest.includes(f);
const flag = (f: string) => { const i = rest.indexOf(f); return i >= 0 && rest[i + 1] !== undefined && !rest[i + 1]!.startsWith("--") ? rest[i + 1] : undefined; };
const cfg = loadConfig();
const actor = `cli:${process.env.IPIT_OPERATOR?.trim() || (() => { try { return userInfo().username; } catch { return "unknown"; } })()}`;
const USAGE = `Perintah:
  pilot-status [--json]               status workflow Controlled Pilot (dihitung dari evidence; tidak mengubah apa pun)
  pilot-report [--md] [--out <berkas>] laporan pilot (JSON/Markdown) termasuk evidence + hash
  pilot-verify                        verifikasi rantai evidence + hash lampiran (exit 1 bila rusak)
  backup <dir-tujuan>                 backup TERENKRIPSI (DB + berkas bukti + manifest ber-MAC)
  verify-backup <dir>                 verifikasi backup tanpa memulihkan
  restore <dir> <db-tujuan> <dir-berkas-tujuan>   pulihkan ke lokasi BARU lalu cek integritas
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
  decision-list [--json]              register keputusan pemilik program (status terkini)
  decision-history <DEC-xx>           riwayat append-only satu keputusan
  decision-verify                     verifikasi kriptografis setiap keputusan APPROVED (exit 1 bila ada yang tidak sah)
  approver-grant --email <akun> --decisions DEC-01,DEC-05|ALL --title "Jabatan" --appointment-ref "No. SK" --appointment-file <berkas>
                                      tunjuk akun aplikasi sebagai approver (berdasar surat penunjukan pemilik program)
  approver-revoke --id <penunjukan> --reason ".."  |  approver-list
  mfa-reset --email <akun> --reason ".."   (perangkat & kode pemulihan hilang; sesi dicabut; masa tahan governance berlaku)
  CATATAN: CLI TIDAK dapat menyetujui keputusan. Persetujuan = API /ipit/governance (akun approver yang ditunjuk + kata sandi, kuorum).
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
  const db = openDb(cfg.databasePath); const store = new EncryptedFileStore(new LocalFileStore(cfg.dataDir), cfg.keyring);
  try {
    const r = await pilotPreflight({ db, store, cfg }, { verifyFiles: has("--verify-files"), migrationsDir: join(import.meta.dirname, "..", "migrations") });
    if (has("--json")) console.log(JSON.stringify(r, null, 2));
    else { for (const c of r.checks) console.log(`${c.status.padEnd(8)} ${c.category.padEnd(9)} ${c.id.padEnd(20)} ${c.title} — ${c.detail}`); console.log(`
Ringkasan: ${JSON.stringify(r.summary)} → ${r.ready ? "tanpa FAIL & keputusan Gate B lengkap (MANUAL tetap wajib dibuktikan)" : `BELUM SIAP; keputusan Gate B terbuka: ${r.gateBDecisionsOpen.join(", ") || "-"}`}`); }
    process.exitCode = r.ready ? 0 : 1;
  } finally { db.close(); }
  process.exit();
}

if (cmd === "restore") {
  // Restore TIDAK membuka basis produksi: menulis ke lokasi baru, lalu memeriksa hasilnya.
  const [dir, dbOut, filesOut] = rest.filter((a) => !a.startsWith("--"));
  try {
    if (!dir || !dbOut || !filesOut) throw new Error("Pemakaian: npm run db:restore -- <dir-backup> <db-tujuan.sqlite> <dir-berkas-tujuan>");
    const t0 = Date.now();
    const store = new EncryptedFileStore(new LocalFileStore(filesOut), cfg.keyring);
    const r = await restoreEncrypted(cfg.keyring, dir, dbOut, store);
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
    console.log(JSON.stringify({ restoredFiles: r.restoredFiles, backupCreatedAt: r.manifest.createdAt, integrity: rep, auditHeadMatchesManifest: headOk, anchors: anc,
      snapshot: snap ?? "backup lama tanpa potret", legalHolds: holds, keys: keyCheck, durationMs: Date.now() - t0 }, null, 2));
    // HMAC/NIK berbeda = pencarian & deduplikasi NIK rusak diam-diam → gagal keras.
    process.exitCode = rep.ok && headOk && (!anc || anc.ok) && (!snap || snap.ok) && keysOk ? 0 : 1;
  } catch (e) { console.error((e as Error).message); process.exitCode = 1; }
} else if (cmd === "verify-backup") {
  if (!arg) { console.error("Pemakaian: npm run db:verify-backup -- <dir-backup>"); process.exitCode = 1; }
  else { const v = verifyBackup(cfg.keyring, arg); console.log(JSON.stringify({ ok: v.ok, problems: v.problems, createdAt: v.manifest?.createdAt, files: v.manifest?.files.length, keyId: v.manifest?.keyId }, null, 2)); process.exitCode = v.ok ? 0 : 1; }
} else {
  // Emergency stop: perintah yang mengubah data/kebijakan ditolak selama mode darurat (keys-rotate, legal hold, approver-revoke tetap: remediasi/protektif).
  const BLOCKED_IN_EMERGENCY = (c: string | undefined) => c === "decision-record" || c === "approver-grant" || c === "mfa-reset" || c === "rollback" || (c === "retention" && has("--execute"));
  if (BLOCKED_IN_EMERGENCY(cmd) && emergencyStoppedNow(cfg)) { console.error(`Ditolak: mode darurat aktif (${cfg.emergencyStopFile}). Matikan dulu: npm run ops:emergency-stop -- off --reason "..."`); process.exit(3); }
  const d = createDeps(cfg);
  try {
    if (cmd === "backup") { if (!arg) throw new Error("Pemakaian: npm run db:backup -- <dir-tujuan>"); const m = await backupEncrypted(d, cfg.keyring, arg, { keyFingerprints: { hmac: keyFingerprint("hmac", cfg.hmacKey), nik: keyFingerprint("nik", cfg.nikEncKey) } }); console.log(JSON.stringify({ dir: arg, keyId: m.keyId, files: m.files.length, purgedNotIncluded: m.counts.purged, auditHeadSeq: m.counts.auditHeadSeq, activeLegalHolds: m.snapshot?.activeLegalHolds.length, createdAt: m.createdAt, note: "Kunci TIDAK ikut ke backup. Simpan DATA_ENC_KEYS/NIK_ENC_KEY/HMAC_KEY terpisah dari backup." }, null, 2)); }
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
    else if (cmd === "decision-list") {
      const reg = decisionRegister(d);
      if (has("--json")) console.log(JSON.stringify(reg, null, 2));
      else for (const x of reg) console.log(`${x.id}  ${(x.effectiveStatus === "none" ? "BELUM-DICATAT" : x.effectiveStatus).toUpperCase().padEnd(14)} ${x.gateB ? "[Gate B]" : "        "} ${x.title}${x.effectiveStatus === "approved" ? ` — ${x.current!.approverRole}, ${x.current!.decidedOn}, bukti ${x.current!.evidenceRef}` : x.effectiveStatus === "invalid" ? ` — TIDAK SAH: ${x.problems[0]}` : ""}`);
    }
    else if (cmd === "decision-history") { if (!arg) throw new Error("Pemakaian: decision-history DEC-xx"); console.log(JSON.stringify(decisionHistory(d.db, arg), null, 2)); }
    else if (cmd === "decision-verify") { const bad = invalidApprovals(d); console.log(JSON.stringify({ ok: !bad.length, invalid: bad }, null, 2)); process.exitCode = bad.length ? 1 : 0; }
    else if (cmd === "decision-record") {
      // Jalur lama DITUTUP: operator server bukan pemilik program; identitas CLI hanya dinyatakan sendiri.
      throw new Error("decision-record tidak lagi tersedia: keputusan pemilik program hanya dapat disetujui lewat API /ipit/governance oleh akun approver yang DITUNJUK (re-autentikasi kata sandi, kuorum GOVERNANCE_REQUIRED_APPROVALS). Lihat docs/GOVERNANCE-APPROVAL-INTEGRITY.md.");
    }
    else if (cmd === "approver-grant") {
      const f = flag("--appointment-file"); const decs = flag("--decisions") ?? "";
      const id = designateApprover(d, { userEmail: flag("--email") ?? "", decisions: decs.toUpperCase() === "ALL" ? "*" : decs.split(","), title: flag("--title") ?? "", appointmentRef: flag("--appointment-ref") ?? "",
        appointmentSha256: f ? createHash("sha256").update(readFileSync(f)).digest("hex") : "" }, actor);
      console.log(JSON.stringify({ designationId: id, note: "Pemilik program wajib memverifikasi penunjukan ini terhadap surat aslinya (preflight GOV-APPROVERS)." }, null, 2));
    }
    else if (cmd === "mfa-reset") { const r = operatorResetMfa(d, flag("--email") ?? "", flag("--reason") ?? "", actor); console.log(`MFA direset untuk pengguna ${r.userId}. Semua sesi dicabut; tindakan governance ditahan ${cfg.governance.mfaRecoveryHoldHours} jam. Pengguna wajib mendaftar ulang.`); }
    else if (cmd === "approver-revoke") { revokeApprover(d, flag("--id") ?? "", flag("--reason") ?? "", actor); console.log("Penunjukan dicabut (tercatat di audit)."); }
    else if (cmd === "approver-list") { console.log(JSON.stringify(listApprovers(d.db), null, 2)); }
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
    else if (cmd === "keys-rotate") { console.log(JSON.stringify(await rotateKeys(d, { rehashNik: has("--rehash-nik"), actor }), null, 2)); }
    else throw new Error(USAGE);
  } catch (e) { console.error((e as Error).message); process.exitCode = 1; } finally { d.db.close(); }
}
