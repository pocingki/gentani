import { mkdirSync, readFileSync, rmSync, writeFileSync, existsSync, openSync, writeSync, closeSync, statSync, renameSync, accessSync, constants as fsc } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { dirname, join, normalize, sep } from "node:path";
import { KeyRing, DecryptError } from "./keys";
import { HttpError } from "./http";

/** Info objek tanpa mengunduh isi (S3: HEAD). sha256 = SHA-256 byte TERSIMPAN (ciphertext) bila diketahui; null bila tidak tersedia. */
export type ObjectInfo = { size: number; sha256: string | null };
/**
 * Abstraksi penyimpanan objek. Implementasi: LocalFileStore (disk lokal), S3FileStore (S3-compatible, mis. Biznet Gio NEO Object
 * Storage — storage-s3.ts), MemoryFileStore (tes). Kunci objek = storage_key di basis data (relatif, tanpa "/" awal).
 * head/ping opsional: dipakai migrasi, cermin berkas, backup tanpa unduh, dan readiness.
 */
export interface FileStore {
  put(key: string, data: Buffer, mime: string): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
  head?(key: string): Promise<ObjectInfo | null>;
  /** Lempar galat bila penyimpanan tidak dapat dipakai (bucket/direktori tidak terjangkau atau tanpa izin). */
  ping?(): Promise<void>;
  /** Deskripsi untuk log/laporan — TANPA kredensial. */
  describe?(): string;
}
export const sha256Hex = (b: Buffer) => createHash("sha256").update(b).digest("hex");

/**
 * Penyimpanan tidak dapat dijangkau (jaringan, waktu habis, kredensial ditolak, bucket tidak ada, galat penyedia).
 * HTTP 503 tanpa detail penyedia ke klien; `reason` untuk log/operator. Pesan TIDAK PERNAH memuat kredensial atau URL bertanda.
 */
export class StorageUnavailableError extends HttpError {
  constructor(readonly reason: "network" | "timeout" | "auth" | "bucket" | "provider" | "config", readonly detail: string) {
    super(503, "STORAGE_UNAVAILABLE", "Penyimpanan berkas sedang tidak tersedia. Coba lagi beberapa saat lagi.");
    this.name = "StorageUnavailableError";
  }
  override toString() { return `StorageUnavailableError(${this.reason}): ${this.detail}`; }
}
/** Pesan aman untuk log/laporan CLI. */
export const storageErrorText = (e: unknown) => (e instanceof StorageUnavailableError ? `${e.reason}: ${e.detail}` : (e as Error)?.message?.slice(0, 200) ?? String(e));

export class LocalFileStore implements FileStore {
  constructor(private root: string) { mkdirSync(root, { recursive: true }); }
  private path(key: string) {
    const p = normalize(join(this.root, key));
    if (!p.startsWith(normalize(this.root) + sep)) throw new Error("kunci berkas tidak valid");
    return p;
  }
  /** Tulis atomik (berkas sementara + rename): crash di tengah penulisan tidak meninggalkan objek setengah jadi (penting untuk rotasi kunci). */
  async put(key: string, data: Buffer) {
    const p = this.path(key); mkdirSync(dirname(p), { recursive: true });
    const tmp = `${p}.tmp-${randomBytes(6).toString("hex")}`;
    try { writeFileSync(tmp, data, { mode: 0o600 }); renameSync(tmp, p); } catch (e) { rmSync(tmp, { force: true }); throw e; }
  }
  async get(key: string) { const p = this.path(key); return existsSync(p) ? readFileSync(p) : null; }
  async head(key: string): Promise<ObjectInfo | null> { const p = this.path(key); if (!existsSync(p)) return null; const b = readFileSync(p); return { size: b.length, sha256: sha256Hex(b) }; }
  async ping() { accessSync(this.root, fsc.R_OK | fsc.W_OK); }
  describe() { return `local:${this.root}`; }
  /**
   * Hapus "upaya terbaik": isi ditimpa nol sekali lalu berkas dihapus. Pada SSD (wear-leveling), filesystem copy-on-write/journaling,
   * snapshot, dan backup, penimpaan TIDAK menjamin data lama hilang secara fisik. Perlindungan utamanya adalah enkripsi (berkas terenkripsi).
   */
  async delete(key: string) {
    const p = this.path(key);
    if (existsSync(p)) { try { const n = statSync(p).size; const fd = openSync(p, "r+"); try { writeSync(fd, Buffer.alloc(n), 0, n, 0); } finally { closeSync(fd); } } catch { /* tetap hapus */ } }
    rmSync(p, { force: true });
  }
}
export class MemoryFileStore implements FileStore {
  m = new Map<string, Buffer>();
  async put(k: string, d: Buffer) { this.m.set(k, d); }
  async get(k: string) { return this.m.get(k) ?? null; }
  async delete(k: string) { this.m.delete(k); }
  async head(k: string): Promise<ObjectInfo | null> { const b = this.m.get(k); return b ? { size: b.length, sha256: sha256Hex(b) } : null; }
  async ping() { /* selalu tersedia */ }
  describe() { return "memory"; }
}

/** Galat integritas berkas terenkripsi (tag GCM gagal / kunci hilang / berkas lama tak terenkripsi saat tidak diizinkan). */
export class FileIntegrityError extends Error { constructor(message: string) { super(message); this.name = "FileIntegrityError"; } }

/**
 * Enkripsi-at-rest untuk berkas bukti: setiap objek dienkripsi AES-256-GCM dengan kunci aktif keyring, AAD = "file:<key>"
 * (objek tidak dapat ditukar antar-kunci tanpa terdeteksi). Berkas lama tanpa enkripsi dibaca apa adanya HANYA bila allowPlaintextRead
 * (masa migrasi; jalankan `npm run keys:rotate` untuk mengenkripsinya), selain itu dianggap pelanggaran integritas.
 */
export class EncryptedFileStore implements FileStore {
  readonly encrypted = true;
  constructor(readonly inner: FileStore, private ring: KeyRing, private opts: { allowPlaintextRead?: boolean } = {}) {}
  async put(key: string, data: Buffer, mime: string) { await this.inner.put(key, this.ring.encryptBlob(data, `file:${key}`), mime); }
  async get(key: string) {
    const b = await this.inner.get(key); if (!b) return null;
    if (KeyRing.blobKid(b) === null) { if (this.opts.allowPlaintextRead) return b; throw new FileIntegrityError("berkas tidak terenkripsi padahal enkripsi-at-rest aktif"); }
    try { return this.ring.decryptBlob(b, `file:${key}`); } catch (e) { throw new FileIntegrityError(e instanceof DecryptError ? e.message : "dekripsi berkas gagal"); }
  }
  async delete(key: string) { await this.inner.delete(key); }
  async head(key: string) { return this.inner.head ? this.inner.head(key) : null; }
  async ping() { if (this.inner.ping) await this.inner.ping(); }
  describe() { return `encrypted(${this.inner.describe?.() ?? "?"})`; }
  /** Byte mentah sebagaimana tersimpan (untuk rotasi/status). */
  getRaw(key: string) { return this.inner.get(key); }
  /** Dekripsi byte mentah dengan AAD objek ini (verifikasi migrasi/cermin/restore tanpa membaca ulang dari penyimpanan). */
  decryptRaw(key: string, raw: Buffer) { return this.ring.decryptBlob(raw, `file:${key}`); }
  /**
   * Enkripsi ulang satu objek dengan kunci aktif. Mengembalikan kid lama ("plain" bila sebelumnya tidak terenkripsi) atau null bila objek tidak ada.
   * Objek baru DIBACA ULANG dan didekripsi setelah ditulis; bila gagal → FileIntegrityError (tidak dianggap selesai).
   */
  async reencrypt(key: string): Promise<string | null> {
    const raw = await this.inner.get(key); if (!raw) return null;
    const kid = KeyRing.blobKid(raw); if (kid === this.ring.activeKid) return kid;
    const plain = kid === null ? raw : this.ring.decryptBlob(raw, `file:${key}`);
    const enc = this.ring.encryptBlob(plain, `file:${key}`);
    await this.inner.put(key, enc, "application/octet-stream");
    const back = await this.inner.get(key);
    if (!back || !back.equals(enc)) throw new FileIntegrityError(`verifikasi tulis ulang gagal untuk ${key}`);
    return kid ?? "plain";
  }
}
export const isEncryptedStore = (s: FileStore): s is EncryptedFileStore => (s as EncryptedFileStore).encrypted === true;
