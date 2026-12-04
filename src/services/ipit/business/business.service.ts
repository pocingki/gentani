import type { ServiceResult } from "@/features/ipit/dashboard/types";
import type {
  BusinessCreateInput, BusinessErrorCode, BusinessHistoryEntry, BusinessListItem, BusinessMutationResult, BusinessSearchParams, BusinessSearchResult, BusinessUnit,
  BusinessUnitLand, BusinessUpdateInput, CommodityInput, CycleInput, CycleStatusInput,
} from "@/features/ipit/business/types";
import type { LandParcel } from "@/features/ipit/land/types";
import { ApiError, apiFetch, IPIT_API_URL, serverMessage } from "../api-client";

/**
 * Service unit usaha (Phase 03D). Pola sama dengan service petani/lahan.
 *
 * KONTRAK API YANG DIHARAPKAN (backend Laravel BELUM ADA; seluruhnya usulan):
 *   POST   /ipit/business-units/search                              body: BusinessSearchParams → BusinessSearchResult
 *   GET    /ipit/business-units/{id}                                → BusinessUnit (lahan diperkaya: land = ringkasan lahan 03C, null bila tak berwenang)
 *   GET    /ipit/farmers/{farmerId}/business-units                  → BusinessListItem[]
 *   POST   /ipit/business-units                                     header Idempotency-Key; body: BusinessCreateInput → BusinessUnit
 *   PATCH  /ipit/business-units/{id}                                body: BusinessUpdateInput → BusinessUnit; 409 VERSION_CONFLICT / DUPLICATE_NAME
 *   GET    /ipit/business-units/{id}/history                        → BusinessHistoryEntry[]  (riwayat otoritatif di server)
 *   POST   /ipit/business-units/{id}/commodities                    body: CommodityInput → BusinessUnit
 *   PATCH  /ipit/business-units/{id}/commodities/{commodityId}      body: CommodityInput → BusinessUnit
 *   DELETE /ipit/business-units/{id}/commodities/{commodityId}      → BusinessUnit; 409 COMMODITY_HAS_CYCLES
 *   POST   /ipit/business-units/{id}/production-cycles              body: CycleInput → BusinessUnit; commodityId harus milik unit
 *   PATCH  /ipit/business-units/{id}/production-cycles/{cycleId}    body: CycleInput → BusinessUnit
 *   POST   /ipit/business-units/{id}/production-cycles/{cycleId}/status  body: CycleStatusInput → BusinessUnit; 409 INVALID_TRANSITION
 *   POST   /ipit/business-units/{id}/lands                          body: {landParcelId, relationshipNotes} → BusinessUnit; 409 LAND_INVALID
 *   DELETE /ipit/business-units/{id}/lands/{landParcelId}           → BusinessUnit (lahan 03C tidak berubah)
 * Semua mutasi mengembalikan unit usaha lengkap yang sudah diperbarui. Server WAJIB menegakkan: otorisasi per peran/cakupan,
 * Farmer ID valid dan dapat diakses, lahan valid dan milik petani yang sama, komoditas milik unit, transisi status siklus,
 * larangan menghapus siklus, idempotensi, audit, dan validasi input. Frontend bukan batas keamanan.
 *
 * PERILAKU:
 *  - Semua dari API. Tanpa NEXT_PUBLIC_IPIT_API_URL setiap panggilan gagal dengan galat konfigurasi; tidak ada data pengganti.
 */
const GENERIC = "Terjadi kesalahan pada server. Coba lagi nanti.";
const NETWORK = "Tidak dapat terhubung ke server. Periksa koneksi Anda lalu coba lagi.";
const BAD = "Format data dari server tidak dikenali.";
const CODES: BusinessErrorCode[] = ["VERSION_CONFLICT", "DUPLICATE_NAME", "FARMER_INVALID", "LAND_INVALID", "COMMODITY_INVALID", "COMMODITY_HAS_CYCLES", "INVALID_TRANSITION", "UNIT_INACTIVE", "NOT_FOUND", "OTHER"];

function readFail<T>(err: unknown): ServiceResult<T> {
  if (err instanceof ApiError) {
    if (err.status === 401) return { kind: "unauthenticated" };
    if (err.status === 403) return { kind: "forbidden" };
    if (err.status === 404) return { kind: "error", message: "Unit usaha tidak ditemukan atau Anda tidak berhak melihatnya." };
    return { kind: "error", message: serverMessage(err, GENERIC) };
  }
  return { kind: "error", message: NETWORK };
}
function writeFail<T>(err: unknown): BusinessMutationResult<T> {
  if (err instanceof ApiError) {
    if (err.status === 401) return { kind: "unauthenticated" };
    if (err.status === 403) return { kind: "forbidden" };
    if (err.status === 422 || err.status === 400) return { kind: "invalid", message: err.message, fieldErrors: err.fieldErrors };
    if (err.status === 409 || err.status === 404) {
      const code = (CODES as string[]).includes(err.code ?? "") ? (err.code as BusinessErrorCode) : err.status === 404 ? "NOT_FOUND" : "OTHER";
      return { kind: "rejected", code, message: err.message };
    }
    return { kind: "error", message: serverMessage(err, GENERIC) };
  }
  return { kind: "error", message: NETWORK };
}

/** Guard bentuk + integritas relasi: siklus harus menunjuk komoditas milik unit; tidak ada referensi menggantung. */
export const isUnit = (x: unknown): x is BusinessUnit => {
  const u = x as BusinessUnit | null;
  if (!u || typeof u.id !== "string" || typeof u.farmerId !== "string" || typeof u.name !== "string" || typeof u.sector !== "string" || typeof u.operationalStatus !== "string" || typeof u.version !== "number") return false;
  if (!u.location || !u.infrastructure || !Array.isArray(u.lands) || !Array.isArray(u.commodities) || !Array.isArray(u.cycles)) return false;
  const cids = new Set(u.commodities.map((c) => c.id));
  return u.cycles.every((c) => cids.has(c.commodityId) && c.businessUnitId === u.id) && u.commodities.every((c) => c.businessUnitId === u.id) && u.lands.every((l) => typeof l.landParcelId === "string");
};
const isSearch = (x: unknown): x is BusinessSearchResult => {
  const r = x as BusinessSearchResult | null;
  return !!r && Array.isArray(r.items) && typeof r.total === "number" && !!r.facets && Array.isArray(r.facets.provinces) && Array.isArray(r.facets.regencies);
};
const isList = (x: unknown): x is BusinessListItem[] => Array.isArray(x) && x.every((i) => i && typeof i.id === "string" && typeof i.name === "string");
const isHistory = (x: unknown): x is BusinessHistoryEntry[] => Array.isArray(x) && x.every((h) => h && typeof h.id === "string" && typeof h.summary === "string");


export const landSummary = (p: LandParcel): NonNullable<BusinessUnitLand["land"]> => ({
  landId: p.landId, name: p.name, areaM2: p.areaM2, status: p.status, verification: p.verification.status,
  locationLabel: [p.location.villageName, p.location.regencyName, p.location.provinceName].filter(Boolean).join(", "),
});

export function createBusinessService(apiUrl: string) {
  const q = encodeURIComponent;
  const base = (id: string) => `/ipit/business-units/${q(id)}`;

  /** Mutasi yang mengembalikan unit lengkap dari server (server memvalidasi petani, lahan, dan relasi). */
  const mutUnit = async (apiFn: () => Promise<unknown>): Promise<BusinessMutationResult<BusinessUnit>> => {
    try {
      const d = await apiFn();
      return isUnit(d) ? { kind: "ok", data: d } : { kind: "error", message: BAD };
    } catch (e) { return writeFail(e); }
  };

  return {

    async search(params: BusinessSearchParams): Promise<ServiceResult<BusinessSearchResult>> {
      try {
        const d = await apiFetch<unknown>(apiUrl, "/ipit/business-units/search", { method: "POST", json: params });
        return isSearch(d) ? { kind: "ok", data: d } : { kind: "error", message: BAD };
      } catch (e) { return readFail(e); }
    },

    async get(id: string): Promise<ServiceResult<BusinessUnit>> {
      try {
        const d = await apiFetch<unknown>(apiUrl, base(id));
        return isUnit(d) ? { kind: "ok", data: d } : { kind: "error", message: BAD };
      } catch (e) { return readFail(e); }
    },

    /** Unit usaha milik/dikelola satu petani (dipakai detail petani). */
    async byFarmer(farmerId: string): Promise<ServiceResult<BusinessListItem[]>> {
      try {
        const d = await apiFetch<unknown>(apiUrl, `/ipit/farmers/${q(farmerId)}/business-units`);
        return isList(d) ? { kind: "ok", data: d } : { kind: "error", message: BAD };
      } catch (e) { return readFail(e); }
    },

    async getHistory(id: string): Promise<ServiceResult<BusinessHistoryEntry[]>> {
      try {
        const d = await apiFetch<unknown>(apiUrl, `${base(id)}/history`);
        return isHistory(d) ? { kind: "ok", data: d } : { kind: "error", message: BAD };
      } catch (e) { return readFail(e); }
    },

    create: (input: BusinessCreateInput, key: string) =>
      mutUnit(() => apiFetch<unknown>(apiUrl, "/ipit/business-units", { method: "POST", json: input, headers: { "Idempotency-Key": key } })),

    update: (id: string, input: BusinessUpdateInput) =>
      mutUnit(() => apiFetch<unknown>(apiUrl, base(id), { method: "PATCH", json: input })),

    addCommodity: (id: string, input: CommodityInput) =>
      mutUnit(() => apiFetch<unknown>(apiUrl, `${base(id)}/commodities`, { method: "POST", json: input })),
    updateCommodity: (id: string, commodityId: string, input: CommodityInput) =>
      mutUnit(() => apiFetch<unknown>(apiUrl, `${base(id)}/commodities/${q(commodityId)}`, { method: "PATCH", json: input })),
    deleteCommodity: (id: string, commodityId: string) =>
      mutUnit(() => apiFetch<unknown>(apiUrl, `${base(id)}/commodities/${q(commodityId)}`, { method: "DELETE" })),

    addCycle: (id: string, input: CycleInput) =>
      mutUnit(() => apiFetch<unknown>(apiUrl, `${base(id)}/production-cycles`, { method: "POST", json: input })),
    updateCycle: (id: string, cycleId: string, input: CycleInput) =>
      mutUnit(() => apiFetch<unknown>(apiUrl, `${base(id)}/production-cycles/${q(cycleId)}`, { method: "PATCH", json: input })),
    updateCycleStatus: (id: string, cycleId: string, input: CycleStatusInput) =>
      mutUnit(() => apiFetch<unknown>(apiUrl, `${base(id)}/production-cycles/${q(cycleId)}/status`, { method: "POST", json: input })),

    attachLand: (id: string, landParcelId: string, relationshipNotes = "") =>
      mutUnit(() => apiFetch<unknown>(apiUrl, `${base(id)}/lands`, { method: "POST", json: { landParcelId, relationshipNotes } })),
    detachLand: (id: string, landParcelId: string) =>
      mutUnit(() => apiFetch<unknown>(apiUrl, `${base(id)}/lands/${q(landParcelId)}`, { method: "DELETE" })),
  };
}
export const businessService = createBusinessService(IPIT_API_URL);
