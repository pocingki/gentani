import type { ServiceResult } from "@/features/ipit/dashboard/types";
import type {
  AssignmentRecord, AuditEntry, CapacityRequestInput, CompanionCapacity, DuplicateCheckInput, DuplicateCheckResult,
  Farmer, FarmerCreateInput, FarmerSearchParams, FarmerSearchResult, FarmerUpdateInput, FarmerVerificationDecision, ConsentChangeInput, MutationErrorCode, MutationResult, ReassignInput,
} from "@/features/ipit/farmers/types";
import { applyFarmerSearch } from "@/features/ipit/farmers/query";
import { CONSENT_TEXT_VERSION } from "@/config/farmers";
import { ApiError, apiFetch, IPIT_API_URL, serverMessage } from "../api-client";

/**
 * Layanan data petani.
 *
 * KONTRAK BACKEND (backend/src, OpenAPI backend/openapi.yaml):
 * Semua memakai sesi cookie (credentials: include). Backend wajib memfilter/otorisasi per pengguna dari sesi.
 *
 *   POST  /ipit/farmers/search                 body: FarmerSearchParams → FarmerSearchResult
 *         (POST agar kata kunci — yang bisa berupa NIK — tidak muncul di URL, log akses, atau riwayat browser)
 *   GET   /ipit/farmers/{id}                   → Farmer            (nikMasked saja; NIK lengkap tidak pernah ada di sini)
 *   POST  /ipit/farmers                        header Idempotency-Key; body: FarmerCreateInput → Farmer
 *         409 {code:"DUPLICATE_NIK"} | 409 {code:"CAPACITY_FULL"} | 422 {fieldErrors}
 *   POST  /ipit/farmers/{id}/consent-evidence  multipart (file) → 204; berkas disimpan privat, tanpa URL publik
 *   PATCH /ipit/farmers/{id}                   body: FarmerUpdateInput → Farmer; 409 {code:"VERSION_CONFLICT"}
 *   POST  /ipit/farmers/duplicate-check        body: DuplicateCheckInput → DuplicateCheckResult (tanpa data pribadi lain)
 *   GET   /ipit/farmers/{id}/assignments       → AssignmentRecord[]
 *   POST  /ipit/farmers/{id}/assignments       body: ReassignInput → AssignmentRecord[]  (hanya admin; transaksi + kontrol konkurensi)
 *   GET   /ipit/farmers/{id}/history           → riwayat audit backend (dipetakan ke AuditEntry[] oleh toAuditEntries)
 *   POST  /ipit/farmers/{id}/reveal-nik        body: {reason ≥10} → {nik}  (hanya Super Admin; WAJIB tercatat di audit)
 *   GET   /ipit/companions/me/capacity         → CompanionCapacity | 404 POLICY_NOT_SET (batas belum ditetapkan pemilik program)
 *   POST  /ipit/companions/me/capacity-requests BELUM ADA di backend (alur persetujuan belum diputuskan; lihat docs/FRONTEND-BACKEND-INTEGRATION-MATRIX.md)
 *
 * PERILAKU:
 *  - Semua dari API. Tanpa NEXT_PUBLIC_IPIT_API_URL setiap panggilan gagal dengan galat konfigurasi; tidak ada data pengganti.
 * Pemeriksaan duplikat, kapasitas, dan aturan penugasan di klien hanya UX; backend yang berwenang.
 */

const GENERIC = "Terjadi kesalahan pada server. Coba lagi nanti.";
const NETWORK = "Tidak dapat terhubung ke server. Periksa koneksi Anda lalu coba lagi.";
const CODES: MutationErrorCode[] = ["DUPLICATE_NIK", "POSSIBLE_DUPLICATE", "CAPACITY_FULL", "VERSION_CONFLICT", "REASON_REQUIRED", "SAME_COMPANION", "OTHER"];

const ACTION: Record<string, AuditEntry["action"]> = { "farmer.create": "dibuat", "farmer.update": "diubah", "farmer.assign": "penugasan", "farmer.verify": "verifikasi", "farmer.reveal_nik": "tampil-nik" };
const str = (v: unknown) => (v === null || v === undefined ? null : String(v));
/** Adaptor: riwayat audit backend ({id, at, by, action, detail}) → AuditEntry. Entri dengan aksi tak dikenal diabaikan. */
export function toAuditEntries(data: unknown): AuditEntry[] | null {
  if (!Array.isArray(data)) return null;
  const out: AuditEntry[] = [];
  for (const raw of data as { id?: unknown; at?: unknown; by?: unknown; action?: unknown; detail?: Record<string, unknown> }[]) {
    const action = ACTION[String(raw?.action)];
    if (!action || typeof raw.at !== "string") continue;
    const det = raw.detail ?? {};
    const changes = action === "diubah" && Array.isArray(det.changes)
      ? (det.changes as { field?: unknown; previous?: unknown; next?: unknown }[]).map((c) => ({ field: String(c.field), previous: str(c.previous), next: str(c.next) }))
      : action === "verifikasi" ? [{ field: "verificationStatus", previous: str(det.from), next: str(det.to) }] : [];
    out.push({ id: String(raw.id ?? raw.at), at: raw.at, actor: typeof raw.by === "string" ? raw.by : "Sistem", action, changes, reason: str(det.reason ?? det.duplicateReviewReason) });
  }
  return out;
}

function readFail<T>(err: unknown): ServiceResult<T> {
  if (err instanceof ApiError) {
    if (err.status === 401) return { kind: "unauthenticated" };
    if (err.status === 403) return { kind: "forbidden" };
    if (err.status === 404) return { kind: "error", message: "Data tidak ditemukan atau Anda tidak berhak melihatnya." };
    return { kind: "error", message: serverMessage(err, GENERIC) };
  }
  return { kind: "error", message: NETWORK };
}

function writeFail<T>(err: unknown): MutationResult<T> {
  if (err instanceof ApiError) {
    if (err.status === 401) return { kind: "unauthenticated" };
    if (err.status === 403) return { kind: "forbidden" };
    if (err.status === 422 || err.status === 400) return { kind: "invalid", message: err.message, fieldErrors: err.fieldErrors };
    if (err.status === 409) {
      const code = (CODES as string[]).includes(err.code ?? "") ? (err.code as MutationErrorCode) : "OTHER";
      return { kind: "rejected", code, message: err.message };
    }
    return { kind: "error", message: serverMessage(err, GENERIC) };
  }
  return { kind: "error", message: NETWORK };
}

const isFarmer = (x: unknown): x is Farmer => {
  const f = x as Farmer | null;
  return !!f && typeof f.id === "string" && typeof f.fullName === "string" && !!f.address && Array.isArray(f.sectors) && typeof f.version === "number";
};
const isSearch = (x: unknown): x is FarmerSearchResult => {
  const r = x as FarmerSearchResult | null;
  return !!r && Array.isArray(r.items) && typeof r.total === "number" && !!r.facets && Array.isArray(r.facets.provinces);
};
const BAD_SHAPE = { kind: "error", message: "Format data dari server tidak dikenali." } as const;

export function createFarmerService(apiUrl: string) {

  return {

    async search(params: FarmerSearchParams): Promise<ServiceResult<FarmerSearchResult>> {
      try {
        const data = await apiFetch<unknown>(apiUrl, "/ipit/farmers/search", { method: "POST", json: params });
        return isSearch(data) ? { kind: "ok", data } : BAD_SHAPE;
      } catch (e) { return readFail(e); }
    },

    async get(id: string): Promise<ServiceResult<Farmer>> {
      try {
        const data = await apiFetch<unknown>(apiUrl, `/ipit/farmers/${encodeURIComponent(id)}`);
        return isFarmer(data) ? { kind: "ok", data } : BAD_SHAPE;
      } catch (e) { return readFail(e); }
    },

    async listAssignments(id: string): Promise<ServiceResult<AssignmentRecord[]>> {
      try {
        const data = await apiFetch<unknown>(apiUrl, `/ipit/farmers/${encodeURIComponent(id)}/assignments`);
        return Array.isArray(data) ? { kind: "ok", data: data as AssignmentRecord[] } : BAD_SHAPE;
      } catch (e) { return readFail(e); }
    },

    async listAudit(id: string): Promise<ServiceResult<AuditEntry[]>> {
      try {
        const entries = toAuditEntries(await apiFetch<unknown>(apiUrl, `/ipit/farmers/${encodeURIComponent(id)}/history`));
        return entries ? { kind: "ok", data: entries } : BAD_SHAPE;
      } catch (e) { return readFail(e); }
    },

    /** null = batas kapasitas belum ditetapkan pemilik program (404 POLICY_NOT_SET): tidak ada batas yang ditegakkan, banner disembunyikan. */
    async getMyCapacity(): Promise<ServiceResult<CompanionCapacity | null>> {
      try {
        const d = await apiFetch<CompanionCapacity>(apiUrl, "/ipit/companions/me/capacity");
        return typeof d?.activeFarmers === "number" && typeof d?.maxActiveFarmers === "number" ? { kind: "ok", data: d } : BAD_SHAPE;
      } catch (e) {
        if (e instanceof ApiError && e.status === 404 && e.code === "POLICY_NOT_SET") return { kind: "ok", data: null };
        return readFail(e);
      }
    },

    /** Hasil hanya untuk UX. Backend tetap memeriksa ulang saat pendaftaran dikirim. */
    async checkDuplicate(input: DuplicateCheckInput): Promise<ServiceResult<DuplicateCheckResult>> {
      try {
        const d = await apiFetch<DuplicateCheckResult>(apiUrl, "/ipit/farmers/duplicate-check", { method: "POST", json: input });
        return d && ["none", "possible", "exact"].includes(d.status) ? { kind: "ok", data: d } : BAD_SHAPE;
      } catch (e) { return readFail(e); }
    },

    async create(input: FarmerCreateInput, idempotencyKey: string): Promise<MutationResult<Farmer>> {
      try {
        const d = await apiFetch<unknown>(apiUrl, "/ipit/farmers", { method: "POST", json: input, headers: { "Idempotency-Key": idempotencyKey } });
        return isFarmer(d) ? { kind: "ok", data: d } : { kind: "error", message: BAD_SHAPE.message };
      } catch (e) { return writeFail(e); }
    },

    /** Berkas diunggah ke penyimpanan privat; UI tidak pernah menerima URL berkas. */
    async uploadConsentEvidence(id: string, file: File): Promise<MutationResult<null>> {
      try {
        const body = new FormData();
        body.append("file", file);
        await apiFetch<unknown>(apiUrl, `/ipit/farmers/${encodeURIComponent(id)}/consent-evidence`, { method: "POST", body });
        return { kind: "ok", data: null };
      } catch (e) { return writeFail(e); }
    },

    async update(id: string, input: FarmerUpdateInput): Promise<MutationResult<Farmer>> {
      try {
        const d = await apiFetch<unknown>(apiUrl, `/ipit/farmers/${encodeURIComponent(id)}`, { method: "PATCH", json: input });
        return isFarmer(d) ? { kind: "ok", data: d } : { kind: "error", message: BAD_SHAPE.message };
      } catch (e) { return writeFail(e); }
    },

    async reassign(id: string, input: ReassignInput): Promise<MutationResult<AssignmentRecord[]>> {
      try {
        // Kontrak backend: {companionId, reason}. Respons POST bukan daftar → riwayat dimuat ulang dari GET.
        await apiFetch<unknown>(apiUrl, `/ipit/farmers/${encodeURIComponent(id)}/assignments`, { method: "POST", json: { companionId: input.toCompanionId, reason: input.reason } });
        const d = await apiFetch<unknown>(apiUrl, `/ipit/farmers/${encodeURIComponent(id)}/assignments`);
        return Array.isArray(d) ? { kind: "ok", data: d as AssignmentRecord[] } : { kind: "error", message: BAD_SHAPE.message };
      } catch (e) { return writeFail(e); }
    },


    /** Mencabut atau mencatat ulang persetujuan pengumpulan data (append-only; versi teks = yang tampil di aplikasi). */
    async recordConsent(id: string, input: ConsentChangeInput): Promise<MutationResult<null>> {
      try {
        await apiFetch<unknown>(apiUrl, `/ipit/farmers/${encodeURIComponent(id)}/consents`, { method: "POST", json: { purpose: "data_collection", noticeVersion: CONSENT_TEXT_VERSION, ...input } });
        return { kind: "ok", data: null };
      } catch (e) { return writeFail(e); }
    },

    /** Keputusan verifikasi pendaftaran petani (Super Admin, Admin Provinsi, Reviewer — farmer:verify di server). Alasan wajib, tercatat di audit. */
    async setVerification(id: string, input: { status: FarmerVerificationDecision; reason: string }): Promise<MutationResult<Farmer>> {
      try {
        const d = await apiFetch<unknown>(apiUrl, `/ipit/farmers/${encodeURIComponent(id)}/verification`, { method: "POST", json: input });
        return isFarmer(d) ? { kind: "ok", data: d } : { kind: "error", message: BAD_SHAPE.message };
      } catch (e) { return writeFail(e); }
    },

    /** NIK lengkap: hanya pengguna berwenang dan wajib alasan. Pembukaan tercatat di audit. */
    async revealNik(id: string, reason: string): Promise<MutationResult<{ nik: string }>> {
      try {
        const d = await apiFetch<{ nik?: unknown }>(apiUrl, `/ipit/farmers/${encodeURIComponent(id)}/reveal-nik`, { method: "POST", json: { reason } });
        return typeof d?.nik === "string" ? { kind: "ok", data: { nik: d.nik } } : { kind: "error", message: BAD_SHAPE.message };
      } catch (e) { return writeFail(e); }
    },
  };
}

export const farmerService = createFarmerService(IPIT_API_URL);
