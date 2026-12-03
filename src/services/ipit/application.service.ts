import type { ApplicationRecord } from "@/features/ipit/types";
import { apiFetch, ApiError, IPIT_API_URL, delay, isMockMode } from "./api-client";
import { loadDemoSummary } from "./mock/samples";

export type ApplicationLookup =
  | { kind: "found"; record: ApplicationRecord; demo: boolean }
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
  if (isMockMode) {
    await delay(300);
    const s = loadDemoSummary();
    if (!s) return { kind: "none" };
    return {
      kind: "found",
      demo: true,
      record: {
        registrationNumber: s.registrationNumber,
        applicantName: s.applicantName,
        submittedAt: s.submittedAt,
        status: "menunggu-verifikasi",
      },
    };
  }
  try {
    const record = await apiFetch<ApplicationRecord>(IPIT_API_URL, "/ipit/applications/me");
    return { kind: "found", record, demo: false };
  } catch (err) {
    if (err instanceof ApiError) {
      if (err.status === 401) return { kind: "unauthenticated" };
      if (err.status === 404) return { kind: "none" };
    }
    return { kind: "error", message: "Status pendaftaran tidak dapat dimuat saat ini. Coba lagi nanti." };
  }
}
