import type { LoginInput, LoginResult } from "@/features/ipit/types";
import { apiFetch, ApiError, IPIT_API_URL, delay, isMockMode } from "./api-client";

/** Pesan umum yang TIDAK membocorkan apakah email/nomor terdaftar. */
export const GENERIC_LOGIN_ERROR = "Email/nomor telepon atau password tidak sesuai.";

/**
 * Login pemuda.
 *
 * Kontrak backend yang diharapkan:
 *   POST {API}/ipit/auth/login  { identifier, password, rememberMe }
 *   200 → { accountStatus: "aktif" | "menunggu-verifikasi" | "ditangguhkan", publicNote?: string }
 *         (sesi diberikan melalui cookie httpOnly, Secure, SameSite)
 *   401 → kredensial salah (pesan seragam untuk semua kegagalan kredensial)
 *   429 → rate limit
 *
 * Rate limiting, penguncian percobaan, hashing password, dan CSRF diterapkan di backend.
 * Password tidak pernah disimpan atau dicatat di sisi klien.
 */
export async function login(input: LoginInput): Promise<LoginResult> {
  if (isMockMode) {
    await delay(500);
    return {
      ok: false,
      code: "NOT_CONNECTED",
      message:
        "Layanan login belum terhubung ke server (mode demo), sehingga tidak ada akun yang dapat diverifikasi.",
    };
  }

  try {
    const res = await apiFetch<{
      accountStatus: "aktif" | "menunggu-verifikasi" | "ditangguhkan";
      publicNote?: string;
    }>(IPIT_API_URL, "/ipit/auth/login", {
      method: "POST",
      json: {
        identifier: input.identifier.trim(),
        password: input.password,
        rememberMe: input.rememberMe,
      },
    });
    return { ok: true, accountStatus: res.accountStatus, publicNote: res.publicNote };
  } catch (err) {
    if (err instanceof ApiError) {
      if (err.status === 429)
        return {
          ok: false,
          code: "RATE_LIMITED",
          message: "Terlalu banyak percobaan masuk. Tunggu beberapa saat lalu coba lagi.",
        };
      if (err.status === 400 || err.status === 401 || err.status === 404)
        return { ok: false, code: "INVALID", message: GENERIC_LOGIN_ERROR };
    }
    return {
      ok: false,
      code: "ERROR",
      message: "Tidak dapat masuk saat ini. Periksa koneksi Anda lalu coba lagi.",
    };
  }
}
