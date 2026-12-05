// Layanan laporan aktivitas (server). Memakai ulang modul domain murni dari frontend (rules/validation/payload) agar aturan tidak bercabang.
import type { Deps } from "./types";
import { q, tx } from "./db";
import { assertDataCollectionConsent } from "./consent";
import { sha256, signUrlParams, uuid } from "./crypto";
import { audit } from "./audit";
import { notify } from "./notifications";
import { HttpError, bad, conflict, forbidden, notFound } from "./http";
import { getFarmerScoped, farmerInScope, activeCompanionId } from "./scope";
import { require_, type User } from "./auth";
import { exifCapturedAt, fileHash, perceptualHash, sniff } from "./images";
import { MAX_ATTACHMENTS, MAX_FILE_BYTES, fieldEvidence, getActivityType, needsLandGeofence } from "@/config/activity";
import { checkGeofence, geofenceMessage } from "@/features/ipit/land/geofence";
import type { PolygonGeometry } from "@/features/ipit/land/types";
import { canArchive, canMarkNeedsCorrection, canSubmit, editModeOf, canRemoveAttachment } from "@/features/ipit/activity/rules";
import { checkRelations, validateActivityAll, validateActivityReason, validateDraftMinimum, validateDocumentation } from "@/features/ipit/activity/validation";
import { diffReport, formFromInput } from "@/features/ipit/activity/payload";
import type { ActivityInput, ActivityReport, ActivitySearchParams, ReportStatus } from "@/features/ipit/activity/types";

export type ReportRow = {
  id: string; report_number: string | null; farmer_id: string; companion_id: string; type: string; date: string; start_time: string; end_time: string; title: string; description: string;
  province: string; regency: string; land_id: string | null; business_unit_id: string | null; commodity_id: string | null; cycle_id: string | null; lat: number | null; lng: number | null; accuracy_m: number | null;
  outcome: string; follow_up: string; status: ReportStatus; review_status: string; version: number; content_hash: string | null; created_at: string; updated_at: string; submitted_at: string | null; submitted_by: string | null;
};
export type ReportView = ActivityReport & { reviewStatus: string };

/** Metadata pengambilan foto dari kamera aplikasi (dikirim bersama unggahan). */
export type CaptureMeta = { source: "camera"; lat: number; lng: number; accuracyM: number | null; capturedAt: string };
export function parseCapture(m: unknown): CaptureMeta | null {
  const c = m as Partial<CaptureMeta> | null | undefined;
  if (!c || c.source !== "camera" || !Number.isFinite(c.lat) || !Number.isFinite(c.lng) || typeof c.capturedAt !== "string" || Number.isNaN(Date.parse(c.capturedAt))) return null;
  if (c.lat! < -90 || c.lat! > 90 || c.lng! < -180 || c.lng! > 180) return null;
  return { source: "camera", lat: c.lat!, lng: c.lng!, accuracyM: Number.isFinite(c.accuracyM) ? Number(c.accuracyM) : null, capturedAt: new Date(c.capturedAt).toISOString() };
}
/** JPEG berisi blok EXIF (APP1 "Exif") = berkas dari kamera/galeri HP, bukan jepretan kamera aplikasi (kanvas tanpa EXIF). */
export function hasExif(buf: Buffer): boolean {
  let i = 2; // lewati SOI
  while (i + 4 < buf.length && buf[i] === 0xff) {
    const marker = buf[i + 1]!; const len = buf.readUInt16BE(i + 2);
    if (marker === 0xe1 && buf.toString("latin1", i + 4, i + 8) === "Exif") return true;
    if (marker === 0xda) break; // awal data gambar
    i += 2 + len;
  }
  return false;
}
/** Hanya foto dari kamera aplikasi: JPEG tanpa EXIF (berkas galeri/kamera HP membawa EXIF) + titik GPS & waktu pengambilan yang wajar. */
export function assertCameraUpload(d: Pick<Deps, "now">, mime: string, data: Buffer, cap: CaptureMeta | null): asserts cap is CaptureMeta {
  if (!cap) throw new HttpError(422, "CAMERA_PHOTO_REQUIRED", "Foto harus diambil langsung dengan kamera di aplikasi (bukan dari galeri), dengan lokasi GPS aktif.");
  if (mime !== "image/jpeg" || hasExif(data)) throw new HttpError(422, "CAMERA_PHOTO_REQUIRED", "Berkas ini bukan jepretan kamera aplikasi. Ambil foto langsung dari aplikasi.");
  const t = Date.parse(cap.capturedAt), now = d.now().getTime();
  if (t > now + 5 * 60_000 || now - t > fieldEvidence.photoMaxAgeDays * 86_400_000) throw new HttpError(422, "CAMERA_PHOTO_STALE", `Waktu pengambilan foto tidak wajar (maksimal ${fieldEvidence.photoMaxAgeDays} hari sebelum diunggah).`);
}
/** Poligon lahan hasil ukur: geometri berlaku, atau revisi hasil ukur yang menunggu verifikasi. */
export function landPolygon(d: Deps, landId: string): PolygonGeometry | null {
  const l = q.one<{ geometry_json: string | null; pending_json: string | null }>(d.db, "SELECT geometry_json, pending_json FROM lands WHERE id = ?", landId);
  if (!l) return null;
  try { if (l.geometry_json) return JSON.parse(l.geometry_json) as PolygonGeometry; if (l.pending_json) return (JSON.parse(l.pending_json) as { geometry?: PolygonGeometry }).geometry ?? null; } catch { /* rusak = belum terukur */ }
  return null;
}
/**
 * Bukti lapangan (keputusan pemilik 2026-12-06): lokasi GPS wajib; aktivitas di lahan wajib lahan TERUKUR dan posisi di dalam
 * poligon atau ≤ toleransi di luar; minimal satu foto kamera aplikasi yang titik pengambilannya juga lolos geofence.
 */
export function assertFieldEvidence(d: Deps, i: { type: string; landId: string | null; lat: number | null; lng: number | null }, reportId: string | null) {
  if (!d.cfg.fieldChecks) return;
  const tol = fieldEvidence.geofenceToleranceM; const e: Record<string, string> = {}; let code = "FIELD_EVIDENCE";
  let poly: PolygonGeometry | null = null;
  if (needsLandGeofence(i.type)) {
    if (!i.landId) { e.landParcelId = `Aktivitas "${getActivityType(i.type)?.label ?? i.type}" dilakukan di lahan: pilih lahan petani.`; code = "LAND_REQUIRED"; }
    else if (!(poly = landPolygon(d, i.landId))) { e.landParcelId = "Lahan ini belum diukur (belum ada poligon). Ukur lahan terlebih dahulu sebelum melapor."; code = "LAND_NOT_MEASURED"; }
  }
  if (i.lat === null || i.lng === null) { e.lat = "Lokasi GPS wajib: tekan \"Ambil lokasi saat ini\" di lahan."; if (code === "FIELD_EVIDENCE") code = "LOCATION_REQUIRED"; }
  else if (poly) { const g = checkGeofence(poly, { lat: i.lat, lng: i.lng }, tol); if (!g.ok) { e.lat = geofenceMessage(g, tol); code = "OUTSIDE_LAND"; } }
  if (reportId) {
    const photos = q.all<{ file_name: string; capture_lat: number | null; capture_lng: number | null }>(d.db, "SELECT file_name, capture_lat, capture_lng FROM activity_attachments WHERE report_id = ? AND capture_source = 'camera'", reportId);
    if (photos.length < fieldEvidence.minCameraPhotos) { e.attachments = `Wajib minimal ${fieldEvidence.minCameraPhotos} foto yang diambil langsung dengan kamera aplikasi.`; if (code === "FIELD_EVIDENCE") code = "CAMERA_PHOTO_REQUIRED"; }
    else if (poly) {
      const out = photos.filter((p) => p.capture_lat !== null && p.capture_lng !== null && !checkGeofence(poly!, { lat: p.capture_lat, lng: p.capture_lng }, tol).ok);
      if (out.length) { e.attachments = `${out.length} foto diambil di luar lahan (lebih dari ${tol} m dari batas). Hapus dan ambil ulang di lahan.`; if (code === "FIELD_EVIDENCE") code = "PHOTO_OUTSIDE_LAND"; }
    }
  }
  if (Object.keys(e).length) throw new HttpError(422, code, Object.values(e)[0]!, e);
}

export const contentHash = (i: Pick<ActivityInput, "farmerId" | "type" | "date" | "title" | "description">) =>
  sha256([i.farmerId, i.type, i.date, i.title.toLowerCase().replace(/\s+/g, " ").trim(), i.description.toLowerCase().replace(/\s+/g, " ").trim()].join("|"));

export function attachmentUrl(d: Deps, id: string): string {
  const exp = Math.floor(d.now().getTime() / 1000) + d.cfg.signedUrlTtlSec;
  return `/ipit/files/${encodeURIComponent(id)}?exp=${exp}&sig=${signUrlParams(d.cfg.hmacKey, id, exp)}`;
}

export function getRow(d: Deps, id: string): ReportRow | null { return q.one<ReportRow>(d.db, "SELECT * FROM activity_reports WHERE id = ?", id); }

export function toView(d: Deps, r: ReportRow): ReportView {
  const f = q.one<{ full_name: string; farmer_code: string | null }>(d.db, "SELECT full_name, farmer_code FROM farmers WHERE id = ?", r.farmer_id)!;
  const c = q.one<{ id: string; name: string }>(d.db, "SELECT id, name FROM users WHERE id = ?", r.companion_id)!;
  const land = r.land_id ? q.one<{ name: string }>(d.db, "SELECT name FROM lands WHERE id = ?", r.land_id) : null;
  const unit = r.business_unit_id ? q.one<{ name: string }>(d.db, "SELECT name FROM business_units WHERE id = ?", r.business_unit_id) : null;
  const com = r.commodity_id ? q.one<{ name: string }>(d.db, "SELECT name FROM commodities WHERE id = ?", r.commodity_id) : null;
  const cy = r.cycle_id ? q.one<{ label: string }>(d.db, "SELECT label FROM production_cycles WHERE id = ?", r.cycle_id) : null;
  const atts = q.all<{ id: string; file_name: string; mime: string; size_bytes: number; uploaded_at: string; uploaded_by: string }>(d.db, "SELECT id, file_name, mime, size_bytes, uploaded_at, uploaded_by FROM activity_attachments WHERE report_id = ? ORDER BY uploaded_at, id", r.id);
  return {
    id: r.id, reportNumber: r.report_number, farmerId: r.farmer_id, farmerName: f.full_name, farmerNationalId: f.farmer_code, companion: c,
    type: r.type, date: r.date, startTime: r.start_time, endTime: r.end_time, title: r.title, description: r.description, provinceName: r.province, regencyName: r.regency,
    landParcelId: r.land_id, landName: land?.name ?? null, businessUnitId: r.business_unit_id, businessUnitName: unit?.name ?? null,
    commodityId: r.commodity_id, commodityName: com?.name ?? null, cycleId: r.cycle_id, cycleLabel: cy?.label ?? null,
    attachments: atts.map((a) => ({ id: a.id, fileName: a.file_name, mimeType: a.mime, sizeBytes: a.size_bytes, uploadedAt: a.uploaded_at, uploadedBy: a.uploaded_by, storage: "server" as const, url: attachmentUrl(d, a.id) })),
    coordinates: r.lat !== null && r.lng !== null ? { lat: r.lat, lng: r.lng, accuracyM: r.accuracy_m } : null,
    outcome: r.outcome, followUp: r.follow_up, status: r.status, createdAt: r.created_at, updatedAt: r.updated_at, submittedAt: r.submitted_at, submittedBy: r.submitted_by, version: r.version, reviewStatus: r.review_status,
  };
}
const inputOf = (v: ReportView): ActivityInput => ({
  farmerId: v.farmerId, type: v.type, date: v.date, startTime: v.startTime, endTime: v.endTime, title: v.title, description: v.description, provinceName: v.provinceName, regencyName: v.regencyName,
  landParcelId: v.landParcelId, businessUnitId: v.businessUnitId, commodityId: v.commodityId, cycleId: v.cycleId, coordinates: v.coordinates, outcome: v.outcome, followUp: v.followUp,
});

const FIELDS: (keyof ActivityInput)[] = ["farmerId", "type", "date", "startTime", "endTime", "title", "description", "provinceName", "regencyName", "landParcelId", "businessUnitId", "commodityId", "cycleId", "coordinates", "outcome", "followUp"];
/** Menyaring masukan klien ke field yang dikenal dan bertipe benar (tidak ada mass-assignment). */
export function sanitizeInput(b: Record<string, unknown>, partial: boolean): Partial<ActivityInput> {
  const out: Record<string, unknown> = {};
  for (const k of FIELDS) {
    if (!(k in b)) { if (!partial) out[k] = k === "coordinates" || k.endsWith("Id") && k !== "farmerId" ? null : ""; continue; }
    const v = b[k];
    if (k === "coordinates") {
      if (v === null) out[k] = null;
      else if (v && typeof v === "object" && Number.isFinite((v as { lat: number }).lat) && Number.isFinite((v as { lng: number }).lng)) {
        const c = v as { lat: number; lng: number; accuracyM?: number | null };
        out[k] = { lat: c.lat, lng: c.lng, accuracyM: c.accuracyM === null || c.accuracyM === undefined ? null : Number(c.accuracyM) };
      } else throw bad("Koordinat tidak valid.", { coordinates: "Koordinat tidak valid." });
    } else if (["landParcelId", "businessUnitId", "commodityId", "cycleId"].includes(k)) out[k] = v === null || v === "" ? null : String(v);
    else out[k] = typeof v === "string" ? v : v == null ? "" : String(v);
  }
  return out as Partial<ActivityInput>;
}

function relationCheck(d: Deps, i: Pick<ActivityInput, "farmerId" | "landParcelId" | "businessUnitId" | "commodityId" | "cycleId">) {
  const land = i.landParcelId ? q.one<{ farmer_id: string }>(d.db, "SELECT farmer_id FROM lands WHERE id = ?", i.landParcelId) : null;
  let unit: Parameters<typeof checkRelations>[1]["unit"] = null;
  if (i.businessUnitId) {
    const u = q.one<{ id: string; farmer_id: string }>(d.db, "SELECT id, farmer_id FROM business_units WHERE id = ?", i.businessUnitId);
    if (u) unit = {
      id: u.id, farmerId: u.farmer_id,
      commodities: q.all<{ id: string }>(d.db, "SELECT id FROM commodities WHERE business_unit_id = ? AND removed_at IS NULL", u.id) as never,
      cycles: q.all<{ id: string; commodityId: string }>(d.db, "SELECT p.id, p.commodity_id AS commodityId FROM production_cycles p JOIN commodities c ON c.id = p.commodity_id WHERE c.business_unit_id = ? AND c.removed_at IS NULL", u.id) as never,
    };
  }
  const issue = checkRelations(i, { farmerId: i.farmerId, landChecked: !!i.landParcelId, landOwnerId: land?.farmer_id ?? null, unitChecked: !!i.businessUnitId, unit });
  if (issue) throw new HttpError(422, issue.code, issue.message, { [issue.field]: issue.message });
}
const lockedByApproval = (d: Deps, id: string) => !!q.one(d.db, "SELECT 1 FROM reward_ledger WHERE report_id = ? AND approval_status = 'approved' AND entry_type = 'reward'", id);

function history(d: Deps, r: ReportRow, actor: User, kind: string, summary: string, reason: string | null, changes: unknown[], v: ReportView) {
  q.run(d.db, "INSERT INTO activity_report_versions(id,report_id,version,kind,at,by_user,summary,reason,changes_json,snapshot_json) VALUES (?,?,?,?,?,?,?,?,?,?)", uuid(), r.id, r.version, kind, d.now().toISOString(), actor.name, summary, reason, JSON.stringify(changes), JSON.stringify({ ...inputOf(v), status: r.status }));
}
const writer = (d: Deps, user: User | null) => require_(user, "report:write");
function ownReport(d: Deps, u: User, id: string): ReportRow {
  const r = getRow(d, id); if (!r) throw notFound("Laporan");
  if (r.companion_id !== u.id) {
    // jangan membocorkan keberadaan laporan pendamping lain
    throw notFound("Laporan");
  }
  return r;
}
function assertActiveCompanion(d: Deps, u: User, farmerId: string) {
  const f = getFarmerScoped(d.db, u, farmerId);
  if (activeCompanionId(d.db, farmerId) !== u.id) throw new HttpError(403, "COMPANION_NOT_AUTHORIZED", "Anda bukan pendamping aktif petani ini.");
  return f;
}

export function createReport(d: Deps, user: User | null, body: Record<string, unknown>) {
  const u = writer(d, user);
  const input = sanitizeInput(body, false) as ActivityInput; const submit = body.submit === true;
  if (!input.farmerId) throw bad("Pilih petani.", { farmerId: "Pilih petani." });
  const farmer = (() => { try { return assertActiveCompanion(d, u, input.farmerId); } catch (e) { if (e instanceof HttpError && e.status === 404) throw new HttpError(422, "FARMER_INVALID", "Petani tidak ditemukan atau Anda tidak berhak."); throw e; } })();
  assertDataCollectionConsent(d, input.farmerId);
  const form = formFromInput(input, farmer.full_name);
  const errs = submit ? validateActivityAll(form, 0, d.now(), false) : validateDraftMinimum(form, d.now());
  if (Object.keys(errs).length) throw bad("Laporan belum valid.", errs);
  relationCheck(d, input);
  return tx(d.db, () => {
    const id = uuid(); const now = d.now().toISOString();
    q.run(d.db, `INSERT INTO activity_reports(id,farmer_id,companion_id,type,date,start_time,end_time,title,description,province,regency,land_id,business_unit_id,commodity_id,cycle_id,lat,lng,accuracy_m,outcome,follow_up,status,version,content_hash,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'draft',1,?,?,?)`, id, input.farmerId, u.id, input.type, input.date, input.startTime, input.endTime, input.title, input.description, input.provinceName, input.regencyName,
      input.landParcelId, input.businessUnitId, input.commodityId, input.cycleId, input.coordinates?.lat ?? null, input.coordinates?.lng ?? null, input.coordinates?.accuracyM ?? null, input.outcome, input.followUp, contentHash(input), now, now);
    const r = getRow(d, id)!; const v = toView(d, r);
    history(d, r, u, "dibuat", "Draf laporan dibuat.", null, [], v);
    audit(d.db, u, "report.create", "activity_report", id, { farmerId: input.farmerId, type: input.type }, d.now());
    return v;
  });
}

export function updateDraft(d: Deps, user: User | null, id: string, body: Record<string, unknown>) {
  const u = writer(d, user);
  const cur = ownReport(d, u, id);
  if (editModeOf(cur.status) !== "draft") throw conflict("INVALID_TRANSITION", "Hanya draf yang dapat diubah langsung. Gunakan koreksi untuk laporan terkirim.");
  if (typeof body.expectedVersion !== "number") throw bad("expectedVersion wajib.");
  if (body.expectedVersion !== cur.version) throw conflict("VERSION_CONFLICT", "Laporan sudah berubah di tempat lain.", { serverVersion: cur.version });
  const patch = sanitizeInput((body.changes ?? {}) as Record<string, unknown>, true);
  if ("farmerId" in patch && patch.farmerId !== cur.farmer_id) throw bad("Petani tidak dapat diganti.", { farmerId: "Petani tidak dapat diganti." });
  const prev = toView(d, cur); const merged = { ...inputOf(prev), ...patch } as ActivityInput;
  const form = formFromInput(merged, prev.farmerName);
  const errs = validateDraftMinimum(form, d.now()); if (Object.keys(errs).length) throw bad("Draf belum valid.", errs);
  relationCheck(d, merged);
  return tx(d.db, () => {
    const { changes, summary } = diffReport(prev, form);
    if (summary.length === 0) return prev;
    applyInput(d, id, merged, cur.version + 1);
    const r = getRow(d, id)!; const v = toView(d, r);
    history(d, r, u, "diubah", `Draf diubah (${summary.length} field).`, null, summary, v);
    audit(d.db, u, "report.update_draft", "activity_report", id, { fields: Object.keys(changes) }, d.now());
    return v;
  });
}
function applyInput(d: Deps, id: string, i: ActivityInput, version: number) {
  q.run(d.db, `UPDATE activity_reports SET type=?,date=?,start_time=?,end_time=?,title=?,description=?,province=?,regency=?,land_id=?,business_unit_id=?,commodity_id=?,cycle_id=?,lat=?,lng=?,accuracy_m=?,outcome=?,follow_up=?,content_hash=?,version=?,updated_at=? WHERE id=?`,
    i.type, i.date, i.startTime, i.endTime, i.title, i.description, i.provinceName, i.regencyName, i.landParcelId, i.businessUnitId, i.commodityId, i.cycleId, i.coordinates?.lat ?? null, i.coordinates?.lng ?? null, i.coordinates?.accuracyM ?? null, i.outcome, i.followUp, contentHash(i), version, d.now().toISOString(), id);
}
const attCount = (d: Deps, id: string) => q.one<{ n: number }>(d.db, "SELECT COUNT(*) AS n FROM activity_attachments WHERE report_id = ?", id)!.n;

export function submitReport(d: Deps, user: User | null, id: string, body: Record<string, unknown>) {
  const u = writer(d, user);
  const cur = ownReport(d, u, id);
  if (!canSubmit(cur.status)) throw conflict("INVALID_TRANSITION", "Hanya draf yang dapat dikirim.");
  if (typeof body.expectedVersion !== "number") throw bad("expectedVersion wajib.");
  if (body.expectedVersion !== cur.version) throw conflict("VERSION_CONFLICT", "Laporan sudah berubah di tempat lain.", { serverVersion: cur.version });
  const prev = toView(d, cur);
  const errs = validateActivityAll(formFromInput(inputOf(prev), prev.farmerName), attCount(d, id), d.now(), false);
  if (Object.keys(errs).length) throw bad("Laporan belum lengkap untuk dikirim.", errs, errs.attachments ? "ATTACHMENT_REQUIRED" : "VALIDATION");
  assertFieldEvidence(d, { type: cur.type, landId: cur.land_id, lat: cur.lat, lng: cur.lng }, id);
  assertActiveCompanion(d, u, cur.farmer_id);
  relationCheck(d, inputOf(prev));
  return tx(d.db, () => {
    const now = d.now(); const n = (q.one<{ n: number }>(d.db, "SELECT COUNT(*) AS n FROM activity_reports WHERE report_number IS NOT NULL")?.n ?? 0) + 1;
    const number = `LAP-${now.getFullYear()}-${String(n).padStart(6, "0")}`;
    q.run(d.db, "UPDATE activity_reports SET status='submitted', review_status='pending', report_number=?, submitted_at=?, submitted_by=?, version=version+1, updated_at=? WHERE id=?", number, now.toISOString(), u.name, now.toISOString(), id);
    const r = getRow(d, id)!; const v = toView(d, r);
    history(d, r, u, "dikirim", "Laporan dikirim.", null, [], v);
    audit(d.db, u, "report.submit", "activity_report", id, { reportNumber: number }, d.now());
    return v;
  });
}

export function correctReport(d: Deps, user: User | null, id: string, body: Record<string, unknown>) {
  const u = writer(d, user);
  const cur = ownReport(d, u, id);
  if (editModeOf(cur.status) !== "correction") throw conflict("INVALID_TRANSITION", "Laporan ini tidak dapat dikoreksi.");
  if (lockedByApproval(d, id)) throw conflict("REPORT_LOCKED", "Laporan ini sudah memiliki reward yang disahkan. Koreksi harus melalui reviewer (reversal).");
  if (cur.review_status === "rejected") throw conflict("REPORT_LOCKED", "Laporan ini ditolak reviewer dan tidak dapat dikoreksi.");
  const reason = typeof body.reason === "string" ? body.reason : ""; const rerr = validateActivityReason(reason); if (rerr) throw bad(rerr, { reason: rerr });
  if (typeof body.expectedVersion !== "number") throw bad("expectedVersion wajib.");
  if (body.expectedVersion !== cur.version) throw conflict("VERSION_CONFLICT", "Laporan sudah berubah di tempat lain.", { serverVersion: cur.version });
  const patch = sanitizeInput((body.changes ?? {}) as Record<string, unknown>, true);
  if ("farmerId" in patch && patch.farmerId !== cur.farmer_id) throw bad("Petani tidak dapat diganti.", { farmerId: "Petani tidak dapat diganti." });
  const prev = toView(d, cur); const merged = { ...inputOf(prev), ...patch } as ActivityInput;
  const form = formFromInput(merged, prev.farmerName);
  const errs = validateActivityAll(form, attCount(d, id), d.now(), false); if (Object.keys(errs).length) throw bad("Koreksi belum valid.", errs);
  relationCheck(d, merged);
  if ("coordinates" in patch || "landParcelId" in patch || "type" in patch) assertFieldEvidence(d, { type: merged.type, landId: merged.landParcelId, lat: merged.coordinates?.lat ?? null, lng: merged.coordinates?.lng ?? null }, null);
  const { summary } = diffReport(prev, form);
  if (summary.length === 0) throw bad("Belum ada perubahan untuk dikoreksi.", { changes: "Belum ada perubahan untuk dikoreksi." });
  return tx(d.db, () => {
    applyInput(d, id, merged, cur.version + 1);
    q.run(d.db, "UPDATE activity_reports SET status='corrected', review_status='pending' WHERE id=?", id);
    const r = getRow(d, id)!; const v = toView(d, r);
    history(d, r, u, "dikoreksi", `Dikoreksi (${summary.length} field).`, reason.trim(), summary, v); // versi lama tetap ada di riwayat/snapshot
    audit(d.db, u, "report.correct", "activity_report", id, { reason: reason.trim(), fields: summary.map((s) => s.field) }, d.now());
    return v;
  });
}

export function markNeedsCorrection(d: Deps, user: User | null, id: string, body: Record<string, unknown>) {
  const u = require_(user, "review:report");
  const cur = getRow(d, id); if (!cur) throw notFound("Laporan");
  assertReviewScope(d, u, cur);
  if (!canMarkNeedsCorrection(cur.status)) throw conflict("INVALID_TRANSITION", "Status laporan tidak memungkinkan permintaan koreksi.");
  const reason = typeof body.reason === "string" ? body.reason : ""; const rerr = validateActivityReason(reason); if (rerr) throw bad(rerr, { reason: rerr });
  if (body.expectedVersion !== cur.version) throw conflict("VERSION_CONFLICT", "Laporan sudah berubah di tempat lain.", { serverVersion: cur.version });
  return tx(d.db, () => {
    q.run(d.db, "UPDATE activity_reports SET status='needs-correction', review_status='correction-requested', version=version+1, updated_at=? WHERE id=?", d.now().toISOString(), id);
    const r = getRow(d, id)!; const v = toView(d, r);
    history(d, r, u, "koreksi-diminta", "Laporan ditandai perlu koreksi.", reason.trim(), [], v);
    audit(d.db, u, "report.needs_correction", "activity_report", id, { reason: reason.trim() }, d.now());
    notify(d, [r.companion_id], { kind: "report.needs_correction", title: "Laporan perlu koreksi", body: `"${r.title}" — ${reason.trim()}`, link: `/ipit/dashboard/laporan/${id}`, entityType: "activity_report", entityId: id }, u.id);
    return v;
  });
}
export function archiveReport(d: Deps, user: User | null, id: string, body: Record<string, unknown>) {
  const u = require_(user, "review:report");
  const cur = getRow(d, id); if (!cur) throw notFound("Laporan");
  assertReviewScope(d, u, cur);
  if (!canArchive(cur.status)) throw conflict("INVALID_TRANSITION", "Status laporan tidak memungkinkan pengarsipan.");
  const reason = typeof body.reason === "string" ? body.reason : ""; const rerr = validateActivityReason(reason); if (rerr) throw bad(rerr, { reason: rerr });
  if (body.expectedVersion !== cur.version) throw conflict("VERSION_CONFLICT", "Laporan sudah berubah di tempat lain.", { serverVersion: cur.version });
  return tx(d.db, () => {
    q.run(d.db, "UPDATE activity_reports SET status='archived', version=version+1, updated_at=? WHERE id=?", d.now().toISOString(), id);
    const r = getRow(d, id)!; const v = toView(d, r);
    history(d, r, u, "diarsipkan", "Laporan diarsipkan.", reason.trim(), [], v);
    audit(d.db, u, "report.archive", "activity_report", id, { reason: reason.trim() }, d.now());
    return v;
  });
}

/** Cakupan peninjau: provinsi petani (super_admin semua). Pendamping tidak dapat meninjau. */
export function assertReviewScope(d: Deps, u: User, r: ReportRow) {
  if (u.role === "youth_companion") throw forbidden();
  const f = q.one<{ id: string; province: string }>(d.db, "SELECT id, province FROM farmers WHERE id = ?", r.farmer_id)!;
  if (!farmerInScope(d.db, u, f)) throw notFound("Laporan");
}
/** Akses baca: pendamping hanya laporannya sendiri; peran lain menurut cakupan wilayah. */
export function readableReport(d: Deps, user: User | null, id: string): ReportRow {
  const u = require_(user, "report:read");
  const r = getRow(d, id); if (!r) throw notFound("Laporan");
  if (u.role === "youth_companion") { if (r.companion_id !== u.id) throw notFound("Laporan"); }
  else assertReviewScope(d, u, r);
  return r;
}
export const getReport = (d: Deps, user: User | null, id: string) => toView(d, readableReport(d, user, id));
export function getHistory(d: Deps, user: User | null, id: string) {
  readableReport(d, user, id);
  return q.all<{ id: string; at: string; by_user: string; kind: string; summary: string; reason: string | null; version: number; changes_json: string }>(d.db, "SELECT * FROM activity_report_versions WHERE report_id = ? ORDER BY version DESC, at DESC", id)
    .map((h) => ({ id: h.id, at: h.at, by: h.by_user, kind: h.kind, summary: h.summary, reason: h.reason, version: h.version, changes: JSON.parse(h.changes_json) }));
}

export async function addAttachment(d: Deps, user: User | null, reportId: string, file: { data: Buffer; name: string; claimedMime: string; capture?: CaptureMeta | null }, attId: string) {
  const u = writer(d, user);
  const cur = ownReport(d, u, reportId);
  if (cur.status === "archived") throw conflict("ATTACHMENT_LOCKED", "Laporan diarsipkan; dokumentasi tidak dapat ditambah.");
  if (lockedByApproval(d, reportId)) throw conflict("REPORT_LOCKED", "Laporan sudah memiliki reward yang disahkan.");
  assertDataCollectionConsent(d, cur.farmer_id);
  if (!/^[0-9a-zA-Z-]{8,64}$/.test(attId)) throw bad("ID lampiran tidak valid.", { id: "ID lampiran tidak valid." });
  const existing = q.one<{ report_id: string }>(d.db, "SELECT report_id FROM activity_attachments WHERE id = ?", attId);
  if (existing) { if (existing.report_id === reportId) return toView(d, getRow(d, reportId)!); throw conflict("ATTACHMENT_INVALID", "ID lampiran sudah dipakai."); }
  if (attCount(d, reportId) >= MAX_ATTACHMENTS) throw new HttpError(422, "ATTACHMENT_INVALID", `Maksimal ${MAX_ATTACHMENTS} berkas dokumentasi per laporan.`);
  if (file.data.length === 0) throw new HttpError(422, "ATTACHMENT_INVALID", "Berkas kosong.");
  if (file.data.length > MAX_FILE_BYTES) throw new HttpError(422, "ATTACHMENT_INVALID", `Ukuran berkas melebihi ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
  const s = sniff(file.data);
  if (!s) throw new HttpError(422, "ATTACHMENT_INVALID", "Format berkas tidak didukung. Gunakan JPEG, PNG, atau PDF.");
  if (file.claimedMime && file.claimedMime !== s.mime) throw new HttpError(422, "ATTACHMENT_INVALID", "Isi berkas tidak sesuai dengan tipe yang dinyatakan.");
  const cap = file.capture ?? null;
  if (d.cfg.fieldChecks) assertCameraUpload(d, s.mime, file.data, cap);
  const sha = fileHash(file.data); const ph = await perceptualHash(file.data, s.mime);
  // Kunci memuat awalan hash isi: isi berbeda dengan ID sama tidak dapat menimpa objek milik rekaman lain.
  const key = `reports/${reportId}/${attId}-${sha.slice(0, 16)}`;
  await d.store.put(key, file.data, s.mime);
  const already = () => q.one<{ report_id: string }>(d.db, "SELECT report_id FROM activity_attachments WHERE id = ?", attId);
  const dropOrphan = async () => { const row = q.one<{ storage_key: string }>(d.db, "SELECT storage_key FROM activity_attachments WHERE id = ?", attId); if (!row || row.storage_key !== key) await d.store.delete(key); };
  try {
    const out = tx(d.db, () => {
      const won = already(); if (won) { if (won.report_id !== reportId) throw conflict("ATTACHMENT_INVALID", "ID lampiran sudah dipakai."); return toView(d, getRow(d, reportId)!); }
      // Syarat diperiksa ULANG di dalam transaksi: selama await (hash/penyimpanan) laporan bisa diarsipkan/dikunci reward,
      // persetujuan bisa dicabut, atau unggahan paralel bisa mengisi kuota (temuan audit 2026-12-04).
      const now_ = getRow(d, reportId)!;
      if (now_.status === "archived") throw conflict("ATTACHMENT_LOCKED", "Laporan diarsipkan; dokumentasi tidak dapat ditambah.");
      if (lockedByApproval(d, reportId)) throw conflict("REPORT_LOCKED", "Laporan sudah memiliki reward yang disahkan.");
      assertDataCollectionConsent(d, now_.farmer_id);
      if (attCount(d, reportId) >= MAX_ATTACHMENTS) throw new HttpError(422, "ATTACHMENT_INVALID", `Maksimal ${MAX_ATTACHMENTS} berkas dokumentasi per laporan.`); // balapan: permintaan lain dengan ID sama sudah menyimpan
      const safeName = file.name.replace(/[^\w.\- ()]/g, "_").slice(0, 120) || "berkas";
      q.run(d.db, "INSERT INTO activity_attachments(id,report_id,file_name,mime,size_bytes,sha256,phash,width,height,storage_key,uploaded_at,uploaded_by,captured_at,capture_source,capture_lat,capture_lng,capture_accuracy_m) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        attId, reportId, safeName, s.mime, file.data.length, sha, ph, s.width, s.height, key, d.now().toISOString(), u.id, cap?.capturedAt ?? (s.mime === "image/jpeg" ? exifCapturedAt(file.data) : null), cap ? "camera" : null, cap?.lat ?? null, cap?.lng ?? null, cap?.accuracyM ?? null);
      q.run(d.db, "UPDATE activity_reports SET version=version+1, updated_at=? WHERE id=?", d.now().toISOString(), reportId);
      const r = getRow(d, reportId)!; const v = toView(d, r);
      history(d, r, u, "dokumentasi", `Dokumentasi ditambahkan: ${safeName}.`, null, [{ field: "Dokumentasi", previous: "", next: safeName }], v);
      audit(d.db, u, "attachment.add", "activity_report", reportId, { attachmentId: attId, sha256: sha, mime: s.mime, size: file.data.length }, d.now());
      return v;
    });
    await dropOrphan(); // pihak yang kalah balapan (ID sama, isi beda) tidak meninggalkan objek yatim
    return out;
  } catch (e) { await dropOrphan(); throw e; }
}
export async function removeAttachment(d: Deps, user: User | null, reportId: string, attId: string) {
  const u = writer(d, user);
  const cur = ownReport(d, u, reportId);
  if (!canRemoveAttachment(cur.status)) throw conflict("ATTACHMENT_LOCKED", "Dokumentasi laporan terkirim tidak dapat dihapus.");
  const a = q.one<{ storage_key: string; file_name: string }>(d.db, "SELECT storage_key, file_name FROM activity_attachments WHERE id = ? AND report_id = ?", attId, reportId); if (!a) throw notFound("Dokumentasi");
  const v = tx(d.db, () => {
    q.run(d.db, "DELETE FROM activity_attachments WHERE id = ?", attId);
    q.run(d.db, "UPDATE activity_reports SET version=version+1, updated_at=? WHERE id=?", d.now().toISOString(), reportId);
    const r = getRow(d, reportId)!; const view = toView(d, r);
    history(d, r, u, "dokumentasi", `Dokumentasi dihapus dari draf: ${a.file_name}.`, null, [{ field: "Dokumentasi", previous: a.file_name, next: "" }], view);
    audit(d.db, u, "attachment.remove", "activity_report", reportId, { attachmentId: attId }, d.now());
    return view;
  });
  await d.store.delete(a.storage_key);
  return v;
}

/** Daftar dengan cakupan peran. counts dihitung pada filter selain status. */
export function searchReports(d: Deps, user: User | null, p: Partial<ActivitySearchParams>) {
  const u = require_(user, "report:read");
  const where: string[] = []; const params: unknown[] = [];
  if (u.role === "youth_companion") { where.push("r.companion_id = ?"); params.push(u.id); }
  else if (u.role !== "super_admin") { if (!u.province) where.push("1=0"); else { where.push("f.province = ?"); params.push(u.province); } }
  const qs = (p.query ?? "").trim().toLowerCase();
  if (qs) { where.push("(lower(r.id) LIKE ? OR lower(r.title) LIKE ? OR lower(f.full_name) LIKE ? OR lower(f.farmer_code) LIKE ? OR lower(c.name) LIKE ? OR lower(r.report_number) LIKE ?)"); const l = `%${qs}%`; params.push(l, l, l, l, l, l); }
  if (p.dateFrom) { where.push("r.date >= ?"); params.push(p.dateFrom); } if (p.dateTo) { where.push("r.date <= ?"); params.push(p.dateTo); }
  if (p.type) { where.push("r.type = ?"); params.push(p.type); }
  if (p.farmerId) { where.push("r.farmer_id = ?"); params.push(p.farmerId); }
  if (p.companionId) { where.push("r.companion_id = ?"); params.push(p.companionId); }
  if (p.province) { where.push("r.province = ?"); params.push(p.province); } if (p.regency) { where.push("r.regency = ?"); params.push(p.regency); }
  const base = `FROM activity_reports r JOIN farmers f ON f.id = r.farmer_id JOIN users c ON c.id = r.companion_id`;
  const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const cnt = q.all<{ status: ReportStatus; n: number }>(d.db, `SELECT r.status AS status, COUNT(*) AS n ${base} ${w} GROUP BY r.status`, ...params);
  const c = (s: ReportStatus) => cnt.find((x) => x.status === s)?.n ?? 0;
  const counts = { total: cnt.reduce((a, x) => a + x.n, 0), draft: c("draft"), submitted: c("submitted"), needsCorrection: c("needs-correction"), corrected: c("corrected"), archived: c("archived") };
  const w2 = p.status ? `${w ? w + " AND" : "WHERE"} r.status = ?` : w; const params2 = p.status ? [...params, p.status] : params;
  const total = q.one<{ n: number }>(d.db, `SELECT COUNT(*) AS n ${base} ${w2}`, ...params2)!.n;
  const sortCol = { date: "r.date", title: "lower(r.title)", status: "r.status", updatedAt: "r.updated_at" }[p.sortKey ?? "date"] ?? "r.date";
  const dir = p.sortDir === "asc" ? "ASC" : "DESC";
  const size = Math.min(50, Math.max(1, p.pageSize ?? 5)); const page = Math.max(1, p.page ?? 1);
  const rows = q.all<ReportRow>(d.db, `SELECT r.* ${base} ${w2} ORDER BY ${sortCol} ${dir}, r.id LIMIT ? OFFSET ?`, ...params2, size, (page - 1) * size);
  const items = rows.map((r) => { const v = toView(d, r); return { id: v.id, reportNumber: v.reportNumber, farmerId: v.farmerId, farmerName: v.farmerName, farmerNationalId: v.farmerNationalId, companion: v.companion, type: v.type, date: v.date, title: v.title, provinceName: v.provinceName, regencyName: v.regencyName, status: v.status, updatedAt: v.updatedAt, attachmentCount: v.attachments.length, reviewStatus: v.reviewStatus }; });
  const facetBase = `FROM activity_reports r JOIN farmers f ON f.id = r.farmer_id JOIN users c ON c.id = r.companion_id ${where.filter((x) => x.startsWith("r.companion_id =") || x.startsWith("f.province =") || x === "1=0").length ? "WHERE " + where.filter((x) => x.startsWith("r.companion_id =") || x.startsWith("f.province =") || x === "1=0").join(" AND ") : ""}`;
  const fp = params.slice(0, where.filter((x) => x.startsWith("r.companion_id =") || x.startsWith("f.province =")).length);
  return {
    items, total, page, pageSize: size, counts,
    facets: {
      provinces: q.all<{ v: string }>(d.db, `SELECT DISTINCT r.province AS v ${facetBase} ORDER BY v`, ...fp).map((x) => x.v).filter(Boolean),
      regencies: q.all<{ v: string }>(d.db, `SELECT DISTINCT r.regency AS v ${facetBase} ORDER BY v`, ...fp).map((x) => x.v).filter(Boolean),
      companions: q.all<{ id: string; name: string }>(d.db, `SELECT DISTINCT c.id AS id, c.name AS name ${facetBase} ORDER BY name`, ...fp),
    },
  };
}
export function byFarmer(d: Deps, user: User | null, farmerId: string) {
  const u = require_(user, "report:read"); getFarmerScoped(d.db, u, farmerId);
  return searchReports(d, user, { farmerId, pageSize: 50, sortKey: "date", sortDir: "desc" }).items;
}
export function byMe(d: Deps, user: User | null) { return searchReports(d, require_(user, "report:write"), { pageSize: 50 }).items; }
function scopeParts(u: User): { where: string[]; params: unknown[] } {
  if (u.role === "youth_companion") return { where: ["r.companion_id = ?"], params: [u.id] };
  if (u.role === "super_admin") return { where: [], params: [] };
  return u.province ? { where: ["f.province = ?"], params: [u.province] } : { where: ["1=0"], params: [] };
}
/** Ringkasan nyata dari DB (kontrak ActivitySummary 03E). */
export function summaryReports(d: Deps, user: User | null, from: string | null, to: string | null) {
  const u = require_(user, "report:read"); const sc = scopeParts(u); const where = [...sc.where]; const params = [...sc.params];
  if (from) { where.push("r.date >= ?"); params.push(from); } if (to) { where.push("r.date <= ?"); params.push(to); }
  const w = where.length ? `WHERE ${where.join(" AND ")}` : ""; const base = `FROM activity_reports r JOIN farmers f ON f.id = r.farmer_id ${w}`;
  const cnt = q.all<{ s: ReportStatus; n: number }>(d.db, `SELECT r.status AS s, COUNT(*) AS n ${base} GROUP BY r.status`, ...params); const c = (s: ReportStatus) => cnt.find((x) => x.s === s)?.n ?? 0;
  return {
    counts: { total: cnt.reduce((a, x) => a + x.n, 0), draft: c("draft"), submitted: c("submitted"), needsCorrection: c("needs-correction"), corrected: c("corrected"), archived: c("archived") },
    byType: q.all<{ type: string; count: number }>(d.db, `SELECT r.type AS type, COUNT(*) AS count ${base} GROUP BY r.type ORDER BY count DESC, r.type`, ...params),
    recent: searchReports(d, user, { dateFrom: from ?? "", dateTo: to ?? "", pageSize: 5, page: 1, sortKey: "date", sortDir: "desc" }).items,
    perFarmer: q.all<{ farmerId: string; farmerName: string; count: number }>(d.db, `SELECT f.id AS farmerId, f.full_name AS farmerName, COUNT(*) AS count ${base} GROUP BY f.id ORDER BY count DESC, f.full_name LIMIT 5`, ...params),
    perUnit: q.all<{ businessUnitId: string; unitName: string; count: number }>(d.db, `SELECT b.id AS businessUnitId, b.name AS unitName, COUNT(*) AS count FROM activity_reports r JOIN farmers f ON f.id = r.farmer_id JOIN business_units b ON b.id = r.business_unit_id ${w} GROUP BY b.id ORDER BY count DESC LIMIT 5`, ...params),
    from, to,
  };
}
/** Validasi tanpa menyimpan (dipakai tombol "periksa" klien). Melempar 422/403 bila tidak valid. */
export function validateInput(d: Deps, user: User | null, body: Record<string, unknown>) {
  const u = writer(d, user);
  const input = sanitizeInput(body, false) as ActivityInput;
  if (!input.farmerId) throw bad("Pilih petani.", { farmerId: "Pilih petani." });
  const farmer = (() => { try { return assertActiveCompanion(d, u, input.farmerId); } catch (e) { if (e instanceof HttpError && e.status === 404) throw new HttpError(422, "FARMER_INVALID", "Petani tidak ditemukan atau Anda tidak berhak."); throw e; } })();
  assertDataCollectionConsent(d, input.farmerId);
  const errs = validateDraftMinimum(formFromInput(input, farmer.full_name), d.now()); if (Object.keys(errs).length) throw bad("Laporan belum valid.", errs);
  relationCheck(d, input);
  return { valid: true };
}
export { validateDocumentation };
