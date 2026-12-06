// Operasi penyimpanan berkas untuk operator (dipanggil maintenance-cli). Semua bekerja pada BYTE TERSIMPAN (ciphertext) — tidak ada
// dekripsi lalu enkripsi ulang saat menyalin — dan memakai view stored_files sebagai sumber kebenaran (termasuk contribution_photos).
//   migrateFiles   salin sumber → target, dry-run, idempoten (dapat dilanjutkan), verifikasi byte + dekripsi + SHA-256 plaintext.
//   mirrorFiles    cermin inkremental penyimpanan utama → cermin independen (perlindungan berkas untuk backup mode external).
//   localPrune     hapus salinan lokal SETELAH semua syarat terpenuhi; bawaan dry-run, wajib frasa konfirmasi.
//   storageCheck   uji koneksi bucket nyata (HeadBucket, versioning, put/head/get/delete objek uji).
import { randomBytes } from "node:crypto";
import { q, type Db } from "./db";
import { fileHash } from "./images";
import type { KeyRing } from "./keys";
import { storageErrorText, type FileStore, type ObjectInfo } from "./storage";
import type { S3FileStore } from "./storage-s3";
import { verifyBackup } from "./maintenance";

type Row = { source: string; id: string; storage_key: string; sha256: string; purged_at: string | null };
const allRows = (db: Db) => q.all<Row>(db, "SELECT source, id, storage_key, sha256, purged_at FROM stored_files ORDER BY storage_key, source, id");
/** Byte tersimpan dapat didekripsi dengan kunci data dan SHA-256 plaintext cocok dengan metadata DB. */
const plainOk = (ring: KeyRing, key: string, raw: Buffer, sha: string) => { try { return fileHash(ring.decryptBlob(raw, `file:${key}`)) === sha; } catch { return false; } };
async function infoOf(s: FileStore, key: string): Promise<ObjectInfo | null> { if (s.head) return s.head(key); const b = await s.get(key); return b ? { size: b.length, sha256: fileHash(b) } : null; }

export type Outcome = { key: string; source: string; id: string; status: string; reason?: string };
type Tally = Record<string, number>;
const bump = (t: Tally, k: string) => { t[k] = (t[k] ?? 0) + 1; };

// ------------------------------------------------------------------------------------------------ migrasi
export type MigrationReport = {
  mode: "dry-run" | "execute"; from: string; to: string; startedAt: string; finishedAt: string | null;
  totalLive: number; purgedSkipped: number; bySource: Tally;
  /** copied | repaired | skipped-valid | would-copy | would-repair | failed | unverified */
  counts: Tally; problems: Outcome[]; repaired: Outcome[]; ok: boolean; note: string;
};
/**
 * Migrasi berkas sumber → target (mis. disk lokal → S3). Idempoten: objek target yang VALID tidak ditimpa (termasuk yang isinya berbeda
 * karena sudah dirotasi di target); objek target rusak/terpotong diganti dari sumber (repaired). Tidak pernah menghapus apa pun.
 * Setiap salinan dibaca ulang: byte harus identik dan plaintext hasil dekripsi harus cocok dengan SHA-256 di DB; bila tidak → unverified.
 */
export async function migrateFiles(db: Db, ring: KeyRing, source: FileStore, target: FileStore, o: { dryRun: boolean; now?: () => Date; checkpoint?: (r: MigrationReport) => void }): Promise<MigrationReport> {
  const now = o.now ?? (() => new Date());
  const rows = allRows(db); const live = rows.filter((r) => !r.purged_at);
  const rep: MigrationReport = { mode: o.dryRun ? "dry-run" : "execute", from: source.describe?.() ?? "?", to: target.describe?.() ?? "?", startedAt: now().toISOString(), finishedAt: null,
    totalLive: live.length, purgedSkipped: rows.length - live.length, bySource: {}, counts: {}, problems: [], repaired: [], ok: false,
    note: "Berkas lokal TIDAK dihapus. Penghapusan lokal adalah langkah terpisah (storage-local-prune) dengan syarat ketat." };
  const done = (r: Row, status: string, reason?: string) => {
    bump(rep.counts, status); const x = { key: r.storage_key, source: r.source, id: r.id, status, ...(reason ? { reason } : {}) };
    if (status === "failed" || status === "unverified") rep.problems.push(x); if (status === "repaired") rep.repaired.push(x);
  };
  const putVerified = async (r: Row, src: Buffer): Promise<string | null> => {
    try { await target.put(r.storage_key, src, "application/octet-stream"); } catch (e) { return `unggah gagal: ${storageErrorText(e)}`; }
    let back: Buffer | null; try { back = await target.get(r.storage_key); } catch (e) { return `baca ulang gagal: ${storageErrorText(e)}`; }
    if (!back || !back.equals(src)) return "byte hasil baca ulang berbeda dari sumber";
    if (!plainOk(ring, r.storage_key, back, r.sha256)) return "tersalin identik, tetapi dekripsi/SHA-256 plaintext tidak cocok dengan DB (sumber bermasalah)";
    return null;
  };
  let n = 0;
  for (const r of live) {
    bump(rep.bySource, r.source); if (++n % 50 === 0) o.checkpoint?.(rep);
    let src: Buffer | null, tgt: Buffer | null;
    try { src = await source.get(r.storage_key); } catch (e) { done(r, "failed", `sumber tidak terbaca: ${storageErrorText(e)}`); continue; }
    try { tgt = await target.get(r.storage_key); } catch (e) { done(r, "failed", `target tidak terjangkau: ${storageErrorText(e)}`); continue; }
    if (!src) { if (tgt && plainOk(ring, r.storage_key, tgt, r.sha256)) done(r, "skipped-valid", "sumber tidak ada; target sudah valid"); else done(r, "failed", "berkas sumber hilang"); continue; }
    if (tgt) {
      if (tgt.equals(src)) { if (plainOk(ring, r.storage_key, tgt, r.sha256)) done(r, "skipped-valid"); else done(r, "unverified", "sumber = target, tetapi dekripsi/SHA-256 tidak cocok"); continue; }
      if (plainOk(ring, r.storage_key, tgt, r.sha256)) { done(r, "skipped-valid", "target valid dengan isi berbeda (mis. sudah dirotasi) — tidak ditimpa"); continue; }
      if (o.dryRun) { done(r, "would-repair", "objek target rusak/terpotong"); continue; }
      const err = await putVerified(r, src); done(r, err ? (err.startsWith("unggah") || err.startsWith("baca") ? "failed" : "unverified") : "repaired", err ?? "objek target rusak diganti dari sumber");
    } else if (o.dryRun) done(r, "would-copy");
    else { const err = await putVerified(r, src); done(r, err ? (err.startsWith("unggah") || err.startsWith("baca") ? "failed" : "unverified") : "copied", err ?? undefined); }
  }
  rep.finishedAt = now().toISOString();
  rep.ok = !rep.counts.failed && !rep.counts.unverified;
  o.checkpoint?.(rep);
  return rep;
}

// ------------------------------------------------------------------------------------------------ cermin
export type MirrorReport = { mode: "dry-run" | "execute"; primary: string; mirror: string; totalLive: number; counts: Tally; problems: Outcome[]; ok: boolean };
/**
 * Cermin INKREMENTAL penyimpanan utama → penyimpanan cermin (bucket lain/penyedia lain, atau direktori di host lain). Hanya objek baru
 * atau berubah (mis. hasil rotasi kunci) yang disalin; perbandingan memakai SHA-256 byte tersimpan dari HEAD — tanpa mengunduh ulang
 * seluruh bucket. Objek yang metadatanya di-purge retensi juga dihapus dari cermin (kecuali keepPurged).
 * verify=true: setiap objek cermin diunduh dan didekripsi untuk mendeteksi kerusakan (berkala, mis. mingguan).
 */
export async function mirrorFiles(db: Db, ring: KeyRing, primary: FileStore, mirror: FileStore, o: { dryRun: boolean; verify?: boolean; keepPurged?: boolean }): Promise<MirrorReport> {
  const rows = allRows(db); const live = rows.filter((r) => !r.purged_at);
  const rep: MirrorReport = { mode: o.dryRun ? "dry-run" : "execute", primary: primary.describe?.() ?? "?", mirror: mirror.describe?.() ?? "?", totalLive: live.length, counts: {}, problems: [], ok: false };
  const done = (r: Row, status: string, reason?: string) => { bump(rep.counts, status); if (status === "failed" || status === "unverified") rep.problems.push({ key: r.storage_key, source: r.source, id: r.id, status, ...(reason ? { reason } : {}) }); };
  for (const r of live) {
    try {
      const p = await infoOf(primary, r.storage_key); if (!p) { done(r, "failed", "hilang di penyimpanan utama"); continue; }
      const m = await infoOf(mirror, r.storage_key);
      const same = !!(m && p.sha256 && m.sha256 && p.sha256 === m.sha256 && p.size === m.size);
      if (same && !o.verify) { done(r, "unchanged"); continue; }
      if (same && o.verify) { const mb = await mirror.get(r.storage_key); if (mb && plainOk(ring, r.storage_key, mb, r.sha256)) { done(r, "unchanged-verified"); continue; } }
      const src = await primary.get(r.storage_key); if (!src) { done(r, "failed", "hilang di penyimpanan utama"); continue; }
      if (m && !same) { const mb = await mirror.get(r.storage_key); if (mb && mb.equals(src) && (!o.verify || plainOk(ring, r.storage_key, mb, r.sha256))) { done(r, o.verify ? "unchanged-verified" : "unchanged"); continue; } }
      if (o.dryRun) { done(r, m ? "would-update" : "would-copy"); continue; }
      await mirror.put(r.storage_key, src, "application/octet-stream");
      const back = await mirror.get(r.storage_key);
      if (!back || !back.equals(src)) done(r, "unverified", "byte cermin berbeda setelah salin");
      else if (!plainOk(ring, r.storage_key, back, r.sha256)) done(r, "unverified", "tersalin, tetapi dekripsi/SHA-256 tidak cocok (objek utama bermasalah)");
      else done(r, m ? "updated" : "copied");
    } catch (e) { done(r, "failed", storageErrorText(e)); }
  }
  if (!o.keepPurged) for (const r of rows.filter((x) => x.purged_at)) {
    try {
      if (!(await infoOf(mirror, r.storage_key))) continue;
      if (o.dryRun) { done(r, "would-delete-purged"); continue; }
      await mirror.delete(r.storage_key); done(r, "deleted-purged");
    } catch (e) { done(r, "failed", `hapus purged di cermin: ${storageErrorText(e)}`); }
  }
  rep.ok = !rep.counts.failed && !rep.counts.unverified;
  return rep;
}

// ------------------------------------------------------------------------------------------------ hapus salinan lokal
export type PruneReport = { ok: boolean; mode: "dry-run" | "apply"; problems: string[]; verified: number; absentLocally: number; notVerified: string[]; wouldDelete: number; deleted: number; deleteErrors: string[]; confirmPhrase: string | null };
/**
 * Hapus berkas lokal yang SUDAH terbukti ada utuh di penyimpanan utama baru. Syarat (semua wajib, diperiksa ulang tiap kali):
 *   1. aplikasi sudah membaca dari S3 (driverIsS3) dan operator menyatakan staging berhasil membaca berkas dari S3 (stagingReadOk);
 *   2. SETIAP berkas hidup: byte S3 identik dengan lokal + dekripsi + SHA-256 plaintext cocok DB;
 *   3. backup yang lolos verify-backup tersedia (backupDir) dan restore sudah diuji (restoreTested);
 *   4. apply + frasa konfirmasi persis "HAPUS-LOKAL-<jumlah>".
 * Hanya berkas milik baris stored_files yang terverifikasi yang dihapus; berkas lain di direktori tidak disentuh.
 */
export async function localPrune(db: Db, ring: KeyRing, local: FileStore, remote: FileStore, o: { apply: boolean; confirm?: string; driverIsS3: boolean; stagingReadOk: boolean; restoreTested: boolean; backupDir?: string }): Promise<PruneReport> {
  const rep: PruneReport = { ok: false, mode: o.apply ? "apply" : "dry-run", problems: [], verified: 0, absentLocally: 0, notVerified: [], wouldDelete: 0, deleted: 0, deleteErrors: [], confirmPhrase: null };
  if (!o.driverIsS3) rep.problems.push("STORAGE_DRIVER aplikasi belum s3: aplikasi masih membaca dari disk lokal.");
  if (!o.stagingReadOk) rep.problems.push("Belum dinyatakan --staging-read-ok (aplikasi staging terbukti membaca berkas dari S3).");
  if (!o.restoreTested) rep.problems.push("Belum dinyatakan --restore-tested (restore di host terpisah sudah lulus).");
  if (!o.backupDir) rep.problems.push("--backup <dir> wajib: backup terbaru yang lolos verify-backup.");
  else { const v = verifyBackup(ring, o.backupDir); if (!v.ok) rep.problems.push(`Backup ${o.backupDir} tidak lolos verifikasi: ${v.problems.join("; ")}`); }
  const toDelete: string[] = [];
  for (const r of allRows(db).filter((x) => !x.purged_at)) {
    let l: Buffer | null; try { l = await local.get(r.storage_key); } catch (e) { rep.notVerified.push(`${r.storage_key} (lokal: ${storageErrorText(e)})`); continue; }
    if (!l) { rep.absentLocally++; continue; }
    let s: Buffer | null; try { s = await remote.get(r.storage_key); } catch (e) { rep.notVerified.push(`${r.storage_key} (S3: ${storageErrorText(e)})`); continue; }
    if (!s || !s.equals(l) || !plainOk(ring, r.storage_key, s, r.sha256)) { rep.notVerified.push(r.storage_key); continue; }
    rep.verified++; toDelete.push(r.storage_key);
  }
  if (rep.notVerified.length) rep.problems.push(`${rep.notVerified.length} berkas belum terverifikasi di S3 — jalankan storage-migrate lalu storage-verify.`);
  rep.wouldDelete = toDelete.length; rep.confirmPhrase = `HAPUS-LOKAL-${toDelete.length}`;
  if (rep.problems.length) return rep;
  if (!o.apply) { rep.ok = true; return rep; }
  if (o.confirm !== rep.confirmPhrase) { rep.problems.push(`Frasa konfirmasi salah. Ulangi dengan --confirm ${rep.confirmPhrase}`); return rep; }
  for (const k of toDelete) { try { await local.delete(k); rep.deleted++; } catch (e) { rep.deleteErrors.push(`${k}: ${storageErrorText(e)}`); } }
  rep.ok = rep.deleteErrors.length === 0;
  return rep;
}

// ------------------------------------------------------------------------------------------------ uji koneksi bucket nyata
export type CheckStep = { step: string; ok: boolean; detail?: string };
/** Uji koneksi ke bucket NYATA dengan objek uji acak di bawah prefix (dihapus lagi). Tanpa kredensial di keluaran. */
export async function storageCheck(store: S3FileStore): Promise<{ target: string; ok: boolean; steps: CheckStep[]; versioning: string | null; probeKey: string }> {
  const steps: CheckStep[] = []; let versioning: string | null = null;
  const key = `.ipit-probe/${new Date().toISOString().replace(/[:.]/g, "")}-${randomBytes(4).toString("hex")}`;
  const data = randomBytes(2048);
  const step = async (name: string, fn: () => Promise<string | undefined | void>) => {
    try { const d = await fn(); steps.push({ step: name, ok: true, ...(d ? { detail: d } : {}) }); return true; } catch (e) { steps.push({ step: name, ok: false, detail: storageErrorText(e) }); return false; }
  };
  if (await step("headBucket", () => store.ping())) {
    await step("versioning", async () => { versioning = await store.versioning(); return versioning; });
    if (await step("put", () => store.put(key, data))) {
      await step("head", async () => { const h = await store.head(key); if (!h) throw new Error("objek tidak ditemukan setelah put"); if (h.size !== data.length) throw new Error(`ukuran ${h.size} ≠ ${data.length}`); return h.sha256 ? "metadata sha256 tersimpan" : "metadata sha256 TIDAK dikembalikan penyedia (cermin akan membandingkan dengan unduhan)"; });
      await step("get", async () => { const b = await store.get(key); if (!b || !b.equals(data)) throw new Error("isi berbeda"); });
      await step("delete", () => store.delete(key));
      await step("getAfterDelete", async () => { const b = await store.get(key); if (b) throw new Error("objek masih terbaca setelah delete"); });
    }
  }
  return { target: store.describe(), ok: steps.every((s) => s.ok), steps, versioning, probeKey: key };
}
