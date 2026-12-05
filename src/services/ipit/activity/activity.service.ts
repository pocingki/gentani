import { MAX_ATTACHMENTS } from "@/config/activity";
import type { ServiceResult } from "@/features/ipit/dashboard/types";
import type {
  ActivityCorrectionInput, ActivityCreateInput, ActivityErrorCode, ActivityHistoryEntry, ActivityInput, ActivityListItem, ActivityMutationResult,
  ActivityReasonInput, ActivityReport, ActivitySearchParams, ActivitySearchResult, ActivitySubmitInput, ActivitySummary, ActivityUpdateInput,
} from "@/features/ipit/activity/types";
import { validateAttachmentFile } from "@/features/ipit/activity/validation";
import { ApiError, apiFetch, IPIT_API_URL, serverMessage } from "../api-client";

/**
 * Service laporan aktivitas (Phase 03E). Pola sama dengan service petani/lahan/unit usaha.
 *
 * KONTRAK API (backend/src/activity.ts; OpenAPI backend/openapi.yaml):
 *   POST   /ipit/activity-reports/search                       body: ActivitySearchParams → ActivitySearchResult
 *   GET    /ipit/activity-reports/summary?from=&to=            → ActivitySummary
 *   GET    /ipit/activity-reports/{id}                         → ActivityReport (nama lahan/unit/komoditas/siklus diperkaya server)
 *   GET    /ipit/activity-reports/{id}/history                 → ActivityHistoryEntry[]  (otoritatif di server)
 *   GET    /ipit/farmers/{farmerId}/activity-reports           → ActivityListItem[]
 *   GET    /ipit/companions/me/activity-reports                → ActivityListItem[]
 *   POST   /ipit/activity-reports/validate                     body: ActivityInput → { valid: boolean, issues: {code, field, message}[] }  (validasi relasi di server)
 *   POST   /ipit/activity-reports                              header Idempotency-Key; body: ActivityCreateInput {…, submit} → ActivityReport (draf bila submit=false)
 *   PATCH  /ipit/activity-reports/{id}                         body: ActivityUpdateInput → ActivityReport; HANYA draf; 409 VERSION_CONFLICT
 *   POST   /ipit/activity-reports/{id}/submit                  header Idempotency-Key; body: {expectedVersion} → ActivityReport; server menerbitkan reportNumber; menegakkan dokumentasi wajib per tipe
 *   POST   /ipit/activity-reports/{id}/corrections             body: ActivityCorrectionInput {changes, reason, expectedVersion} → ActivityReport (status corrected; riwayat mencatat sebelum/sesudah)
 *   POST   /ipit/activity-reports/{id}/needs-correction        body: {reason, expectedVersion} → ActivityReport
 *   POST   /ipit/activity-reports/{id}/archive                 body: {reason, expectedVersion} → ActivityReport
 *   POST   /ipit/activity-reports/{id}/attachments             multipart: file + metadata{id,fileName,mimeType,sizeBytes}; header Idempotency-Key = id lampiran → ActivityReport
 *          Penyimpanan privat S3-compatible; unduhan lewat URL bertanda tangan berumur pendek (ActivityAttachment.url). Validasi tipe/ukuran WAJIB di server.
 *   DELETE /ipit/activity-reports/{id}/attachments/{attachmentId}   → ActivityReport; hanya draf (409 ATTACHMENT_LOCKED bila sudah dikirim)
 * Server WAJIB: menurunkan Youth Companion dari sesi dan memastikan pendamping berwenang atas petani (farmer.activeCompanion), farmer valid dan dapat diakses,
 * lahan milik petani yang sama, unit usaha milik petani, komoditas milik unit, siklus milik komoditas, aturan status/transisi, alasan koreksi, optimistic locking,
 * idempotensi, audit append-only, dan validasi berkas. Frontend hanya lapisan UX.
 *
 * PERILAKU:
 *  - Semua dari API. Tanpa NEXT_PUBLIC_IPIT_API_URL setiap panggilan gagal dengan galat konfigurasi; tidak ada data pengganti.
 */
const GENERIC = "Terjadi kesalahan pada server. Coba lagi nanti.";
const NETWORK = "Tidak dapat terhubung ke server. Periksa koneksi Anda lalu coba lagi.";
const BAD = "Format data dari server tidak dikenali.";
const CODES: ActivityErrorCode[] = ["VERSION_CONFLICT", "FARMER_INVALID", "COMPANION_NOT_AUTHORIZED", "LAND_INVALID", "UNIT_INVALID", "COMMODITY_INVALID", "CYCLE_INVALID", "INVALID_TRANSITION", "ATTACHMENT_INVALID", "ATTACHMENT_LOCKED", "NOT_FOUND", "OTHER"];

function readFail<T>(err: unknown): ServiceResult<T> {
  if (err instanceof ApiError) {
    if (err.status === 401) return { kind: "unauthenticated" };
    if (err.status === 403) return { kind: "forbidden" };
    if (err.status === 404) return { kind: "error", message: "Laporan tidak ditemukan atau Anda tidak berhak melihatnya." };
    return { kind: "error", message: serverMessage(err, GENERIC) };
  }
  return { kind: "error", message: NETWORK };
}
export function writeFail<T>(err: unknown): ActivityMutationResult<T> {
  if (err instanceof ApiError) {
    if (err.status === 401) return { kind: "unauthenticated" };
    if (err.status === 403) return { kind: "forbidden" };
    if (err.status === 422 || err.status === 400) return { kind: "invalid", message: err.message, fieldErrors: err.fieldErrors };
    if (err.status === 409 || err.status === 404) {
      const code = (CODES as string[]).includes(err.code ?? "") ? (err.code as ActivityErrorCode) : err.status === 404 ? "NOT_FOUND" : "OTHER";
      return { kind: "rejected", code, message: err.message, serverVersion: err.serverRevision };
    }
    // Mode darurat server (hanya-baca): tetap dapat dicoba ulang; tampilkan pesan server agar pengguna tahu datanya aman di perangkat.
    if (err.status === 503 && err.code === "EMERGENCY_STOP") return { kind: "error", message: err.message };
    return { kind: "error", message: serverMessage(err, GENERIC) };
  }
  return { kind: "error", message: NETWORK };
}
/** true bila kegagalan bersifat sementara (jaringan/5xx) dan layak dicoba ulang dengan kunci idempotensi yang sama. */
export const isRetryable = <T,>(r: ActivityMutationResult<T>) => r.kind === "error";

/** Guard bentuk laporan dari server: menolak data rusak dan relasi yang tidak konsisten. */
export const isReport = (x: unknown): x is ActivityReport => {
  const r = x as ActivityReport | null;
  if (!r || typeof r.id !== "string" || typeof r.farmerId !== "string" || typeof r.type !== "string" || typeof r.title !== "string" || typeof r.date !== "string" || typeof r.version !== "number" || typeof r.status !== "string") return false;
  if (!["draft", "submitted", "needs-correction", "corrected", "archived"].includes(r.status)) return false;
  if (!r.companion || typeof r.companion.id !== "string" || !Array.isArray(r.attachments)) return false;
  if (r.cycleId && !r.commodityId) return false;
  if (r.commodityId && !r.businessUnitId) return false;
  return true;
};
const isSearch = (x: unknown): x is ActivitySearchResult => { const r = x as ActivitySearchResult | null; return !!r && Array.isArray(r.items) && typeof r.total === "number" && !!r.counts && !!r.facets && Array.isArray(r.facets.provinces); };
const isList = (x: unknown): x is ActivityListItem[] => Array.isArray(x) && x.every((i) => i && typeof i.id === "string" && typeof i.title === "string");
const isHistory = (x: unknown): x is ActivityHistoryEntry[] => Array.isArray(x) && x.every((h) => h && typeof h.id === "string" && typeof h.summary === "string");
const isSummary = (x: unknown): x is ActivitySummary => { const s = x as ActivitySummary | null; return !!s && !!s.counts && typeof s.counts.total === "number" && Array.isArray(s.byType) && Array.isArray(s.recent); };


export type AttachmentUpload = { id: string; fileName: string; mimeType: string; sizeBytes: number; blob: Blob; capturedAt?: string; capture?: { lat: number; lng: number; accuracyM: number | null; capturedAt: string } };

export function createActivityService(apiUrl: string) {
  const q = encodeURIComponent;
  const base = (id: string) => `/ipit/activity-reports/${q(id)}`;
  /** Server memvalidasi relasi (petani, pendamping aktif, lahan, unit, komoditas, siklus), kepemilikan laporan, dan transisi status. */
  const mut = async (apiFn: () => Promise<unknown>): Promise<ActivityMutationResult<ActivityReport>> => {
    try { const d = await apiFn(); return isReport(d) ? { kind: "ok", data: d } : { kind: "error", message: BAD }; } catch (e) { return writeFail(e); }
  };

  return {

    async search(params: ActivitySearchParams): Promise<ServiceResult<ActivitySearchResult>> {
      try { const d = await apiFetch<unknown>(apiUrl, "/ipit/activity-reports/search", { method: "POST", json: params }); return isSearch(d) ? { kind: "ok", data: d } : { kind: "error", message: BAD }; } catch (e) { return readFail(e); }
    },
    async get(id: string): Promise<ServiceResult<ActivityReport>> {
      try { const d = await apiFetch<unknown>(apiUrl, base(id)); return isReport(d) ? { kind: "ok", data: d } : { kind: "error", message: BAD }; } catch (e) { return readFail(e); }
    },
    async getHistory(id: string): Promise<ServiceResult<ActivityHistoryEntry[]>> {
      try { const d = await apiFetch<unknown>(apiUrl, `${base(id)}/history`); return isHistory(d) ? { kind: "ok", data: d } : { kind: "error", message: BAD }; } catch (e) { return readFail(e); }
    },
    /** Riwayat aktivitas satu petani (detail petani). */
    async byFarmer(farmerId: string): Promise<ServiceResult<ActivityListItem[]>> {
      try { const d = await apiFetch<unknown>(apiUrl, `/ipit/farmers/${q(farmerId)}/activity-reports`); return isList(d) ? { kind: "ok", data: d } : { kind: "error", message: BAD }; } catch (e) { return readFail(e); }
    },
    /** Aktivitas pendamping yang sedang login. */
    async byMe(): Promise<ServiceResult<ActivityListItem[]>> {
      try { const d = await apiFetch<unknown>(apiUrl, "/ipit/companions/me/activity-reports"); return isList(d) ? { kind: "ok", data: d } : { kind: "error", message: BAD }; } catch (e) { return readFail(e); }
    },
    async summary(from: string | null, to: string | null): Promise<ServiceResult<ActivitySummary>> {
      try {
        const qs = new URLSearchParams(); if (from) qs.set("from", from); if (to) qs.set("to", to);
        const d = await apiFetch<unknown>(apiUrl, `/ipit/activity-reports/summary${qs.size ? `?${qs}` : ""}`);
        return isSummary(d) ? { kind: "ok", data: d } : { kind: "error", message: BAD };
      } catch (e) { return readFail(e); }
    },

    /** Pra-validasi relasi (petani, pendamping, lahan, unit, komoditas, siklus). Server memiliki endpoint yang sama. */
    async validate(input: ActivityInput): Promise<ActivityMutationResult<{ valid: true }>> {
      try { await apiFetch<unknown>(apiUrl, "/ipit/activity-reports/validate", { method: "POST", json: input }); return { kind: "ok", data: { valid: true } }; } catch (e) { return writeFail(e); }
    },

    create: (input: ActivityCreateInput, key: string) =>
      mut(() => apiFetch<unknown>(apiUrl, "/ipit/activity-reports", { method: "POST", json: input, headers: { "Idempotency-Key": key } })),

    update: (id: string, input: ActivityUpdateInput) =>
      mut(() => apiFetch<unknown>(apiUrl, base(id), { method: "PATCH", json: input })),

    submit: (id: string, input: ActivitySubmitInput, key: string) =>
      mut(() => apiFetch<unknown>(apiUrl, `${base(id)}/submit`, { method: "POST", json: input, headers: { "Idempotency-Key": key } })),

    correct: (id: string, input: ActivityCorrectionInput) =>
      mut(() => apiFetch<unknown>(apiUrl, `${base(id)}/corrections`, { method: "POST", json: input })),
    markNeedsCorrection: (id: string, input: ActivityReasonInput) =>
      mut(() => apiFetch<unknown>(apiUrl, `${base(id)}/needs-correction`, { method: "POST", json: input })),
    archive: (id: string, input: ActivityReasonInput) =>
      mut(() => apiFetch<unknown>(apiUrl, `${base(id)}/archive`, { method: "POST", json: input })),

    /** Unggah dokumentasi ke penyimpanan privat server. Idempoten menurut id lampiran. Batas jumlah ditegakkan server. */
    async uploadAttachment(reportId: string, file: AttachmentUpload, existingCount = 0): Promise<ActivityMutationResult<ActivityReport>> {
      const bad = validateAttachmentFile({ name: file.fileName, type: file.mimeType, size: file.sizeBytes }, existingCount);
      if (bad) return { kind: "rejected", code: "ATTACHMENT_INVALID", message: bad };
      return mut(() => {
        const body = new FormData();
        body.append("file", file.blob, file.fileName);
        body.append("metadata", JSON.stringify({ id: file.id, fileName: file.fileName, mimeType: file.mimeType, sizeBytes: file.sizeBytes, capturedAt: file.capture?.capturedAt ?? file.capturedAt ?? null, capture: file.capture ? { source: "camera", ...file.capture } : null }));
        return apiFetch<unknown>(apiUrl, `${base(reportId)}/attachments`, { method: "POST", body, headers: { "Idempotency-Key": file.id } });
      });
    },
    removeAttachment: (reportId: string, attachmentId: string) =>
      mut(() => apiFetch<unknown>(apiUrl, `${base(reportId)}/attachments/${q(attachmentId)}`, { method: "DELETE" })),
    maxAttachments: MAX_ATTACHMENTS,
  };
}
export type ActivityService = ReturnType<typeof createActivityService>;
export const activityService = createActivityService(IPIT_API_URL);
