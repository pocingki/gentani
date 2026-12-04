import type { ApplicationRecord } from "@/features/ipit/types";
import { apiFetch, ApiError, IPIT_API_URL, serverMessage } from "./api-client";

/**
 * Layanan publik untuk pendaftar (tanpa akun): cek status dan kirim perbaikan dengan nomor pendaftaran + tanggal lahir.
 *   POST {API}/ipit/registrations/status    { registrationNumber, birthDate } → ApplicationRecord (+ revisionFields)
 *   POST {API}/ipit/registrations/activate  { registrationNumber, birthDate, password } → { activated, email } (sekali; pendaftar membuat sandinya sendiri)
 *   POST {API}/ipit/registrations/resubmit  multipart: registrationNumber, birthDate, value.<isian>, file.<dokumen>
 * Nomor/tanggal lahir tidak cocok → 404 dengan pesan generik. Server membatasi laju per IP dan per nomor.
 */
export type StatusLookup =
  | { kind: "found"; record: ApplicationRecord }
  | { kind: "not-found"; message: string }
  | { kind: "error"; message: string };
export type ResubmitResult =
  | { kind: "ok"; revisionCount: number }
  | { kind: "invalid"; message: string; fieldErrors: Record<string, string> }
  | { kind: "error"; message: string };

export type ActivateResult =
  | { kind: "ok"; email: string }
  | { kind: "invalid"; message: string; fieldErrors: Record<string, string> }
  | { kind: "rejected"; code: string; message: string }
  | { kind: "error"; message: string };

const NETWORK = "Tidak dapat terhubung ke server. Periksa koneksi Anda lalu coba lagi.";

export function createRegistrationStatusService(apiUrl: string) {
  return {
    async lookup(registrationNumber: string, birthDate: string): Promise<StatusLookup> {
      try {
        const record = await apiFetch<ApplicationRecord>(apiUrl, "/ipit/registrations/status", { method: "POST", json: { registrationNumber: registrationNumber.trim(), birthDate } });
        return { kind: "found", record };
      } catch (e) {
        if (e instanceof ApiError) {
          if (e.status === 404) return { kind: "not-found", message: e.message || "Nomor pendaftaran atau tanggal lahir tidak cocok." };
          if (e.status === 429) return { kind: "error", message: e.message };
          return { kind: "error", message: serverMessage(e, "Status pendaftaran tidak dapat dimuat saat ini. Coba lagi nanti.") };
        }
        return { kind: "error", message: NETWORK };
      }
    },
    async activate(registrationNumber: string, birthDate: string, password: string): Promise<ActivateResult> {
      try {
        const r = await apiFetch<{ email: string }>(apiUrl, "/ipit/registrations/activate", { method: "POST", json: { registrationNumber: registrationNumber.trim(), birthDate, password } });
        return { kind: "ok", email: r.email };
      } catch (e) {
        if (e instanceof ApiError) {
          if (e.status === 422) return { kind: "invalid", message: e.message, fieldErrors: e.fieldErrors ?? {} };
          if (e.status === 409) return { kind: "rejected", code: e.code ?? "CONFLICT", message: e.message };
          if (e.status === 404 || e.status === 429) return { kind: "error", message: e.message };
          return { kind: "error", message: serverMessage(e, "Akun tidak dapat diaktifkan saat ini. Coba lagi nanti.") };
        }
        return { kind: "error", message: NETWORK };
      }
    },
    async resubmit(registrationNumber: string, birthDate: string, values: Record<string, string>, files: Record<string, File | null>): Promise<ResubmitResult> {
      const body = new FormData();
      body.set("registrationNumber", registrationNumber.trim()); body.set("birthDate", birthDate);
      for (const [k, v] of Object.entries(values)) body.set(`value.${k}`, v);
      for (const [k, f] of Object.entries(files)) if (f) body.set(`file.${k}`, f, f.name);
      try {
        const r = await apiFetch<{ revisionCount: number }>(apiUrl, "/ipit/registrations/resubmit", { method: "POST", body });
        return { kind: "ok", revisionCount: r.revisionCount };
      } catch (e) {
        if (e instanceof ApiError) {
          if (e.status === 422) return { kind: "invalid", message: e.message, fieldErrors: e.fieldErrors ?? {} };
          if ([404, 409, 413, 429].includes(e.status)) return { kind: "error", message: e.status === 413 ? "Berkas terlalu besar." : e.message };
          return { kind: "error", message: serverMessage(e, "Perbaikan tidak dapat dikirim saat ini. Coba lagi nanti.") };
        }
        return { kind: "error", message: NETWORK };
      }
    },
  };
}
export const registrationStatusService = createRegistrationStatusService(IPIT_API_URL);
