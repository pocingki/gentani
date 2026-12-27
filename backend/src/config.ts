/** Konfigurasi dari environment. Tidak ada kunci/rahasia di kode; produksi gagal-cepat bila rahasia wajib tidak ada. */
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { KeyRing, parseKeyList, readSecret } from "./keys";
import { CONSENT_TEXT_VERSION } from "@/config/farmers";

export type AiTask = "report" | "photo" | "consistency" | "reward";
export type Config = {
  env: "production" | "development" | "test";
  port: number;
  databasePath: string;
  dataDir: string;
  /** Kunci v1 lama untuk NIK (AES-GCM tanpa AAD). Data baru memakai keyring (v2). */
  nikEncKey: Buffer;
  hmacKey: Buffer;
  /** Kunci data-at-rest (field sensitif, berkas bukti, backup). Rotasi: tambah kunci baru, jadikan aktif, jalankan keys:rotate. */
  keyring: KeyRing;
  /** true bila keyring berasal dari kunci sementara per proses (dev/test tanpa DATA_ENC_KEYS). */
  ephemeralDataKey: boolean;
  sessionTtlHours: number;
  /** TaniPasar (marketplace terpisah): asal publik + rahasia HMAC bersama untuk token SSO. null = menu Marketplace nonaktif. */
  marketplace: { url: string; ssoSecret: Buffer } | null;
  corsOrigins: string[];
  cookieSecure: boolean;
  /** true = percaya entri TERAKHIR X-Forwarded-For (hanya bila di belakang reverse proxy tepercaya yang menambahkannya). */
  trustProxy: boolean;
  signedUrlTtlSec: number;
  /** apiPerMin = anonim per IP; perUserPerMin = per pengguna bersesi; ipCeilingPerMin = plafon per IP untuk SEMUA trafik (NAT bersama). */
  /** Berkas penanda darurat: bila ADA, semua permintaan pengubah data ditolak 503 (baca & login tetap jalan). null = tidak dikonfigurasi. */
  emergencyStopFile: string | null;
  rateLimit: { loginPerMin: number; apiPerMin: number; perUserPerMin: number; ipCeilingPerMin: number };
  /** MFA (TOTP) untuk tindakan berisiko (sign-off pilot). required=false hanya di luar produksi. */
  mfa: { required: boolean; recoveryHoldHours: number };
  /** Jumlah penanda tangan berbeda (Super Admin/Admin Provinsi ber-MFA) per area sign-off pilot. Default 2; produksi minimal 2. */
  pilotSignoffsRequired: number;
  ai: {
    provider: "openai" | "fake" | "none";
    apiKey: string | null;
    baseUrl: string;
    models: Record<AiTask, string | null>;
    timeoutMs: number;
    maxRetries: number;
    /** Tarif USD per 1 juta token (input/output) per task. Kosong = biaya tidak dihitung (NULL), tidak dikarang. */
    pricing: Partial<Record<AiTask, { inPerM: number; outPerM: number }>>;
    sendImages: boolean;
    maxTokens: number;
  };
  /** Retensi dalam hari. null = tidak ada penghapusan otomatis untuk kategori itu. */
  retentionDays: { aiResults: number | null; attachments: number | null; sessions: number | null; idempotency: number | null;
    landPhotos: number | null; consentEvidence: number | null; registrationDocuments: number | null; contributionPhotos: number | null };
  consent: { required: boolean; noticeVersion: string | null };
  anchor: { file: string | null; mirrorFile: string | null; intervalMin: number; maxAgeMin: number | null };
  /** Atestasi OPERATOR bahwa volume DB/berkas/backup terenkripsi di tingkat disk. Tidak diverifikasi perangkat lunak. */
  volumeEncryptionAttested: boolean;
  reward: { requireApprovedPolicy: boolean };
  /** Bukti lapangan laporan (geofence lahan + foto kamera). Selalu aktif di produksi; REPORT_FIELD_CHECKS=false hanya untuk tes lama. */
  fieldChecks: boolean;
  /** Batas petani aktif per pendamping (aturan brief 03B, DRAFT). null = tidak dikonfigurasi → tidak ditegakkan, UI menyembunyikan kapasitas. */
  companionMaxActiveFarmers: number | null;
  /**
   * Penyimpanan berkas bukti. driver=local → DATA_DIR; driver=s3 → object storage S3-compatible (Biznet Gio NEO, dsb.).
   * backupFilesMode: inline = isi berkas ikut tiap backup (cocok untuk disk lokal); external = backup hanya DB + manifest berkas,
   * isi berkas dilindungi cermin independen (files-mirror) — mencegah unduh ulang seluruh bucket setiap malam.
   */
  storage: { driver: "local" | "s3"; s3: S3Config | null; backupFilesMode: "inline" | "external" };
};
/** Konfigurasi klien S3-compatible. Kredensial hanya di memori proses; tidak pernah dicetak (lihat describe()). */
export type S3Config = {
  endpoint: string; region: string; bucket: string; prefix: string; forcePathStyle: boolean;
  accessKeyId: string; secretAccessKey: string; timeoutMs: number; maxAttempts: number; checksum: "when_required" | "when_supported";
};

/**
 * Baca konfigurasi S3 dengan awalan env (S3_ untuk penyimpanan utama, S3_MIRROR_ untuk cermin). SEMUA nilai yang belum terverifikasi
 * untuk penyedia (region, gaya alamat) WAJIB diisi eksplisit — tidak ada nilai bawaan yang menebak.
 * Produksi: endpoint wajib https dan kredensial wajib lewat berkas (<awalan>ACCESS_KEY_ID_FILE / <awalan>SECRET_ACCESS_KEY_FILE).
 */
export function loadS3Config(e: Record<string, string | undefined>, p = "S3_", readFile: (f: string) => string = (f) => readFileSync(f, "utf8"), prod = e.NODE_ENV === "production"): S3Config {
  const v = (k: string) => e[p + k]?.trim() ?? "";
  const need = (k: string) => { const x = v(k); if (!x) throw new Error(`${p}${k} wajib diisi untuk penyimpanan S3`); return x; };
  const endpoint = need("ENDPOINT").replace(/\/+$/, ""); let u: URL;
  try { u = new URL(endpoint); } catch { throw new Error(`${p}ENDPOINT bukan URL yang sah`); }
  if (u.protocol !== "https:" && !(u.protocol === "http:" && !prod)) throw new Error(`${p}ENDPOINT harus https://${prod ? "" : " (http:// hanya di luar produksi, mis. MinIO lokal)"}`);
  if ((u.pathname && u.pathname !== "/") || u.search || u.username || u.password) throw new Error(`${p}ENDPOINT hanya skema + host[:port], tanpa path/kredensial`);
  const region = need("REGION"); if (!/^[A-Za-z0-9-]{1,40}$/.test(region)) throw new Error(`${p}REGION tidak sah`);
  const bucket = need("BUCKET"); if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket) || bucket.includes("..")) throw new Error(`${p}BUCKET tidak sah (huruf kecil, angka, titik, tanda hubung; 3–63 karakter)`);
  let prefix = v("PREFIX").replace(/^\/+/, "");
  if (prefix && (!/^[A-Za-z0-9._\-/]+$/.test(prefix) || prefix.split("/").some((s) => s === ".." || s === "."))) throw new Error(`${p}PREFIX tidak sah`);
  if (prefix && !prefix.endsWith("/")) prefix += "/";
  const fps = need("FORCE_PATH_STYLE"); if (fps !== "true" && fps !== "false") throw new Error(`${p}FORCE_PATH_STYLE harus true atau false (diisi eksplisit setelah diuji ke penyedia)`);
  if (prod && (v("ACCESS_KEY_ID") || v("SECRET_ACCESS_KEY"))) throw new Error(`Produksi: kredensial S3 wajib lewat berkas (${p}ACCESS_KEY_ID_FILE / ${p}SECRET_ACCESS_KEY_FILE), bukan nilai env langsung`);
  const accessKeyId = readSecret(e, `${p}ACCESS_KEY_ID`, readFile); const secretAccessKey = readSecret(e, `${p}SECRET_ACCESS_KEY`, readFile);
  if (!accessKeyId || !secretAccessKey) throw new Error(`${p}ACCESS_KEY_ID_FILE dan ${p}SECRET_ACCESS_KEY_FILE wajib diisi`);
  const checksum = (v("CHECKSUM") || "when_required") as S3Config["checksum"];
  if (checksum !== "when_required" && checksum !== "when_supported") throw new Error(`${p}CHECKSUM harus when_required | when_supported`);
  return { endpoint, region, bucket, prefix, forcePathStyle: fps === "true", accessKeyId, secretAccessKey,
    timeoutMs: Math.min(120_000, Math.max(1000, num(v("TIMEOUT_MS"), 15_000))), maxAttempts: Math.min(5, Math.max(1, num(v("MAX_ATTEMPTS"), 3))), checksum };
}

const num = (v: string | undefined, d: number) => { const n = Number(v); return v !== undefined && v !== "" && Number.isFinite(n) ? n : d; };
const days = (v: string | undefined, name: string): number | null => {
  if (v === undefined || v.trim() === "") return null;
  const n = Number(v); if (!Number.isInteger(n) || n < 1) throw new Error(`${name} harus bilangan bulat >= 1 (hari) atau kosong`);
  return n;
};
const key = (v: string | undefined, name: string, env: Config["env"]): Buffer => {
  if (v) { const b = Buffer.from(v, "base64"); if (b.length < 32) throw new Error(`${name} harus base64 dari minimal 32 byte`); return b.subarray(0, 32); }
  if (env === "production") throw new Error(`${name} wajib diisi di produksi`);
  // Hanya dev/test: kunci acak per proses (data terenkripsi tidak terbaca setelah restart). Tidak dipakai di produksi.
  return randomBytes(32);
};

export function loadConfig(e: Record<string, string | undefined> = process.env, readFile: (p: string) => string = (p) => readFileSync(p, "utf8")): Config {
  const env = (e.NODE_ENV === "production" ? "production" : e.NODE_ENV === "test" ? "test" : "development") as Config["env"];
  const prod = env === "production";
  const provider = (e.AI_PROVIDER ?? "none") as Config["ai"]["provider"];
  if (!["openai", "fake", "none"].includes(provider)) throw new Error("AI_PROVIDER harus openai | none");
  if (provider === "fake" && prod) throw new Error("AI_PROVIDER=fake dilarang di produksi");
  const apiKey = readSecret(e, "OPENAI_API_KEY", readFile) ?? null;
  const pricing: Config["ai"]["pricing"] = {};
  for (const t of ["report", "photo", "consistency", "reward"] as AiTask[]) {
    const i = e[`AI_PRICE_${t.toUpperCase()}_IN_PER_M`], o = e[`AI_PRICE_${t.toUpperCase()}_OUT_PER_M`];
    if (i !== undefined && o !== undefined && i !== "" && o !== "") pricing[t] = { inPerM: Number(i), outPerM: Number(o) };
  }
  const m = (t: string) => e[`AI_MODEL_${t}`]?.trim() || null;

  const nikEncKey = key(readSecret(e, "NIK_ENC_KEY", readFile), "NIK_ENC_KEY", env);
  const hmacKey = key(readSecret(e, "HMAC_KEY", readFile), "HMAC_KEY", env);
  const keyList = readSecret(e, "DATA_ENC_KEYS", readFile);
  let keyring: KeyRing; let ephemeralDataKey = false;
  if (keyList) {
    const map = parseKeyList(keyList);
    const active = e.DATA_ENC_ACTIVE_KID?.trim() || (map.size === 1 ? [...map.keys()][0]! : "");
    if (!active) throw new Error("DATA_ENC_ACTIVE_KID wajib bila DATA_ENC_KEYS berisi lebih dari satu kunci");
    keyring = new KeyRing(map, active, nikEncKey);
  } else {
    if (prod) throw new Error("DATA_ENC_KEYS wajib diisi di produksi (enkripsi data-at-rest)");
    keyring = new KeyRing(new Map([["ephemeral", randomBytes(32)]]), "ephemeral", nikEncKey); ephemeralDataKey = true;
  }
  if (keyring.activeKid === "ephemeral" && keyList) throw new Error('ID kunci "ephemeral" dicadangkan untuk dev');

  const pilotSignoffsRequired = e.PILOT_SIGNOFFS_REQUIRED?.trim() ? Math.trunc(Number(e.PILOT_SIGNOFFS_REQUIRED)) : 2;
  if (!Number.isInteger(pilotSignoffsRequired) || pilotSignoffsRequired < 1 || pilotSignoffsRequired > 5) throw new Error("PILOT_SIGNOFFS_REQUIRED harus bilangan bulat 1..5");
  if (prod && pilotSignoffsRequired < 2) throw new Error("PILOT_SIGNOFFS_REQUIRED minimal 2 di produksi (sign-off pilot oleh dua orang).");
  // MFA (TOTP) untuk tindakan berisiko. Default AMAN (wajib); hanya dapat dimatikan di luar produksi.
  const mfaRequired = e.MFA_REQUIRED?.trim() ? e.MFA_REQUIRED.trim() !== "false" : true;
  if (prod && !mfaRequired) throw new Error("MFA_REQUIRED=false tidak diizinkan di produksi.");
  const mfaRecoveryHoldHours = e.MFA_RECOVERY_HOLD_HOURS?.trim() ? Number(e.MFA_RECOVERY_HOLD_HOURS) : 24;
  if (!Number.isFinite(mfaRecoveryHoldHours) || mfaRecoveryHoldHours < 0 || mfaRecoveryHoldHours > 720) throw new Error("MFA_RECOVERY_HOLD_HOURS harus 0..720");
  if (prod && mfaRecoveryHoldHours < 1) throw new Error("MFA_RECOVERY_HOLD_HOURS minimal 1 di produksi (masa tahan setelah pemulihan MFA).");
  const volumeEncryptionAttested = e.VOLUME_ENCRYPTION_ATTESTED === "true";
  if (prod && e.REQUIRE_CONSENT === "false") throw new Error("REQUIRE_CONSENT=false tidak diizinkan di produksi (persetujuan selalu wajib).");
  // Versi yang ditegakkan server HARUS sama dengan versi teks persetujuan yang benar-benar ditampilkan aplikasi kepada petani;
  // bila berbeda, setiap pendaftaran petani ditolak ("Catatan persetujuan belum valid") — kejadian 2026-12-05. Ubah versi hanya bersama teksnya.
  const consentEnv = e.CONSENT_NOTICE_VERSION?.trim();
  if (prod && consentEnv && consentEnv !== CONSENT_TEXT_VERSION)
    throw new Error(`CONSENT_NOTICE_VERSION=${consentEnv} tidak sama dengan versi teks persetujuan di aplikasi (${CONSENT_TEXT_VERSION}, src/config/farmers.ts). Pendaftaran petani akan selalu ditolak. Samakan keduanya; ubah versi hanya bersama teks persetujuannya.`);
  if (prod && !volumeEncryptionAttested) throw new Error("Produksi memerlukan VOLUME_ENCRYPTION_ATTESTED=true: operator menyatakan volume DB/berkas/backup terenkripsi di tingkat disk (lihat docs/DATA-PROTECTION-IMPLEMENTATION.md).");

  const anchorFile = e.AUDIT_ANCHOR_FILE?.trim() || null; const mirror = e.AUDIT_ANCHOR_MIRROR_FILE?.trim() || null;
  const intervalMin = num(e.AUDIT_ANCHOR_INTERVAL_MIN, 0);
  if (intervalMin > 0 && !anchorFile) throw new Error("AUDIT_ANCHOR_INTERVAL_MIN > 0 memerlukan AUDIT_ANCHOR_FILE");
  const maxAge = e.AUDIT_ANCHOR_MAX_AGE_MIN?.trim() ? num(e.AUDIT_ANCHOR_MAX_AGE_MIN, 0) : intervalMin > 0 ? intervalMin * 3 : null;

  return {
    env,
    port: num(e.PORT, 4000),
    databasePath: e.DATABASE_PATH ?? "./data/ipit.sqlite",
    dataDir: e.DATA_DIR ?? "./data/files",
    nikEncKey, hmacKey, keyring, ephemeralDataKey,
    sessionTtlHours: num(e.SESSION_TTL_HOURS, 12),
    corsOrigins: (e.CORS_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean),
    marketplace: marketplaceConfig(e, readFile, prod),
    cookieSecure: prod,
    trustProxy: e.TRUST_PROXY === "true",
    signedUrlTtlSec: num(e.SIGNED_URL_TTL_SEC, 300),
    emergencyStopFile: e.EMERGENCY_STOP_FILE?.trim() || null,
    mfa: { required: mfaRequired, recoveryHoldHours: mfaRecoveryHoldHours }, pilotSignoffsRequired,
    rateLimit: ((api: number) => ({ loginPerMin: num(e.RATE_LOGIN_PER_MIN, 10), apiPerMin: api, perUserPerMin: num(e.RATE_API_PER_USER_PER_MIN, 300),
      ipCeilingPerMin: Math.max(api, num(e.RATE_API_PER_IP_CEILING_PER_MIN, 3000)) }))(num(e.RATE_API_PER_MIN, 300)),
    ai: {
      provider, apiKey, baseUrl: (e.OPENAI_BASE_URL ?? "https://api.openai.com/v1").replace(/\/$/, ""),
      models: { report: m("REPORT"), photo: m("PHOTO"), consistency: m("CONSISTENCY"), reward: m("REWARD") },
      timeoutMs: num(e.AI_TIMEOUT_MS, 60000), maxRetries: num(e.AI_MAX_RETRIES, 2), pricing,
      /** Batas token keluaran per permintaan (termasuk token penalaran). */
      maxTokens: Math.min(128_000, Math.max(256, num(e.AI_MAX_TOKENS, 8000))),
      sendImages: (e.AI_SEND_IMAGES ?? "true") !== "false",
    },
    retentionDays: {
      aiResults: days(e.RETENTION_AI_RESULTS_DAYS, "RETENTION_AI_RESULTS_DAYS"), attachments: days(e.RETENTION_ATTACHMENTS_DAYS, "RETENTION_ATTACHMENTS_DAYS"),
      sessions: days(e.RETENTION_SESSIONS_DAYS, "RETENTION_SESSIONS_DAYS"), idempotency: days(e.RETENTION_IDEMPOTENCY_DAYS, "RETENTION_IDEMPOTENCY_DAYS"),
      // Berkas foto lahan / bukti consent / dokumen pendaftaran: kosong = tidak pernah di-purge (nilai ditetapkan operator sesuai kebijakan retensi).
      landPhotos: days(e.RETENTION_LAND_PHOTOS_DAYS, "RETENTION_LAND_PHOTOS_DAYS"), consentEvidence: days(e.RETENTION_CONSENT_EVIDENCE_DAYS, "RETENTION_CONSENT_EVIDENCE_DAYS"),
      registrationDocuments: days(e.RETENTION_REGISTRATION_DOCUMENTS_DAYS, "RETENTION_REGISTRATION_DOCUMENTS_DAYS"),
      contributionPhotos: days(e.RETENTION_CONTRIBUTION_PHOTOS_DAYS, "RETENTION_CONTRIBUTION_PHOTOS_DAYS"),
    },
    // Default AMAN: persetujuan wajib. Hanya dapat dimatikan di luar produksi (mis. tes lama yang tidak menguji persetujuan).
    consent: { required: prod ? true : e.REQUIRE_CONSENT !== "false", noticeVersion: e.CONSENT_NOTICE_VERSION?.trim() || null },
    anchor: { file: anchorFile, mirrorFile: mirror, intervalMin, maxAgeMin: maxAge },
    volumeEncryptionAttested,
    // Produksi: reward hanya dari aturan di bawah kebijakan yang persetujuan pemilik programnya tercatat. Tidak dapat dimatikan di produksi.
    reward: { requireApprovedPolicy: prod ? true : e.REWARD_REQUIRE_APPROVED_POLICY === "true" },
    fieldChecks: prod ? true : e.REPORT_FIELD_CHECKS !== "false",
    companionMaxActiveFarmers: e.COMPANION_MAX_ACTIVE_FARMERS?.trim() ? Math.max(1, Math.trunc(Number(e.COMPANION_MAX_ACTIVE_FARMERS)) || 1) : null,
    storage: ((): Config["storage"] => {
      const driver = (e.STORAGE_DRIVER?.trim() || "local") as Config["storage"]["driver"];
      if (driver !== "local" && driver !== "s3") throw new Error("STORAGE_DRIVER harus local | s3");
      const mode = (e.BACKUP_FILES_MODE?.trim() || (driver === "s3" ? "external" : "inline")) as Config["storage"]["backupFilesMode"];
      if (mode !== "inline" && mode !== "external") throw new Error("BACKUP_FILES_MODE harus inline | external");
      return { driver, s3: driver === "s3" ? loadS3Config(e, "S3_", readFile, prod) : null, backupFilesMode: mode };
    })(),
  };
}

/** TANIPASAR_URL + TANIPASAR_SSO_SECRET(_FILE). Keduanya kosong = nonaktif; produksi: https dan rahasia lewat berkas. */
export function marketplaceConfig(e: Record<string, string | undefined>, readFile: (p: string) => string, prod: boolean): Config["marketplace"] {
  const url = e.TANIPASAR_URL?.trim().replace(/\/$/, "");
  const secret = readSecret(e, "TANIPASAR_SSO_SECRET", readFile);
  if (!url && !secret) return null;
  if (!url || !secret) throw new Error("TANIPASAR_URL dan TANIPASAR_SSO_SECRET(_FILE) wajib diisi bersamaan");
  if (!/^https?:\/\/[^/]+$/.test(url)) throw new Error("TANIPASAR_URL harus berupa origin, mis. https://pasar.gentani.id");
  if (prod && !url.startsWith("https://")) throw new Error("Produksi: TANIPASAR_URL wajib https");
  if (prod && e.TANIPASAR_SSO_SECRET?.trim()) throw new Error("Produksi: rahasia TaniPasar wajib lewat berkas (TANIPASAR_SSO_SECRET_FILE)");
  if (Buffer.byteLength(secret) < 32) throw new Error("TANIPASAR_SSO_SECRET minimal 32 karakter");
  return { url, ssoSecret: Buffer.from(secret, "utf8") };
}
