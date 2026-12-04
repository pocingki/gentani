import type { DocumentFiles, RegistrationValues, SubmitResult } from "@/features/ipit/types";
import { documentRequirements } from "@/config/ipit";
import { apiFetch, ApiError, IPIT_API_URL } from "./api-client";

/**
 * Mengirim pendaftaran pemuda.
 *
 * Kontrak backend yang diharapkan:
 *   POST {API}/ipit/registrations   (multipart/form-data)
 *     - field teks: seluruh `RegistrationValues` (tanpa consent*; backend mencatat waktu persetujuan)
 *     - consentVerification="true" persetujuan verifikasi data otomatis (wajib; ditolak server bila tidak ada)
 *     - file: satu part per id dokumen (`documentRequirements[].id`)
 *   200 → { registrationNumber: string, submittedAt: string }
 *   4xx → { message: string, fieldErrors?: Record<string,string> }
 *
 * Backend WAJIB memvalidasi ulang seluruh input dan file (tipe, ukuran, isi) dan
 * menyimpan dokumen di penyimpanan privat (bukan direktori publik).
 */
export async function submitRegistration(
  values: RegistrationValues,
  files: DocumentFiles,
): Promise<SubmitResult> {
  const body = new FormData();
  const { consentTruth, consentData, consentProgram, consentVerification, ...data } = values;
  void consentTruth;
  void consentData;
  void consentProgram;
  Object.entries(data).forEach(([k, v]) => body.append(k, String(v)));
  // Persetujuan opsional pemeriksaan AI: hanya dikirim bila dicentang (tanpa centang = diperiksa manual admin).
  if (consentVerification) body.append("consentVerification", "true");
  for (const req of documentRequirements) {
    const f = files[req.id];
    if (f) body.append(req.id, f, f.name);
  }

  try {
    const res = await apiFetch<{ registrationNumber: string; submittedAt: string }>(
      IPIT_API_URL,
      "/ipit/registrations",
      { method: "POST", body },
    );
    return { ok: true, ...res };
  } catch (err) {
    if (err instanceof ApiError) {
      return { ok: false, message: err.message, fieldErrors: err.fieldErrors };
    }
    return { ok: false, message: "Tidak dapat terhubung ke server. Periksa koneksi Anda lalu coba lagi." };
  }
}
