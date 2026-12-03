import type { SessionAccountStatus, SessionResult, SessionRole } from "@/features/ipit/dashboard/types";
import { ApiError, apiFetch, delay, IPIT_API_URL } from "../api-client";

/**
 * Layanan sesi untuk dashboard. TIDAK membuat sistem autentikasi kedua: ini hanya MEMBACA
 * sesi yang dibuat oleh alur login Phase 02 (cookie httpOnly dari backend).
 *
 * KONTRAK BACKEND YANG DIHARAPKAN (belum ada):
 *   GET  {API}/ipit/auth/session → { name: string, accountStatus: string, role?: "pemuda-pendamping" | "admin" }
 *   (role hanya untuk menyembunyikan aksi di UI; server tetap yang memutuskan otorisasi)
 *   POST {API}/ipit/auth/logout
 *   401 → tidak ada sesi, 403 → sesi ada namun tidak berhak
 *
 * MODE DEMO (apiUrl kosong): tidak ada sesi nyata. Identitas yang dikembalikan adalah
 * "Pemuda Pendamping (Demo)" dan akses dashboard TIDAK diamankan. Untuk menguji gerbang akses
 * tanpa backend, status akun demo dapat disimulasikan lewat sessionStorage
 * (kunci `ipit.demo.accountStatus`). Kunci ini diabaikan sepenuhnya saat API dikonfigurasi.
 */
export const DEMO_ACCOUNT_KEY = "ipit.demo.accountStatus";
/** Simulasi peran di mode demo ("admin"); nilai lain = pemuda pendamping. Diabaikan saat API dikonfigurasi. */
export const DEMO_ROLE_KEY = "ipit.demo.role";
const KNOWN: SessionAccountStatus[] = ["aktif", "menunggu-verifikasi", "ditangguhkan", "ditolak"];

function demoStatus(): SessionAccountStatus {
  try {
    const v = sessionStorage.getItem(DEMO_ACCOUNT_KEY);
    if (v && (KNOWN as string[]).includes(v)) return v as SessionAccountStatus;
  } catch {
    /* storage tidak tersedia */
  }
  return "aktif";
}

function demoRole(): SessionRole {
  try {
    return sessionStorage.getItem(DEMO_ROLE_KEY) === "admin" ? "admin" : "pemuda-pendamping";
  } catch {
    return "pemuda-pendamping";
  }
}

export function createSessionService(apiUrl: string) {
  const isMock = apiUrl === "";

  return {
    isMock,

    async getSession(): Promise<SessionResult> {
      if (isMock) {
        await delay(200);
        return {
          kind: "ok",
          user: { name: "Pemuda Pendamping (Demo)", accountStatus: demoStatus(), role: demoRole(), demo: true },
        };
      }
      try {
        const res = await apiFetch<{ name?: unknown; accountStatus?: unknown; role?: unknown }>(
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
            accountStatus: res.accountStatus as SessionAccountStatus,
            role: res.role === "admin" ? "admin" : "pemuda-pendamping",
            demo: false,
          },
        };
      } catch (err) {
        if (err instanceof ApiError) {
          if (err.status === 401) return { kind: "unauthenticated" };
          if (err.status === 403) return { kind: "forbidden" };
        }
        return {
          kind: "error",
          message: "Sesi tidak dapat diperiksa. Periksa koneksi Anda lalu coba lagi.",
        };
      }
    },

    /** Mengakhiri sesi. Mengembalikan false bila server gagal dihubungi. */
    async logout(): Promise<boolean> {
      if (isMock) {
        try {
          sessionStorage.removeItem(DEMO_ACCOUNT_KEY);
          sessionStorage.removeItem(DEMO_ROLE_KEY);
        } catch {
          /* abaikan */
        }
        return true;
      }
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
