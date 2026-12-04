/**
 * Keputusan pendaftaran pemuda (dipakai bersama oleh backend dan UI).
 * Keputusan pemilik program 2026-12-04: verifikator Super Admin + Admin Provinsi (provinsinya sendiri); setujui → akun pendamping otomatis
 * dengan kata sandi sementara yang wajib diganti; perbaiki/tolak wajib beralasan; tolak final kecuali dibuka kembali admin;
 * pendaftar memeriksa status dan mengirim perbaikan dengan nomor pendaftaran + tanggal lahir.
 */
import type { RegistrationValues } from "./types";

export type RegistrationDecision = "approve" | "revise" | "reject" | "reopen";
/** Status yang disimpan server. */
export type StoredRegistrationStatus = "menunggu-verifikasi" | "perlu-perbaikan" | "disetujui" | "ditolak";

export type RevisableTextField = Exclude<keyof RegistrationValues, "nik" | "consentTruth" | "consentData" | "consentProgram" | "consentVerification" | "provinceId" | "regencyId" | "districtId" | "villageId">;
export type RevisableDocField = "profilePhoto" | "idPhoto" | "supportingDoc" | "additionalDoc";
export type RevisableField = RevisableTextField | RevisableDocField;

/**
 * Isian yang dapat diminta untuk diperbaiki, dikelompokkan seperti formulir pendaftaran.
 * NIK sengaja tidak dapat diperbaiki: NIK keliru berarti pendaftaran ditolak lalu dibuka kembali/didaftarkan ulang lewat admin.
 */
export const REVISABLE_GROUPS: { title: string; fields: { id: RevisableField; label: string; kind: "text" | "date" | "gender" | "education" | "occupation" | "longtext" | "document" }[] }[] = [
  {
    title: "Identitas",
    fields: [
      { id: "fullName", label: "Nama lengkap", kind: "text" },
      { id: "birthPlace", label: "Tempat lahir", kind: "text" },
      { id: "birthDate", label: "Tanggal lahir", kind: "date" },
      { id: "gender", label: "Jenis kelamin", kind: "gender" },
      { id: "whatsapp", label: "Nomor WhatsApp", kind: "text" },
      { id: "email", label: "Email", kind: "text" },
    ],
  },
  {
    title: "Domisili",
    fields: [
      { id: "provinceName", label: "Provinsi", kind: "text" },
      { id: "regencyName", label: "Kabupaten/Kota", kind: "text" },
      { id: "districtName", label: "Kecamatan", kind: "text" },
      { id: "villageName", label: "Desa/Kelurahan", kind: "text" },
      { id: "address", label: "Alamat lengkap", kind: "longtext" },
      { id: "postalCode", label: "Kode pos", kind: "text" },
    ],
  },
  {
    title: "Pendidikan & aktivitas",
    fields: [
      { id: "education", label: "Pendidikan terakhir", kind: "education" },
      { id: "institution", label: "Nama institusi", kind: "text" },
      { id: "occupation", label: "Pekerjaan/aktivitas", kind: "occupation" },
      { id: "experience", label: "Pengalaman", kind: "longtext" },
      { id: "motivation", label: "Motivasi", kind: "longtext" },
    ],
  },
  {
    title: "Dokumen",
    fields: [
      { id: "profilePhoto", label: "Foto profil", kind: "document" },
      { id: "idPhoto", label: "Foto identitas", kind: "document" },
      { id: "supportingDoc", label: "Dokumen pendukung", kind: "document" },
      { id: "additionalDoc", label: "Dokumen tambahan", kind: "document" },
    ],
  },
];

export const REVISABLE_FIELDS: RevisableField[] = REVISABLE_GROUPS.flatMap((g) => g.fields.map((f) => f.id));
export const REVISABLE_DOC_FIELDS: RevisableDocField[] = ["profilePhoto", "idPhoto", "supportingDoc", "additionalDoc"];
export const isRevisableField = (x: unknown): x is RevisableField => typeof x === "string" && (REVISABLE_FIELDS as string[]).includes(x);
export const revisableLabel = (id: string) => REVISABLE_GROUPS.flatMap((g) => g.fields).find((f) => f.id === id)?.label ?? id;

/** Panjang catatan untuk pendaftar (perbaiki/tolak/buka kembali wajib; setujui opsional). Sama di UI dan server. */
export const DECISION_NOTE_MIN = 10;
export const DECISION_NOTE_MAX = 1000;

/** Transisi yang sah: status asal → keputusan. */
export const ALLOWED_DECISIONS: Record<StoredRegistrationStatus, RegistrationDecision[]> = {
  "menunggu-verifikasi": ["approve", "revise", "reject"],
  "perlu-perbaikan": ["reject"],
  ditolak: ["reopen"],
  disetujui: [],
};
export const DECISION_TARGET: Record<RegistrationDecision, StoredRegistrationStatus> = {
  approve: "disetujui",
  revise: "perlu-perbaikan",
  reject: "ditolak",
  reopen: "perlu-perbaikan",
};
export const DECISION_LABEL: Record<RegistrationDecision | "resubmit", string> = {
  approve: "Disetujui",
  revise: "Diminta perbaikan",
  reject: "Ditolak",
  reopen: "Dibuka kembali untuk perbaikan",
  resubmit: "Perbaikan dikirim pendaftar",
};
