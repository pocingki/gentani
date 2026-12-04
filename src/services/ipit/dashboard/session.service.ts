import type { SessionAccountStatus, SessionResult, SessionRole } from "@/features/ipit/dashboard/types";
import { ApiError, apiFetch, IPIT_API_URL, serverMessage } from "../api-client";

/**
 * Layanan sesi untuk dashboard. TIDAK membuat sistem autentikasi kedua: ini hanya MEMBACA
 * sesi yang dibuat oleh alur login Phase 02 (cookie httpOnly dari backend).
 *
 * KONTRAK BACKEND:
 *   GET  {API}/ipit/auth/session → { name: string, accountStatus: string, role?: "pemuda-pendamping" | "admin" }
 *   (role hanya untuk menyembunyikan aksi di UI; server tetap yang memutuskan otorisasi)
 *   POST {API}/ipit/auth/logout
 *   401 → tidak ada sesi, 403 → sesi ada namun tidak berhak
 */
export function createSessionService(apiUrl: string) {
  return {

    async getSession(): Promise<SessionResult> {
      try {
        const res = await apiFetch<{ name?: unknown; email?: unknown; province?: unknown; accountStatus?: unknown; role?: unknown; ipitRole?: unknown; governanceApprover?: unknown; mustChangePassword?: unknown }>(
          apiUrl,
          "/ipit/auth/session",
        );
        if (typeof res?.name !== "string" || typeof res?.accountStatus !== "string")
          return { kind: "error", message: "Format sesi dari server tidak dikenali." };
        // Status tak dikenal tetap diteruskan apa adanya; `resolveAccess` menolaknya (default-deny).
        return {
          kind: "ok",
          user: {
            name: res.name,
            email: typeof res.email === "string" ? res.email : undefined,
            province: typeof res.province === "string" ? res.province : null,
            accountStatus: res.accountStatus as SessionAccountStatus,
            role: res.role === "admin" ? "admin" : "pemuda-pendamping",
            ipitRole: (["super_admin", "provincial_admin", "youth_companion", "reviewer"] as const).find((r) => r === res.ipitRole),
            governanceApprover: res.governanceApprover === true,
            mustChangePassword: res.mustChangePassword === true,
          },
        };
      } catch (err) {
        if (err instanceof ApiError) {
          if (err.status === 401) return { kind: "unauthenticated" };
          if (err.status === 403) return { kind: "forbidden" };
          if (err.code === "UNCONFIGURED") return { kind: "error", message: serverMessage(err, "") };
        }
        return {
          kind: "error",
          message: "Sesi tidak dapat diperiksa. Periksa koneksi Anda lalu coba lagi.",
        };
      }
    },

    /** Ganti kata sandi (POST /ipit/auth/password). Sesi lain dicabut server; sesi ini tetap. */
    async changePassword(input: { currentPassword: string; newPassword: string }): Promise<{ kind: "ok" } | { kind: "invalid"; message: string; fieldErrors?: Record<string, string> } | { kind: "unauthenticated" } | { kind: "error"; message: string }> {
      try {
        await apiFetch<unknown>(apiUrl, "/ipit/auth/password", { method: "POST", json: input });
        return { kind: "ok" };
      } catch (err) {
        if (err instanceof ApiError) {
          if (err.status === 401) return { kind: "unauthenticated" };
          if (err.status === 422 || err.status === 400) return { kind: "invalid", message: err.message, fieldErrors: err.fieldErrors };
          if (err.status === 429 || err.status === 503) return { kind: "error", message: err.message };
          return { kind: "error", message: serverMessage(err, "Kata sandi tidak dapat diganti saat ini. Coba lagi nanti.") };
        }
        return { kind: "error", message: "Tidak dapat terhubung ke server. Periksa koneksi Anda lalu coba lagi." };
      }
    },

    /** Mengakhiri sesi. Mengembalikan false bila server gagal dihubungi. */
    async logout(): Promise<boolean> {
      try {
        await apiFetch<unknown>(apiUrl, "/ipit/auth/logout", { method: "POST" });
        return true;
      } catch {
        return false;
      }
    },
  };
}

export const sessionService = createSessionService(IPIT_API_URL);
