// Dasbor per peran (sumber kebenaran peran & wilayah = sesi server, BUKAN parameter klien):
//  - nasional  (Super Admin)        : seluruh provinsi, rincian per provinsi, akun, verifikasi/koreksi, reward, pendaftaran.
//  - provinsi  (Admin Provinsi)     : HANYA provinsi akun; Super Admin boleh memilih provinsi lewat ?province=.
//  - lapangan  (Pemuda Pendamping)  : HANYA petani dengan penugasan aktif & laporan miliknya sendiri.
//  - pendamping (baca)              : daftar pemuda pendamping dalam cakupan (Super Admin semua / Admin Provinsi provinsinya).
import type { Deps } from "./types";
import { q } from "./db";
import { require_, type User } from "./auth";
import { forbidden } from "./http";

type Count = Record<string, number>;
const group = (d: Deps, sql: string, ...p: unknown[]): Count => Object.fromEntries(q.all<{ k: string | null; n: number }>(d.db, sql, ...p).map((r) => [r.k ?? "tidak-diketahui", r.n]));
const one = (d: Deps, sql: string, ...p: unknown[]) => q.one<{ n: number }>(d.db, sql, ...p)?.n ?? 0;

/** Statistik satu wilayah (province = null → nasional). Semua kueri memakai klausa wilayah yang sama. */
function regionStats(d: Deps, province: string | null) {
  const fw = province === null ? { sql: "1=1", p: [] as unknown[] } : { sql: "f.province = ?", p: [province] };
  const uw = province === null ? { sql: "1=1", p: [] as unknown[] } : { sql: "u.province = ?", p: [province] };
  const reportsJoin = `FROM activity_reports r JOIN farmers f ON f.id = r.farmer_id WHERE r.status <> 'draft' AND ${fw.sql}`;
  return {
    farmers: one(d, `SELECT COUNT(*) AS n FROM farmers f WHERE ${fw.sql}`, ...fw.p),
    farmersByVerification: group(d, `SELECT f.verification_status AS k, COUNT(*) AS n FROM farmers f WHERE ${fw.sql} GROUP BY 1`, ...fw.p),
    farmersWithoutCompanion: one(d, `SELECT COUNT(*) AS n FROM farmers f WHERE ${fw.sql} AND NOT EXISTS (SELECT 1 FROM farmer_assignments a WHERE a.farmer_id = f.id AND a.status = 'active')`, ...fw.p),
    companions: { active: one(d, `SELECT COUNT(*) AS n FROM users u WHERE u.role = 'youth_companion' AND u.active = 1 AND ${uw.sql}`, ...uw.p), inactive: one(d, `SELECT COUNT(*) AS n FROM users u WHERE u.role = 'youth_companion' AND u.active = 0 AND ${uw.sql}`, ...uw.p) },
    lands: one(d, `SELECT COUNT(*) AS n FROM lands l JOIN farmers f ON f.id = l.farmer_id WHERE ${fw.sql}`, ...fw.p),
    landsByStatus: group(d, `SELECT l.status AS k, COUNT(*) AS n FROM lands l JOIN farmers f ON f.id = l.farmer_id WHERE ${fw.sql} GROUP BY 1`, ...fw.p),
    landsWithoutPolygon: one(d, `SELECT COUNT(*) AS n FROM lands l JOIN farmers f ON f.id = l.farmer_id WHERE l.geometry_json IS NULL AND ${fw.sql}`, ...fw.p),
    businessUnits: one(d, `SELECT COUNT(*) AS n FROM business_units bu JOIN farmers f ON f.id = bu.farmer_id WHERE ${fw.sql}`, ...fw.p),
    reports: one(d, `SELECT COUNT(*) AS n ${reportsJoin}`, ...fw.p),
    reportsByReview: group(d, `SELECT r.review_status AS k, COUNT(*) AS n ${reportsJoin} GROUP BY 1`, ...fw.p),
    reportsNeedingCorrection: one(d, `SELECT COUNT(*) AS n ${reportsJoin} AND r.status = 'needs-correction'`, ...fw.p),
    reportsAwaitingReview: one(d, `SELECT COUNT(*) AS n ${reportsJoin} AND r.status IN ('submitted','corrected') AND r.review_status IN ('pending','escalated')`, ...fw.p),
    registrationsPending: one(d, `SELECT COUNT(*) AS n FROM youth_registrations y WHERE y.status = 'menunggu-verifikasi' AND ${province === null ? "1=1" : "y.province = ?"}`, ...(province === null ? [] : [province])),
    rewards: group(d, `SELECT l.approval_status AS k, COUNT(*) AS n FROM reward_ledger l JOIN farmers f ON f.id = l.farmer_id WHERE ${fw.sql} GROUP BY 1`, ...fw.p),
  };
}

/** GET /ipit/dashboard/national — Super Admin saja. */
export function national(d: Deps, user: User | null) {
  require_(user, "dashboard:national");
  const provinces = q.all<{ p: string }>(d.db, "SELECT province AS p FROM farmers UNION SELECT province FROM users WHERE province IS NOT NULL AND role IN ('provincial_admin','youth_companion') UNION SELECT province FROM youth_registrations ORDER BY 1").map((x) => x.p).filter(Boolean);
  const byProvince = provinces.map((p) => {
    const s = regionStats(d, p);
    return { province: p, farmers: s.farmers, companionsActive: s.companions.active, lands: s.lands, reports: s.reports, awaitingReview: s.reportsAwaitingReview, needsCorrection: s.reportsNeedingCorrection, registrationsPending: s.registrationsPending,
      provincialAdmins: one(d, "SELECT COUNT(*) AS n FROM users WHERE role = 'provincial_admin' AND active = 1 AND province = ?", p) };
  });
  const accounts = group(d, "SELECT role || CASE WHEN active = 1 THEN '' ELSE ':nonaktif' END AS k, COUNT(*) AS n FROM users GROUP BY 1");
  return { scope: "national" as const, generatedAt: d.now().toISOString(), totals: regionStats(d, null), byProvince, accounts,
    provincesWithoutAdmin: byProvince.filter((x) => x.provincialAdmins === 0).map((x) => x.province) };
}

/** Batas jumlah poligon per respons peta nasional (melindungi ukuran respons & browser). */
export const NATIONAL_LAND_MAP_LIMIT = 5000;
/**
 * GET /ipit/dashboard/national/lands — Super Admin saja. Poligon lahan TERVERIFIKASI (geometri berlaku, bukan revisi tertunda)
 * untuk peta nasional. Tanpa identitas petani: hanya ID Lahan, nama lahan, wilayah, luas, titik tengah, dan poligon.
 */
export function nationalLandMap(d: Deps, user: User | null) {
  require_(user, "dashboard:national");
  const where = "verification_status = 'terverifikasi' AND geometry_json IS NOT NULL AND status <> 'tidak-aktif'";
  const total = one(d, `SELECT COUNT(*) AS n FROM lands WHERE ${where}`);
  const rows = q.all<{ id: string; land_code: string | null; name: string; province: string | null; regency: string | null; area_m2: number | null; lat: number | null; lng: number | null; geometry_json: string; verification_at: string | null }>(d.db,
    `SELECT id, land_code, name, province, regency, area_m2, lat, lng, geometry_json, verification_at FROM lands WHERE ${where} ORDER BY verification_at DESC, id LIMIT ?`, NATIONAL_LAND_MAP_LIMIT);
  const items = rows.flatMap((r) => {
    let geometry: { type: "Polygon"; coordinates: number[][][] };
    try { geometry = JSON.parse(r.geometry_json); } catch { return []; }
    if (geometry?.type !== "Polygon" || !Array.isArray(geometry.coordinates?.[0])) return [];
    const ring = geometry.coordinates[0]!;
    const centroid: [number, number] = r.lng !== null && r.lat !== null ? [r.lng, r.lat]
      : [ring.reduce((a, p) => a + p[0]!, 0) / ring.length, ring.reduce((a, p) => a + p[1]!, 0) / ring.length];
    return [{ id: r.id, landId: r.land_code, name: r.name, province: r.province, regency: r.regency, areaM2: r.area_m2, verifiedAt: r.verification_at, centroid, geometry }];
  });
  return { generatedAt: d.now().toISOString(), total, truncated: total > items.length, items };
}

/** GET /ipit/dashboard/province — Admin Provinsi: provinsi akunnya (parameter diabaikan bila berbeda → 403); Super Admin: ?province= wajib. */
export function province(d: Deps, user: User | null, requested?: string | null) {
  const u = require_(user, "dashboard:province");
  let p: string | null;
  if (u.role === "super_admin") { p = requested?.trim() || null; if (!p) throw forbidden("Pilih provinsi (parameter province)."); }
  else { if (!u.province) throw forbidden("Akun Admin Provinsi belum memiliki provinsi."); if (requested && requested !== u.province) throw forbidden("Data provinsi lain di luar kewenangan Anda."); p = u.province; }
  return { scope: "province" as const, province: p, generatedAt: d.now().toISOString(), stats: regionStats(d, p), companions: companionRows(d, p).slice(0, 50) };
}

function companionRows(d: Deps, province: string | null) {
  return q.all<{ id: string; name: string; province: string | null; active: number; farmers: number; reports: number; corrections: number; last: string | null }>(d.db,
    `SELECT u.id, u.name, u.province, u.active,
       (SELECT COUNT(*) FROM farmer_assignments a WHERE a.companion_id = u.id AND a.status = 'active') AS farmers,
       (SELECT COUNT(*) FROM activity_reports r WHERE r.companion_id = u.id AND r.status <> 'draft') AS reports,
       (SELECT COUNT(*) FROM activity_reports r WHERE r.companion_id = u.id AND r.status = 'needs-correction') AS corrections,
       (SELECT MAX(r.date) FROM activity_reports r WHERE r.companion_id = u.id AND r.status <> 'draft') AS last
     FROM users u WHERE u.role = 'youth_companion' AND ${province === null ? "1=1" : "u.province = ?"} ORDER BY u.active DESC, u.name`, ...(province === null ? [] : [province]))
    .map((r) => ({ id: r.id, name: r.name, province: r.province, status: r.active ? "aktif" as const : "nonaktif" as const, activeFarmers: r.farmers, reports: r.reports, needsCorrection: r.corrections, lastActivityDate: r.last }));
}

/** GET /ipit/companions — daftar pemuda pendamping (baca). Admin Provinsi: provinsinya; Super Admin: semua atau ?province=. Tanpa email/NIK. */
export function companions(d: Deps, user: User | null, requested?: string | null) {
  const u = require_(user, "companions:read");
  if (u.role === "super_admin") return { items: companionRows(d, requested?.trim() || null) };
  if (!u.province) return { items: [] };
  if (requested && requested !== u.province) throw forbidden("Data provinsi lain di luar kewenangan Anda.");
  return { items: companionRows(d, u.province) };
}

/** GET /ipit/dashboard/field — Pemuda Pendamping: pekerjaan lapangan miliknya sendiri (penugasan aktif). */
export function field(d: Deps, user: User | null) {
  const u = require_(user, "dashboard:field");
  const fw = "EXISTS (SELECT 1 FROM farmer_assignments a WHERE a.farmer_id = f.id AND a.status = 'active' AND a.companion_id = ?)";
  const farmersByVerification = group(d, `SELECT f.verification_status AS k, COUNT(*) AS n FROM farmers f WHERE ${fw} GROUP BY 1`, u.id);
  const landsByStatus = group(d, `SELECT l.status AS k, COUNT(*) AS n FROM lands l JOIN farmers f ON f.id = l.farmer_id WHERE ${fw} GROUP BY 1`, u.id);
  const landsToSurvey = q.all<{ id: string; name: string; farmer: string; status: string }>(d.db,
    `SELECT l.id, l.name, f.full_name AS farmer, l.status FROM lands l JOIN farmers f ON f.id = l.farmer_id WHERE ${fw} AND (l.geometry_json IS NULL OR l.status IN ('belum-diukur','berlangsung','draft','perlu-perbaikan')) ORDER BY l.updated_at DESC LIMIT 10`, u.id)
    .map((l) => ({ id: l.id, name: l.name, farmerName: l.farmer, status: l.status }));
  const corrections = q.all<{ id: string; title: string; farmer: string; date: string }>(d.db,
    "SELECT r.id, r.title, f.full_name AS farmer, r.date FROM activity_reports r JOIN farmers f ON f.id = r.farmer_id WHERE r.companion_id = ? AND r.status = 'needs-correction' ORDER BY r.updated_at DESC LIMIT 10", u.id)
    .map((r) => ({ id: r.id, title: r.title, farmerName: r.farmer, date: r.date }));
  return {
    scope: "field" as const, generatedAt: d.now().toISOString(),
    farmers: Object.values(farmersByVerification).reduce((a, b) => a + b, 0), farmersByVerification,
    lands: Object.values(landsByStatus).reduce((a, b) => a + b, 0), landsByStatus,
    landsWithoutPolygon: one(d, `SELECT COUNT(*) AS n FROM lands l JOIN farmers f ON f.id = l.farmer_id WHERE l.geometry_json IS NULL AND ${fw}`, u.id),
    businessUnits: one(d, `SELECT COUNT(*) AS n FROM business_units bu JOIN farmers f ON f.id = bu.farmer_id WHERE ${fw}`, u.id),
    commodities: one(d, `SELECT COUNT(*) AS n FROM commodities c JOIN business_units bu ON bu.id = c.business_unit_id JOIN farmers f ON f.id = bu.farmer_id WHERE c.removed_at IS NULL AND ${fw}`, u.id),
    reportsByStatus: group(d, "SELECT r.status AS k, COUNT(*) AS n FROM activity_reports r WHERE r.companion_id = ? GROUP BY 1", u.id),
    reportsByReview: group(d, "SELECT r.review_status AS k, COUNT(*) AS n FROM activity_reports r WHERE r.companion_id = ? AND r.status <> 'draft' GROUP BY 1", u.id),
    landsToSurvey, corrections,
    unreadNotifications: one(d, "SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL", u.id),
  };
}
