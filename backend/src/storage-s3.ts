// Penyimpanan objek S3-compatible (mis. Biznet Gio NEO Object Storage) di bawah antarmuka FileStore.
// - Hanya menerima CIPHERTEXT: S3FileStore selalu dibungkus EncryptedFileStore (AES-256-GCM di backend, kunci tetap di server IPIT).
// - Kunci objek = S3_PREFIX + storage_key (tanpa perubahan skema). Bucket privat; tidak ada presigned URL untuk browser.
// - Tanda tangan SigV4 (AWS SDK v3). Region & gaya alamat (path-style / virtual-hosted) dari konfigurasi — tidak diasumsikan.
// - Galat penyedia → StorageUnavailableError (HTTP 503) dengan alasan terklasifikasi; kredensial tidak pernah masuk pesan/log.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import {
  S3Client, type S3ClientConfig, PutObjectCommand, GetObjectCommand, HeadObjectCommand, DeleteObjectCommand, HeadBucketCommand, GetBucketVersioningCommand,
} from "@aws-sdk/client-s3";
import { EncryptedFileStore, LocalFileStore, StorageUnavailableError, type FileStore, type ObjectInfo } from "./storage";
import type { Config, S3Config } from "./config";
import { loadS3Config } from "./config";

/** Kunci objek wajib relatif & bersih (sama dengan aturan LocalFileStore): tanpa "/" awal, tanpa "..", tanpa backslash/kontrol. */
export function assertObjectKey(key: string) {
  // eslint-disable-next-line no-control-regex
  if (!key || key.length > 900 || key.startsWith("/") || key.includes("\\") || /[\u0000-\u001f\u007f]/.test(key) || key.split("/").some((s) => s === ".." || s === "." || s === "")) {
    throw new Error("kunci berkas tidak valid");
  }
}
type AwsLikeError = { name?: string; code?: string; $metadata?: { httpStatusCode?: number }; cause?: { code?: string } };
const AUTH_NAMES = new Set(["InvalidAccessKeyId", "SignatureDoesNotMatch", "AccessDenied", "InvalidToken", "ExpiredToken", "AuthorizationHeaderMalformed", "RequestTimeTooSkewed", "Forbidden"]);
const NET_CODES = new Set(["ECONNREFUSED", "ENOTFOUND", "ECONNRESET", "EAI_AGAIN", "EHOSTUNREACH", "ENETUNREACH", "EPIPE", "ETIMEDOUT", "UND_ERR_SOCKET", "UND_ERR_CONNECT_TIMEOUT"]);
/** Klasifikasi galat SDK → alasan operasional. Detail = nama galat + status HTTP saja (tanpa pesan mentah yang bisa memuat URL/host internal). */
export function classifyS3Error(e: unknown, op: string): StorageUnavailableError {
  const x = (e ?? {}) as AwsLikeError; const name = x.name ?? "Error"; const status = x.$metadata?.httpStatusCode; const code = x.code ?? x.cause?.code;
  const detail = `${op}: ${name}${status ? ` HTTP ${status}` : ""}${code && code !== name ? ` ${code}` : ""}`;
  if (name === "AbortError" || name === "TimeoutError" || code === "ETIMEDOUT" && !status) return new StorageUnavailableError("timeout", detail);
  if (AUTH_NAMES.has(name) || status === 401 || status === 403) return new StorageUnavailableError("auth", detail);
  if (name === "NoSuchBucket" || (op === "headBucket" && status === 404)) return new StorageUnavailableError("bucket", detail);
  // HEAD tanpa badan galat: 400 pada HeadBucket hampir selalu region salah di scope SigV4 (AuthorizationHeaderMalformed) atau endpoint keliru.
  if (op === "headBucket" && status === 400) return new StorageUnavailableError("config", `${detail} (periksa S3_REGION / S3_ENDPOINT)`);
  if ((code && NET_CODES.has(code)) || (!status && /ECONN|ENOTFOUND|socket|network/i.test(`${name} ${(e as Error)?.message ?? ""}`))) return new StorageUnavailableError("network", detail);
  return new StorageUnavailableError("provider", detail);
}

export class S3FileStore implements FileStore {
  readonly client: S3Client;
  /** extra.requestHandler hanya untuk tes (mis. merekam host tujuan untuk membuktikan gaya alamat). */
  constructor(readonly cfg: S3Config, extra: { requestHandler?: S3ClientConfig["requestHandler"] } = {}) {
    this.client = new S3Client({
      ...(extra.requestHandler ? { requestHandler: extra.requestHandler } : {}),
      endpoint: cfg.endpoint, region: cfg.region, forcePathStyle: cfg.forcePathStyle,
      credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
      maxAttempts: cfg.maxAttempts,
      // Bawaan SDK baru: checksum CRC32 di setiap permintaan, yang ditolak sebagian layanan "S3-compatible". WHEN_REQUIRED = hanya bila
      // operasi mewajibkan. Integritas unggahan tetap dijaga Content-MD5 (diperiksa server) + verifikasi baca ulang di migrasi/cermin.
      requestChecksumCalculation: cfg.checksum === "when_supported" ? "WHEN_SUPPORTED" : "WHEN_REQUIRED",
      responseChecksumValidation: cfg.checksum === "when_supported" ? "WHEN_SUPPORTED" : "WHEN_REQUIRED",
    });
  }
  private k(key: string) { assertObjectKey(key); return this.cfg.prefix + key; }
  private opts(): { abortSignal: AbortSignal } { return { abortSignal: AbortSignal.timeout(this.cfg.timeoutMs) }; }
  private async run<T>(op: string, fn: () => Promise<T>): Promise<T> { try { return await fn(); } catch (e) { throw classifyS3Error(e, op); } }
  async put(key: string, data: Buffer) {
    const Key = this.k(key);
    await this.run("put", () => this.client.send(new PutObjectCommand({
      Bucket: this.cfg.bucket, Key, Body: data, ContentLength: data.length, ContentType: "application/octet-stream",
      ContentMD5: createHash("md5").update(data).digest("base64"),
      // SHA-256 byte tersimpan (ciphertext) → cermin/backup dapat membandingkan tanpa mengunduh. Bukan hash plaintext.
      Metadata: { sha256: createHash("sha256").update(data).digest("hex") },
    }), this.opts()));
  }
  async get(key: string): Promise<Buffer | null> {
    const Key = this.k(key);
    try {
      const r = await this.client.send(new GetObjectCommand({ Bucket: this.cfg.bucket, Key }), this.opts());
      if (!r.Body) return Buffer.alloc(0);
      return Buffer.from(await r.Body.transformToByteArray());
    } catch (e) {
      const x = e as AwsLikeError;
      if (x.name === "NoSuchKey" || (x.name === "NotFound" && x.$metadata?.httpStatusCode === 404)) return null;
      throw classifyS3Error(e, "get");
    }
  }
  async head(key: string): Promise<ObjectInfo | null> {
    const Key = this.k(key);
    try {
      const r = await this.client.send(new HeadObjectCommand({ Bucket: this.cfg.bucket, Key }), this.opts());
      const sha = r.Metadata?.sha256; return { size: Number(r.ContentLength ?? 0), sha256: sha && /^[0-9a-f]{64}$/.test(sha) ? sha : null };
    } catch (e) {
      const x = e as AwsLikeError;
      // HEAD tidak membawa badan galat: 404 = objek tidak ada (bucket hilang terdeteksi oleh ping/HeadBucket).
      if (x.$metadata?.httpStatusCode === 404 && x.name !== "NoSuchBucket") return null;
      throw classifyS3Error(e, "head");
    }
  }
  /** Idempoten: menghapus objek yang tidak ada bukan galat. */
  async delete(key: string) { const Key = this.k(key); await this.run("delete", () => this.client.send(new DeleteObjectCommand({ Bucket: this.cfg.bucket, Key }), this.opts())); }
  async ping() { await this.run("headBucket", () => this.client.send(new HeadBucketCommand({ Bucket: this.cfg.bucket }), this.opts())); }
  /** Status versioning bucket: "Enabled" | "Suspended" | "Off" | "unsupported" (layanan tidak menyediakan API ini). */
  async versioning(): Promise<string> {
    try {
      const r = await this.client.send(new GetBucketVersioningCommand({ Bucket: this.cfg.bucket }), this.opts());
      return r.Status ?? "Off";
    } catch (e) {
      const x = e as AwsLikeError; if (x.name === "NotImplemented" || x.$metadata?.httpStatusCode === 501) return "unsupported";
      throw classifyS3Error(e, "getBucketVersioning");
    }
  }
  describe() { return `s3:${this.cfg.bucket}/${this.cfg.prefix} @ ${new URL(this.cfg.endpoint).host} (region=${this.cfg.region}, pathStyle=${this.cfg.forcePathStyle})`; }
}

/** Penyimpanan mentah (byte tersimpan apa adanya) sesuai STORAGE_DRIVER. */
export function createRawStore(cfg: Pick<Config, "dataDir" | "storage">): FileStore {
  if (cfg.storage.driver === "s3") { if (!cfg.storage.s3) throw new Error("STORAGE_DRIVER=s3 tanpa konfigurasi S3"); return new S3FileStore(cfg.storage.s3); }
  return new LocalFileStore(cfg.dataDir);
}
/** Penyimpanan berkas aplikasi: SELALU terenkripsi at-rest di backend sebelum menyentuh disk/penyedia. */
export function createFileStore(cfg: Pick<Config, "dataDir" | "storage" | "keyring">, opts: { allowPlaintextRead?: boolean } = {}) {
  return new EncryptedFileStore(createRawStore(cfg), cfg.keyring, opts);
}
/**
 * Penyimpanan mentah dari spesifikasi operator (CLI migrasi/cermin/restore):
 *   local          → DATA_DIR             dir:<path>  → direktori lokal (untuk BACA harus sudah ada)
 *   s3             → S3_*                 s3mirror    → S3_MIRROR_* (bucket cermin independen, sebaiknya penyedia/region lain)
 */
export function storeFromSpec(spec: string, cfg: Pick<Config, "dataDir" | "env">, opts: { mustExist?: boolean; env?: Record<string, string | undefined> } = {}): FileStore {
  const env = opts.env ?? process.env; const prod = cfg.env === "production";
  if (spec === "local") return new LocalFileStore(cfg.dataDir);
  if (spec === "s3") return new S3FileStore(loadS3Config(env, "S3_", undefined, prod));
  if (spec === "s3mirror") return new S3FileStore(loadS3Config(env, "S3_MIRROR_", undefined, prod));
  if (spec.startsWith("dir:") && spec.length > 4) {
    const p = spec.slice(4); if (opts.mustExist && !existsSync(p)) throw new Error(`Direktori ${p} tidak ada.`); return new LocalFileStore(p);
  }
  throw new Error(`Spesifikasi penyimpanan tidak dikenal: ${spec} (pakai local | s3 | s3mirror | dir:<path>)`);
}
