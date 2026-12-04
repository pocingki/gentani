import { todayIso } from "@/lib/field-date";
import { documentRequirements, mimeLabels, fieldLimits } from "@/config/ipit";
import type {
  AddressValues,
  DocumentFiles,
  DocumentRequirement,
  FieldErrors,
  RegistrationValues,
} from "./types";

export const NIK_PATTERN = /^\d{16}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
// Nomor seluler Indonesia: 08xx, 628xx, atau +628xx; total 10–14 digit tanpa kode negara '+'
const PHONE_PATTERN = /^(?:\+?62|0)8\d{8,11}$/;
const POSTAL_PATTERN = /^\d{5}$/;

export const emptyValues: RegistrationValues = {
  fullName: "",
  nik: "",
  birthPlace: "",
  birthDate: "",
  gender: "",
  whatsapp: "",
  email: "",
  provinceId: "",
  provinceName: "",
  regencyId: "",
  regencyName: "",
  districtId: "",
  districtName: "",
  villageId: "",
  villageName: "",
  address: "",
  postalCode: "",
  education: "",
  institution: "",
  occupation: "",
  experience: "",
  motivation: "",
  consentTruth: false,
  consentData: false,
  consentProgram: false,
  consentVerification: false,
};

export function normalizePhone(value: string) {
  return value.replace(/[\s().-]/g, "");
}

export function isValidEmail(value: string) {
  return EMAIL_PATTERN.test(value.trim());
}

export function isValidPhone(value: string) {
  return PHONE_PATTERN.test(normalizePhone(value));
}

function required(value: string) {
  return value.trim().length > 0;
}

export function validateIdentity(v: RegistrationValues, today = new Date()): FieldErrors {
  const e: FieldErrors = {};
  if (!required(v.fullName)) e.fullName = "Nama lengkap wajib diisi.";
  else if (v.fullName.trim().length < 3) e.fullName = "Nama lengkap terlalu pendek.";

  if (!required(v.nik)) e.nik = "NIK wajib diisi.";
  else if (!NIK_PATTERN.test(v.nik.trim()))
    e.nik = "NIK harus terdiri dari 16 digit angka, tanpa spasi atau tanda baca.";

  if (!required(v.birthPlace)) e.birthPlace = "Tempat lahir wajib diisi.";

  if (!required(v.birthDate)) e.birthDate = "Tanggal lahir wajib diisi.";
  else {
    const d = new Date(v.birthDate + "T00:00:00");
    if (Number.isNaN(d.getTime())) e.birthDate = "Tanggal lahir tidak valid.";
    else if (v.birthDate > todayIso(today)) e.birthDate = "Tanggal lahir tidak boleh di masa depan.";
  }

  if (!v.gender) e.gender = "Pilih jenis kelamin.";

  if (!required(v.whatsapp)) e.whatsapp = "Nomor WhatsApp wajib diisi.";
  else if (!isValidPhone(v.whatsapp))
    e.whatsapp = "Format nomor tidak sesuai. Misalnya: 081234567890 atau +6281234567890.";

  if (!required(v.email)) e.email = "Email wajib diisi.";
  else if (!isValidEmail(v.email)) e.email = "Format email tidak valid. Misalnya: nama@email.com.";

  return e;
}

export function validateResidence(v: AddressValues): FieldErrors {
  const e: FieldErrors = {};
  if (!required(v.provinceName)) e.provinceName = "Provinsi wajib diisi.";
  if (!required(v.regencyName)) e.regencyName = "Kabupaten/kota wajib diisi.";
  if (!required(v.districtName)) e.districtName = "Kecamatan wajib diisi.";
  if (!required(v.villageName)) e.villageName = "Desa/kelurahan wajib diisi.";
  if (!required(v.address)) e.address = "Alamat lengkap wajib diisi.";
  if (required(v.postalCode) && !POSTAL_PATTERN.test(v.postalCode.trim()))
    e.postalCode = "Kode pos harus 5 digit angka.";
  return e;
}

export function validateEducation(v: RegistrationValues): FieldErrors {
  const e: FieldErrors = {};
  if (!v.education) e.education = "Pilih pendidikan terakhir.";
  if (!required(v.institution)) e.institution = "Institusi pendidikan wajib diisi.";
  if (!v.occupation) e.occupation = "Pilih pekerjaan atau aktivitas saat ini.";
  if (v.experience.length > fieldLimits.experienceMax)
    e.experience = `Maksimal ${fieldLimits.experienceMax} karakter.`;
  if (!required(v.motivation)) e.motivation = "Motivasi bergabung wajib diisi.";
  else if (v.motivation.length > fieldLimits.motivationMax)
    e.motivation = `Maksimal ${fieldLimits.motivationMax} karakter.`;
  return e;
}

export function validateFile(
  file: Pick<File, "type" | "size" | "name">,
  req: DocumentRequirement,
): string | null {
  if (!req.accept.includes(file.type)) {
    const allowed = req.accept.map((t) => mimeLabels[t] ?? t).join(", ");
    return `Format file tidak didukung. Gunakan ${allowed}.`;
  }
  const maxBytes = req.maxSizeMB * 1024 * 1024;
  if (file.size > maxBytes) return `Ukuran file melebihi ${req.maxSizeMB} MB.`;
  if (file.size === 0) return "File kosong.";
  return null;
}

export function validateDocuments(
  files: DocumentFiles,
  reqs: DocumentRequirement[] = documentRequirements,
): FieldErrors {
  const e: FieldErrors = {};
  for (const r of reqs) {
    const f = files[r.id];
    if (!f) {
      if (r.required) e[r.id] = `${r.label} wajib diunggah.`;
      continue;
    }
    const msg = validateFile(f, r);
    if (msg) e[r.id] = msg;
  }
  return e;
}

export function validateConsents(v: RegistrationValues): FieldErrors {
  const e: FieldErrors = {};
  if (!v.consentTruth) e.consentTruth = "Pernyataan kebenaran data wajib disetujui.";
  if (!v.consentData) e.consentData = "Persetujuan pemrosesan data pribadi wajib diberikan.";
  if (!v.consentProgram) e.consentProgram = "Persetujuan ketentuan program wajib diberikan.";
  if (!v.consentVerification) e.consentVerification = "Persetujuan verifikasi data wajib diberikan.";
  return e;
}

export const STEP_COUNT = 5;

export function validateStep(
  step: number,
  v: RegistrationValues,
  files: DocumentFiles,
): FieldErrors {
  switch (step) {
    case 0:
      return validateIdentity(v);
    case 1:
      return validateResidence(v);
    case 2:
      return validateEducation(v);
    case 3:
      return validateDocuments(files);
    case 4:
      return validateConsents(v);
    default:
      return {};
  }
}

/** Menyamarkan NIK untuk ringkasan: hanya 4 digit terakhir yang tampil. */
export function maskNik(nik: string) {
  const n = nik.trim();
  if (n.length < 5) return n;
  return "•".repeat(n.length - 4) + n.slice(-4);
}

export function validateLogin(identifier: string, password: string): FieldErrors {
  const e: FieldErrors = {};
  const id = identifier.trim();
  if (!id) e.identifier = "Email atau nomor telepon wajib diisi.";
  else if (id.includes("@") ? !isValidEmail(id) : !isValidPhone(id))
    e.identifier = "Masukkan email atau nomor telepon dengan format yang benar.";
  if (!password) e.password = "Password wajib diisi.";
  return e;
}
