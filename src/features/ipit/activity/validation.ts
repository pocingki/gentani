import {
  ALLOWED_EXT_LABEL, ALLOWED_MIME, DESCRIPTION_MAX, DESCRIPTION_MIN, FOLLOWUP_MAX, GPS_WARN_ACCURACY_M, MAX_ATTACHMENTS, MAX_FILE_BYTES, OUTCOME_MAX,
  REASON_MIN, TITLE_MAX, TITLE_MIN, fieldEvidence, getActivityType, needsLandGeofence,
} from "@/config/activity";
import type { BusinessUnit } from "@/features/ipit/business/types";
import { isIsoDate, parseNumber, todayIso } from "@/features/ipit/business/validation";
import type { FieldErrors } from "@/features/ipit/types";
import { normalizeRelations, relationNeed } from "./rules";
import type { ActivityFormValues, ActivityInput } from "./types";

const blank = (s: string) => s.trim() === "";

export const emptyActivityForm: ActivityFormValues = {
  farmerId: "", farmerName: "", type: "", date: "", startTime: "", endTime: "", title: "", description: "", provinceName: "", regencyName: "",
  landParcelId: "", businessUnitId: "", commodityId: "", cycleId: "", lat: "", lng: "", accuracyM: "", outcome: "", followUp: "",
};

const isTime = (s: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

/** Langkah 0: identitas aktivitas (tipe, tanggal, waktu, judul). */
export function validateActivityIdentity(v: ActivityFormValues, now: Date = new Date()): FieldErrors {
  const e: FieldErrors = {};
  if (blank(v.type)) e.type = "Pilih tipe aktivitas.";
  else if (!getActivityType(v.type)) e.type = "Tipe aktivitas tidak dikenali.";
  if (blank(v.date)) e.date = "Tanggal aktivitas wajib diisi.";
  else if (!isIsoDate(v.date)) e.date = "Tanggal tidak valid.";
  else if (v.date > todayIso(now)) e.date = "Tanggal aktivitas tidak boleh di masa depan.";
  if (!blank(v.startTime) && !isTime(v.startTime)) e.startTime = "Jam mulai tidak valid (format 24 jam, mis. 08:30).";
  if (!blank(v.endTime) && !isTime(v.endTime)) e.endTime = "Jam selesai tidak valid (format 24 jam, mis. 10:00).";
  if (!blank(v.endTime) && blank(v.startTime) && !e.endTime) e.startTime = "Isi jam mulai bila jam selesai diisi.";
  if (!e.startTime && !e.endTime && !blank(v.startTime) && !blank(v.endTime) && v.endTime < v.startTime) e.endTime = "Jam selesai tidak boleh sebelum jam mulai.";
  const t = v.title.trim();
  if (t.length < TITLE_MIN) e.title = `Judul aktivitas wajib diisi (minimal ${TITLE_MIN} karakter).`;
  else if (t.length > TITLE_MAX) e.title = `Judul maksimal ${TITLE_MAX} karakter.`;
  return e;
}

/** Langkah 1: petani dan relasi (kewajiban relasi mengikuti tipe aktivitas). */
/**
 * `ev` = aturan BUKTI LAPANGAN (lahan wajib untuk aktivitas di lahan, lokasi GPS wajib, foto kamera wajib). Bawaan aktif di aplikasi;
 * server memanggil dengan ev=false karena memeriksanya sendiri (assertFieldEvidence) dengan kode galat khusus dan geofence poligon.
 */
export function validateActivityRelations(v: ActivityFormValues, ev = true): FieldErrors {
  const e: FieldErrors = {};
  if (blank(v.farmerId)) e.farmerId = "Pilih petani terlebih dahulu.";
  const cfg = getActivityType(v.type);
  if (cfg) {
    const n = normalizeRelations({ type: v.type, landParcelId: v.landParcelId || null, businessUnitId: v.businessUnitId || null, commodityId: v.commodityId || null, cycleId: v.cycleId || null });
    if ((relationNeed(cfg, "land") === "required" || (ev && needsLandGeofence(v.type))) && !n.landParcelId) e.landParcelId = `Aktivitas "${cfg.label}" wajib dihubungkan ke lahan.`;
    if (relationNeed(cfg, "unit") === "required" && !n.businessUnitId) e.businessUnitId = `Aktivitas "${cfg.label}" wajib dihubungkan ke unit usaha.`;
    if (relationNeed(cfg, "commodity") === "required" && !n.commodityId) e.commodityId = `Aktivitas "${cfg.label}" wajib dihubungkan ke komoditas.`;
    if (relationNeed(cfg, "cycle") === "required" && !n.cycleId) e.cycleId = `Aktivitas "${cfg.label}" wajib dihubungkan ke siklus produksi.`;
  }
  if (!blank(v.cycleId) && blank(v.commodityId)) e.cycleId = "Pilih komoditas sebelum memilih siklus produksi.";
  if (!blank(v.commodityId) && blank(v.businessUnitId)) e.commodityId = "Pilih unit usaha sebelum memilih komoditas.";
  return e;
}

/** Langkah 2: detail (deskripsi, lokasi, GPS wajib bila ev). */
export function validateActivityDetail(v: ActivityFormValues, ev = true): FieldErrors {
  const e: FieldErrors = {};
  const d = v.description.trim();
  if (d.length < DESCRIPTION_MIN) e.description = `Deskripsi kegiatan wajib diisi (minimal ${DESCRIPTION_MIN} karakter).`;
  else if (d.length > DESCRIPTION_MAX) e.description = `Deskripsi maksimal ${DESCRIPTION_MAX} karakter.`;
  if (blank(v.provinceName)) e.provinceName = "Provinsi lokasi aktivitas wajib diisi.";
  if (blank(v.regencyName)) e.regencyName = "Kabupaten/kota lokasi aktivitas wajib diisi.";
  const hasLat = !blank(v.lat), hasLng = !blank(v.lng);
  if (ev && !hasLat && !hasLng) e.lat = "Lokasi GPS wajib. Tekan \"Ambil lokasi saat ini\" saat berada di lokasi kegiatan.";
  if (hasLat !== hasLng) { if (!hasLat) e.lat = "Isi lintang bila bujur diisi."; else e.lng = "Isi bujur bila lintang diisi."; }
  if (hasLat) { const n = Number(v.lat.trim().replace(",", ".")); if (!Number.isFinite(n) || n < -90 || n > 90) e.lat = "Lintang harus antara -90 dan 90."; }
  if (hasLng) { const n = Number(v.lng.trim().replace(",", ".")); if (!Number.isFinite(n) || n < -180 || n > 180) e.lng = "Bujur harus antara -180 dan 180."; }
  if (!blank(v.accuracyM) && parseNumber(v.accuracyM) === null) e.accuracyM = "Akurasi harus berupa angka (meter).";
  return e;
}

/** Langkah 4: hasil dan tindak lanjut (opsional, hanya batas panjang). */
export function validateActivityOutcome(v: ActivityFormValues): FieldErrors {
  const e: FieldErrors = {};
  if (v.outcome.trim().length > OUTCOME_MAX) e.outcome = `Hasil kegiatan maksimal ${OUTCOME_MAX} karakter.`;
  if (v.followUp.trim().length > FOLLOWUP_MAX) e.followUp = `Tindak lanjut maksimal ${FOLLOWUP_MAX} karakter.`;
  return e;
}

export const gpsAccuracyWarning = (accuracyM: number | null) =>
  accuracyM !== null && accuracyM > GPS_WARN_ACCURACY_M ? `Akurasi GPS sekitar ${Math.round(accuracyM)} m (di atas ${GPS_WARN_ACCURACY_M} m). Lokasi tetap dapat disimpan, tetapi kurang tepat.` : null;

export type FileLike = { name: string; type: string; size: number };
/** Validasi satu berkas dokumentasi (tipe dan ukuran) terhadap berkas yang sudah ada. */
export function validateAttachmentFile(f: FileLike, existingCount: number): string | null {
  if (existingCount >= MAX_ATTACHMENTS) return `Maksimal ${MAX_ATTACHMENTS} berkas dokumentasi per laporan.`;
  if (!(ALLOWED_MIME as readonly string[]).includes(f.type)) return `Format "${f.name}" tidak didukung. Gunakan ${ALLOWED_EXT_LABEL}.`;
  if (f.size <= 0) return `Berkas "${f.name}" kosong.`;
  if (f.size > MAX_FILE_BYTES) return `Ukuran "${f.name}" melebihi ${Math.round(MAX_FILE_BYTES / 1024 / 1024)} MB.`;
  return null;
}
/** Dokumentasi wajib menurut tipe aktivitas. */
export function validateDocumentation(typeValue: string, attachmentCount: number, ev = true): FieldErrors {
  const cfg = getActivityType(typeValue);
  if (ev && attachmentCount < fieldEvidence.minCameraPhotos) return { attachments: `Wajib minimal ${fieldEvidence.minCameraPhotos} foto yang diambil langsung dengan kamera aplikasi.` };
  if (cfg?.documentation === "required" && attachmentCount < 1) return { attachments: `Aktivitas "${cfg.label}" wajib menyertakan minimal satu dokumentasi (foto atau PDF).` };
  return {};
}

export function validateActivityStep(step: number, v: ActivityFormValues, attachmentCount: number, now: Date = new Date(), ev = true): FieldErrors {
  if (step === 0) return validateActivityIdentity(v, now);
  if (step === 1) return validateActivityRelations(v, ev);
  if (step === 2) return validateActivityDetail(v, ev);
  if (step === 3) return validateDocumentation(v.type, attachmentCount, ev);
  if (step === 4) return validateActivityOutcome(v);
  return {};
}
export function firstInvalidActivityStep(v: ActivityFormValues, attachmentCount: number, now: Date = new Date(), ev = true): number {
  for (let s = 0; s < 5; s++) if (Object.keys(validateActivityStep(s, v, attachmentCount, now, ev)).length) return s;
  return -1;
}
/** Seluruh validasi bentuk untuk submit. Untuk draf hanya syarat minimum (lihat validateDraftMinimum). */
export const validateActivityAll = (v: ActivityFormValues, attachmentCount: number, now: Date = new Date(), ev = true): FieldErrors => {
  let all: FieldErrors = {};
  for (let s = 0; s < 5; s++) all = { ...all, ...validateActivityStep(s, v, attachmentCount, now, ev) };
  return all;
};
/** Draf boleh disimpan dengan isian sebagian; yang tetap wajib: petani dan tanggal/tipe yang bila diisi harus valid. */
export function validateDraftMinimum(v: ActivityFormValues, now: Date = new Date()): FieldErrors {
  const e: FieldErrors = {};
  if (blank(v.farmerId)) e.farmerId = "Pilih petani sebelum menyimpan draf.";
  if (!blank(v.date)) { if (!isIsoDate(v.date)) e.date = "Tanggal tidak valid."; else if (v.date > todayIso(now)) e.date = "Tanggal aktivitas tidak boleh di masa depan."; }
  if (!blank(v.type) && !getActivityType(v.type)) e.type = "Tipe aktivitas tidak dikenali.";
  if (!blank(v.startTime) && !isTime(v.startTime)) e.startTime = "Jam mulai tidak valid.";
  if (!blank(v.endTime) && !isTime(v.endTime)) e.endTime = "Jam selesai tidak valid.";
  if (!e.startTime && !e.endTime && !blank(v.startTime) && !blank(v.endTime) && v.endTime < v.startTime) e.endTime = "Jam selesai tidak boleh sebelum jam mulai.";
  return e;
}

export const validateActivityReason = (reason: string): string | null =>
  reason.trim().length < REASON_MIN ? `Alasan wajib diisi (minimal ${REASON_MIN} karakter).` : null;

export function buildActivityInput(v: ActivityFormValues): ActivityInput {
  const hasCoord = !blank(v.lat) && !blank(v.lng);
  const rel = normalizeRelations({ type: v.type, landParcelId: v.landParcelId || null, businessUnitId: v.businessUnitId || null, commodityId: v.commodityId || null, cycleId: v.cycleId || null });
  return {
    farmerId: v.farmerId, date: v.date, startTime: v.startTime.trim(), endTime: v.endTime.trim(), title: v.title.trim(), description: v.description.trim(),
    provinceName: v.provinceName.trim(), regencyName: v.regencyName.trim(), ...rel, type: v.type,
    coordinates: hasCoord ? { lat: Number(v.lat.trim().replace(",", ".")), lng: Number(v.lng.trim().replace(",", ".")), accuracyM: blank(v.accuracyM) ? null : parseNumber(v.accuracyM) } : null,
    outcome: v.outcome.trim(), followUp: v.followUp.trim(),
  };
}

/**
 * Konsistensi relasi terhadap data yang diketahui. Murni (tanpa I/O) agar dapat dipakai uji dan pra-pemeriksaan klien (server menegakkan aturan yang sama).
 * Server tetap wajib memvalidasi ulang dengan data otoritatif.
 */
export type RelationContext = {
  farmerId: string;
  /** farmerId pemilik lahan terpilih; null/undefined bila lahan tidak ditemukan. */
  landOwnerId?: string | null;
  landChecked: boolean;
  unit?: Pick<BusinessUnit, "id" | "farmerId" | "commodities" | "cycles"> | null;
  unitChecked: boolean;
};
export type RelationIssue = { code: "LAND_INVALID" | "UNIT_INVALID" | "COMMODITY_INVALID" | "CYCLE_INVALID"; field: string; message: string };
export function checkRelations(input: Pick<ActivityInput, "landParcelId" | "businessUnitId" | "commodityId" | "cycleId">, ctx: RelationContext): RelationIssue | null {
  if (input.landParcelId) {
    if (ctx.landChecked && (ctx.landOwnerId === null || ctx.landOwnerId === undefined)) return { code: "LAND_INVALID", field: "landParcelId", message: "Lahan tidak ditemukan. Pilih lahan yang sudah terdaftar." };
    if (ctx.landChecked && ctx.landOwnerId !== ctx.farmerId) return { code: "LAND_INVALID", field: "landParcelId", message: "Lahan ini bukan milik petani yang dipilih." };
  }
  if (input.businessUnitId) {
    if (ctx.unitChecked && !ctx.unit) return { code: "UNIT_INVALID", field: "businessUnitId", message: "Unit usaha tidak ditemukan." };
    if (ctx.unit && ctx.unit.farmerId !== ctx.farmerId) return { code: "UNIT_INVALID", field: "businessUnitId", message: "Unit usaha ini bukan milik petani yang dipilih." };
  }
  if (input.commodityId) {
    if (!input.businessUnitId) return { code: "COMMODITY_INVALID", field: "commodityId", message: "Komoditas harus dipilih dari unit usaha yang dipilih." };
    if (ctx.unit && !ctx.unit.commodities.some((c) => c.id === input.commodityId)) return { code: "COMMODITY_INVALID", field: "commodityId", message: "Komoditas tidak terdaftar pada unit usaha yang dipilih." };
  }
  if (input.cycleId) {
    if (!input.commodityId) return { code: "CYCLE_INVALID", field: "cycleId", message: "Siklus produksi harus dipilih dari komoditas yang dipilih." };
    if (ctx.unit) {
      const cy = ctx.unit.cycles.find((c) => c.id === input.cycleId);
      if (!cy || cy.commodityId !== input.commodityId) return { code: "CYCLE_INVALID", field: "cycleId", message: "Siklus produksi tidak sesuai dengan komoditas yang dipilih." };
    }
  }
  return null;
}
