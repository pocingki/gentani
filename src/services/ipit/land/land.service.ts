import type { ServiceResult } from "@/features/ipit/dashboard/types";
import { checkPolygon } from "@/features/ipit/land/geometry";
import { applyLandSearch } from "@/features/ipit/land/query";
import type { LocalPhoto } from "@/features/ipit/land/offline/types";
import type {
  GeometryCheck, GeometryRevision, LandCreateInput, LandErrorCode, LandMutationResult, LandParcel, LandSearchParams, LandSearchResult,
  LandUpdateInput, OverlapResult, PolygonGeometry, ReviewDecision, SurveyDraftServer, SurveySubmitInput,
} from "@/features/ipit/land/types";
import { ApiError, apiFetch, delay, IPIT_API_URL } from "../api-client";
import { createLandDemoStore, type LandDemoStore } from "./demo-store";

/**
 * Layanan data lahan & survei.
 *
 * KONTRAK BACKEND YANG DIHARAPKAN — BELUM ADA; ini rancangan integrasi, bukan klaim endpoint berjalan.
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
 *  - apiUrl kosong → MODE DEMO: data contoh berlabel di memori (tanpa koordinat), tidak persisten.
 *  - apiUrl terisi → semua dari API. Kegagalan TIDAK pernah jatuh diam-diam ke demo.
 *  - Pemeriksaan geometri/overlap di klien hanya advisori.
 */
const GENERIC = "Terjadi kesalahan pada server. Coba lagi nanti.";
const NETWORK = "Tidak dapat terhubung ke server. Periksa koneksi Anda lalu coba lagi.";
const BAD = "Format data dari server tidak dikenali.";
const CODES: LandErrorCode[] = ["GEOMETRY_CONFLICT", "VERSION_CONFLICT", "OVERLAP_BLOCKED", "INVALID_GEOMETRY", "REASON_REQUIRED", "NOT_AVAILABLE_IN_DEMO", "OTHER"];

function readFail<T>(err: unknown): ServiceResult<T> {
  if (err instanceof ApiError) {
    if (err.status === 401) return { kind: "unauthenticated" };
    if (err.status === 403) return { kind: "forbidden" };
    if (err.status === 404) return { kind: "error", message: "Data lahan tidak ditemukan atau Anda tidak berhak melihatnya." };
    return { kind: "error", message: GENERIC };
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
    return { kind: "error", message: GENERIC };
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
    x.upload.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(Math.round((e.loaded / e.total) * 100)); };
    x.onload = () => resolve(x.status);
    x.onerror = () => reject(new Error("network"));
    x.ontimeout = () => reject(new Error("network"));
    x.send(body);
  });
}

export function createLandService(apiUrl: string, demo: LandDemoStore = createLandDemoStore()) {
  const isMock = apiUrl === "";
  const q = encodeURIComponent;
  const demoRead = async <T,>(fn: () => T | null, ms = 300): Promise<ServiceResult<T>> => {
    await delay(ms);
    const v = fn();
    return v === null ? { kind: "error", message: "Data demo tidak ditemukan." } : { kind: "ok", data: v, demo: true };
  };
  const mut = async <T,>(demoFn: () => LandMutationResult<T>, apiFn: () => Promise<T>, guard: (x: unknown) => boolean, ms = 400): Promise<LandMutationResult<T>> => {
    if (isMock) { await delay(ms); return demoFn(); }
    try {
      const d = await apiFn();
      return guard(d) ? { kind: "ok", data: d, demo: false, persisted: true } : { kind: "error", message: BAD };
    } catch (e) { return writeFail(e); }
  };

  return {
    isMock,

    async search(params: LandSearchParams): Promise<ServiceResult<LandSearchResult>> {
      if (isMock) { await delay(300); return { kind: "ok", data: applyLandSearch(demo.all(), params), demo: true }; }
      try {
        const d = await apiFetch<unknown>(apiUrl, "/ipit/land/search", { method: "POST", json: params });
        return isSearch(d) ? { kind: "ok", data: d, demo: false } : { kind: "error", message: BAD };
      } catch (e) { return readFail(e); }
    },

    async get(id: string): Promise<ServiceResult<LandParcel>> {
      if (isMock) return demoRead(() => demo.get(id));
      try {
        const d = await apiFetch<unknown>(apiUrl, `/ipit/land/${q(id)}`);
        return isParcel(d) ? { kind: "ok", data: d, demo: false } : { kind: "error", message: BAD };
      } catch (e) { return readFail(e); }
    },

    async getHistory(id: string): Promise<ServiceResult<GeometryRevision[]>> {
      if (isMock) return demoRead(() => demo.history(id), 250);
      try {
        const d = await apiFetch<unknown>(apiUrl, `/ipit/land/${q(id)}/geometry-history`);
        return isHistory(d) ? { kind: "ok", data: d, demo: false } : { kind: "error", message: BAD };
      } catch (e) { return readFail(e); }
    },

    create: (input: LandCreateInput, key: string, ctx?: { farmerName?: string }) =>
      mut(() => demo.create(input, key, ctx), () => apiFetch<LandParcel>(apiUrl, "/ipit/land", { method: "POST", json: input, headers: { "Idempotency-Key": key } }), isParcel, 500),

    update: (id: string, input: LandUpdateInput) =>
      mut(() => demo.update(id, input), () => apiFetch<LandParcel>(apiUrl, `/ipit/land/${q(id)}`, { method: "PATCH", json: input }), isParcel),

    startSurvey: (id: string) =>
      mut(() => demo.startSurvey(id), () => apiFetch<LandParcel>(apiUrl, `/ipit/land/${q(id)}/survey/start`, { method: "POST" }), isParcel, 250),

    saveSurveyDraft: (id: string, draft: SurveyDraftServer) =>
      mut(() => demo.saveDraft(id, draft), () => apiFetch<SurveyDraftServer>(apiUrl, `/ipit/land/${q(id)}/survey-draft`, { method: "PUT", json: draft }), (x) => !!x && typeof (x as SurveyDraftServer).draftId === "string", 250),

    submitSurvey: (id: string, payload: SurveySubmitInput, key: string) =>
      mut(() => demo.submitSurvey(id, payload, key), () => apiFetch<LandParcel>(apiUrl, `/ipit/land/${q(id)}/survey/submit`, { method: "POST", json: payload, headers: { "Idempotency-Key": key } }), isParcel, 500),

    /** Foto disimpan privat di server; UI tidak pernah menerima URL publik. Demo: tidak ada unggahan nyata. */
    async uploadPhoto(parcelId: string, photo: LocalPhoto, onProgress?: (pct: number) => void): Promise<LandMutationResult<null>> {
      if (isMock) { await delay(250); onProgress?.(100); return { kind: "ok", data: null, demo: true, persisted: false }; }
      try {
        const body = new FormData();
        body.append("file", photo.blob, photo.fileName);
        body.append("metadata", JSON.stringify({ id: photo.id, category: photo.category, description: photo.description, capturedAt: photo.capturedAt, location: photo.location, mimeType: photo.mimeType, sizeBytes: photo.sizeBytes }));
        const status = await xhrUpload(apiUrl + `/ipit/land/${q(parcelId)}/photos`, body, onProgress);
        if (status >= 200 && status < 300) return { kind: "ok", data: null, demo: false, persisted: true };
        return writeFail(new ApiError(status, "Unggah foto gagal."));
      } catch (e) { return writeFail(e); }
    },

    /** Validasi geometri otoritatif di server (demo: validator lokal yang sama). */
    async validateGeometry(geometry: PolygonGeometry): Promise<ServiceResult<GeometryCheck>> {
      if (isMock) { await delay(150); return { kind: "ok", data: checkPolygon(geometry), demo: true }; }
      try {
        const d = await apiFetch<GeometryCheck>(apiUrl, "/ipit/land/validate-geometry", { method: "POST", json: { geometry } });
        return d && typeof d.valid === "boolean" ? { kind: "ok", data: d, demo: false } : { kind: "error", message: BAD };
      } catch (e) { return readFail(e); }
    },

    /** Cek overlap. API: PostGIS di server (advisori di UI). Demo: hanya terhadap geometri hasil survei sesi ini. */
    async checkOverlap(id: string, geometry: PolygonGeometry): Promise<ServiceResult<OverlapResult>> {
      if (isMock) { await delay(200); return { kind: "ok", data: demo.checkOverlap(id, geometry), demo: true }; }
      try {
        const d = await apiFetch<OverlapResult>(apiUrl, `/ipit/land/${q(id)}/overlap-check`, { method: "POST", json: { geometry } });
        return d && Array.isArray(d.items) ? { kind: "ok", data: d, demo: false } : { kind: "error", message: BAD };
      } catch (e) { return readFail(e); }
    },

    requestVerification: (id: string) =>
      mut(() => demo.requestVerification(id), () => apiFetch<LandParcel>(apiUrl, `/ipit/land/${q(id)}/verification-requests`, { method: "POST" }), isParcel, 300),

    /** Hanya verifikator/admin; server menegakkan. UI menyembunyikan aksi untuk peran lain (hanya UX). */
    review: (id: string, d: ReviewDecision) =>
      mut(() => demo.review(id, d), () => apiFetch<LandParcel>(apiUrl, `/ipit/land/${q(id)}/review`, { method: "POST", json: d }), isParcel, 300),
  };
}
export const landService = createLandService(IPIT_API_URL);
