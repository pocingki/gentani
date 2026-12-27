import { createHmac, randomBytes } from "node:crypto";
import { q, tx } from "./db";
import type { Deps } from "./types";
import type { User } from "./auth";
import { HttpError } from "./http";
import { audit } from "./audit";
import { ensureMember } from "./membership";

/**
 * Masuk ke TaniPasar (marketplace terpisah) dari menu Marketplace.
 * GENTANI menandatangani token singkat (2 menit, sekali pakai di sisi TaniPasar) berisi identitas anggota dan
 * petani dampingan aktif (nama + lahan + kabupaten saja). NIK, telepon, alamat, dan foto TIDAK pernah dikirim.
 * Format harus sama dengan verifySso di repo TaniPasar: "v1.<payload b64url>.<HMAC-SHA256 b64url>".
 */
export const SSO_TTL_SEC = 120;
const MAX_FARMERS = 500;

type Land = { id: string; name: string; ha: number | null; regency: string | null };
type Farmer = { id: string; name: string; regency: string | null; lands: Land[] };

export function signTaniPasarToken(secret: Buffer, claims: Record<string, unknown>): string {
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const mac = createHmac("sha256", secret).update(`v1.${payload}`).digest("base64url");
  return `v1.${payload}.${mac}`;
}

/** Petani dampingan aktif (hanya Pemuda Pendamping; peran lain belanja tanpa daftar petani). */
export function companionFarmers(d: Deps, user: User): Farmer[] {
  if (user.role !== "youth_companion") return [];
  const farmers = q.all<{ id: string; full_name: string; regency: string | null }>(d.db,
    "SELECT f.id, f.full_name, f.regency FROM farmers f JOIN farmer_assignments a ON a.farmer_id = f.id AND a.status = 'active' WHERE a.companion_id = ? ORDER BY f.full_name LIMIT ?", user.id, MAX_FARMERS);
  return farmers.map((f) => ({
    id: f.id, name: f.full_name.slice(0, 120), regency: f.regency?.slice(0, 80) || null,
    lands: q.all<{ id: string; name: string; area_m2: number | null; regency: string | null }>(d.db, "SELECT id, name, area_m2, regency FROM lands WHERE farmer_id = ? ORDER BY created_at LIMIT 100", f.id)
      .map((l) => ({ id: l.id, name: (l.name || "Lahan").slice(0, 120), ha: l.area_m2 && l.area_m2 > 0 ? Math.round((l.area_m2 / 10_000) * 100) / 100 : null, regency: (l.regency || f.regency)?.slice(0, 80) || null })),
  }));
}

export function marketplaceSso(d: Deps, user: User | null): { url: string; expiresInSec: number } {
  if (!user) throw new HttpError(401, "UNAUTHENTICATED", "Sesi Anda telah berakhir. Silakan login kembali.");
  const mp = d.cfg.marketplace;
  if (!mp) throw new HttpError(503, "MARKETPLACE_OFF", "Marketplace belum diaktifkan oleh pengelola.");
  return tx(d.db, () => {
    const card = ensureMember(d.db, user.id, d.now());
    const u = q.one<{ name: string; role: string; province: string | null; active: number }>(d.db, "SELECT name, role, province, active FROM users WHERE id = ?", user.id);
    if (!u || !u.active || !card) throw new HttpError(403, "FORBIDDEN", "Akun tidak aktif.");
    const farmers = companionFarmers(d, user);
    const iat = Math.floor(d.now().getTime() / 1000);
    const token = signTaniPasarToken(mp.ssoSecret, {
      iss: "gentani", aud: "tanipasar", sub: user.id, mn: card.member_number, name: u.name.slice(0, 120), role: u.role, prov: u.province,
      farmers, iat, exp: iat + SSO_TTL_SEC, jti: randomBytes(16).toString("base64url"),
    });
    audit(d.db, { id: user.id, role: user.role }, "marketplace.sso", "user", user.id, { farmers: farmers.length }, d.now());
    // Token di fragmen (#) agar tidak tercatat di log server/proxy maupun header Referer.
    return { url: `${mp.url}/sso#t=${token}`, expiresInSec: SSO_TTL_SEC };
  });
}
