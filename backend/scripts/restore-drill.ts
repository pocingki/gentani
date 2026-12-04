/**
 * LATIHAN BACKUP → RESTORE nyata pada DISK (bukan memori), data SINTETIS.
 *   tsx scripts/restore-drill.ts [--keep] [--out hasil.json]
 * Langkah: isi instansi A (DB berkas + EncryptedFileStore di atas LocalFileStore) lewat alur domain nyata → jangkar audit → backup TERENKRIPSI
 * (backupEncrypted: DB + berkas + manifest ber-MAC) → verifyBackup → restoreEncrypted ke instansi B TERPISAH → bandingkan jumlah baris tiap tabel, kepala rantai audit, hash berkas, integritas relasional →
 * uji NEGATIF: berkas rusak, ekor audit dipotong (trigger dilepas pada salinan), jangkar mendeteksi.
 * Ini simulasi pada satu mesin; BUKAN bukti pemulihan di lingkungan produksi/sasaran.
 */
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, appendFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { makeWorld, farmerFor, baseInput, jpeg, demoRule } from "../tests/helpers";
import { migrate, openDb, q } from "../src/db";
import { EncryptedFileStore, LocalFileStore } from "../src/storage";
import { KeyRing } from "../src/keys";
import { randomBytes } from "node:crypto";
import * as A from "../src/activity";
import { runPostSubmit } from "../src/pipeline";
import { processPending } from "../src/ai/queue";
import { reviewReport } from "../src/review";
import { reviewReward } from "../src/reward";
import { listLedger } from "../src/reward";
import { backupEncrypted, checkIntegrity, restoreEncrypted, verifyBackup } from "../src/maintenance";
import { writeAnchor, verifyAnchors } from "../src/anchor";
import { auditChainStatus } from "../src/audit";
import { fileHash } from "../src/images";

const args = process.argv.slice(2); const keep = args.includes("--keep"); const oi = args.indexOf("--out");
const rows: { name: string; pass: boolean; detail: string }[] = []; const check = (name: string, pass: boolean, detail = "") => { rows.push({ name, pass, detail }); console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`); };
const tables = (db: ReturnType<typeof openDb>) => Object.fromEntries((db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[]).map((t) => [t.name, (db.prepare(`SELECT COUNT(*) AS n FROM "${t.name}"`).get() as { n: number }).n]));

async function main() {
  const root = mkdtempSync(join(tmpdir(), "ipit-drill-")); const A_ = join(root, "A"), B_ = join(root, "B"); const anchorFile = join(root, "anchors", "audit-anchors.jsonl");
  try {
    // ---- Instansi A (sumber)
    const ring = new KeyRing(new Map([["drill1", randomBytes(32)]]), "drill1", null); // kunci sintetis sekali pakai
    const dbA = openDb(join(A_, "ipit.sqlite")); const storeA = new EncryptedFileStore(new LocalFileStore(join(A_, "data")), ring);
    const w = await makeWorld({ db: dbA, store: storeA, provider: null }); demoRule(w);
    let seed = 100;
    for (let i = 1; i <= 3; i++) {
      const s = farmerFor(w, w.c1, i); let r = A.createReport(w.d, w.c1, baseInput(s.f.id, { landParcelId: s.land.id, startTime: `0${6 + i}:00`, endTime: `0${6 + i}:50`, title: `Laporan sintetis ${i}` })); let v = r.version;
      if (i < 3) for (let k = 0; k < 2; k++) v = (await A.addAttachment(w.d, w.c1, r.id, { data: await jpeg(seed++), name: `bukti${k}.jpg`, claimedMime: "image/jpeg" }, `att-drill-${i}-${k}-0001`)).version;
      A.submitReport(w.d, w.c1, r.id, { expectedVersion: v }); runPostSubmit(w.d, r.id, w.c1); await processPending(w.d);
      if (i === 1) { reviewReport(w.d, w.rv, r.id, { action: "approve", reason: "Bukti memadai (sintetis)", expectedVersion: A.getReport(w.d, w.sa, r.id).version }); const l = listLedger(w.d, w.sa, { reportId: r.id }).items[0]; if (l) reviewReward(w.d, w.rv, l.id, { action: "approve", reason: "Aturan demo" }); }
    }
    const a0 = writeAnchor(dbA, anchorFile, new Date());
    const preA = tables(dbA); const headA = auditChainStatus(dbA); const repA = await checkIntegrity(w.d);
    check("instansi A sehat sebelum backup", repA.ok && repA.attachments.total === 4, `lampiran=${repA.attachments.total} audit=${headA.entries} problems=${repA.problems.join(";")}`);

    // ---- Backup TERENKRIPSI (saat A masih terbuka = "hidup")
    const bkDir = join(root, "backup"); const man = await backupEncrypted(w.d, ring, bkDir);
    const rawDb = readFileSync(join(bkDir, "db.sqlite.enc"));
    check("backup terenkripsi: DB & berkas tidak memuat teks biasa", !rawDb.includes(Buffer.from("SQLite format 3")) && !rawDb.includes(Buffer.from("Petani Uji")) && readdirSync(join(bkDir, "files")).every((f) => !readFileSync(join(bkDir, "files", f)).includes(Buffer.from([0xff, 0xd8, 0xff]))), `${man.files.length} berkas`);
    check("backup menolak menimpa tujuan yang ada", await backupEncrypted(w.d, ring, bkDir).then(() => false, () => true));
    check("verifyBackup lulus (MAC manifest + SHA-256 + dekripsi DB)", verifyBackup(ring, bkDir).ok);
    const other = new KeyRing(new Map([["drill1", randomBytes(32)]]), "drill1", null);
    check("NEGATIF: kunci salah ditolak verifyBackup", !verifyBackup(other, bkDir).ok);
    dbA.close();

    // ---- Restore ke instansi B terpisah (verifikasi dulu, lalu tulis)
    const storeB = new EncryptedFileStore(new LocalFileStore(join(B_, "data")), ring);
    await restoreEncrypted(ring, bkDir, join(B_, "ipit.sqlite"), storeB);
    const dbB = openDb(join(B_, "ipit.sqlite")); migrate(dbB); const dB = { db: dbB, store: storeB };
    const rep = await checkIntegrity(dB);
    check("B: integrity_check + foreign_key_check + rantai audit + hash berkas + ledger", rep.ok, rep.problems.join(";"));
    const postB = tables(dbB); const diff = Object.keys(preA).filter((t) => preA[t] !== postB[t]);
    check("B: jumlah baris SEMUA tabel sama dengan A", diff.length === 0 && Object.keys(preA).length === Object.keys(postB).length, `${Object.keys(preA).length} tabel; beda: ${diff.map((t) => `${t} ${preA[t]}→${postB[t]}`).join(",") || "tidak ada"}`);
    const headB = auditChainStatus(dbB); check("B: kepala rantai audit identik (seq + hash)", headB.headSeq === headA.headSeq && headB.headHash === headA.headHash, `seq=${headB.headSeq}`);
    const atts = q.all<{ storage_key: string; sha256: string }>(dbB, "SELECT storage_key, sha256 FROM activity_attachments"); let okH = 0; for (const a of atts) { const b = await storeB.get(a.storage_key); if (b && fileHash(b) === a.sha256) okH++; }
    check("B: hash setiap berkas unggahan cocok", atts.length === 4 && okH === atts.length, `${okH}/${atts.length}`);
    const va = verifyAnchors(dbB, anchorFile, { restoreMode: true }); check("B: jangkar audit (dibuat sebelum backup) cocok", va.ok && va.anchors === 1, va.problems.join(";"));
    check("B: ledger & keputusan manusia ikut terpulihkan", (q.one<{ n: number }>(dbB, "SELECT COUNT(*) AS n FROM reward_ledger WHERE approval_status='approved'")!.n) === 1 && (q.one<{ n: number }>(dbB, "SELECT COUNT(*) AS n FROM review_decisions")!.n) >= 2);

    // ---- Uji negatif pada B
    const key = atts[0]!.storage_key; const path = join(B_, "data", key); const orig = readFileSync(path); appendFileSync(path, "x");
    const bad = await checkIntegrity(dB); check("NEGATIF: berkas terenkripsi diubah terdeteksi (autentikasi GCM)", !bad.ok && bad.attachments.decryptFailed.length === 1); writeFileSync(path, orig);
    const mf = join(bkDir, "files", readdirSync(join(bkDir, "files"))[0]!); appendFileSync(mf, "x");
    check("NEGATIF: berkas backup diubah → verifyBackup gagal & restore menolak", !verifyBackup(ring, bkDir).ok && await restoreEncrypted(ring, bkDir, join(root, "C", "x.sqlite"), new EncryptedFileStore(new LocalFileStore(join(root, "C", "data")), ring)).then(() => false, () => true));
    for (const t of q.all<{ name: string }>(dbB, "SELECT name FROM sqlite_master WHERE type='trigger' AND tbl_name='audit_logs'")) dbB.exec(`DROP TRIGGER ${t.name}`);
    q.run(dbB, "DELETE FROM audit_logs WHERE seq = (SELECT MAX(seq) FROM audit_logs)");
    const internal = auditChainStatus(dbB); const anch = verifyAnchors(dbB, anchorFile);
    check("NEGATIF: pemotongan ekor audit LOLOS verifikasi internal (keterbatasan nyata)", internal.intact === true, "rantai internal tetap 'utuh' setelah ekor dihapus");
    check("NEGATIF: jangkar eksternal MENDETEKSI pemotongan ekor itu", !anch.ok && anch.problems.some((p) => /TIDAK ADA|lebih pendek/.test(p)), anch.problems.join(";"));
    writeFileSync(anchorFile, JSON.stringify({ ...a0, headHash: "0".repeat(64) }) + "\n"); check("NEGATIF: jangkar yang dimanipulasi terdeteksi (rantai jangkar)", !verifyAnchors(dbB, anchorFile).ok);
    dbB.close();
  } finally { if (keep) console.log(`(dipertahankan: ${root})`); else rmSync(root, { recursive: true, force: true }); }
  const bad = rows.filter((r) => !r.pass).length; if (oi >= 0 && args[oi + 1]) writeFileSync(resolve(args[oi + 1]!), JSON.stringify({ at: new Date().toISOString(), rows }, null, 2));
  console.log(bad ? `\n${bad} GAGAL` : "\nLATIHAN LULUS (simulasi satu mesin, data sintetis; BUKAN uji pada lingkungan sasaran)"); process.exitCode = bad ? 1 : 0;
}
main().catch((e) => { console.error("Latihan gagal:", (e as Error).stack ?? e); process.exitCode = 2; });
