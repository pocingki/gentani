import type { ApplicationRecord } from "@/features/ipit/types";
import { apiFetch, ApiError, IPIT_API_URL, serverMessage } from "./api-client";

/**
 * Layanan publik untuk pendaftar (tanpa akun): cek status dan kirim perbaikan dengan nomor pendaftaran + tanggal lahir.
 *   POST {API}/ipit/registrations/status    { registrationNumber, birthDate } → ApplicationRecord (+ revisionFields)
 *   POST {API}/ipit/registrations/activate  { registrationNumber, birthDate, password } → { activated, email } (sekali; pendaftar membuat sandinya sendiri)
 *   POST {API}/ipit/registrations/resubmit  multipart: registrationNumber, birthDate, value.<isian>, file.<dokumen>; header Idempotency-Key
 *     → 202 { registrationNumber, status, revisionCount, checkInProgress:true } — perbaikan TERSIMPAN, pemeriksaan otomatis masih berjalan
 *       (hasil dipantau lewat /status). Kirim ulang dengan kunci yang sama (mis. setelah timeout) → respons sama, tanpa perbaikan ganda.
 * Nomor/tanggal lahir tidak cocok → 404 dengan pesan generik. Server membatasi laju per IP dan per nomor.
 */
export type StatusLookup =
  | { kind: "found"; record: ApplicationRecord }
  | { kind: "not-found"; message: string }
  | { kind: "error"; message: string };
export type ResubmitResult =
  | { kind: "ok"; revisionCount: number; status: string; checkInProgress: boolean }
  | { kind: "invalid"; message: string; fieldErrors: Record<string, string> }
  | { kind: "error"; message: string };

export type ActivateResult =
  | { kind: "ok"; email: string }
  | { kind: "invalid"; message: string; fieldErrors: Record<string, string> }
  | { kind: "rejected"; code: string; message: string }
  | { kind: "error"; message: string };

const NETWORK = "Tidak dapat terhubung ke server. Periksa koneksi Anda lalu coba lagi.";
/** Batas tunggu kiriman perbaikan. Server menyimpan lalu langsung menjawab (pemeriksaan berjalan sesudahnya); batas ini untuk jaringan bermasalah. */
export const RESUBMIT_TIMEOUT_MS = 90_000;
export const RESUBMIT_RETRY_SAFE = "Kirim ulang aman: formulir yang sama tidak akan membuat perbaikan ganda.";
export const RESUBMIT_TIMEOUT_MESSAGE = `Server tidak merespons dalam waktu wajar. Periksa koneksi Anda. ${RESUBMIT_RETRY_SAFE}`;
/** Kunci idempotensi acak per formulir perbaikan (16–128 karakter huruf/angka/-). */
export function newRequestKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = new Uint8Array(16); crypto.getRandomValues(b); return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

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
    async resubmit(registrationNumber: string, birthDate: string, values: Record<string, string>, files: Record<string, File | null>, opts: { requestKey: string; timeoutMs?: number }): Promise<ResubmitResult> {
      const body = new FormData();
      body.set("registrationNumber", registrationNumber.trim()); body.set("birthDate", birthDate);
      for (const [k, v] of Object.entries(values)) body.set(`value.${k}`, v);
      for (const [k, f] of Object.entries(files)) if (f) body.set(`file.${k}`, f, f.name);
      const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? RESUBMIT_TIMEOUT_MS);
      try {
        const r = await apiFetch<{ revisionCount?: unknown; status?: unknown; checkInProgress?: unknown }>(apiUrl, "/ipit/registrations/resubmit",
          { method: "POST", body, headers: { "Idempotency-Key": opts.requestKey }, signal: ctrl.signal });
        if (typeof r?.revisionCount !== "number" || typeof r.status !== "string") return { kind: "error", message: "Respons server tidak dikenali. Cek ulang status pendaftaran sebelum mengirim lagi." };
        return { kind: "ok", revisionCount: r.revisionCount, status: r.status, checkInProgress: r.checkInProgress === true };
      } catch (e) {
        if (ctrl.signal.aborted) return { kind: "error", message: RESUBMIT_TIMEOUT_MESSAGE };
        if (e instanceof ApiError) {
          if (e.status === 422) return { kind: "invalid", message: e.message, fieldErrors: e.fieldErrors ?? {} };
          if ([404, 409, 413, 429].includes(e.status)) return { kind: "error", message: e.status === 413 ? "Berkas terlalu besar." : e.message };
          return { kind: "error", message: serverMessage(e, "Perbaikan tidak dapat dikirim saat ini. Coba lagi nanti.") };
        }
        return { kind: "error", message: `${NETWORK} ${RESUBMIT_RETRY_SAFE}` };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
export const registrationStatusService = createRegistrationStatusService(IPIT_API_URL);
