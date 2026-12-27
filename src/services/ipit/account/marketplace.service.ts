import type { ReviewResult } from "@/features/ipit/review/types";
import { ApiError, apiFetch, IPIT_API_URL } from "../api-client";

/**
 * Masuk ke TaniPasar (marketplace terpisah) dari menu Marketplace.
 *   POST {API}/ipit/marketplace/sso → { url, expiresInSec }  (url = TaniPasar/sso#t=<token 2 menit>)
 * 503 MARKETPLACE_OFF = pengelola belum mengaktifkan TaniPasar.
 */
export type MarketplaceSso = { url: string; expiresInSec: number };

export function createMarketplaceService(apiUrl: string) {
  const configured = apiUrl !== "";
  return {
    configured,
    async open(): Promise<ReviewResult<MarketplaceSso>> {
      if (!configured) return { kind: "unconfigured" };
      try { return { kind: "ok", data: await apiFetch<MarketplaceSso>(apiUrl, "/ipit/marketplace/sso", { method: "POST" }) }; }
      catch (e) {
        if (e instanceof ApiError) {
          if (e.status === 401) return { kind: "unauthenticated" };
          if (e.status === 403) return { kind: "forbidden", message: e.message };
          if ([429, 503].includes(e.status)) return { kind: "rejected", code: e.code ?? "REJECTED", message: e.message };
          return { kind: "error", message: "Terjadi kesalahan pada server. Coba lagi nanti." };
        }
        return { kind: "error", message: "Tidak dapat terhubung ke server. Periksa koneksi Anda lalu coba lagi." };
      }
    },
  };
}
export const marketplaceService = createMarketplaceService(IPIT_API_URL);
