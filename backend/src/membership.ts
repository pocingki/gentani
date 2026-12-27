// KARTU TANDA ANGGOTA GENTANI (keputusan pemilik 2026-12-27): setiap akun adalah anggota dan punya KTA di Profil.
// Nomor GTN-PP-YY-NNNNNN permanen; QR berisi tautan verifikasi publik bertoken acak; foto KTA diunggah anggota sendiri.
import { randomBytes } from "node:crypto";
import type { Deps } from "./types";
import type { Db } from "./db";
import { q, tx } from "./db";
import { uuid } from "./crypto";
import { audit } from "./audit";
import { HttpError, bad, notFound } from "./http";
import type { User } from "./auth";
import { compressPhoto, fileHash, sniff } from "./images";
import { qrPath } from "./qr";

/** Kode provinsi Kemendagri/BPS (38 provinsi). Kunci = nama ternormalisasi (lihat normProvince). */
const PROVINCE_CODES: Record<string, string> = {
  "aceh": "11", "sumatera utara": "12", "sumatera barat": "13", "riau": "14", "jambi": "15", "sumatera selatan": "16", "bengkulu": "17", "lampung": "18",
  "kepulauan bangka belitung": "19", "bangka belitung": "19", "kepulauan riau": "21", "jakarta": "31", "jawa barat": "32", "jawa tengah": "33",
  "yogyakarta": "34", "jawa timur": "35", "banten": "36", "bali": "51", "nusa tenggara barat": "52", "nusa tenggara timur": "53",
  "kalimantan barat": "61", "kalimantan tengah": "62", "kalimantan selatan": "63", "kalimantan timur": "64", "kalimantan utara": "65",
  "sulawesi utara": "71", "sulawesi tengah": "72", "sulawesi selatan": "73", "sulawesi tenggara": "74", "gorontalo": "75", "sulawesi barat": "76",
  "maluku": "81", "maluku utara": "82", "papua": "91", "papua barat": "92", "papua selatan": "93", "papua tengah": "94", "papua pegunungan": "95", "papua barat daya": "96",
};
const ALIASES: Record<string, string> = { "ntb": "nusa tenggara barat", "ntt": "nusa tenggara timur", "kepri": "kepulauan riau", "babel": "kepulauan bangka belitung", "diy": "yogyakarta", "jogja": "yogyakarta", "jogjakarta": "yogyakarta" };
export function normProvince(s: string): string {
  let n = s.toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
  n = n.replace(/^provinsi /, "").replace(/^(daerah khusus ibukota|daerah khusus ibu kota|daerah khusus|dki) /, "").replace(/^(daerah istimewa|di) /, "").trim();
  n = n.replace(/^kep /, "kepulauan ");
  return ALIASES[n] ?? n;
}
/** Kode 2 digit provinsi; "00" bila kosong (cakupan nasional) atau tidak dikenali. */
export const provinceCode = (name: string | null | undefined): string => (name ? PROVINCE_CODES[normProvince(name)] ?? "00" : "00");

/** Tahun bergabung menurut WIB (UTC+7), 2 digit. */
const yearWib = (iso: string) => String(new Date(new Date(iso).getTime() + 7 * 3600_000).getUTCFullYear()).slice(-2);
export const formatMemberNumber = (provCode: string, joinedAt: string, seq: number) => `GTN-${provCode}-${yearWib(joinedAt)}-${String(seq).padStart(6, "0")}`;

type CardRow = { user_id: string; seq: number; member_number: string; province_code: string; joined_at: string; verify_token: string; created_at: string };
type UserRow = { id: string; name: string; role: string; province: string | null; active: number; activation_pending?: number; created_at: string };

/** Menjamin akun punya KTA. Idempoten. Dipanggil di dalam transaksi pembuatan akun maupun pengisian susulan. */
export function ensureMember(db: Db, userId: string, now: Date): CardRow | null {
  const cur = q.one<CardRow>(db, "SELECT * FROM member_cards WHERE user_id = ?", userId); if (cur) return cur;
  const u = q.one<UserRow>(db, "SELECT * FROM users WHERE id = ?", userId); if (!u) return null;
  const seq = (q.one<{ m: number | null }>(db, "SELECT MAX(seq) AS m FROM member_cards")?.m ?? 0) + 1;
  const prov = provinceCode(u.province);
  q.run(db, "INSERT INTO member_cards(user_id,seq,member_number,province_code,joined_at,verify_token,created_at) VALUES (?,?,?,?,?,?,?)",
    u.id, seq, formatMemberNumber(prov, u.created_at, seq), prov, u.created_at, randomBytes(18).toString("base64url"), now.toISOString());
  return q.one<CardRow>(db, "SELECT * FROM member_cards WHERE user_id = ?", userId)!;
}
/** Pengisian susulan: akun yang belum punya KTA, urut tanggal akun dibuat. Mengembalikan jumlah KTA baru. */
export function backfillMembers(db: Db, now: Date): number {
  const ids = q.all<{ id: string }>(db, "SELECT u.id FROM users u LEFT JOIN member_cards m ON m.user_id = u.id WHERE m.user_id IS NULL ORDER BY u.created_at, u.id");
  if (!ids.length) return 0;
  tx(db, () => { for (const x of ids) ensureMember(db, x.id, now); });
  return ids.length;
}

const ROLE_LABEL: Record<string, string> = { super_admin: "Super Admin", provincial_admin: "Admin Provinsi", reviewer: "Peninjau", youth_companion: "Pemuda Pendamping" };
const statusOf = (u: UserRow) => (!u.active ? "nonaktif" : u.activation_pending ? "menunggu-aktivasi" : "aktif");
const verifyPath = (token: string) => `/ipit/verifikasi-anggota?t=${token}`;

/** Asal (origin) frontend untuk tautan QR: harus http(s) tanpa path. Bila CORS_ORIGINS diisi, harus salah satunya. */
function safeOrigin(d: Deps, raw: string | null): string | null {
  if (!raw) return d.cfg.corsOrigins[0] ?? null;
  let u: URL; try { u = new URL(raw); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || u.origin !== raw.replace(/\/+$/, "")) return null;
  if (d.cfg.corsOrigins.length && !d.cfg.corsOrigins.includes(u.origin)) return d.cfg.corsOrigins[0]!;
  return u.origin;
}

/** KTA milik akun yang sedang masuk. `origin` = asal frontend (window.location.origin) untuk isi QR. */
export function myCard(d: Deps, user: User | null, origin: string | null) {
  if (!user) throw new HttpError(401, "UNAUTHENTICATED", "Sesi Anda telah berakhir. Silakan login kembali.");
  const c = tx(d.db, () => ensureMember(d.db, user.id, d.now()));
  const u = q.one<UserRow>(d.db, "SELECT * FROM users WHERE id = ?", user.id);
  if (!c || !u) throw notFound("Anggota");
  const photo = q.one<{ id: string; uploaded_at: string }>(d.db, "SELECT id, uploaded_at FROM member_photos WHERE user_id = ?", user.id);
  // Kabupaten/kota hanya diketahui untuk akun dari pendaftaran pemuda (akun buatan Super Admin hanya punya provinsi).
  const regency = q.one<{ regency: string }>(d.db, "SELECT regency FROM youth_registrations WHERE account_user_id = ? ORDER BY submitted_at DESC LIMIT 1", user.id)?.regency ?? null;
  const o = safeOrigin(d, origin); const verifyUrl = o ? `${o}${verifyPath(c.verify_token)}` : null;
  return {
    memberNumber: c.member_number, name: u.name, role: u.role, roleLabel: ROLE_LABEL[u.role] ?? u.role, province: u.province, joinedAt: c.joined_at,
    status: statusOf(u), photo: photo ? { id: photo.id, updatedAt: photo.uploaded_at } : null,
    verifyUrl, qr: verifyUrl ? qrPath(verifyUrl) : null, regency,
  };
}

/** Verifikasi publik dari QR. Hanya data yang tercetak di kartu (tanpa email/foto); token salah → 404 seragam. */
export function verifyMember(d: Deps, token: string) {
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(token)) throw notFound("Anggota");
  const c = q.one<CardRow>(d.db, "SELECT * FROM member_cards WHERE verify_token = ?", token); if (!c) throw notFound("Anggota");
  const u = q.one<UserRow>(d.db, "SELECT * FROM users WHERE id = ?", c.user_id); if (!u) throw notFound("Anggota");
  return { memberNumber: c.member_number, name: u.name, roleLabel: ROLE_LABEL[u.role] ?? u.role, province: u.province, joinedAt: c.joined_at, status: statusOf(u) };
}

const PHOTO_LONG_SIDE = 800;
/** Foto KTA dari galeri atau kamera. Diputar sesuai EXIF, diperkecil, metadata (termasuk GPS) dibuang bila `sharp` tersedia. */
export async function uploadMemberPhoto(d: Deps, user: User | null, file: { data: Buffer } | null) {
  if (!user) throw new HttpError(401, "UNAUTHENTICATED", "Sesi Anda telah berakhir. Silakan login kembali.");
  if (!file || !file.data.length) throw bad("Pilih foto terlebih dahulu.", { file: "Berkas wajib." });
  const s = sniff(file.data); if (!s || s.mime === "application/pdf") throw bad("Foto harus berformat JPG atau PNG.", { file: "Jenis berkas tidak didukung." });
  const out = await compressPhoto(file.data, s.mime, PHOTO_LONG_SIDE, 82);
  const id = uuid(); const key = `member/${user.id}/${id}`; const now = d.now().toISOString();
  await d.store.put(key, out.data, out.mime);
  let oldKey: string | null = null;
  try {
    tx(d.db, () => {
      ensureMember(d.db, user.id, d.now());
      const old = q.one<{ id: string; storage_key: string }>(d.db, "SELECT id, storage_key FROM member_photos WHERE user_id = ?", user.id);
      if (old) { q.run(d.db, "DELETE FROM member_photos WHERE id = ?", old.id); oldKey = old.storage_key; }
      q.run(d.db, "INSERT INTO member_photos(id,user_id,storage_key,sha256,mime,size_bytes,uploaded_at) VALUES (?,?,?,?,?,?,?)", id, user.id, key, fileHash(out.data), out.mime, out.data.length, now);
      audit(d.db, user, "member.photo_upload", "user", user.id, { photoId: id, sizeBytes: out.data.length, replaced: !!old }, d.now());
    });
  } catch (e) { await d.store.delete(key).catch(() => undefined); throw e; }
  if (oldKey) await d.store.delete(oldKey).catch(() => undefined);
  return { id, updatedAt: now };
}
export async function deleteMemberPhoto(d: Deps, user: User | null) {
  if (!user) throw new HttpError(401, "UNAUTHENTICATED", "Sesi Anda telah berakhir. Silakan login kembali.");
  const old = q.one<{ id: string; storage_key: string }>(d.db, "SELECT id, storage_key FROM member_photos WHERE user_id = ?", user.id); if (!old) throw notFound("Foto KTA");
  tx(d.db, () => { q.run(d.db, "DELETE FROM member_photos WHERE id = ?", old.id); audit(d.db, user, "member.photo_delete", "user", user.id, { photoId: old.id }, d.now()); });
  await d.store.delete(old.storage_key).catch(() => undefined);
  return { deleted: true };
}
/** Foto KTA hanya untuk pemiliknya sendiri. */
export async function memberPhotoFile(d: Deps, user: User | null) {
  if (!user) throw new HttpError(401, "UNAUTHENTICATED", "Sesi Anda telah berakhir. Silakan login kembali.");
  const p = q.one<{ storage_key: string; sha256: string; mime: string }>(d.db, "SELECT storage_key, sha256, mime FROM member_photos WHERE user_id = ?", user.id); if (!p) throw notFound("Foto KTA");
  const data = await d.store.get(p.storage_key).catch(() => null);
  if (!data || fileHash(data) !== p.sha256) throw new HttpError(500, "FILE_INTEGRITY", "Foto gagal pemeriksaan integritas.");
  return { data, mime: p.mime };
}
