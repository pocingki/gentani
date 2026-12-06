import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, statSync, openSync, writeSync, closeSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { dirname, join } from "node:path";
import { q, type Db } from "./db";
import { auditChainStatus } from "./audit";
import { fileHash } from "./images";
import { FileIntegrityError, isEncryptedStore, type FileStore, type ObjectInfo } from "./storage";
import type { KeyRing } from "./keys";
import type { Deps } from "./types";

/** Cadangan konsisten (VACUUM INTO) — TEKS BIASA. Hanya untuk penggunaan internal (dienkripsi oleh backupEncrypted). */
export function backupDb(db: Db, dest: string): { dest: string } {
  if (existsSync(dest)) throw new Error(`Tujuan sudah ada: ${dest}`);
  mkdirSync(dirname(dest), { recursive: true });
  try { db.prepare("VACUUM INTO ?").run(dest); } catch (e) { rmSync(dest, { force: true }); throw e; }
  return { dest };
}
export type IntegrityReport = {
  ok: boolean; sqliteIntegrity: string; foreignKeyViolations: number; audit: ReturnType<typeof auditChainStatus>;
  attachments: { total: number; purged: number; missingFile: string[]; hashMismatch: string[]; decryptFailed: string[]; purgedButPresent: string[] }; orphanObjects?: number;
  ledger: { negativeWithoutReversal: number }; problems: string[];
};
/** Pemeriksaan integritas menyeluruh: SQLite, FK, rantai audit, metadata berkas ↔ objek (ada, terdekripsi/terautentikasi, hash cocok), ledger. */
export async function checkIntegrity(d: Pick<Deps, "db" | "store">, opts: { verifyFiles?: boolean } = {}): Promise<IntegrityReport> {
  const problems: string[] = [];
  const ic = (d.db.prepare("PRAGMA integrity_check").all() as { integrity_check: string }[]).map((r) => r.integrity_check).join(";"); if (ic !== "ok") problems.push(`integrity_check: ${ic}`);
  const fk = d.db.prepare("PRAGMA foreign_key_check").all().length; if (fk) problems.push(`${fk} pelanggaran foreign key`);
  const audit = auditChainStatus(d.db); if (!audit.intact) problems.push(`rantai audit rusak di seq ${audit.firstBrokenSeq}`);
  const atts = q.all<{ id: string; storage_key: string; sha256: string; purged_at: string | null }>(d.db, "SELECT id, storage_key, sha256, purged_at FROM stored_files");
  const live = atts.filter((a) => !a.purged_at);
  const missingFile: string[] = [], hashMismatch: string[] = [], decryptFailed: string[] = [];
  if (opts.verifyFiles !== false) for (const a of live) {
    let b: Buffer | null; try { b = await d.store.get(a.storage_key); } catch (e) { if (e instanceof FileIntegrityError) { decryptFailed.push(a.id); continue; } throw e; }
    if (!b) missingFile.push(a.id); else if (fileHash(b) !== a.sha256) hashMismatch.push(a.id);
  }
  // Berkas yang metadatanya sudah purged tetapi objeknya MASIH ada (penghapusan retensi gagal) = data yang seharusnya sudah hilang.
  const purgedButPresent: string[] = [];
  if (opts.verifyFiles !== false) for (const a of atts.filter((x) => x.purged_at)) { try { if (await d.store.get(a.storage_key)) purgedButPresent.push(a.id); } catch { purgedButPresent.push(a.id); } }
  if (purgedButPresent.length) problems.push(`${purgedButPresent.length} berkas sudah di-purge di metadata tetapi objeknya masih ada (jalankan ulang retensi --execute)`);
  if (missingFile.length) problems.push(`${missingFile.length} berkas hilang dari penyimpanan`); if (hashMismatch.length) problems.push(`${hashMismatch.length} berkas hash tidak cocok`);
  if (decryptFailed.length) problems.push(`${decryptFailed.length} berkas gagal dekripsi/autentikasi (kunci hilang atau berkas diubah)`);
  const neg = q.one<{ n: number }>(d.db, "SELECT COUNT(*) AS n FROM reward_ledger WHERE entry_type='reversal' AND reverses_id IS NULL")!.n; if (neg) problems.push(`${neg} reversal tanpa rujukan`);
  return { ok: problems.length === 0, sqliteIntegrity: ic, foreignKeyViolations: fk, audit, attachments: { total: atts.length, purged: atts.length - live.length, missingFile, hashMismatch, decryptFailed, purgedButPresent }, ledger: { negativeWithoutReversal: neg }, problems };
}

/** Penghapusan "upaya terbaik" untuk berkas sementara berisi data teks biasa (lihat batasan di docs/DATA-PROTECTION-IMPLEMENTATION.md). */
export function overwriteAndRemove(path: string) {
  if (!existsSync(path)) return;
  try { const n = statSync(path).size; const fd = openSync(path, "r+"); try { writeSync(fd, Buffer.alloc(n), 0, n, 0); } finally { closeSync(fd); } } catch { /* tetap hapus */ }
  rmSync(path, { force: true });
}

export type BackupManifest = {
  /** /2 = berkas ikut di dalam backup (inline). /3 = backup DB + manifest berkas (external): isi berkas di penyimpanan utama + cermin. */
  format: "ipit-backup/2" | "ipit-backup/3"; createdAt: string; keyId: string;
  db: { file: string; sha256: string; plainSha256: string };
  files: { key: string; file: string; sha256: string }[];
  filesMode?: "inline" | "external";
  /**
   * Mode external: daftar setiap berkas hidup — sha256 = SHA-256 PLAINTEXT (dari DB), size/storedSha256 = objek tersimpan (ciphertext)
   * saat backup (dari HEAD; null bila penyimpanan tidak menyediakannya). Dipakai restore untuk menyalin & memverifikasi berkas.
   */
  externalFiles?: { key: string; sha256: string; size: number | null; storedSha256: string | null }[];
  counts: { attachments: number; purged: number; auditEntries: number; auditHeadSeq: number | null; auditHeadHash: string | null };
  /** Sejak 2026-12: potret isi DB YANG DICADANGKAN (jumlah baris per tabel, legal hold aktif, migrasi) + sidik jari kunci. Opsional (backup lama tidak punya). */
  snapshot?: DbSnapshot;
  keyFingerprints?: Record<string, string>;
  mac: string;
};
export type DbSnapshot = { tables: Record<string, number>; activeLegalHolds: { id: string; scope: string; scopeId: string }[]; migrations: string[] };
/** Potret isi DB untuk membandingkan sumber ↔ hasil restore (lintas host). Hanya jumlah & ID, tanpa isi data pribadi. */
export function dbSnapshot(db: Pick<Db, "prepare">): DbSnapshot {
  const names = (db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[]).map((t) => t.name);
  const tables = Object.fromEntries(names.map((n) => [n, (db.prepare(`SELECT COUNT(*) AS n FROM "${n}"`).get() as { n: number }).n]));
  const activeLegalHolds = names.includes("legal_holds") ? (db.prepare("SELECT id, scope_type AS scope, scope_id AS scopeId FROM legal_holds WHERE released_at IS NULL ORDER BY id").all() as { id: string; scope: string; scopeId: string }[]).map((h) => ({ ...h })) : [];
  const migrations = names.includes("schema_migrations") ? (db.prepare("SELECT name FROM schema_migrations ORDER BY name").all() as { name: string }[]).map((m) => m.name) : [];
  return { tables, activeLegalHolds, migrations };
}
export type SnapshotDiff = { ok: boolean; tableMismatches: { table: string; expected: number; actual: number | null }[]; missingHolds: string[]; extraHolds: string[]; missingMigrations: string[] };
/** Bandingkan potret backup (expected) dengan DB hasil restore (actual). Tabel baru akibat migrasi lebih baru di target diabaikan. */
export function compareSnapshot(expected: DbSnapshot, actual: DbSnapshot): SnapshotDiff {
  const tableMismatches = Object.entries(expected.tables).filter(([t, n]) => actual.tables[t] !== n).map(([table, n]) => ({ table, expected: n, actual: actual.tables[table] ?? null }));
  const ids = (x: DbSnapshot) => new Set(x.activeLegalHolds.map((h) => `${h.id}|${h.scope}|${h.scopeId}`));
  const e = ids(expected), a = ids(actual);
  const missingHolds = [...e].filter((x) => !a.has(x)).map((x) => x.split("|")[0]!); const extraHolds = [...a].filter((x) => !e.has(x)).map((x) => x.split("|")[0]!);
  const missingMigrations = expected.migrations.filter((m) => !actual.migrations.includes(m));
  return { ok: !tableMismatches.length && !missingHolds.length && !extraHolds.length && !missingMigrations.length, tableMismatches, missingHolds, extraHolds, missingMigrations };
}
const MANIFEST_MAC = "backup-manifest";
const canon = (m: Omit<BackupManifest, "mac">) => JSON.stringify(m);

/**
 * BACKUP TERENKRIPSI: basis data (VACUUM INTO → AES-256-GCM, kunci aktif) + setiap berkas bukti yang belum di-purge (dienkripsi ulang khusus backup)
 * + manifest ber-MAC (HMAC subkunci HKDF) yang mencatat SHA-256 setiap berkas terenkripsi dan kepala rantai audit.
 * Salinan teks biasa sementara ditimpa nol lalu dihapus (upaya terbaik). Kunci TIDAK ikut ke backup: simpan keyring terpisah.
 */
const rawOf = (s: FileStore) => (isEncryptedStore(s) ? s.inner : s);
async function rawHead(s: FileStore, key: string): Promise<ObjectInfo | null> {
  if (s.head) return s.head(key);
  const b = await s.get(key); return b ? { size: b.length, sha256: fileHash(b) } : null;
}
/**
 * filesMode "inline" (bawaan, format /2): seperti sebelumnya, setiap berkas didekripsi lalu dienkripsi ulang khusus backup.
 * filesMode "external" (format /3, untuk object storage): TIDAK mengunduh berkas — hanya HEAD tiap objek (berkas hilang → backup GAGAL)
 * dan mencatatnya di manifest ber-MAC. Isi berkas dilindungi penyimpanan utama + cermin independen (files-mirror).
 */
export async function backupEncrypted(d: Pick<Deps, "db" | "store" | "now">, ring: KeyRing, destDir: string, opts: { keyFingerprints?: Record<string, string>; filesMode?: "inline" | "external" } = {}): Promise<BackupManifest> {
  const mode = opts.filesMode ?? "inline";
  if (existsSync(destDir)) throw new Error(`Tujuan backup sudah ada: ${destDir}`);
  mkdirSync(join(destDir, "files"), { recursive: true });
  const tmp = join(destDir, ".tmp-plain.sqlite");
  try {
    backupDb(d.db, tmp);
    // Potret diambil dari SALINAN yang dicadangkan (bukan DB hidup) → konsisten persis dengan isi backup.
    const snapDb = new DatabaseSync(tmp, { readOnly: true }); let snapshot: DbSnapshot;
    try { snapshot = dbSnapshot(snapDb); } finally { snapDb.close(); }
    const plain = readFileSync(tmp); const enc = ring.encryptBlob(plain, "backup:db");
    writeFileSync(join(destDir, "db.sqlite.enc"), enc, { mode: 0o600 });
    const files: BackupManifest["files"] = []; const externalFiles: NonNullable<BackupManifest["externalFiles"]> = [];
    const atts = q.all<{ storage_key: string; sha256: string; purged_at: string | null }>(d.db, "SELECT storage_key, sha256, purged_at FROM stored_files ORDER BY storage_key");
    let i = 0;
    if (mode === "external") for (const a of atts.filter((x) => !x.purged_at)) {
      const info = await rawHead(rawOf(d.store), a.storage_key); if (!info) throw new Error(`Berkas hilang saat backup: ${a.storage_key}`);
      externalFiles.push({ key: a.storage_key, sha256: a.sha256, size: info.size, storedSha256: info.sha256 });
    }
    else for (const a of atts.filter((x) => !x.purged_at)) {
      const b = await d.store.get(a.storage_key); if (!b) throw new Error(`Berkas hilang saat backup: ${a.storage_key}`);
      const name = `f${String(++i).padStart(6, "0")}.enc`; const e = ring.encryptBlob(b, `backup:file:${a.storage_key}`);
      writeFileSync(join(destDir, "files", name), e, { mode: 0o600 }); files.push({ key: a.storage_key, file: `files/${name}`, sha256: fileHash(e) });
    }
    const st = auditChainStatus(d.db);
    const live = mode === "external" ? externalFiles.length : files.length;
    const body: Omit<BackupManifest, "mac"> = { format: mode === "external" ? "ipit-backup/3" : "ipit-backup/2", createdAt: d.now().toISOString(), keyId: ring.activeKid, db: { file: "db.sqlite.enc", sha256: fileHash(enc), plainSha256: fileHash(plain) }, files,
      ...(mode === "external" ? { filesMode: "external" as const, externalFiles } : {}),
      counts: { attachments: atts.length, purged: atts.length - live, auditEntries: st.entries, auditHeadSeq: st.headSeq, auditHeadHash: st.headHash },
      snapshot, keyFingerprints: { [`data:${ring.activeKid}`]: ring.fingerprint(ring.activeKid), ...(opts.keyFingerprints ?? {}) } };
    const m: BackupManifest = { ...body, mac: ring.mac(ring.activeKid, MANIFEST_MAC, canon(body)) };
    writeFileSync(join(destDir, "manifest.json"), JSON.stringify(m, null, 2), { mode: 0o600 });
    return m;
  } finally { overwriteAndRemove(tmp); }
}

export type BackupVerdict = { ok: boolean; problems: string[]; manifest: BackupManifest | null };
/** Verifikasi backup TANPA memulihkan: MAC manifest, SHA-256 tiap berkas, dan dekripsi/autentikasi DB. */
export function verifyBackup(ring: KeyRing, dir: string): BackupVerdict {
  const problems: string[] = []; let m: BackupManifest;
  try { m = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")) as BackupManifest; } catch { return { ok: false, problems: ["manifest.json tidak ada atau rusak"], manifest: null }; }
  const { mac, ...body } = m;
  if (m.format !== "ipit-backup/2" && m.format !== "ipit-backup/3") problems.push(`format tidak dikenal: ${m.format}`);
  if (m.format === "ipit-backup/3" && (!Array.isArray(m.externalFiles) || m.externalFiles.length !== m.counts.attachments - m.counts.purged)) problems.push("daftar berkas external tidak lengkap");
  try { if (!ring.verifyMac(m.keyId, MANIFEST_MAC, canon(body), mac)) problems.push("MAC manifest tidak cocok (manifest diubah atau kunci salah)"); } catch (e) { problems.push(`kunci ${m.keyId} tidak tersedia: ${(e as Error).message}`); }
  const chk = (rel: string, want: string) => { const p = join(dir, rel); if (!existsSync(p)) { problems.push(`berkas hilang: ${rel}`); return null; } const b = readFileSync(p); if (fileHash(b) !== want) { problems.push(`hash berbeda: ${rel}`); return null; } return b; };
  const db = chk(m.db.file, m.db.sha256);
  if (db) { try { const plain = ring.decryptBlob(db, "backup:db"); if (fileHash(plain) !== m.db.plainSha256) problems.push("isi DB terdekripsi tidak cocok dengan manifest"); } catch (e) { problems.push(`DB gagal didekripsi: ${(e as Error).message}`); } }
  for (const f of m.files) chk(f.file, f.sha256);
  return { ok: problems.length === 0, problems, manifest: m };
}

export type RestoreFileReport = { copied: number; alreadyPresent: number; conflicts: string[]; missing: string[]; unverified: string[] };
/**
 * RESTORE: verifikasi penuh dahulu, lalu tulis DB ke targetDbPath (harus belum ada) dan berkas ke targetStore.
 * - Format /2 (inline): isi berkas dari backup, dienkripsi ulang oleh targetStore.
 * - Format /3 (external): byte terenkripsi disalin APA ADANYA dari opts.filesFrom (cermin/direktori unduhan; kunci data yang sama),
 *   lalu dibaca ulang, didekripsi, dan SHA-256 plaintext dicocokkan dengan manifest. opts.filesInPlace = berkas sudah ada di targetStore
 *   (mis. host baru memakai bucket yang sama) → hanya diperiksa keberadaannya; checkIntegrity sesudahnya memverifikasi isi.
 * Objek yang SUDAH ADA di target tidak pernah ditimpa (dicatat sebagai conflicts bila isinya tidak valid) — restore tidak dapat merusak
 * bucket/direktori yang sedang dipakai.
 */
export async function restoreEncrypted(ring: KeyRing, dir: string, targetDbPath: string, targetStore: FileStore, opts: { filesFrom?: FileStore; filesInPlace?: boolean } = {}): Promise<{ manifest: BackupManifest; restoredFiles: number; filesMode: "inline" | "external"; files: RestoreFileReport }> {
  const v = verifyBackup(ring, dir); if (!v.ok || !v.manifest) throw new Error(`Backup tidak lolos verifikasi: ${v.problems.join("; ")}`);
  const m = v.manifest; const external = m.format === "ipit-backup/3";
  if (external && !opts.filesFrom && !opts.filesInPlace) throw new Error("Backup ini (ipit-backup/3) tidak memuat isi berkas: berikan --files-from <dir:path|s3mirror|s3> atau --files-in-place.");
  if (existsSync(targetDbPath)) throw new Error(`Target DB sudah ada: ${targetDbPath}`);
  mkdirSync(dirname(targetDbPath), { recursive: true });
  writeFileSync(targetDbPath, ring.decryptBlob(readFileSync(join(dir, m.db.file)), "backup:db"), { mode: 0o600 });
  const rep: RestoreFileReport = { copied: 0, alreadyPresent: 0, conflicts: [], missing: [], unverified: [] };
  const target = rawOf(targetStore);
  const validStored = (key: string, raw: Buffer, plainSha: string) => { try { return fileHash(ring.decryptBlob(raw, `file:${key}`)) === plainSha; } catch { return false; } };
  if (!external) {
    for (const f of m.files) {
      if (await rawHead(target, f.key)) { rep.conflicts.push(f.key); continue; }
      await targetStore.put(f.key, ring.decryptBlob(readFileSync(join(dir, f.file)), `backup:file:${f.key}`), "application/octet-stream"); rep.copied++;
    }
  } else for (const f of m.externalFiles ?? []) {
    if (opts.filesInPlace) { if (await rawHead(target, f.key)) rep.alreadyPresent++; else rep.missing.push(f.key); continue; } // isi diverifikasi checkIntegrity
    const existing = await target.get(f.key);
    if (existing) { if (validStored(f.key, existing, f.sha256)) rep.alreadyPresent++; else rep.conflicts.push(f.key); continue; }
    if (!opts.filesFrom) { rep.missing.push(f.key); continue; }
    const src = await opts.filesFrom.get(f.key); if (!src) { rep.missing.push(f.key); continue; }
    await target.put(f.key, src, "application/octet-stream");
    const back = await target.get(f.key);
    if (back && back.equals(src) && validStored(f.key, back, f.sha256)) rep.copied++; else rep.unverified.push(f.key);
  }
  return { manifest: m, restoredFiles: rep.copied, filesMode: external ? "external" : "inline", files: rep };
}
