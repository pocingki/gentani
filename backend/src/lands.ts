// Modul lahan (kontrak 03C: src/services/ipit/land/land.service.ts). Aturan status/geometri/overlap memakai modul MURNI yang sama dengan frontend
// (src/features/ipit/land/*) — satu sumber kebenaran; frontend hanya advisori, server menegakkan.
// Geometri: GeoJSON Polygon EPSG:4326. Luas dihitung ULANG di server (geodesik, modul geometry.ts) — luas kiriman klien diabaikan.
// Catatan: tanpa PostGIS (SQLite); overlap dihitung di aplikasi terhadap semua lahan bergeometri (memadai untuk skala pilot).
import { maybeCreateContributionReward } from "./contributions";
import { assertCameraUpload, parseCapture } from "./activity";
import type { Deps } from "./types";
import { q, tx } from "./db";
import { uuid } from "./crypto";
import { audit } from "./audit";
import { notify } from "./notifications";
import { HttpError, bad, conflict, notFound } from "./http";
import { farmerInScope, farmerScopeSql, getFarmerScoped, activeCompanionId, type FarmerRow } from "./scope";
import { can, require_, type User } from "./auth";
import { assertDataCollectionConsent } from "./consent";
import { sniff, fileHash } from "./images";
import { userName } from "./farmers";
import { checkPolygon } from "@/features/ipit/land/geometry";
import { assessOverlap } from "@/features/ipit/land/overlap";
import { afterReview, afterSubmit, canResubmitVerification, canReview, canStartSurvey, hasVerifiedGeometry, needsReasonForSurvey, statusAfterDraft, statusAfterStart } from "@/features/ipit/land/rules";
import { applyLandSearch } from "@/features/ipit/land/query";
import { validateLandBasics, validateLandLocation } from "@/features/ipit/land/validation";
import { photoConfig, photoCategories, landUsageOptions, tenureOptions } from "@/config/land";
import type { GeometryRevision, LandFormValues, LandListItem, LandParcel, LandSearchParams, LandStatus, PhotoRecord, PolygonGeometry, SurveySummary } from "@/features/ipit/land/types";

type LandRow = {
  id: string; farmer_id: string; name: string; lat: number | null; lng: number | null; area_m2: number | null; province: string | null; regency: string | null; created_at: string;
  land_code: string | null; district: string; village: string; location_detail: string; geometry_json: string | null; geometry_revision: number; pending_json: string | null;
  usages_json: string; main_usage: string | null; commodity: string; tenure: string; tenure_note: string; has_formal_title: number | null; access_conditions: string; notes: string;
  status: string; verification_status: string; verification_by: string | null; verification_at: string | null; verification_note: string; survey_json: string | null;
  created_by: string | null; updated_by: string | null; updated_at: string | null; version: number;
};
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const pj = <T,>(s: string | null | undefined, fb: T): T => { if (!s) return fb; try { return JSON.parse(s) as T; } catch { return fb; } };
const USAGES = landUsageOptions.map(([v]) => v);
const TENURES = tenureOptions.map(([v]) => v);
const PHOTO_CATS = photoCategories.map(([v]) => v);
const EMPTY_SURVEY: SurveySummary = { surveyedAt: null, surveyor: null, method: null, vertexCount: 0, lowAccuracyVertexCount: 0, meanAccuracyM: null, maxAccuracyM: null, photoCount: 0 };

const lite = (r: LandRow) => ({ status: r.status as LandStatus, geometry: pj<PolygonGeometry | null>(r.geometry_json, null) });
export function landView(d: Pick<Deps, "db">, r: LandRow): LandParcel {
  const farmer = q.one<{ full_name: string }>(d.db, "SELECT full_name FROM farmers WHERE id = ?", r.farmer_id);
  const photos = q.all<{ client_photo_id: string; category: string; description: string; file_name: string; mime: string; size_bytes: number; captured_at: string | null; lat: number | null; lng: number | null; accuracy_m: number | null }>(d.db,
    "SELECT client_photo_id, category, description, file_name, mime, size_bytes, captured_at, lat, lng, accuracy_m FROM land_photos WHERE land_id = ? AND purged_at IS NULL ORDER BY uploaded_at", r.id)
    .map((p): PhotoRecord => ({ id: p.client_photo_id, category: p.category as PhotoRecord["category"], description: p.description, fileName: p.file_name, mimeType: p.mime, sizeBytes: p.size_bytes, capturedAt: p.captured_at ?? "",
      location: p.lat !== null && p.lng !== null ? { lat: p.lat, lng: p.lng, accuracyM: p.accuracy_m } : null, uploadStatus: "terunggah" }));
  const geometry = pj<PolygonGeometry | null>(r.geometry_json, null);
  return {
    id: r.id, landId: r.land_code, farmerId: r.farmer_id, farmerName: farmer?.full_name ?? "—", name: r.name,
    location: { provinceName: r.province ?? "", regencyName: r.regency ?? "", districtName: r.district, villageName: r.village, detail: r.location_detail },
    geometry, crs: "EPSG:4326", centroid: geometry && r.lng !== null && r.lat !== null ? [r.lng, r.lat] : null, areaM2: geometry ? r.area_m2 : null,
    geometryRevision: r.geometry_revision, pendingRevision: pj(r.pending_json, null),
    usages: pj(r.usages_json, []), mainUsage: (r.main_usage ?? null) as LandParcel["mainUsage"], commodity: r.commodity, tenure: r.tenure as LandParcel["tenure"], tenureNote: r.tenure_note,
    hasFormalTitle: r.has_formal_title === null ? null : r.has_formal_title === 1, accessConditions: r.access_conditions, notes: r.notes,
    status: r.status as LandStatus,
    verification: { status: r.verification_status as LandParcel["verification"]["status"], reviewedBy: r.verification_by ? userName(d, r.verification_by) : null, reviewedAt: r.verification_at, note: r.verification_note },
    survey: { ...EMPTY_SURVEY, ...pj<Partial<SurveySummary>>(r.survey_json, {}), photoCount: photos.length },
    photos, createdBy: userName(d, r.created_by), createdAt: r.created_at, updatedBy: userName(d, r.updated_by ?? r.created_by), updatedAt: r.updated_at ?? r.created_at, version: r.version,
  };
}
const listItem = (p: LandParcel): LandListItem => ({
  id: p.id, landId: p.landId, name: p.name, farmerId: p.farmerId, farmerName: p.farmerName, provinceName: p.location.provinceName, regencyName: p.location.regencyName, villageName: p.location.villageName,
  areaM2: p.areaM2, mainUsage: p.mainUsage, status: p.status, verification: p.verification.status, hasGeometry: p.geometry !== null, updatedAt: p.updatedAt,
});

const row = (d: Pick<Deps, "db">, id: string) => q.one<LandRow>(d.db, "SELECT * FROM lands WHERE id = ?", id);
/** Cakupan lahan = cakupan petani pemiliknya (super_admin semua; admin/reviewer provinsi domisili petani; pendamping aktif). Di luar cakupan → 404. */
function getLandScoped(d: Deps, u: User, id: string): LandRow {
  const r = row(d, id); if (!r) throw notFound("Lahan");
  const f = q.one<FarmerRow>(d.db, "SELECT * FROM farmers WHERE id = ?", r.farmer_id);
  if (!f || !farmerInScope(d.db, u, f)) throw notFound("Lahan");
  return r;
}
/** Tulis data lahan: master:write + (pendamping harus pendamping AKTIF petani). */
function assertWrite(d: Deps, u: User, farmerId: string) {
  if (u.role === "youth_companion" && activeCompanionId(d.db, farmerId) !== u.id) throw new HttpError(403, "COMPANION_NOT_AUTHORIZED", "Anda bukan pendamping aktif petani ini.");
}
const touch = (d: Deps, u: User, id: string, sets: string, ...params: unknown[]) =>
  q.run(d.db, `UPDATE lands SET ${sets}${sets ? ", " : ""}updated_by = ?, updated_at = ?, version = version + 1 WHERE id = ?`, ...params, u.id, d.now().toISOString(), id);

function formFrom(farmerId: string, b: Record<string, unknown>): LandFormValues {
  const loc = (b.location && typeof b.location === "object" ? b.location : {}) as Record<string, unknown>;
  return {
    farmerId, farmerName: "", name: str(b.name), provinceName: str(loc.provinceName), regencyName: str(loc.regencyName), districtName: str(loc.districtName), villageName: str(loc.villageName), detail: str(loc.detail),
    usages: Array.isArray(b.usages) ? [...new Set(b.usages.map(String))] as LandFormValues["usages"] : [], mainUsage: (str(b.mainUsage) || "") as LandFormValues["mainUsage"], commodity: str(b.commodity),
    tenure: str(b.tenure) as LandFormValues["tenure"], tenureNote: str(b.tenureNote), hasFormalTitle: b.hasFormalTitle === true ? "ya" : b.hasFormalTitle === false ? "tidak" : "", accessConditions: str(b.accessConditions), notes: str(b.notes),
  };
}
function validateForm(v: LandFormValues) {
  const fe: Record<string, string> = { ...validateLandBasics(v), ...validateLandLocation(v) };
  if (v.usages.some((x) => !USAGES.includes(x))) fe.usages = "Jenis penggunaan lahan tidak dikenal.";
  if (v.tenure && !TENURES.includes(v.tenure)) fe.tenure = "Status penguasaan tidak dikenal.";
  for (const k of ["commodity", "tenureNote", "accessConditions", "notes", "detail"] as const) if (v[k].length > 1000) fe[k] = "Maksimal 1000 karakter.";
  if (Object.keys(fe).length) throw bad("Data lahan belum valid.", fe);
}

export function searchLands(d: Deps, user: User | null, b: Record<string, unknown>) {
  const u = require_(user, "farmer:read");
  const p: LandSearchParams = {
    query: str(b.query).slice(0, 100), province: str(b.province), status: str(b.status) as LandSearchParams["status"], usage: str(b.usage) as LandSearchParams["usage"], verification: str(b.verification) as LandSearchParams["verification"],
    farmerId: str(b.farmerId) || undefined, sortKey: (["name", "landId", "areaM2", "updatedAt"].includes(str(b.sortKey)) ? str(b.sortKey) : "updatedAt") as LandSearchParams["sortKey"], sortDir: b.sortDir === "asc" ? "asc" : "desc",
    page: Math.max(1, Math.trunc(Number(b.page)) || 1), pageSize: Math.min(50, Math.max(1, Math.trunc(Number(b.pageSize)) || 10)),
  };
  const sc = farmerScopeSql(u);
  const rows = q.all<LandRow>(d.db, `SELECT l.* FROM lands l JOIN farmers f ON f.id = l.farmer_id WHERE ${sc.sql}${p.farmerId ? " AND l.farmer_id = ?" : ""}`, ...sc.params, ...(p.farmerId ? [p.farmerId] : []));
  return applyLandSearch(rows.map((r) => listItem(landView(d, r))), p);
}
export function getLand(d: Deps, user: User | null, id: string) {
  const u = require_(user, "farmer:read"); return landView(d, getLandScoped(d, u, id));
}

export function createLandV2(d: Deps, user: User | null, b: Record<string, unknown>) {
  const u = require_(user, "master:write");
  const farmerId = str(b.farmerId); if (!farmerId) throw bad("Pilih petani pemilik/pengelola lahan.", { farmerId: "Wajib." });
  getFarmerScoped(d.db, u, farmerId); assertWrite(d, u, farmerId); assertDataCollectionConsent(d, farmerId);
  const v = formFrom(farmerId, b); validateForm(v);
  const id = uuid(); const now = d.now().toISOString();
  q.run(d.db, `INSERT INTO lands(id,farmer_id,name,province,regency,district,village,location_detail,usages_json,main_usage,commodity,tenure,tenure_note,has_formal_title,access_conditions,notes,status,verification_status,created_by,updated_by,created_at,updated_at,version)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'belum-diukur','belum-diajukan',?,?,?,?,1)`,
    id, farmerId, v.name, v.provinceName, v.regencyName, v.districtName, v.villageName, v.detail, JSON.stringify(v.usages), v.usages.length ? (v.mainUsage && v.usages.includes(v.mainUsage) ? v.mainUsage : v.usages[0]) : null,
    v.commodity, v.tenure, v.tenureNote, v.hasFormalTitle === "ya" ? 1 : v.hasFormalTitle === "tidak" ? 0 : null, v.accessConditions, v.notes, u.id, u.id, now, now);
  audit(d.db, u, "land.create", "land", id, { farmerId }, d.now());
  return landView(d, row(d, id)!);
}

export function updateLandV2(d: Deps, user: User | null, id: string, b: Record<string, unknown>) {
  const u = require_(user, "master:write"); const r = getLandScoped(d, u, id); assertWrite(d, u, r.farmer_id);
  if (typeof b.expectedVersion !== "number") throw bad("expectedVersion wajib.");
  if (b.expectedVersion !== r.version) throw conflict("VERSION_CONFLICT", "Data lahan diubah pihak lain sejak Anda membukanya. Muat ulang data terbaru.", { serverVersion: r.version });
  const c = (b.changes && typeof b.changes === "object" ? b.changes : {}) as Record<string, unknown>;
  if ("geometry" in c || "farmerId" in c) throw bad("Geometri hanya berubah melalui survei; pemilik lahan tidak dapat diubah.", { changes: "Field tidak dapat diubah." });
  const cur = landView(d, r);
  const merged = formFrom(r.farmer_id, { name: c.name ?? cur.name, location: c.location ?? cur.location, usages: c.usages ?? cur.usages, mainUsage: c.mainUsage ?? cur.mainUsage, commodity: c.commodity ?? cur.commodity, tenure: c.tenure ?? cur.tenure,
    tenureNote: c.tenureNote ?? cur.tenureNote, hasFormalTitle: c.hasFormalTitle !== undefined ? c.hasFormalTitle : cur.hasFormalTitle, accessConditions: c.accessConditions ?? cur.accessConditions, notes: c.notes ?? cur.notes });
  validateForm(merged);
  let status = r.status;
  if (c.status !== undefined) {
    if (c.status !== "tidak-aktif" && c.status !== "belum-diukur") throw bad("Status hanya dapat diubah menjadi Tidak Aktif atau diaktifkan kembali.", { status: "Status tidak valid." });
    if (c.status === "belum-diukur" && r.status !== "tidak-aktif") throw conflict("INVALID_TRANSITION", "Hanya lahan tidak aktif yang dapat diaktifkan kembali.");
    if (c.status === "tidak-aktif" && r.status === "menunggu-verifikasi") throw conflict("INVALID_TRANSITION", "Lahan yang menunggu verifikasi tidak dapat dinonaktifkan.");
    status = c.status === "belum-diukur" && r.geometry_json ? (r.verification_status === "terverifikasi" ? "terverifikasi" : "draft") : String(c.status);
  }
  const reason = str(b.reason); if (c.status !== undefined && reason.length < 5) throw bad("Alasan perubahan status wajib (min. 5 karakter).", { reason: "Alasan wajib." }, "REASON_REQUIRED");
  tx(d.db, () => {
    touch(d, u, id, "name = ?, province = ?, regency = ?, district = ?, village = ?, location_detail = ?, usages_json = ?, main_usage = ?, commodity = ?, tenure = ?, tenure_note = ?, has_formal_title = ?, access_conditions = ?, notes = ?, status = ?",
      merged.name, merged.provinceName, merged.regencyName, merged.districtName, merged.villageName, merged.detail, JSON.stringify(merged.usages), merged.usages.includes(merged.mainUsage as never) ? merged.mainUsage : merged.usages[0] ?? null,
      merged.commodity, merged.tenure, merged.tenureNote, merged.hasFormalTitle === "ya" ? 1 : merged.hasFormalTitle === "tidak" ? 0 : null, merged.accessConditions, merged.notes, status);
    audit(d.db, u, "land.update", "land", id, { fields: Object.keys(c), statusFrom: r.status, statusTo: status, reason: reason || null }, d.now());
  });
  return landView(d, row(d, id)!);
}

export function geometryHistory(d: Deps, user: User | null, id: string): GeometryRevision[] {
  const u = require_(user, "farmer:read"); getLandScoped(d, u, id);
  return q.all<{ id: string; revision: number; previous_geometry_json: string | null; new_geometry_json: string; previous_area_m2: number | null; new_area_m2: number; changed_by: string; changed_at: string; reason: string; source: string; verification: string }>(d.db,
    "SELECT * FROM land_geometry_revisions WHERE land_id = ? ORDER BY revision DESC", id)
    .map((x) => ({ id: x.id, revision: x.revision, previousGeometry: pj(x.previous_geometry_json, null), newGeometry: JSON.parse(x.new_geometry_json), previousAreaM2: x.previous_area_m2, newAreaM2: x.new_area_m2,
      changedBy: userName(d, x.changed_by), changedAt: x.changed_at, reason: x.reason, source: x.source as GeometryRevision["source"], verification: x.verification as GeometryRevision["verification"] }));
}

export function startSurvey(d: Deps, user: User | null, id: string) {
  const u = require_(user, "master:write"); const r = getLandScoped(d, u, id); assertWrite(d, u, r.farmer_id); assertDataCollectionConsent(d, r.farmer_id);
  if (!canStartSurvey(lite(r))) throw conflict("INVALID_TRANSITION", "Pengukuran tidak dapat dimulai pada status lahan saat ini.");
  const next = statusAfterStart(lite(r));
  touch(d, u, id, "status = ?", next); audit(d.db, u, "land.survey_start", "land", id, { from: r.status, to: next }, d.now());
  return landView(d, row(d, id)!);
}

const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
function parseVertices(v: unknown, fe: Record<string, string>) {
  if (!Array.isArray(v) || v.length > 2000) { fe.vertices = "Titik survei tidak valid (maks 2000)."; return []; }
  const out = v.map((x) => { const o = (x ?? {}) as Record<string, unknown>; return { lng: Number(o.lng), lat: Number(o.lat), accuracyM: isNum(o.accuracyM) ? o.accuracyM : null, recordedAt: str(o.recordedAt), lowAccuracy: o.lowAccuracy === true || !isNum(o.accuracyM) }; });
  if (out.some((p) => !isNum(p.lng) || !isNum(p.lat) || p.lng < -180 || p.lng > 180 || p.lat < -90 || p.lat > 90)) fe.vertices = "Koordinat titik survei tidak valid.";
  return out;
}
/** PUT /ipit/land/{id}/survey-draft — draf per pengguna (sinkronisasi luring); tidak mengubah geometri berlaku. */
export function saveSurveyDraft(d: Deps, user: User | null, id: string, b: Record<string, unknown>) {
  const u = require_(user, "master:write"); const r = getLandScoped(d, u, id); assertWrite(d, u, r.farmer_id);
  const fe: Record<string, string> = {}; const vertices = parseVertices(b.vertices, fe);
  const draftId = str(b.draftId); if (!/^[\w-]{1,80}$/.test(draftId)) fe.draftId = "draftId tidak valid.";
  if (!Number.isInteger(b.baseRevision)) fe.baseRevision = "baseRevision wajib.";
  if (Object.keys(fe).length) throw bad("Draf survei tidak valid.", fe);
  const draft = { draftId, baseRevision: b.baseRevision as number, vertices, closed: b.closed === true, updatedAt: d.now().toISOString() };
  tx(d.db, () => {
    q.run(d.db, "INSERT INTO land_survey_drafts(land_id,user_id,draft_json,updated_at) VALUES (?,?,?,?) ON CONFLICT(land_id,user_id) DO UPDATE SET draft_json = excluded.draft_json, updated_at = excluded.updated_at", id, u.id, JSON.stringify(draft), draft.updatedAt);
    const next = statusAfterDraft(lite(r)); if (next !== r.status) touch(d, u, id, "status = ?", next);
  });
  return draft;
}

/**
 * POST /ipit/land/{id}/survey/submit (idempoten lewat router). Server memvalidasi ulang geometri, menghitung ulang luas & centroid, memeriksa revisi dasar
 * (409 GEOMETRY_CONFLICT + serverRevision), dan membuat revisi baru (append-only). Survei ulang atas poligon TERVERIFIKASI → revisi tertunda.
 */
export function submitSurvey(d: Deps, user: User | null, id: string, b: Record<string, unknown>) {
  const u = require_(user, "master:write"); const r = getLandScoped(d, u, id); assertWrite(d, u, r.farmer_id); assertDataCollectionConsent(d, r.farmer_id);
  if (!Number.isInteger(b.baseRevision)) throw bad("baseRevision wajib.", { baseRevision: "Wajib." });
  if (b.baseRevision !== r.geometry_revision) throw new HttpError(409, "GEOMETRY_CONFLICT", "Geometri lahan telah berubah di server sejak survei dimulai.", undefined, { serverRevision: r.geometry_revision });
  if (r.status === "tidak-aktif" || r.status === "ditolak") throw conflict("INVALID_TRANSITION", "Lahan pada status ini tidak dapat diukur.");
  if (r.pending_json) throw conflict("INVALID_TRANSITION", "Masih ada revisi geometri yang menunggu verifikasi.");
  const g = checkPolygon(b.geometry);
  if (!g.valid) throw new HttpError(422, "INVALID_GEOMETRY", g.issues[0]?.message ?? "Geometri tidak valid.", { geometry: g.issues.map((i) => i.message).join(" ") });
  const fe: Record<string, string> = {}; const vertices = parseVertices(b.vertices, fe); if (Object.keys(fe).length) throw bad("Data survei tidak valid.", fe);
  const lows = vertices.filter((v) => v.lowAccuracy).length;
  if (lows && b.lowAccuracyAcknowledged !== true) throw bad("Ada titik dengan akurasi rendah; konfirmasi diperlukan.", { lowAccuracyAcknowledged: "Konfirmasi wajib." });
  const reason = str(b.reason);
  if (needsReasonForSurvey(lite(r)) && reason.length < 5) throw new HttpError(409, "REASON_REQUIRED", "Alasan survei ulang wajib diisi (minimal 5 karakter).");
  const surveyedAt = str(b.surveyedAt) && !Number.isNaN(Date.parse(str(b.surveyedAt))) ? str(b.surveyedAt) : d.now().toISOString();
  const acc = vertices.map((v) => v.accuracyM).filter((x): x is number => x !== null);
  const photos = Array.isArray(b.photos) ? b.photos.length : 0;
  const survey: SurveySummary = { surveyedAt, surveyor: { id: u.id, name: u.name }, method: "gps-keliling", vertexCount: g.vertexCount, lowAccuracyVertexCount: lows,
    meanAccuracyM: acc.length ? acc.reduce((a, x) => a + x, 0) / acc.length : null, maxAccuracyM: acc.length ? Math.max(...acc) : null, photoCount: photos };
  const out = afterSubmit(lite(r)); const rev = r.geometry_revision + 1; const now = d.now().toISOString();
  tx(d.db, () => {
    q.run(d.db, "INSERT INTO land_geometry_revisions(id,land_id,revision,previous_geometry_json,new_geometry_json,previous_area_m2,new_area_m2,centroid_json,vertices_json,survey_json,changed_by,changed_at,reason,source,verification) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'survei-gps','menunggu')",
      uuid(), id, rev, r.geometry_json, JSON.stringify(g.geometry), r.geometry_json ? r.area_m2 : null, g.areaM2, JSON.stringify(g.centroid), JSON.stringify(vertices), JSON.stringify(survey), u.id, now, reason || "Pengukuran awal");
    if (out.pending) touch(d, u, id, "pending_json = ?, survey_json = ?, status = ?, verification_status = ?", JSON.stringify({ revision: rev, geometry: g.geometry, areaM2: g.areaM2, centroid: g.centroid, submittedAt: now }), JSON.stringify(survey), out.status, out.verification);
    else touch(d, u, id, "geometry_json = ?, area_m2 = ?, lng = ?, lat = ?, geometry_revision = ?, survey_json = ?, status = ?, verification_status = ?", JSON.stringify(g.geometry), g.areaM2, g.centroid[0], g.centroid[1], rev, JSON.stringify(survey), out.status, out.verification);
    q.run(d.db, "DELETE FROM land_survey_drafts WHERE land_id = ?", id);
    audit(d.db, u, "land.survey_submit", "land", id, { revision: rev, areaM2: Math.round(g.areaM2), vertexCount: g.vertexCount, lowAccuracy: lows, pending: out.pending }, d.now());
  });
  return landView(d, row(d, id)!);
}

/** POST /ipit/land/{id}/photos (multipart: file + metadata). Terenkripsi, privat, idempoten per metadata.id. Jenis dari ISI berkas. */
export async function uploadLandPhoto(d: Deps, user: User | null, id: string, file: { data: Buffer; name: string }, meta: Record<string, unknown>) {
  const u = require_(user, "master:write"); const r = getLandScoped(d, u, id); assertWrite(d, u, r.farmer_id);
  const clientId = str(meta.id); if (!/^[\w-]{1,80}$/.test(clientId)) throw bad("metadata.id wajib.", { metadata: "id wajib." });
  if (q.one(d.db, "SELECT 1 FROM land_photos WHERE land_id = ? AND client_photo_id = ?", id, clientId)) return; // ulangan unggah (sinkronisasi) — idempoten
  const cat = str(meta.category); if (!PHOTO_CATS.includes(cat)) throw bad("Kategori foto tidak dikenal.", { category: "Tidak valid." });
  if (!file.data.length || file.data.length > photoConfig.maxSizeMB * 1024 * 1024) throw bad(`Ukuran foto 1 byte – ${photoConfig.maxSizeMB} MB.`, { file: "Ukuran tidak valid." });
  const s = sniff(file.data); if (!s || !photoConfig.accept.includes(s.mime)) throw bad("Format foto tidak didukung. Gunakan JPG atau PNG.", { file: "Jenis berkas tidak didukung." });
  // Foto lahan wajib jepretan kamera aplikasi (JPEG tanpa EXIF + titik GPS & waktu jepret) — syarat reward pengukuran lahan.
  const cap = parseCapture(meta.capture);
  if (d.cfg.fieldChecks) assertCameraUpload(d, s.mime, file.data, cap);
  const loc = (cap ? { lat: cap.lat, lng: cap.lng, accuracyM: cap.accuracyM } : meta.location && typeof meta.location === "object" ? meta.location : null) as Record<string, unknown> | null;
  if (cap) meta = { ...meta, capturedAt: cap.capturedAt };
  const lat = loc && isNum(loc.lat) && Math.abs(loc.lat) <= 90 ? loc.lat : null; const lng = loc && isNum(loc.lng) && Math.abs(loc.lng) <= 180 ? loc.lng : null;
  const pid = uuid(); const key = `land/${id}/${pid}`;
  await d.store.put(key, file.data, s.mime);
  // INSERT + audit dalam SATU transaksi (sebelumnya terpisah: audit gagal → foto tercatat tanpa jejak audit).
  // Balapan sinkronisasi (unggahan paralel dengan metadata.id sama): pihak yang kalah = sukses idempoten, objeknya dibuang (bukan 500).
  try {
    const dup = tx(d.db, () => {
      if (q.one(d.db, "SELECT 1 FROM land_photos WHERE land_id = ? AND client_photo_id = ?", id, clientId)) return true;
      assertWrite(d, u, r.farmer_id);
      q.run(d.db, "INSERT INTO land_photos(id,land_id,client_photo_id,category,description,file_name,mime,size_bytes,captured_at,lat,lng,accuracy_m,storage_key,sha256,uploaded_by,uploaded_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      pid, id, clientId, cat, str(meta.description).slice(0, 300), (str(meta.fileName) || file.name).replace(/[^\w.\- ()]/g, "_").slice(0, 120) || "foto", s.mime, file.data.length,
      str(meta.capturedAt) && !Number.isNaN(Date.parse(str(meta.capturedAt))) ? str(meta.capturedAt) : null, lat !== null && lng !== null ? lat : null, lat !== null && lng !== null ? lng : null, loc && isNum(loc.accuracyM) ? loc.accuracyM : null, key, fileHash(file.data), u.id, d.now().toISOString());
      if (cap) q.run(d.db, "UPDATE land_photos SET capture_source = 'camera' WHERE id = ?", pid);
      audit(d.db, u, "land.photo_upload", "land", id, { photoId: pid, category: cat, sizeBytes: file.data.length }, d.now());
      maybeCreateContributionReward(d, "land", id, u);
      return false;
    });
    if (dup) await d.store.delete(key);
  } catch (e) { await d.store.delete(key); throw e; }
}

export function validateGeometry(user: User | null, b: Record<string, unknown>) { require_(user, "farmer:read"); return checkPolygon(b.geometry); }

/** Overlap terhadap SEMUA lahan bergeometri (lintas petani/provinsi); referensi lahan disembunyikan (null) bila di luar cakupan pengguna. */
export function overlapCheck(d: Deps, user: User | null, id: string, b: Record<string, unknown>) {
  const u = require_(user, "farmer:read"); getLandScoped(d, u, id);
  const g = checkPolygon(b.geometry); if (!g.valid) throw new HttpError(422, "INVALID_GEOMETRY", g.issues[0]?.message ?? "Geometri tidak valid.");
  const items = [];
  for (const o of q.all<LandRow & { f_province: string }>(d.db, "SELECT l.*, f.province AS f_province FROM lands l JOIN farmers f ON f.id = l.farmer_id WHERE l.id <> ? AND l.geometry_json IS NOT NULL AND l.status <> 'tidak-aktif'", id)) {
    const res = assessOverlap(g.geometry, JSON.parse(o.geometry_json!) as PolygonGeometry); if (!res) continue;
    const visible = farmerInScope(d.db, u, { id: o.farmer_id, province: o.f_province });
    items.push({ ...res, parcel: visible ? { id: o.id, landId: o.land_code, name: o.name } : null });
  }
  return { items };
}

export function requestVerification(d: Deps, user: User | null, id: string) {
  const u = require_(user, "master:write"); const r = getLandScoped(d, u, id); assertWrite(d, u, r.farmer_id);
  if (!canResubmitVerification(lite(r))) throw conflict("INVALID_TRANSITION", "Hanya lahan berstatus Perlu Perbaikan dengan geometri yang dapat diajukan ulang.");
  touch(d, u, id, "status = 'menunggu-verifikasi', verification_status = 'menunggu'"); audit(d.db, u, "land.verification_request", "land", id, {}, d.now());
  return landView(d, row(d, id)!);
}

/** POST /ipit/land/{id}/review — hanya peran verifikator (farmer:verify) dalam cakupan; pengukur revisi tidak boleh memverifikasi hasilnya sendiri. */
export function reviewLand(d: Deps, user: User | null, id: string, b: Record<string, unknown>) {
  const u = require_(user, "farmer:verify"); const r = getLandScoped(d, u, id);
  const decision = str(b.decision); if (!["approve", "return", "reject"].includes(decision)) throw bad("Keputusan tidak dikenal.", { decision: "approve | return | reject" });
  const note = str(b.note).slice(0, 1000);
  if (decision !== "approve" && note.length < 5) throw new HttpError(409, "REASON_REQUIRED", "Catatan wajib diisi untuk mengembalikan atau menolak.");
  const cur = landView(d, r);
  if (!canReview(cur)) throw conflict("INVALID_TRANSITION", "Tidak ada pengukuran yang menunggu verifikasi.");
  const latest = q.one<{ id: string; changed_by: string; revision: number }>(d.db, "SELECT id, changed_by, revision FROM land_geometry_revisions WHERE land_id = ? ORDER BY revision DESC LIMIT 1", id);
  if (latest?.changed_by === u.id) throw new HttpError(403, "SELF_REVIEW", "Anda tidak dapat memverifikasi pengukuran yang Anda lakukan sendiri.");
  const out = afterReview(decision as "approve" | "return" | "reject"); const now = d.now().toISOString();
  const pending = cur.pendingRevision;
  tx(d.db, () => {
    if (decision === "approve" && pending) {
      touch(d, u, id, "geometry_json = ?, area_m2 = ?, lng = ?, lat = ?, geometry_revision = ?, pending_json = NULL, status = ?, verification_status = ?, verification_by = ?, verification_at = ?, verification_note = ?",
        JSON.stringify(pending.geometry), pending.areaM2, pending.centroid[0], pending.centroid[1], pending.revision, out.status, out.verification, u.id, now, note);
    } else if (decision !== "approve" && pending && hasVerifiedGeometry(cur)) {
      // Revisi tertunda ditolak/dikembalikan: poligon terverifikasi yang berlaku tetap
      touch(d, u, id, "pending_json = NULL, status = 'terverifikasi', verification_status = 'terverifikasi', verification_by = ?, verification_at = ?, verification_note = ?", u.id, now, note);
    } else touch(d, u, id, "status = ?, verification_status = ?, verification_by = ?, verification_at = ?, verification_note = ?", out.status, out.verification, u.id, now, note);
    if (latest) q.run(d.db, "UPDATE land_geometry_revisions SET verification = ? WHERE id = ?", out.verification, latest.id);
    if (decision === "approve" && !r.land_code) { // ID Lahan diterbitkan server saat verifikasi pertama
      const n = q.one<{ n: number }>(d.db, "SELECT COUNT(*) AS n FROM lands WHERE land_code IS NOT NULL")!.n + 1;
      q.run(d.db, "UPDATE lands SET land_code = ? WHERE id = ?", `LHN-${d.now().getFullYear()}-${String(n).padStart(6, "0")}`, id);
    }
    audit(d.db, u, "land.review", "land", id, { decision, revision: latest?.revision ?? null, note: note || null }, d.now());
    if (decision === "approve") maybeCreateContributionReward(d, "land", id, u);
    const LN: Record<string, string> = { approve: "Lahan terverifikasi", return: "Pengukuran lahan dikembalikan", reject: "Pengukuran lahan ditolak" };
    notify(d, [r.created_by, activeCompanionId(d.db, r.farmer_id), latest?.changed_by], { kind: `land.${decision}`, title: LN[decision] ?? "Keputusan verifikasi lahan", body: `${r.name ?? "Lahan"}${note ? ` — ${note}` : ""}`, link: `/ipit/dashboard/lahan/${id}`, entityType: "land", entityId: id }, u.id);
  });
  return landView(d, row(d, id)!);
}
void can;
