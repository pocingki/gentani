import { mkdirSync, readFileSync, rmSync, writeFileSync, existsSync, openSync, writeSync, closeSync, statSync } from "node:fs";
import { dirname, join, normalize, sep } from "node:path";
import { KeyRing, DecryptError } from "./keys";

/**
 * Abstraksi penyimpanan objek. Implementasi yang ADA: LocalFileStore (disk lokal, untuk dev/pilot satu server).
 * Implementasi S3-compatible BELUM ditulis; antarmuka ini adalah titik penggantinya (put/get/delete + kunci objek).
 */
export interface FileStore {
  put(key: string, data: Buffer, mime: string): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
}
export class LocalFileStore implements FileStore {
  constructor(private root: string) { mkdirSync(root, { recursive: true }); }
  private path(key: string) {
    const p = normalize(join(this.root, key));
    if (!p.startsWith(normalize(this.root) + sep)) throw new Error("kunci berkas tidak valid");
    return p;
  }
  async put(key: string, data: Buffer) { const p = this.path(key); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, data, { mode: 0o600 }); }
  async get(key: string) { const p = this.path(key); return existsSync(p) ? readFileSync(p) : null; }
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
  /** Byte mentah sebagaimana tersimpan (untuk rotasi/status). */
  getRaw(key: string) { return this.inner.get(key); }
  /** Enkripsi ulang satu objek dengan kunci aktif. Mengembalikan kid lama ("plain" bila sebelumnya tidak terenkripsi) atau null bila objek tidak ada. */
  async reencrypt(key: string): Promise<string | null> {
    const raw = await this.inner.get(key); if (!raw) return null;
    const kid = KeyRing.blobKid(raw); if (kid === this.ring.activeKid) return kid;
    const plain = kid === null ? raw : this.ring.decryptBlob(raw, `file:${key}`);
    await this.inner.put(key, this.ring.encryptBlob(plain, `file:${key}`), "application/octet-stream");
    return kid ?? "plain";
  }
}
export const isEncryptedStore = (s: FileStore): s is EncryptedFileStore => (s as EncryptedFileStore).encrypted === true;
