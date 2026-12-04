// MFA berbasis TOTP (RFC 6238: HMAC-SHA1, 6 digit, langkah 30 detik, toleransi ±1 langkah) — wajib untuk tindakan approver governance.
// Lihat docs/GOVERNANCE-APPROVAL-UI-MFA.md.
//
// - Rahasia TOTP dienkripsi keyring (AES-256-GCM, AAD = "user_mfa:<userId>") dan TIDAK pernah dikembalikan lagi setelah pendaftaran.
// - Anti-replay: kode untuk langkah waktu yang sudah dipakai ditolak (last_step).
// - Penguncian: 5 kode salah berturut-turut → terkunci 15 menit (per akun, terpisah dari penguncian kata sandi) + pembatas laju per akun di rute.
// - Pemulihan: kode pemulihan sekali pakai (hanya SHA-256 disimpan) + kata sandi → faktor DIHAPUS dan masa tahan (MFA_RECOVERY_HOLD_HOURS)
//   mulai berlaku: selama masa tahan, akun TIDAK dapat melakukan tindakan governance walau sudah mendaftar ulang. Pemulihan bukan pengganti OTP.
// - Approver aktif tidak dapat menonaktifkan MFA-nya sendiri.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Deps } from "./types";
import type { User } from "./auth";
import { q, tx } from "./db";
import { sha256, uuid, verifyPassword } from "./crypto";
import { audit } from "./audit";
import { HttpError, bad, conflict, forbidden } from "./http";
import { qrSvgDataUri } from "./qr";

export const TOTP_STEP_SEC = 30;
const DIGITS = 6;
const WINDOW = 1;
const MAX_FAILS = 5;
const LOCK_MIN = 15;
const RECOVERY_CODES = 10;
const ENROLL_TTL_MIN = 15;
export const MFA_ISSUER = "GENTANI IPIT";

// ------------------------------------------------------------------ Base32 (RFC 4648, tanpa padding)
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function base32Encode(b: Buffer): string {
  let bits = 0, val = 0, out = "";
  for (const byte of b) { val = (val << 8) | byte; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}
export function base32Decode(s: string): Buffer {
  const clean = s.toUpperCase().replace(/[\s=-]/g, ""); let bits = 0, val = 0; const out: number[] = [];
  for (const ch of clean) { const i = B32.indexOf(ch); if (i < 0) throw new Error("base32 tidak valid"); val = (val << 5) | i; bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
}

// ------------------------------------------------------------------ TOTP
export const totpStep = (at: Date) => Math.floor(at.getTime() / 1000 / TOTP_STEP_SEC);
export function hotp(secret: Buffer, counter: number): string {
  const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(counter));
  const h = createHmac("sha1", secret).update(c).digest(); const o = h[h.length - 1]! & 15;
  const n = ((h[o]! & 0x7f) << 24) | (h[o + 1]! << 16) | (h[o + 2]! << 8) | h[o + 3]!;
  return String(n % 10 ** DIGITS).padStart(DIGITS, "0");
}
/** Kode TOTP untuk waktu tertentu (dipakai tes & klien uji; server hanya MEMVERIFIKASI). */
export const totp = (secretB32: string, at: Date) => hotp(base32Decode(secretB32), totpStep(at));
const eq = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
/** Langkah waktu yang cocok (dalam jendela ±1) dan lebih besar dari `afterStep`, atau null. */
function matchStep(secret: Buffer, code: string, at: Date, afterStep: number): number | null {
  const now = totpStep(at); let hit: number | null = null;
  for (let s = now - WINDOW; s <= now + WINDOW; s++) if (s > afterStep && eq(hotp(secret, s), code)) hit = hit ?? s;
  return hit;
}

// ------------------------------------------------------------------ Penyimpanan
type MfaRow = { user_id: string; secret_enc: string; status: "pending" | "active"; created_at: string; activated_at: string | null; last_step: number; failed_count: number; locked_until: string | null };
const AAD = (userId: string) => `user_mfa:${userId}`;
const row = (d: Pick<Deps, "db">, userId: string) => q.one<MfaRow>(d.db, "SELECT * FROM user_mfa WHERE user_id = ?", userId);
const need = (user: User | null) => { if (!user) throw new HttpError(401, "UNAUTHENTICATED", "Sesi Anda telah berakhir. Silakan login kembali."); return user; };
const isApprover = (d: Pick<Deps, "db">, userId: string) => !!q.one(d.db, "SELECT 1 FROM governance_approvers WHERE user_id = ? AND revoked_at IS NULL", userId);
const normCode = (v: unknown) => (typeof v === "string" ? v.replace(/\s/g, "") : "");

/** Masa tahan setelah pemulihan/reset MFA: waktu akhir (ISO) bila masih berlaku, selain itu null. */
export function mfaHoldUntil(d: Pick<Deps, "db" | "cfg" | "now">, userId: string): string | null {
  const last = q.one<{ at: string }>(d.db, "SELECT at FROM audit_logs WHERE entity_type = 'user' AND entity_id = ? AND action IN ('mfa.recovery','mfa.reset') ORDER BY seq DESC LIMIT 1", userId);
  if (!last) return null;
  const until = new Date(Date.parse(last.at) + d.cfg.governance.mfaRecoveryHoldHours * 3600_000);
  return until > d.now() ? until.toISOString() : null;
}
export function mfaStatus(d: Pick<Deps, "db" | "cfg" | "now">, user: User | null) {
  const u = need(user); const r = row(d, u.id);
  const remaining = r?.status === "active" ? q.one<{ n: number }>(d.db, "SELECT COUNT(*) AS n FROM user_mfa_recovery_codes WHERE user_id = ? AND used_at IS NULL", u.id)!.n : 0;
  return {
    enrolled: r?.status === "active", pending: r?.status === "pending", activatedAt: r?.activated_at ?? null,
    lockedUntil: r?.locked_until && r.locked_until > d.now().toISOString() ? r.locked_until : null,
    recoveryCodesRemaining: remaining, requiredForGovernance: d.cfg.governance.mfaRequired, isApprover: isApprover(d, u.id),
    holdUntil: mfaHoldUntil(d, u.id),
  };
}

async function checkPassword(d: Deps, u: User, password: unknown, action: string) {
  const r = q.one<{ password_hash: string; failed_logins: number; locked_until: string | null; active: number }>(d.db, "SELECT password_hash, failed_logins, locked_until, active FROM users WHERE id = ?", u.id);
  if (!r || !r.active) throw new HttpError(401, "UNAUTHENTICATED", "Sesi Anda telah berakhir. Silakan login kembali.");
  if (r.locked_until && r.locked_until > d.now().toISOString()) throw new HttpError(429, "ACCOUNT_LOCKED", "Terlalu banyak percobaan gagal. Coba lagi nanti.");
  if (typeof password !== "string" || !password || !(await verifyPassword(password, r.password_hash))) {
    const fails = r.failed_logins + 1; // penghitung & penguncian sama dengan login
    q.run(d.db, "UPDATE users SET failed_logins = ?, locked_until = ? WHERE id = ?", fails, fails >= 5 ? new Date(d.now().getTime() + 15 * 60000).toISOString() : null, u.id);
    audit(d.db, u, "mfa.reauth_failed", "user", u.id, { action, fails }, d.now());
    throw forbidden("Konfirmasi kata sandi salah.", "REAUTH_FAILED");
  }
  q.run(d.db, "UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?", u.id);
}

/** Memverifikasi kode TOTP faktor AKTIF. Berhasil → langkah dicatat (anti-replay). Gagal → penghitung & penguncian + audit. */
export function verifyTotpFor(d: Deps, u: User, code: unknown, purpose: string): void {
  const r = row(d, u.id);
  if (!r || r.status !== "active") throw forbidden("MFA belum aktif pada akun Anda. Daftarkan aplikasi autentikator terlebih dahulu.", "MFA_ENROLLMENT_REQUIRED");
  const nowIso = d.now().toISOString();
  if (r.locked_until && r.locked_until > nowIso) throw new HttpError(429, "MFA_LOCKED", "Terlalu banyak kode MFA salah. Coba lagi nanti.");
  const c = normCode(code);
  let step: number | null = null;
  if (/^\d{6}$/.test(c)) {
    let secret: Buffer;
    try { secret = base32Decode(d.cfg.keyring.decryptField(r.secret_enc, AAD(u.id))); }
    catch { throw new HttpError(500, "MFA_SECRET_UNREADABLE", "Faktor MFA tidak dapat dibaca (kunci tidak tersedia). Hubungi operator."); }
    step = matchStep(secret, c, d.now(), r.last_step);
  }
  if (step === null) {
    const replay = /^\d{6}$/.test(c) && r.last_step > 0; // tidak dibedakan ke klien: sama-sama "kode salah"
    const fails = r.failed_count + 1; const locked = fails >= MAX_FAILS ? new Date(d.now().getTime() + LOCK_MIN * 60000).toISOString() : null;
    q.run(d.db, "UPDATE user_mfa SET failed_count = ?, locked_until = ? WHERE user_id = ?", locked ? 0 : fails, locked, u.id);
    audit(d.db, u, "mfa.verify_failed", "user", u.id, { purpose, fails, locked: !!locked, ...(replay ? { possibleReplay: true } : {}) }, d.now());
    if (locked) throw new HttpError(429, "MFA_LOCKED", "Terlalu banyak kode MFA salah. Akun MFA dikunci 15 menit.");
    throw forbidden("Kode MFA salah atau sudah dipakai.", "MFA_INVALID");
  }
  q.run(d.db, "UPDATE user_mfa SET last_step = ?, failed_count = 0, locked_until = NULL WHERE user_id = ?", step, u.id);
  audit(d.db, u, "mfa.verify", "user", u.id, { purpose }, d.now());
}

/** Step-up untuk tindakan governance: kata sandi sudah diperiksa pemanggil; di sini MFA wajib (bila dikonfigurasi) + masa tahan pemulihan. */
export function requireGovernanceMfa(d: Deps, u: User, code: unknown, purpose: string) {
  if (!d.cfg.governance.mfaRequired) return; // hanya non-produksi; produksi menolak start bila false (config.ts)
  const hold = mfaHoldUntil(d, u.id);
  if (hold) throw forbidden(`MFA akun ini baru dipulihkan/direset. Tindakan governance ditahan sampai ${hold} (UTC).`, "MFA_RECOVERY_HOLD");
  verifyTotpFor(d, u, code, purpose);
}

// ------------------------------------------------------------------ Pendaftaran
/** Langkah 1: kata sandi → rahasia baru (status pending). Rahasia dikembalikan SEKALI untuk dipindai; tidak pernah ditampilkan lagi. */
export async function startEnrollment(d: Deps, user: User | null, b: Record<string, unknown>) {
  const u = need(user);
  const cur = row(d, u.id); if (cur?.status === "active") throw conflict("MFA_ALREADY_ACTIVE", "MFA sudah aktif. Nonaktifkan atau pulihkan terlebih dahulu untuk mendaftar ulang.");
  await checkPassword(d, u, b.password, "mfa.enroll");
  const secret = base32Encode(randomBytes(20)); const enc = d.cfg.keyring.encryptField(secret, AAD(u.id)); const at = d.now().toISOString();
  tx(d.db, () => {
    q.run(d.db, "DELETE FROM user_mfa WHERE user_id = ? AND status = 'pending'", u.id);
    q.run(d.db, "INSERT INTO user_mfa(user_id, secret_enc, status, created_at) VALUES (?,?,?,?)", u.id, enc, "pending", at);
    audit(d.db, u, "mfa.enroll_start", "user", u.id, {}, d.now());
  });
  const label = encodeURIComponent(`${MFA_ISSUER}:${u.email}`);
  const otpauthUri = `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(MFA_ISSUER)}&algorithm=SHA1&digits=${DIGITS}&period=${TOTP_STEP_SEC}`;
  // QR dibuat di server dari URI yang SAMA, hanya di respons ini (Cache-Control: no-store). Tidak ada endpoint lain yang dapat menampilkannya
  // kembali: rahasia tersimpan terenkripsi dan tidak pernah didekripsi untuk ditampilkan. Pendaftaran ulang = rahasia BARU (pending lama dihapus).
  return { secret, otpauthUri, qrCodeDataUri: qrSvgDataUri(otpauthUri), expiresAt: new Date(d.now().getTime() + ENROLL_TTL_MIN * 60000).toISOString() };
}
/** Langkah 2: kode TOTP pertama → faktor aktif + kode pemulihan (dikembalikan SEKALI; hanya hash yang disimpan). */
export function activateEnrollment(d: Deps, user: User | null, b: Record<string, unknown>) {
  const u = need(user); const r = row(d, u.id);
  if (!r || r.status !== "pending") throw conflict("MFA_NOT_PENDING", "Tidak ada pendaftaran MFA yang sedang berjalan.");
  if (r.locked_until && r.locked_until > d.now().toISOString()) throw new HttpError(429, "MFA_LOCKED", "Terlalu banyak kode MFA salah. Coba lagi nanti.");
  if (Date.parse(r.created_at) + ENROLL_TTL_MIN * 60000 < d.now().getTime()) throw conflict("MFA_ENROLL_EXPIRED", "Pendaftaran MFA kedaluwarsa (15 menit). Mulai ulang.");
  const c = normCode(b.code);
  const step = /^\d{6}$/.test(c) ? matchStep(base32Decode(d.cfg.keyring.decryptField(r.secret_enc, AAD(u.id))), c, d.now(), 0) : null;
  if (step === null) {
    const fails = r.failed_count + 1; const locked = fails >= MAX_FAILS ? new Date(d.now().getTime() + LOCK_MIN * 60000).toISOString() : null;
    q.run(d.db, "UPDATE user_mfa SET failed_count = ?, locked_until = ? WHERE user_id = ?", locked ? 0 : fails, locked, u.id);
    audit(d.db, u, "mfa.verify_failed", "user", u.id, { purpose: "enroll", fails, locked: !!locked }, d.now());
    if (locked) throw new HttpError(429, "MFA_LOCKED", "Terlalu banyak kode MFA salah. Akun MFA dikunci 15 menit.");
    throw forbidden("Kode MFA salah. Periksa jam perangkat dan coba lagi.", "MFA_INVALID");
  }
  const codes = Array.from({ length: RECOVERY_CODES }, () => { const h = randomBytes(5).toString("hex").toUpperCase(); return `${h.slice(0, 5)}-${h.slice(5)}`; });
  const at = d.now().toISOString();
  tx(d.db, () => {
    q.run(d.db, "UPDATE user_mfa SET status = 'active', activated_at = ?, last_step = ?, failed_count = 0, locked_until = NULL WHERE user_id = ?", at, step, u.id);
    q.run(d.db, "DELETE FROM user_mfa_recovery_codes WHERE user_id = ?", u.id);
    for (const code of codes) q.run(d.db, "INSERT INTO user_mfa_recovery_codes(id,user_id,code_hash,created_at) VALUES (?,?,?,?)", uuid(), u.id, sha256(`mfa-recovery:${u.id}:${code}`), at);
    audit(d.db, u, "mfa.enroll", "user", u.id, { recoveryCodes: codes.length }, d.now());
  });
  return { enrolled: true, recoveryCodes: codes };
}

// ------------------------------------------------------------------ Pemulihan & penonaktifan
/** Kode pemulihan + kata sandi → faktor & sisa kode DIHAPUS, sesi lain dicabut, masa tahan governance berlaku. Wajib daftar ulang. */
export async function recoverMfa(d: Deps, user: User | null, b: Record<string, unknown>, currentTokenHash: string | null) {
  const u = need(user); const r = row(d, u.id);
  if (!r || r.status !== "active") throw conflict("MFA_NOT_ACTIVE", "MFA tidak aktif pada akun ini.");
  if (r.locked_until && r.locked_until > d.now().toISOString()) throw new HttpError(429, "MFA_LOCKED", "Terlalu banyak percobaan gagal. Coba lagi nanti.");
  await checkPassword(d, u, b.password, "mfa.recovery");
  const code = typeof b.recoveryCode === "string" ? b.recoveryCode.trim().toUpperCase() : "";
  const hit = code ? q.one<{ id: string }>(d.db, "SELECT id FROM user_mfa_recovery_codes WHERE user_id = ? AND code_hash = ? AND used_at IS NULL", u.id, sha256(`mfa-recovery:${u.id}:${code}`)) : null;
  if (!hit) {
    const fails = r.failed_count + 1; const locked = fails >= MAX_FAILS ? new Date(d.now().getTime() + LOCK_MIN * 60000).toISOString() : null;
    q.run(d.db, "UPDATE user_mfa SET failed_count = ?, locked_until = ? WHERE user_id = ?", locked ? 0 : fails, locked, u.id);
    audit(d.db, u, "mfa.recovery_failed", "user", u.id, { fails, locked: !!locked }, d.now());
    if (locked) throw new HttpError(429, "MFA_LOCKED", "Terlalu banyak percobaan gagal. Dikunci 15 menit.");
    throw forbidden("Kode pemulihan salah atau sudah dipakai.", "MFA_RECOVERY_INVALID");
  }
  const at = d.now().toISOString();
  tx(d.db, () => {
    q.run(d.db, "UPDATE user_mfa_recovery_codes SET used_at = ? WHERE id = ?", at, hit.id);
    q.run(d.db, "DELETE FROM user_mfa_recovery_codes WHERE user_id = ?", u.id);
    q.run(d.db, "DELETE FROM user_mfa WHERE user_id = ?", u.id);
    const n = q.run(d.db, "UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL AND token_hash IS NOT ?", at, u.id, currentTokenHash);
    audit(d.db, u, "mfa.recovery", "user", u.id, { holdHours: d.cfg.governance.mfaRecoveryHoldHours, otherSessionsRevoked: Number(n.changes) }, d.now());
  });
  return { recovered: true, reenrollRequired: true, holdUntil: mfaHoldUntil(d, u.id) };
}
/** Menonaktifkan MFA: kata sandi + kode TOTP sah. Approver governance aktif TIDAK boleh menonaktifkan (cabut penunjukan dulu). */
export async function disableMfa(d: Deps, user: User | null, b: Record<string, unknown>) {
  const u = need(user);
  if (isApprover(d, u.id)) throw conflict("MFA_REQUIRED_FOR_APPROVER", "Akun yang ditunjuk sebagai approver governance wajib memakai MFA dan tidak dapat menonaktifkannya.");
  const r = row(d, u.id); if (!r) throw conflict("MFA_NOT_ACTIVE", "MFA tidak aktif pada akun ini.");
  await checkPassword(d, u, b.password, "mfa.disable");
  if (r.status === "active") verifyTotpFor(d, u, b.code, "disable");
  tx(d.db, () => {
    q.run(d.db, "DELETE FROM user_mfa_recovery_codes WHERE user_id = ?", u.id);
    q.run(d.db, "DELETE FROM user_mfa WHERE user_id = ?", u.id);
    audit(d.db, u, "mfa.disable", "user", u.id, { wasStatus: r.status }, d.now());
  });
  return { enrolled: false };
}
/** Reset oleh operator (CLI, mis. perangkat hilang DAN kode pemulihan hilang). Tercatat + masa tahan governance + semua sesi dicabut. */
export function operatorResetMfa(d: Pick<Deps, "db" | "now">, email: string, reason: string, operator: string) {
  if (reason.trim().length < 10) throw bad("Alasan reset wajib (min. 10 karakter).", { reason: "Min. 10 karakter." });
  const u = q.one<{ id: string; role: string }>(d.db, "SELECT id, role FROM users WHERE email = ?", email.toLowerCase());
  if (!u) throw new HttpError(404, "NOT_FOUND", "Pengguna tidak ditemukan.");
  const at = d.now().toISOString();
  tx(d.db, () => {
    const had = !!q.one(d.db, "SELECT 1 FROM user_mfa WHERE user_id = ?", u.id);
    q.run(d.db, "DELETE FROM user_mfa_recovery_codes WHERE user_id = ?", u.id);
    q.run(d.db, "DELETE FROM user_mfa WHERE user_id = ?", u.id);
    q.run(d.db, "UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL", at, u.id);
    audit(d.db, null, "mfa.reset", "user", u.id, { operator, reason: reason.trim(), hadFactor: had }, d.now());
  });
  return { reset: true, userId: u.id };
}
