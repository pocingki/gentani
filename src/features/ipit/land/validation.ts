import { photoConfig } from "@/config/land";
import type { FieldErrors, LandFormValues, LandCreateInput } from "./types";

export const emptyLandForm: LandFormValues = {
  farmerId: "", farmerName: "", name: "", provinceName: "", regencyName: "", districtName: "", villageName: "", detail: "",
  usages: [], mainUsage: "", commodity: "", tenure: "", tenureNote: "", hasFormalTitle: "", accessConditions: "", notes: "",
};
const filled = (s: string) => s.trim().length > 0;

export function validateLandBasics(v: LandFormValues): FieldErrors {
  const e: FieldErrors = {};
  if (!filled(v.farmerId)) e.farmerId = "Pilih petani pemilik/pengelola lahan.";
  if (!filled(v.name)) e.name = "Nama atau label lahan wajib diisi.";
  else if (v.name.trim().length > 80) e.name = "Nama lahan maksimal 80 karakter.";
  if (v.usages.length === 0) e.usages = "Pilih minimal satu jenis penggunaan lahan.";
  if (v.usages.length > 1 && !(v.mainUsage && v.usages.includes(v.mainUsage))) e.mainUsage = "Pilih penggunaan utama.";
  return e;
}
export function validateLandLocation(v: LandFormValues): FieldErrors {
  const e: FieldErrors = {};
  if (!filled(v.provinceName)) e.provinceName = "Provinsi lokasi lahan wajib diisi.";
  if (!filled(v.regencyName)) e.regencyName = "Kabupaten/kota wajib diisi.";
  if (!filled(v.districtName)) e.districtName = "Kecamatan wajib diisi.";
  if (!filled(v.villageName)) e.villageName = "Desa/kelurahan wajib diisi.";
  if (!filled(v.tenure)) e.tenure = "Pilih status penguasaan lahan.";
  if (v.tenure === "lainnya" && !filled(v.tenureNote)) e.tenureNote = "Jelaskan pengaturan penguasaan lahan.";
  // Sertifikat/hak formal TIDAK wajib: hasFormalTitle boleh kosong.
  return e;
}
export function validateLandStep(step: number, v: LandFormValues): FieldErrors {
  return step === 0 ? validateLandBasics(v) : step === 1 ? validateLandLocation(v) : {};
}
export const firstInvalidLandStep = (v: LandFormValues) =>
  Object.keys(validateLandBasics(v)).length ? 0 : Object.keys(validateLandLocation(v)).length ? 1 : -1;

export function normalizeMainUsage(usages: LandFormValues["usages"], current: LandFormValues["mainUsage"]) {
  if (usages.length === 0) return "" as const;
  return current && usages.includes(current) ? current : usages[0];
}

export function buildLandCreateInput(v: LandFormValues): LandCreateInput {
  return {
    farmerId: v.farmerId,
    name: v.name.trim(),
    location: { provinceName: v.provinceName.trim(), regencyName: v.regencyName.trim(), districtName: v.districtName.trim(), villageName: v.villageName.trim(), detail: v.detail.trim() },
    usages: v.usages,
    mainUsage: v.usages.length ? normalizeMainUsage(v.usages, v.mainUsage) || null : null,
    commodity: v.commodity.trim(),
    tenure: v.tenure as LandCreateInput["tenure"],
    tenureNote: v.tenureNote.trim(),
    hasFormalTitle: v.hasFormalTitle === "ya" ? true : v.hasFormalTitle === "tidak" ? false : null,
    accessConditions: v.accessConditions.trim(),
    notes: v.notes.trim(),
  };
}

export function validatePhotoFile(file: { type: string; size: number }): string | null {
  if (!photoConfig.accept.includes(file.type)) return "Format foto tidak didukung. Gunakan JPG atau PNG.";
  if (file.size <= 0) return "Berkas foto kosong.";
  if (file.size > photoConfig.maxSizeMB * 1024 * 1024) return `Ukuran foto melebihi ${photoConfig.maxSizeMB} MB.`;
  return null;
}
export const validateSurveyReason = (reason: string) => (reason.trim().length < 5 ? "Alasan survei ulang wajib diisi (minimal 5 karakter)." : null);
