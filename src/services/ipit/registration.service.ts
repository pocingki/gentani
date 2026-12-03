import type { DocumentFiles, RegistrationValues, SubmitResult } from "@/features/ipit/types";
import { documentRequirements } from "@/config/ipit";
import { apiFetch, ApiError, IPIT_API_URL, delay, isMockMode } from "./api-client";
import { saveDemoSummary } from "./mock/samples";

/**
 * Mengirim pendaftaran pemuda.
 *
 * Kontrak backend yang diharapkan:
 *   POST {API}/ipit/registrations   (multipart/form-data)
 *     - field teks: seluruh `RegistrationValues` (tanpa consent*; backend mencatat waktu persetujuan)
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
  if (isMockMode) {
    await delay(900);
    const registrationNumber = "DEMO-" + Math.random().toString(36).slice(2, 8).toUpperCase();
    const submittedAt = new Date().toISOString();
    // Hanya ringkasan non-sensitif; NIK, kontak, dan dokumen TIDAK disimpan.
    saveDemoSummary({ registrationNumber, applicantName: values.fullName.trim(), submittedAt });
    return { ok: true, registrationNumber, submittedAt, persisted: false };
  }

  const body = new FormData();
  const { consentTruth, consentData, consentProgram, ...data } = values;
  void consentTruth;
  void consentData;
  void consentProgram;
  Object.entries(data).forEach(([k, v]) => body.append(k, String(v)));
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
    return { ok: true, ...res, persisted: true };
  } catch (err) {
    if (err instanceof ApiError) {
      return { ok: false, message: err.message, fieldErrors: err.fieldErrors };
    }
    return { ok: false, message: "Tidak dapat terhubung ke server. Periksa koneksi Anda lalu coba lagi." };
  }
}
