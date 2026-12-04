import { FUTURE_START_YEARS, MIN_START_YEAR, commodityCategories, operationalOptions, sectorOptions } from "@/config/business";
import type { FieldErrors } from "@/features/ipit/types";
import { canTransition, needsActualEnd } from "./rules";
import type {
  BusinessCommodity, BusinessCreateInput, BusinessFormValues, BusinessUnit, CommodityInput, CycleInput, CycleStatusInput, ProductionCycle,
} from "./types";

export const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
const isBlank = (s: string) => s.trim() === "";

/** Angka desimal ketat; menerima koma sebagai pemisah desimal. null = bukan angka. */
export function parseNumber(s: string): number | null {
  const t = s.trim().replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}
export function isIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
export { todayIso, FIELD_UTC_OFFSET_H } from "@/lib/field-date";

export const emptyBusinessForm: BusinessFormValues = {
  farmerId: "", farmerName: "", name: "", description: "", sector: "", businessType: "", startYear: "", operationalStatus: "aktif",
  provinceName: "", regencyName: "", districtName: "", villageName: "", address: "", lat: "", lng: "",
  inputs: "", infrastructure: "", equipment: "", conditionNotes: "", productionCapacity: "", productionCapacityUnit: "", notes: "", landParcelIds: [],
};

export function validateUnitBasics(v: BusinessFormValues, now: Date = new Date()): FieldErrors {
  const e: FieldErrors = {};
  if (isBlank(v.farmerId)) e.farmerId = "Pilih petani pemilik atau pengelola unit usaha.";
  if (v.name.trim().length < 3) e.name = "Nama unit usaha wajib diisi (minimal 3 karakter).";
  else if (v.name.trim().length > 120) e.name = "Nama unit usaha maksimal 120 karakter.";
  if (!sectorOptions.some((o) => o.value === v.sector)) e.sector = "Pilih sektor usaha.";
  if (isBlank(v.businessType)) e.businessType = "Jenis kegiatan usaha wajib diisi, misalnya: budidaya, pembibitan, penggilingan.";
  if (!operationalOptions.some((o) => o.value === v.operationalStatus)) e.operationalStatus = "Pilih status operasional.";
  const y = v.startYear.trim();
  if (y === "") e.startYear = "Tahun mulai usaha wajib diisi.";
  else if (!/^\d{4}$/.test(y)) e.startYear = "Tahun harus 4 digit, misalnya: 2021.";
  else {
    const n = Number(y);
    const max = now.getFullYear() + (v.operationalStatus === "belum-beroperasi" ? FUTURE_START_YEARS : 0);
    if (n < MIN_START_YEAR) e.startYear = `Tahun mulai tidak boleh sebelum ${MIN_START_YEAR}.`;
    else if (n > max) e.startYear = v.operationalStatus === "belum-beroperasi" ? `Tahun mulai maksimal ${max}.` : `Tahun mulai tidak boleh melebihi tahun ini (${max}). Pilih "Belum beroperasi" bila usaha belum berjalan.`;
  }
  if (v.description.length > 1000) e.description = "Deskripsi maksimal 1000 karakter.";
  return e;
}

export function validateUnitLocation(v: BusinessFormValues): FieldErrors {
  const e: FieldErrors = {};
  if (isBlank(v.provinceName)) e.provinceName = "Provinsi wajib diisi.";
  if (isBlank(v.regencyName)) e.regencyName = "Kabupaten/kota wajib diisi.";
  const hasLat = !isBlank(v.lat), hasLng = !isBlank(v.lng);
  if (hasLat !== hasLng) { if (!hasLat) e.lat = "Isi lintang bila bujur diisi."; if (!hasLng) e.lng = "Isi bujur bila lintang diisi."; }
  if (hasLat && hasLng) {
    const la = Number(v.lat.trim().replace(",", ".")), lo = Number(v.lng.trim().replace(",", "."));
    if (!Number.isFinite(la) || la < -90 || la > 90) e.lat = "Lintang harus berupa angka antara −90 dan 90.";
    if (!Number.isFinite(lo) || lo < -180 || lo > 180) e.lng = "Bujur harus berupa angka antara −180 dan 180.";
  }
  return e;
}

export function validateUnitInfra(v: BusinessFormValues): FieldErrors {
  const e: FieldErrors = {};
  if (!isBlank(v.productionCapacity)) {
    const n = parseNumber(v.productionCapacity);
    if (n === null) e.productionCapacity = "Kapasitas harus berupa angka positif, misalnya: 500 atau 2,5.";
    else if (n <= 0) e.productionCapacity = "Kapasitas harus lebih besar dari 0.";
    if (isBlank(v.productionCapacityUnit)) e.productionCapacityUnit = "Satuan kapasitas wajib diisi bila kapasitas diisi.";
  } else if (!isBlank(v.productionCapacityUnit)) {
    // satuan tanpa angka tidak berbahaya; tidak dipaksa
  }
  return e;
}

export function validateUnitStep(step: number, v: BusinessFormValues, now: Date = new Date()): FieldErrors {
  if (step === 0) return validateUnitBasics(v, now);
  if (step === 1) return validateUnitLocation(v);
  if (step === 2) return validateUnitInfra(v);
  return {};
}
export function firstInvalidUnitStep(v: BusinessFormValues, now: Date = new Date()): number {
  for (let s = 0; s < 3; s++) if (Object.keys(validateUnitStep(s, v, now)).length) return s;
  return -1;
}

export function buildBusinessCreateInput(v: BusinessFormValues): BusinessCreateInput {
  const hasCoord = !isBlank(v.lat) && !isBlank(v.lng);
  return {
    farmerId: v.farmerId, name: v.name.trim(), description: v.description.trim(), sector: v.sector as BusinessCreateInput["sector"], businessType: v.businessType.trim(),
    startYear: Number(v.startYear.trim()), operationalStatus: v.operationalStatus as BusinessCreateInput["operationalStatus"],
    location: { provinceName: v.provinceName.trim(), regencyName: v.regencyName.trim(), districtName: v.districtName.trim(), villageName: v.villageName.trim(), address: v.address.trim() },
    coordinates: hasCoord ? { lat: Number(v.lat.trim().replace(",", ".")), lng: Number(v.lng.trim().replace(",", ".")) } : null,
    infrastructure: { inputs: v.inputs.trim(), infrastructure: v.infrastructure.trim(), equipment: v.equipment.trim(), conditionNotes: v.conditionNotes.trim() },
    productionCapacity: isBlank(v.productionCapacity) ? null : parseNumber(v.productionCapacity),
    productionCapacityUnit: isBlank(v.productionCapacity) ? "" : v.productionCapacityUnit.trim(), notes: v.notes.trim(), landParcelIds: [...new Set(v.landParcelIds)],
  };
}

export function validateCommodity(i: CommodityInput, existing: BusinessCommodity[], selfId?: string): FieldErrors {
  const e: FieldErrors = {};
  if (i.name.trim().length < 2) e.name = "Nama komoditas wajib diisi (minimal 2 karakter).";
  if (!commodityCategories.some((c) => c[0] === i.category)) e.category = "Pilih kategori komoditas.";
  if (isBlank(i.productionUnit)) e.productionUnit = "Satuan produksi wajib diisi, misalnya: kg, ekor.";
  if (!e.name && existing.some((c) => c.id !== selfId && norm(c.name) === norm(i.name) && norm(c.variety) === norm(i.variety)))
    e.name = "Komoditas dengan nama dan varietas yang sama sudah ada pada unit ini.";
  return e;
}

export type CycleFormValues = {
  commodityId: string; label: string; startDate: string; estimatedEndDate: string; quantity: string; unit: string; targetProduction: string; targetUnit: string; notes: string;
};
export function validateCycle(v: CycleFormValues, unit: Pick<BusinessUnit, "commodities" | "cycles">, selfId?: string): FieldErrors {
  const e: FieldErrors = {};
  if (!unit.commodities.some((c) => c.id === v.commodityId)) e.commodityId = "Pilih komoditas milik unit usaha ini.";
  if (v.label.trim().length < 2) e.label = "Label siklus wajib diisi, misalnya: Musim tanam 1.";
  else if (!e.commodityId && unit.cycles.some((c) => c.id !== selfId && c.commodityId === v.commodityId && norm(c.label) === norm(v.label))) e.label = "Label siklus ini sudah dipakai untuk komoditas yang sama.";
  if (!isIsoDate(v.startDate)) e.startDate = "Tanggal mulai wajib diisi dengan format yang benar.";
  if (!isBlank(v.estimatedEndDate)) {
    if (!isIsoDate(v.estimatedEndDate)) e.estimatedEndDate = "Format tanggal perkiraan selesai tidak valid.";
    else if (isIsoDate(v.startDate) && v.estimatedEndDate < v.startDate) e.estimatedEndDate = "Perkiraan selesai tidak boleh sebelum tanggal mulai.";
  }
  for (const [key, val, unitKey, label] of [["quantity", v.quantity, "unit", "Luas/jumlah"], ["targetProduction", v.targetProduction, "targetUnit", "Target produksi"]] as const) {
    if (!isBlank(val)) {
      const n = parseNumber(val);
      if (n === null) e[key] = `${label} harus berupa angka (≥ 0).`;
      const u = unitKey === "unit" ? v.unit : v.targetUnit;
      if (isBlank(u)) e[unitKey] = `Satuan wajib diisi bila ${label.toLowerCase()} diisi.`;
    }
  }
  return e;
}
export function buildCycleInput(v: CycleFormValues): CycleInput {
  return {
    commodityId: v.commodityId, label: v.label.trim(), startDate: v.startDate, estimatedEndDate: isBlank(v.estimatedEndDate) ? null : v.estimatedEndDate,
    quantity: isBlank(v.quantity) ? null : parseNumber(v.quantity), unit: v.unit.trim(),
    targetProduction: isBlank(v.targetProduction) ? null : parseNumber(v.targetProduction), targetUnit: v.targetUnit.trim(), notes: v.notes.trim(),
  };
}

export function validateCycleStatusChange(c: Pick<ProductionCycle, "status" | "startDate">, i: CycleStatusInput, today: string): FieldErrors {
  const e: FieldErrors = {};
  if (!canTransition(c.status, i.status)) { e.status = "Perubahan status ini tidak diizinkan dari status saat ini."; return e; }
  if (needsActualEnd(i.status)) {
    if (!i.actualEndDate || !isIsoDate(i.actualEndDate)) e.actualEndDate = "Tanggal selesai aktual wajib diisi.";
    else if (i.actualEndDate < c.startDate) e.actualEndDate = "Tanggal selesai tidak boleh sebelum tanggal mulai.";
    else if (i.actualEndDate > today) e.actualEndDate = "Tanggal selesai aktual tidak boleh di masa depan.";
  } else if (i.actualEndDate) e.actualEndDate = "Tanggal selesai aktual hanya untuk status Selesai atau Gagal.";
  if (i.status === "dibatalkan" && i.note.trim().length < 5) e.note = "Alasan pembatalan wajib diisi (minimal 5 karakter).";
  return e;
}

export function validateCycleDates(startDate: string, endDate: string | null): string | null {
  if (!isIsoDate(startDate)) return "Tanggal mulai tidak valid.";
  if (endDate && (!isIsoDate(endDate) || endDate < startDate)) return "Tanggal selesai tidak boleh sebelum tanggal mulai.";
  return null;
}
