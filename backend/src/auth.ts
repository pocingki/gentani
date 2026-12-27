import type { Config } from "./config";
import type { Db } from "./db";
import { q } from "./db";
import { hashPassword, newToken, sha256, uuid, verifyPassword } from "./crypto";
import { audit } from "./audit";
import { HttpError, forbidden } from "./http";
import { ensureMember } from "./membership";

export type Role = "super_admin" | "provincial_admin" | "youth_companion" | "reviewer";
export type User = { id: string; email: string; name: string; role: Role; province: string | null; reviewLimitIdr: number | null; /** Kata sandi sementara: wajib diganti sebelum memakai IPIT (ditegakkan router). */ mustChangePassword?: boolean };
type Row = { id: string; email: string; name: string; password_hash: string; role: Role; province: string | null; review_limit_idr: number | null; active: number; failed_logins: number; locked_until: string | null; must_change_password?: number; activation_pending?: number };
const toUser = (r: Row): User => ({ id: r.id, email: r.email, name: r.name, role: r.role, province: r.province, reviewLimitIdr: r.review_limit_idr, ...(r.must_change_password ? { mustChangePassword: true } : {}) });

/**
 * Matriks izin (ditegakkan di SERVER). Frontend hanya menyembunyikan tombol.
 * Cakupan wilayah/penugasan diperiksa terpisah (scope.ts) — izin ini hanya "boleh jenis tindakan ini".
 */
export const PERMISSIONS = {
  "farmer:create": ["super_admin", "provincial_admin", "youth_companion"],
  "farmer:read": ["super_admin", "provincial_admin", "youth_companion", "reviewer"],
  "farmer:assign": ["super_admin", "provincial_admin"],
  "farmer:update": ["super_admin", "provincial_admin", "youth_companion"],
  "farmer:verify": ["super_admin", "provincial_admin", "reviewer"],
  "report:write": ["youth_companion"],
  "report:read": ["super_admin", "provincial_admin", "youth_companion", "reviewer"],
  "review:report": ["super_admin", "provincial_admin", "reviewer"],
  "review:reward": ["super_admin", "provincial_admin", "reviewer"],
  "ai:retry": ["super_admin", "provincial_admin", "reviewer"],
  "rules:manage": ["super_admin"],
  "ai:manage": ["super_admin"],
  "rules:read": ["super_admin", "provincial_admin", "reviewer"],
  "users:manage": ["super_admin"],
  "registration:review": ["super_admin", "provincial_admin"],
  "audit:read:all": ["super_admin"],
  "dashboard:read": ["super_admin", "provincial_admin", "youth_companion", "reviewer"],
  /** Dasbor per peran: nasional (Super Admin), provinsi (Admin Provinsi; Super Admin dapat memilih provinsi), lapangan (Pemuda Pendamping). */
  "dashboard:national": ["super_admin"],
  "dashboard:province": ["super_admin", "provincial_admin"],
  "dashboard:field": ["youth_companion"],
  /** Rekap operasional (metrik tinjauan/AI/reward per wilayah) — bukan untuk pendamping (dasbor lapangan miliknya sendiri). */
  "dashboard:operations": ["super_admin", "provincial_admin", "reviewer"],
  /** Daftar pemuda pendamping (baca): Super Admin semua wilayah, Admin Provinsi provinsinya sendiri. */
  "companions:read": ["super_admin", "provincial_admin"],
  /** Pilot Terkendali, validasi staging, evidence uji, sign-off kesiapan operasional — HANYA Super Admin. */
  "pilot:access": ["super_admin"],
  "reward:read:own": ["youth_companion"],
  "reward:read:all": ["super_admin", "provincial_admin", "reviewer"],
  "master:write": ["super_admin", "provincial_admin", "youth_companion"],
} as const satisfies Record<string, readonly Role[]>;
export type Permission = keyof typeof PERMISSIONS;
export const can = (u: User | null, p: Permission): boolean => !!u && (PERMISSIONS[p] as readonly Role[]).includes(u.role);
export function require_(u: User | null, p: Permission): User {
  if (!u) throw new HttpError(401, "UNAUTHENTICATED", "Sesi Anda telah berakhir. Silakan login kembali.");
  if (!can(u, p)) throw forbidden();
  return u;
}

export async function createUser(db: Db, f: { email: string; name: string; password: string; role: Role; province?: string | null; reviewLimitIdr?: number | null }, now = new Date()): Promise<User> {
  if (f.password.length < 10) throw new HttpError(422, "WEAK_PASSWORD", "Kata sandi minimal 10 karakter.");
  const id = uuid();
  q.run(db, "INSERT INTO users(id,email,name,password_hash,role,province,review_limit_idr,created_at) VALUES (?,?,?,?,?,?,?,?)", id, f.email.toLowerCase(), f.name, await hashPassword(f.password), f.role, f.province ?? null, f.reviewLimitIdr ?? null, now.toISOString());
  ensureMember(db, id, now); // setiap akun = anggota GENTANI (KTA)
  return { id, email: f.email.toLowerCase(), name: f.name, role: f.role, province: f.province ?? null, reviewLimitIdr: f.reviewLimitIdr ?? null };
}

const MAX_FAILS = 5; const LOCK_MIN = 15;
export async function login(db: Db, cfg: Config, email: string, password: string, now = new Date()): Promise<{ token: string; user: User; expiresAt: string }> {
  const r = q.one<Row>(db, "SELECT * FROM users WHERE email = ?", email.toLowerCase());
  const generic = new HttpError(401, "INVALID_CREDENTIALS", "Email atau kata sandi tidak sesuai.");
  // Akun belum diaktifkan pendaftar: tetap pesan generik (tanpa membocorkan status akun) dan waktu respons disamakan.
  if (!r || !r.active || r.activation_pending) { await hashPassword(password); throw generic; } // menyamakan waktu respons
  if (r.locked_until && r.locked_until > now.toISOString()) throw new HttpError(429, "ACCOUNT_LOCKED", "Terlalu banyak percobaan gagal. Coba lagi nanti.");
  if (!(await verifyPassword(password, r.password_hash))) {
    const fails = r.failed_logins + 1;
    q.run(db, "UPDATE users SET failed_logins = ?, locked_until = ? WHERE id = ?", fails, fails >= MAX_FAILS ? new Date(now.getTime() + LOCK_MIN * 60000).toISOString() : null, r.id);
    audit(db, { id: r.id, role: r.role }, "auth.login_failed", "user", r.id, { fails }, now);
    throw generic;
  }
  q.run(db, "UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?", r.id);
  const token = newToken(); const exp = new Date(now.getTime() + cfg.sessionTtlHours * 3600_000).toISOString();
  q.run(db, "INSERT INTO sessions(token_hash, user_id, created_at, expires_at) VALUES (?,?,?,?)", sha256(token), r.id, now.toISOString(), exp);
  audit(db, { id: r.id, role: r.role }, "auth.login", "user", r.id, {}, now);
  return { token, user: toUser(r), expiresAt: exp };
}
export function userFromToken(db: Db, token: string | null | undefined, now = new Date()): User | null {
  if (!token) return null;
  const s = q.one<{ user_id: string; expires_at: string; revoked_at: string | null }>(db, "SELECT user_id, expires_at, revoked_at FROM sessions WHERE token_hash = ?", sha256(token));
  if (!s || s.revoked_at || s.expires_at < now.toISOString()) return null;
  const r = q.one<Row>(db, "SELECT * FROM users WHERE id = ?", s.user_id);
  return r && r.active ? toUser(r) : null;
}
export function logout(db: Db, token: string, now = new Date()) { q.run(db, "UPDATE sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL", now.toISOString(), sha256(token)); }

/**
 * Ganti kata sandi oleh pemilik akun. Wajib kata sandi lama; sesi lain dicabut (sesi aktif ini tetap). Tercatat di audit tanpa nilai kata sandi.
 * Kegagalan verifikasi kata sandi lama menambah hitungan gagal yang sama dengan login (penguncian 5x).
 */
export async function changePassword(db: Db, user: User | null, token: string | null, b: Record<string, unknown>, now = new Date()) {
  if (!user) throw new HttpError(401, "UNAUTHENTICATED", "Sesi Anda telah berakhir. Silakan login kembali.");
  const current = typeof b.currentPassword === "string" ? b.currentPassword : "";
  const next = typeof b.newPassword === "string" ? b.newPassword : "";
  const fieldErrors: Record<string, string> = {};
  if (!current) fieldErrors.currentPassword = "Kata sandi saat ini wajib diisi.";
  if (next.length < 10) fieldErrors.newPassword = "Kata sandi baru minimal 10 karakter.";
  else if (next.length > 200) fieldErrors.newPassword = "Kata sandi baru terlalu panjang.";
  else if (next === current) fieldErrors.newPassword = "Kata sandi baru harus berbeda dari kata sandi saat ini.";
  if (Object.keys(fieldErrors).length) throw new HttpError(422, "VALIDATION", "Periksa kembali isian Anda.", fieldErrors);
  const r = q.one<Row>(db, "SELECT * FROM users WHERE id = ?", user.id);
  if (!r || !r.active) throw new HttpError(401, "UNAUTHENTICATED", "Sesi Anda telah berakhir. Silakan login kembali.");
  if (r.locked_until && r.locked_until > now.toISOString()) throw new HttpError(429, "ACCOUNT_LOCKED", "Terlalu banyak percobaan gagal. Coba lagi nanti.");
  if (!(await verifyPassword(current, r.password_hash))) {
    const fails = r.failed_logins + 1;
    q.run(db, "UPDATE users SET failed_logins = ?, locked_until = ? WHERE id = ?", fails, fails >= MAX_FAILS ? new Date(now.getTime() + LOCK_MIN * 60000).toISOString() : null, r.id);
    audit(db, { id: r.id, role: r.role }, "auth.password_change_failed", "user", r.id, { fails }, now);
    throw new HttpError(422, "VALIDATION", "Kata sandi saat ini tidak sesuai.", { currentPassword: "Kata sandi saat ini tidak sesuai." });
  }
  const keep = token ? sha256(token) : "";
  q.run(db, "UPDATE users SET password_hash = ?, failed_logins = 0, locked_until = NULL, must_change_password = 0 WHERE id = ?", await hashPassword(next), r.id);
  const revoked = q.run(db, "UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL AND token_hash <> ?", now.toISOString(), r.id, keep);
  audit(db, { id: r.id, role: r.role }, "auth.password_change", "user", r.id, { otherSessionsRevoked: Number(revoked.changes) }, now);
  return { changed: true };
}
