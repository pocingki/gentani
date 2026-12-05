import type { ServiceResult } from "@/features/ipit/dashboard/types";
import { checkPolygon } from "@/features/ipit/land/geometry";
import { applyLandSearch } from "@/features/ipit/land/query";
import type { LocalPhoto } from "@/features/ipit/land/offline/types";
import type {
  GeometryCheck, GeometryRevision, LandCreateInput, LandErrorCode, LandMutationResult, LandParcel, LandSearchParams, LandSearchResult,
  LandUpdateInput, OverlapResult, PolygonGeometry, ReviewDecision, SurveyDraftServer, SurveySubmitInput,
} from "@/features/ipit/land/types";
import { ApiError, apiFetch, IPIT_API_URL, serverMessage, UNCONFIGURED_MESSAGE } from "../api-client";

/**
 * Layanan data lahan & survei.
 *
 * KONTRAK BACKEND (backend/src, OpenAPI backend/openapi.yaml):
 * Sesi cookie (credentials: include). Backend wajib memfilter/otorisasi per pengguna dari sesi dan memeriksa
 * kepemilikan/penugasan petani pada SETIAP request; lahan petani lain tidak boleh terbaca.
 *
 *   POST  /ipit/land/search                     body: LandSearchParams → LandSearchResult (POST: kata kunci tidak masuk URL/log)
 *   GET   /ipit/land/{id}                       → LandParcel
 *   POST  /ipit/land                            header Idempotency-Key; body: LandCreateInput → LandParcel (landId diterbitkan server)
 *   PATCH /ipit/land/{id}                       body: LandUpdateInput → LandParcel; 409 {code:"VERSION_CONFLICT"}. TIDAK mengubah geometri.
 *   GET   /ipit/land/{id}/geometry-history      → GeometryRevision[]  (riwayat otoritatif di server, tak dapat diubah)
 *   POST  /ipit/land/{id}/survey/start          → LandParcel
 *   PUT   /ipit/land/{id}/survey-draft          body: SurveyDraftServer → SurveyDraftServer
 *   POST  /ipit/land/{id}/survey/submit         header Idempotency-Key; body: SurveySubmitInput → LandParcel
 *         409 {code:"GEOMETRY_CONFLICT", serverRevision} bila baseRevision ≠ revisi server; 422 geometri tidak valid.
 *         Server WAJIB memvalidasi ulang geometri, menghitung ulang luas (PostGIS geography), dan membuat revisi baru.
 *         Survei ulang atas poligon TERVERIFIKASI menjadi revisi tertunda; poligon berlaku tidak ditimpa sebelum disetujui.
 *   POST  /ipit/land/{id}/photos                multipart (file + metadata) → 204. Penyimpanan privat; unduhan lewat URL bertanda tangan berumur pendek.
 *   POST  /ipit/land/validate-geometry          body: {geometry} → GeometryCheck-serupa (validasi otoritatif)
 *   POST  /ipit/land/{id}/overlap-check         body: {geometry} → OverlapResult (PostGIS; referensi lahan disembunyikan bila tak berwenang)
 *   POST  /ipit/land/{id}/verification-requests → LandParcel  (ajukan ulang tanpa survei ulang)
 *   POST  /ipit/land/{id}/review                body: ReviewDecision → LandParcel (HANYA peran verifikator/admin)
 *
 * PERILAKU:
 *  - Semua dari API. Tanpa NEXT_PUBLIC_IPIT_API_URL setiap panggilan gagal dengan galat konfigurasi; tidak ada data pengganti.
 *  - Pemeriksaan geometri/overlap di klien hanya advisori.
 */
const GENERIC = "Terjadi kesalahan pada server. Coba lagi nanti.";
const NETWORK = "Tidak dapat terhubung ke server. Periksa koneksi Anda lalu coba lagi.";
const BAD = "Format data dari server tidak dikenali.";
const CODES: LandErrorCode[] = ["GEOMETRY_CONFLICT", "VERSION_CONFLICT", "OVERLAP_BLOCKED", "INVALID_GEOMETRY", "REASON_REQUIRED", "OTHER"];

function readFail<T>(err: unknown): ServiceResult<T> {
  if (err instanceof ApiError) {
    if (err.status === 401) return { kind: "unauthenticated" };
    if (err.status === 403) return { kind: "forbidden" };
    if (err.status === 404) return { kind: "error", message: "Data lahan tidak ditemukan atau Anda tidak berhak melihatnya." };
    return { kind: "error", message: serverMessage(err, GENERIC) };
  }
  return { kind: "error", message: NETWORK };
}
function writeFail<T>(err: unknown): LandMutationResult<T> {
  if (err instanceof ApiError) {
    if (err.status === 401) return { kind: "unauthenticated" };
    if (err.status === 403) return { kind: "forbidden" };
    if (err.status === 422 || err.status === 400) return { kind: "invalid", message: err.message, fieldErrors: err.fieldErrors };
    if (err.status === 409) {
      const code = (CODES as string[]).includes(err.code ?? "") ? (err.code as LandErrorCode) : "OTHER";
      return { kind: "rejected", code, message: err.message, serverRevision: err.serverRevision };
    }
    return { kind: "error", message: serverMessage(err, GENERIC) };
  }
  return { kind: "error", message: NETWORK };
}

const isParcel = (x: unknown): x is LandParcel => {
  const p = x as LandParcel | null;
  if (!p || typeof p.id !== "string" || typeof p.name !== "string" || typeof p.farmerId !== "string" || !p.location || typeof p.geometryRevision !== "number" || typeof p.status !== "string" || typeof p.version !== "number" || !Array.isArray(p.photos) || !p.survey || !p.verification) return false;
  // Geometri dari server harus layak digambar; jika tidak, jangan dirender (hindari peta rusak)
  if (p.geometry !== null && !checkPolygon(p.geometry).valid) return false;
  if (p.pendingRevision && !checkPolygon(p.pendingRevision.geometry).valid) return false;
  return true;
};
const isSearch = (x: unknown): x is LandSearchResult => {
  const r = x as LandSearchResult | null;
  return !!r && Array.isArray(r.items) && typeof r.total === "number" && !!r.facets && Array.isArray(r.facets.provinces);
};
const isHistory = (x: unknown): x is GeometryRevision[] => Array.isArray(x) && x.every((r) => r && typeof r.revision === "number" && typeof r.changedBy === "string" && r.newGeometry);

/** Unggah dengan XMLHttpRequest agar progres byte tersedia. */
function xhrUpload(url: string, body: FormData, onProgress?: (pct: number) => void): Promise<number> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("POST", url);
    x.withCredentials = true;
    // Sama seperti apiFetch: backend menolak mutasi berbasis cookie tanpa header CSRF kustom (ditemukan oleh E2E live).
    x.setRequestHeader("X-IPIT-CSRF", "1");
    x.upload.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(Math.round((e.loaded / e.total) * 100)); };
    x.onload = () => resolve(x.status);
    x.onerror = () => reject(new Error("network"));
    x.ontimeout = () => reject(new Error("network"));
    x.send(body);
  });
}

export function createLandService(apiUrl: string) {
  const q = encodeURIComponent;
  const mut = async <T,>(apiFn: () => Promise<T>, guard: (x: unknown) => boolean): Promise<LandMutationResult<T>> => {
    try {
      const d = await apiFn();
      return guard(d) ? { kind: "ok", data: d } : { kind: "error", message: BAD };
    } catch (e) { return writeFail(e); }
  };

  return {

    async search(params: LandSearchParams): Promise<ServiceResult<LandSearchResult>> {
      try {
        const d = await apiFetch<unknown>(apiUrl, "/ipit/land/search", { method: "POST", json: params });
        return isSearch(d) ? { kind: "ok", data: d } : { kind: "error", message: BAD };
      } catch (e) { return readFail(e); }
    },

    async get(id: string): Promise<ServiceResult<LandParcel>> {
      try {
        const d = await apiFetch<unknown>(apiUrl, `/ipit/land/${q(id)}`);
        return isParcel(d) ? { kind: "ok", data: d } : { kind: "error", message: BAD };
      } catch (e) { return readFail(e); }
    },

    async getHistory(id: string): Promise<ServiceResult<GeometryRevision[]>> {
      try {
        const d = await apiFetch<unknown>(apiUrl, `/ipit/land/${q(id)}/geometry-history`);
        return isHistory(d) ? { kind: "ok", data: d } : { kind: "error", message: BAD };
      } catch (e) { return readFail(e); }
    },

    create: (input: LandCreateInput, key: string, ctx?: { farmerName?: string }) =>
      mut(() => apiFetch<LandParcel>(apiUrl, "/ipit/land", { method: "POST", json: input, headers: { "Idempotency-Key": key } }), isParcel),

    update: (id: string, input: LandUpdateInput) =>
      mut(() => apiFetch<LandParcel>(apiUrl, `/ipit/land/${q(id)}`, { method: "PATCH", json: input }), isParcel),

    startSurvey: (id: string) =>
      mut(() => apiFetch<LandParcel>(apiUrl, `/ipit/land/${q(id)}/survey/start`, { method: "POST" }), isParcel),

    saveSurveyDraft: (id: string, draft: SurveyDraftServer) =>
      mut(() => apiFetch<SurveyDraftServer>(apiUrl, `/ipit/land/${q(id)}/survey-draft`, { method: "PUT", json: draft }), (x) => !!x && typeof (x as SurveyDraftServer).draftId === "string"),

    submitSurvey: (id: string, payload: SurveySubmitInput, key: string) =>
      mut(() => apiFetch<LandParcel>(apiUrl, `/ipit/land/${q(id)}/survey/submit`, { method: "POST", json: payload, headers: { "Idempotency-Key": key } }), isParcel),

    /** Foto disimpan privat di server; UI tidak pernah menerima URL publik. */
    async uploadPhoto(parcelId: string, photo: LocalPhoto, onProgress?: (pct: number) => void): Promise<LandMutationResult<null>> {
      if (!apiUrl) return writeFail(new ApiError(503, UNCONFIGURED_MESSAGE, undefined, "UNCONFIGURED"));
      try {
        const body = new FormData();
        body.append("file", photo.blob, photo.fileName);
        body.append("metadata", JSON.stringify({ id: photo.id, category: photo.category, description: photo.description, capturedAt: photo.capturedAt, location: photo.location, mimeType: photo.mimeType, sizeBytes: photo.sizeBytes,
          capture: photo.source === "camera" && photo.location ? { source: "camera", ...photo.location, capturedAt: photo.capturedAt } : null }));
        const status = await xhrUpload(apiUrl + `/ipit/land/${q(parcelId)}/photos`, body, onProgress);
        if (status >= 200 && status < 300) return { kind: "ok", data: null };
        return writeFail(new ApiError(status, "Unggah foto gagal."));
      } catch (e) { return writeFail(e); }
    },

    /** Validasi geometri otoritatif di server. */
    async validateGeometry(geometry: PolygonGeometry): Promise<ServiceResult<GeometryCheck>> {
      try {
        const d = await apiFetch<GeometryCheck>(apiUrl, "/ipit/land/validate-geometry", { method: "POST", json: { geometry } });
        return d && typeof d.valid === "boolean" ? { kind: "ok", data: d } : { kind: "error", message: BAD };
      } catch (e) { return readFail(e); }
    },

    /** Cek overlap terhadap lahan lain di server (advisori di UI). */
    async checkOverlap(id: string, geometry: PolygonGeometry): Promise<ServiceResult<OverlapResult>> {
      try {
        const d = await apiFetch<OverlapResult>(apiUrl, `/ipit/land/${q(id)}/overlap-check`, { method: "POST", json: { geometry } });
        return d && Array.isArray(d.items) ? { kind: "ok", data: d } : { kind: "error", message: BAD };
      } catch (e) { return readFail(e); }
    },

    requestVerification: (id: string) =>
      mut(() => apiFetch<LandParcel>(apiUrl, `/ipit/land/${q(id)}/verification-requests`, { method: "POST" }), isParcel),

    /** Hanya verifikator/admin; server menegakkan. UI menyembunyikan aksi untuk peran lain (hanya UX). */
    review: (id: string, d: ReviewDecision) =>
      mut(() => apiFetch<LandParcel>(apiUrl, `/ipit/land/${q(id)}/review`, { method: "POST", json: d }), isParcel),
  };
}
export const landService = createLandService(IPIT_API_URL);
