import type { Deps } from "./types";
import { q } from "./db";
import { audit } from "./audit";
import { bad, notFound, HttpError } from "./http";
import { createUser, require_, type Role, type User } from "./auth";
import { hashPassword } from "./crypto";

const ROLES: Role[] = ["super_admin", "provincial_admin", "youth_companion", "reviewer"];
const view = (r: { id: string; email: string; name: string; role: string; province: string | null; review_limit_idr: number | null; active: number; created_at: string }) => ({ id: r.id, email: r.email, name: r.name, role: r.role, province: r.province, reviewLimitIdr: r.review_limit_idr, active: !!r.active, createdAt: r.created_at });
export async function adminCreateUser(d: Deps, user: User | null, b: Record<string, unknown>) {
  const u = require_(user, "users:manage"); const e: Record<string, string> = {};
  const email = typeof b.email === "string" ? b.email.trim().toLowerCase() : ""; if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) e.email = "Email tidak valid.";
  const name = typeof b.name === "string" ? b.name.trim() : ""; if (name.length < 2) e.name = "Nama wajib diisi.";
  const role = b.role as Role; if (!ROLES.includes(role)) e.role = "Peran tidak dikenal.";
  const password = typeof b.password === "string" ? b.password : ""; if (password.length < 10) e.password = "Kata sandi minimal 10 karakter.";
  const province = typeof b.province === "string" && b.province.trim() ? b.province.trim() : null;
  if (role && role !== "super_admin" && !province) e.province = "Cakupan provinsi wajib untuk peran ini.";
  const lim = b.reviewLimitIdr == null ? null : b.reviewLimitIdr; if (lim !== null && (typeof lim !== "number" || !Number.isInteger(lim) || lim < 0)) e.reviewLimitIdr = "Bilangan bulat ≥ 0 atau kosong.";
  if (Object.keys(e).length) throw bad("Data pengguna belum valid.", e);
  if (q.one(d.db, "SELECT 1 FROM users WHERE email = ?", email)) throw new HttpError(409, "DUPLICATE_EMAIL", "Email sudah terdaftar.");
  const nu = await createUser(d.db, { email, name, password, role, province: role === "super_admin" ? province : province, reviewLimitIdr: lim as number | null }, d.now());
  audit(d.db, u, "user.create", "user", nu.id, { role, province }, d.now());
  return view(q.one(d.db, "SELECT * FROM users WHERE id = ?", nu.id)!);
}
export function adminListUsers(d: Deps, user: User | null) { require_(user, "users:manage"); return q.all<Parameters<typeof view>[0]>(d.db, "SELECT * FROM users ORDER BY created_at, email").map(view); }
export function adminUpdateUser(d: Deps, user: User | null, id: string, b: Record<string, unknown>) {
  const u = require_(user, "users:manage");
  const r = q.one<Parameters<typeof view>[0]>(d.db, "SELECT * FROM users WHERE id = ?", id); if (!r) throw notFound("Pengguna");
  const sets: string[] = []; const p: unknown[] = []; const ch: Record<string, unknown> = {};
  if ("active" in b) { if (typeof b.active !== "boolean") throw bad("active harus boolean."); if (r.id === u.id && !b.active) throw new HttpError(409, "SELF_DEACTIVATE", "Tidak dapat menonaktifkan akun sendiri."); sets.push("active = ?"); p.push(b.active ? 1 : 0); ch.active = b.active; }
  if ("province" in b) { sets.push("province = ?"); p.push(typeof b.province === "string" && b.province.trim() ? b.province.trim() : null); ch.province = b.province; }
  if ("reviewLimitIdr" in b) { if (b.reviewLimitIdr !== null && (typeof b.reviewLimitIdr !== "number" || !Number.isInteger(b.reviewLimitIdr) || b.reviewLimitIdr < 0)) throw bad("reviewLimitIdr tidak valid."); sets.push("review_limit_idr = ?"); p.push(b.reviewLimitIdr); ch.reviewLimitIdr = b.reviewLimitIdr; }
  if ("role" in b) { if (!ROLES.includes(b.role as Role)) throw bad("Peran tidak dikenal."); if (r.id === u.id) throw new HttpError(409, "SELF_ROLE", "Tidak dapat mengubah peran akun sendiri."); sets.push("role = ?"); p.push(b.role); ch.role = b.role; }
  if (!sets.length) throw bad("Tidak ada perubahan.");
  // Peran non-super-admin WAJIB punya provinsi (cakupan). Mencegah akun tanpa cakupan yang lolos pemeriksaan wilayah.
  const nextRole = ("role" in b ? b.role : r.role) as Role; const nextProv = "province" in b ? (typeof b.province === "string" && b.province.trim() ? b.province.trim() : null) : r.province;
  if (nextRole !== "super_admin" && !nextProv) throw bad("Cakupan provinsi wajib untuk peran ini.", { province: "Wajib untuk peran selain Super Admin." });
  q.run(d.db, `UPDATE users SET ${sets.join(", ")} WHERE id = ?`, ...p, id);
  if (ch.active === false || ch.role || "province" in ch) q.run(d.db, "UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL", d.now().toISOString(), id);
  audit(d.db, u, "user.update", "user", id, ch, d.now());
  return view(q.one(d.db, "SELECT * FROM users WHERE id = ?", id)!);
}

/**
 * Pengaturan ulang kata sandi oleh Super Admin (pemulihan akun setelah verifikasi identitas di luar sistem).
 * Kata sandi sementara ditentukan admin dan diserahkan lewat kanal aman; seluruh sesi pengguna dicabut. Nilai kata sandi tidak dicatat.
 */
export async function adminResetPassword(d: Deps, user: User | null, id: string, b: Record<string, unknown>) {
  const u = require_(user, "users:manage");
  const r = q.one<{ id: string }>(d.db, "SELECT id FROM users WHERE id = ?", id); if (!r) throw notFound("Pengguna");
  if (r.id === u.id) throw new HttpError(409, "SELF_RESET", "Gunakan menu Profil untuk mengganti kata sandi Anda sendiri.");
  const pw = typeof b.password === "string" ? b.password : "";
  const reason = typeof b.reason === "string" ? b.reason.trim() : "";
  const e: Record<string, string> = {};
  if (pw.length < 10) e.password = "Kata sandi minimal 10 karakter."; else if (pw.length > 200) e.password = "Kata sandi terlalu panjang.";
  if (reason.length < 10) e.reason = "Alasan minimal 10 karakter (mis. nomor tiket verifikasi identitas).";
  if (Object.keys(e).length) throw bad("Periksa kembali isian Anda.", e);
  q.run(d.db, "UPDATE users SET password_hash = ?, failed_logins = 0, locked_until = NULL, activation_pending = 0 WHERE id = ?", await hashPassword(pw), id); // menutup aktivasi lewat Cek Status (bila masih menunggu)
  q.run(d.db, "UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL", d.now().toISOString(), id);
  audit(d.db, u, "user.password_reset", "user", id, { reason }, d.now());
  return { reset: true };
}
