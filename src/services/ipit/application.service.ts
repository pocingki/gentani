import type { ApplicationRecord } from "@/features/ipit/types";
import { apiFetch, ApiError, IPIT_API_URL, serverMessage } from "./api-client";

export type ApplicationLookup =
  | { kind: "found"; record: ApplicationRecord }
  | { kind: "none" }
  | { kind: "unauthenticated" }
  | { kind: "error"; message: string };

/**
 * Mengambil status pendaftaran milik pengguna yang sedang login.
 *
 *   GET {API}/ipit/applications/me
 *   200 → ApplicationRecord  (HANYA data untuk pendaftar; tanpa catatan internal admin)
 *   401 → belum login
 *   404 → belum ada pendaftaran
 */
export async function getMyApplication(): Promise<ApplicationLookup> {
  try {
    const record = await apiFetch<ApplicationRecord>(IPIT_API_URL, "/ipit/applications/me");
    return { kind: "found", record };
  } catch (err) {
    if (err instanceof ApiError) {
      if (err.status === 401) return { kind: "unauthenticated" };
      if (err.status === 404) return { kind: "none" };
      return { kind: "error", message: serverMessage(err, "Status pendaftaran tidak dapat dimuat saat ini. Coba lagi nanti.") };
    }
    return { kind: "error", message: "Tidak dapat terhubung ke server. Periksa koneksi Anda lalu coba lagi." };
  }
}
