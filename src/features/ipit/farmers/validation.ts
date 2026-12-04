import { todayIso } from "@/lib/field-date";
import { consentEvidence } from "@/config/farmers";
import { isValidEmail, isValidPhone, NIK_PATTERN, validateResidence } from "@/features/ipit/validation";
import type { FieldErrors } from "@/features/ipit/types";
import type { FarmerFormValues } from "./types";

export const FARMER_STEP_COUNT = 5; // 0 identitas, 1 alamat, 2 persetujuan, 3 sektor, 4 tinjau

export const emptyFarmerForm: FarmerFormValues = {
  fullName: "", nik: "", birthDate: "", gender: "", phone: "", email: "", occupation: "",
  provinceId: "", provinceName: "", regencyId: "", regencyName: "", districtId: "", districtName: "",
  villageId: "", villageName: "", address: "", postalCode: "",
  consentInformed: false, consentGiven: false, consentDate: "", consentMethod: "", consentMethodNote: "",
  sectors: [], mainSector: "",
};

const filled = (s: string) => s.trim().length > 0;

/** Identitas. `withNik=false` dipakai form ubah (NIK tidak dapat diubah dari form biasa). */
export function validateFarmerIdentity(v: FarmerFormValues, opts: { withNik: boolean; today?: Date }): FieldErrors {
  const e: FieldErrors = {};
  const today = opts.today ?? new Date();
  if (!filled(v.fullName)) e.fullName = "Nama lengkap wajib diisi.";
  else if (v.fullName.trim().length < 3) e.fullName = "Nama lengkap terlalu pendek.";

  if (opts.withNik) {
    if (!filled(v.nik)) e.nik = "NIK wajib diisi.";
    else if (!NIK_PATTERN.test(v.nik.trim())) e.nik = "NIK harus terdiri dari 16 digit angka, tanpa spasi atau tanda baca.";
  }

  if (!filled(v.birthDate)) e.birthDate = "Tanggal lahir wajib diisi.";
  else {
    const d = new Date(v.birthDate + "T00:00:00");
    if (Number.isNaN(d.getTime())) e.birthDate = "Tanggal lahir tidak valid.";
    else if (v.birthDate > todayIso(today)) e.birthDate = "Tanggal lahir tidak boleh di masa depan.";
  }

  if (!v.gender) e.gender = "Pilih jenis kelamin.";

  if (!filled(v.phone)) e.phone = "Nomor telepon wajib diisi.";
  else if (!isValidPhone(v.phone)) e.phone = "Format nomor tidak sesuai. Misalnya: 081234567890 atau +6281234567890.";

  if (filled(v.email) && !isValidEmail(v.email)) e.email = "Format email tidak valid. Misalnya: nama@email.com.";
  return e;
}

export function validateFarmerConsent(v: FarmerFormValues, today = new Date()): FieldErrors {
  const e: FieldErrors = {};
  if (!v.consentInformed) e.consentInformed = "Pastikan petani telah diberi tahu tujuan pengumpulan data.";
  if (!v.consentGiven) e.consentGiven = "Persetujuan petani wajib ada sebelum data dikirim.";
  if (!filled(v.consentDate)) e.consentDate = "Tanggal persetujuan wajib diisi.";
  else {
    const d = new Date(v.consentDate + "T00:00:00");
    if (Number.isNaN(d.getTime())) e.consentDate = "Tanggal persetujuan tidak valid.";
    else if (v.consentDate > todayIso(today)) e.consentDate = "Tanggal persetujuan tidak boleh di masa depan.";
  }
  if (!v.consentMethod) e.consentMethod = "Pilih cara persetujuan diperoleh.";
  else if (v.consentMethod === "lainnya" && !filled(v.consentMethodNote))
    e.consentMethodNote = "Jelaskan cara persetujuan diperoleh.";
  return e;
}

export function validateFarmerSectors(v: FarmerFormValues): FieldErrors {
  const e: FieldErrors = {};
  if (v.sectors.length === 0) e.sectors = "Pilih minimal satu sektor usaha.";
  else if (!v.mainSector || !v.sectors.includes(v.mainSector as never)) e.mainSector = "Pilih sektor utama dari sektor yang dipilih.";
  // Pengukuran lahan SENGAJA tidak diminta di sini (fase berikutnya).
  return e;
}

export function validateFarmerStep(step: number, v: FarmerFormValues, today = new Date()): FieldErrors {
  switch (step) {
    case 0: return validateFarmerIdentity(v, { withNik: true, today });
    case 1: return validateResidence(v);
    case 2: return validateFarmerConsent(v, today);
    case 3: return validateFarmerSectors(v);
    default: return {};
  }
}

/** Seluruh langkah; mengembalikan langkah pertama yang bermasalah (atau -1). */
export function firstInvalidStep(v: FarmerFormValues, today = new Date()): number {
  for (let s = 0; s < 4; s++) if (Object.keys(validateFarmerStep(s, v, today)).length > 0) return s;
  return -1;
}

export function validateEvidenceFile(file: { type: string; size: number }): string | null {
  if (!consentEvidence.accept.includes(file.type)) return "Format berkas tidak didukung. Gunakan JPG, PNG, atau PDF.";
  if (file.size > consentEvidence.maxSizeMB * 1024 * 1024) return `Ukuran berkas maksimal ${consentEvidence.maxSizeMB} MB.`;
  return null;
}

export function validateChangeReason(reason: string): string | null {
  return reason.trim().length < 5 ? "Alasan perubahan wajib diisi (minimal 5 karakter)." : null;
}

/** Sektor utama otomatis valid: bila hanya satu sektor, itu sektor utama. */
export function normalizeMainSector(sectors: FarmerFormValues["sectors"], current: FarmerFormValues["mainSector"]) {
  if (sectors.length === 0) return "" as const;
  if (current && sectors.includes(current)) return current;
  return sectors[0];
}

/** Menandai informasi opsional/kurang pada ringkasan. */
export function missingOptional(v: FarmerFormValues, hasEvidence: boolean): string[] {
  const m: string[] = [];
  if (!filled(v.email)) m.push("Email");
  if (!filled(v.occupation)) m.push("Pekerjaan");
  if (!filled(v.postalCode)) m.push("Kode pos");
  if (!hasEvidence) m.push("Bukti persetujuan");
  return m;
}
