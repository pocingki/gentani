import type { MfaEnrollment, MfaStatus } from "@/features/ipit/account/mfa";
import type { ReviewResult } from "@/features/ipit/review/types";
import { ApiError, apiFetch, IPIT_API_URL } from "../api-client";

/**
 * Layanan MFA (TOTP) akun. Semua status berasal dari backend. Tanpa NEXT_PUBLIC_IPIT_API_URL hasilnya { kind: "unconfigured" }.
 * Kata sandi, kode OTP, dan kode pemulihan hanya diteruskan ke server dalam badan permintaan; tidak pernah disimpan atau dicatat di klien.
 */
function fail<T>(e: unknown): ReviewResult<T> {
  if (e instanceof ApiError) {
    if (e.status === 401) return { kind: "unauthenticated" };
    if (e.status === 403 || e.status === 409 || e.status === 400 || e.status === 422 || e.status === 404 || e.status === 429 || e.status === 503)
      return e.status === 403 && (!e.code || e.code === "FORBIDDEN") ? { kind: "forbidden", message: e.message } : { kind: "rejected", code: e.code ?? (e.status === 503 ? "EMERGENCY_STOP" : "REJECTED"), message: e.message };
    return { kind: "error", message: "Terjadi kesalahan pada server. Coba lagi nanti." };
  }
  return { kind: "error", message: "Tidak dapat terhubung ke server. Periksa koneksi Anda lalu coba lagi." };
}

export function createMfaService(apiUrl: string) {
  const configured = apiUrl !== "";
  async function call<T>(path: string, init: Parameters<typeof apiFetch>[2] = {}): Promise<ReviewResult<T>> {
    if (!configured) return { kind: "unconfigured" };
    try { return { kind: "ok", data: await apiFetch<T>(apiUrl, path, init) }; } catch (e) { return fail<T>(e); }
  }
  const post = <T,>(path: string, json: unknown) => call<T>(path, { method: "POST", json });
  return {
    configured,
    mfaStatus: () => call<MfaStatus>("/ipit/auth/mfa"),
    /** Rahasia dikembalikan SEKALI; UI tidak menyimpannya di storage dan membuangnya setelah aktivasi. */
    mfaEnroll: (password: string) => post<MfaEnrollment>("/ipit/auth/mfa/enroll", { password }),
    mfaActivate: (code: string) => post<{ enrolled: true; recoveryCodes: string[] }>("/ipit/auth/mfa/activate", { code: code.replace(/\s/g, "") }),
    mfaRecover: (password: string, recoveryCode: string) => post<{ recovered: true; reenrollRequired: true; holdUntil: string | null }>("/ipit/auth/mfa/recover", { password, recoveryCode }),
    mfaDisable: (password: string, code: string) => post<{ enrolled: false }>("/ipit/auth/mfa/disable", { password, code: code.replace(/\s/g, "") }),
  };
}
export const mfaService = createMfaService(IPIT_API_URL);
export type MfaService = ReturnType<typeof createMfaService>;
