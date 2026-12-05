import type { DocumentFiles, RegistrationValues, SubmitResult } from "@/features/ipit/types";
import { documentRequirements } from "@/config/ipit";
import { apiFetch, ApiError, IPIT_API_URL } from "./api-client";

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
/** Batas tunggu respons. Server menyimpan lalu langsung menjawab (pemeriksaan otomatis berjalan sesudahnya), jadi batas ini hanya untuk jaringan bermasalah. */
export const SUBMIT_TIMEOUT_MS = 90_000;
export const TIMEOUT_MESSAGE = "Server tidak merespons dalam waktu wajar. Periksa koneksi Anda. Bila Anda mengirim ulang dan muncul pesan NIK sudah terdaftar, pendaftaran Anda sudah tercatat — hubungi admin GENTANI untuk nomor pendaftaran.";

export async function submitRegistration(
  values: RegistrationValues,
  files: DocumentFiles,
  timeoutMs = SUBMIT_TIMEOUT_MS,
): Promise<SubmitResult> {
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

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await apiFetch<{ registrationNumber?: unknown; submittedAt?: unknown }>(
      IPIT_API_URL,
      "/ipit/registrations",
      { method: "POST", body, signal: ctrl.signal },
    );
    if (typeof res?.registrationNumber !== "string" || typeof res.submittedAt !== "string") {
      return { ok: false, message: "Respons server tidak dikenali. Hubungi admin GENTANI sebelum mengirim ulang." };
    }
    return { ok: true, registrationNumber: res.registrationNumber, submittedAt: res.submittedAt };
  } catch (err) {
    if (ctrl.signal.aborted) return { ok: false, message: TIMEOUT_MESSAGE };
    if (err instanceof ApiError) {
      return { ok: false, message: err.message, fieldErrors: err.fieldErrors };
    }
    return { ok: false, message: "Tidak dapat terhubung ke server. Periksa koneksi Anda lalu coba lagi." };
  } finally {
    clearTimeout(timer);
  }
}
