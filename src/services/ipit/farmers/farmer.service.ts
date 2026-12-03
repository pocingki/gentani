import type { ServiceResult } from "@/features/ipit/dashboard/types";
import type {
  AssignmentRecord, AuditEntry, CapacityRequestInput, CompanionCapacity, DuplicateCheckInput, DuplicateCheckResult,
  Farmer, FarmerCreateInput, FarmerSearchParams, FarmerSearchResult, FarmerUpdateInput, MutationErrorCode, MutationResult, ReassignInput,
} from "@/features/ipit/farmers/types";
import { applyFarmerSearch } from "@/features/ipit/farmers/query";
import { ApiError, apiFetch, delay, IPIT_API_URL } from "../api-client";
import { createDemoStore, type DemoStore } from "./demo-store";

/**
 * Layanan data petani.
 *
 * KONTRAK BACKEND YANG DIHARAPKAN — BELUM ADA; ini rancangan integrasi, bukan klaim endpoint berjalan.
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
 *   GET   /ipit/farmers/{id}/audit             → AuditEntry[]
 *   POST  /ipit/farmers/{id}/nik-reveal        body: {reason} → {nik}  (hanya berwenang; WAJIB tercatat di audit)
 *   GET   /ipit/companions/me/capacity         → CompanionCapacity
 *   POST  /ipit/companions/me/capacity-requests body: CapacityRequestInput → CompanionCapacity
 *
 * PERILAKU:
 * - apiUrl kosong → MODE DEMO: data contoh berlabel di memori halaman (tidak persisten, tanpa storage browser).
 * - apiUrl terisi → semua dari API. Kegagalan TIDAK pernah jatuh diam-diam ke data demo.
 * Pemeriksaan duplikat, kapasitas, dan aturan penugasan di klien hanya UX; backend yang berwenang.
 */

const GENERIC = "Terjadi kesalahan pada server. Coba lagi nanti.";
const NETWORK = "Tidak dapat terhubung ke server. Periksa koneksi Anda lalu coba lagi.";
const CODES: MutationErrorCode[] = ["DUPLICATE_NIK", "POSSIBLE_DUPLICATE", "CAPACITY_FULL", "VERSION_CONFLICT", "REASON_REQUIRED", "SAME_COMPANION", "NOT_AVAILABLE_IN_DEMO", "OTHER"];

function readFail<T>(err: unknown): ServiceResult<T> {
  if (err instanceof ApiError) {
    if (err.status === 401) return { kind: "unauthenticated" };
    if (err.status === 403) return { kind: "forbidden" };
    if (err.status === 404) return { kind: "error", message: "Data tidak ditemukan atau Anda tidak berhak melihatnya." };
    return { kind: "error", message: GENERIC };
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
    return { kind: "error", message: GENERIC };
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

export function createFarmerService(apiUrl: string, demoStore: DemoStore = createDemoStore()) {
  const isMock = apiUrl === "";
  const demoRead = async <T,>(fn: () => T | null, ms = 300): Promise<ServiceResult<T>> => {
    await delay(ms);
    const v = fn();
    return v === null ? { kind: "error", message: "Data demo tidak ditemukan." } : { kind: "ok", data: v, demo: true };
  };

  return {
    isMock,

    async search(params: FarmerSearchParams): Promise<ServiceResult<FarmerSearchResult>> {
      if (isMock) return demoRead(() => applyFarmerSearch(demoStore.all(), params));
      try {
        const data = await apiFetch<unknown>(apiUrl, "/ipit/farmers/search", { method: "POST", json: params });
        return isSearch(data) ? { kind: "ok", data, demo: false } : BAD_SHAPE;
      } catch (e) { return readFail(e); }
    },

    async get(id: string): Promise<ServiceResult<Farmer>> {
      if (isMock) return demoRead(() => demoStore.get(id));
      try {
        const data = await apiFetch<unknown>(apiUrl, `/ipit/farmers/${encodeURIComponent(id)}`);
        return isFarmer(data) ? { kind: "ok", data, demo: false } : BAD_SHAPE;
      } catch (e) { return readFail(e); }
    },

    async listAssignments(id: string): Promise<ServiceResult<AssignmentRecord[]>> {
      if (isMock) return demoRead(() => demoStore.assignments(id), 200);
      try {
        const data = await apiFetch<unknown>(apiUrl, `/ipit/farmers/${encodeURIComponent(id)}/assignments`);
        return Array.isArray(data) ? { kind: "ok", data: data as AssignmentRecord[], demo: false } : BAD_SHAPE;
      } catch (e) { return readFail(e); }
    },

    async listAudit(id: string): Promise<ServiceResult<AuditEntry[]>> {
      if (isMock) return demoRead(() => demoStore.audit(id), 200);
      try {
        const data = await apiFetch<unknown>(apiUrl, `/ipit/farmers/${encodeURIComponent(id)}/audit`);
        return Array.isArray(data) ? { kind: "ok", data: data as AuditEntry[], demo: false } : BAD_SHAPE;
      } catch (e) { return readFail(e); }
    },

    async getMyCapacity(): Promise<ServiceResult<CompanionCapacity>> {
      if (isMock) return demoRead(() => demoStore.capacity(), 150);
      try {
        const d = await apiFetch<CompanionCapacity>(apiUrl, "/ipit/companions/me/capacity");
        return typeof d?.activeFarmers === "number" && typeof d?.maxActiveFarmers === "number" ? { kind: "ok", data: d, demo: false } : BAD_SHAPE;
      } catch (e) { return readFail(e); }
    },

    /** Hasil hanya untuk UX. Backend tetap memeriksa ulang saat pendaftaran dikirim. */
    async checkDuplicate(input: DuplicateCheckInput): Promise<ServiceResult<DuplicateCheckResult>> {
      if (isMock) { await delay(250); return { kind: "ok", data: demoStore.checkDuplicate(input), demo: true }; }
      try {
        const d = await apiFetch<DuplicateCheckResult>(apiUrl, "/ipit/farmers/duplicate-check", { method: "POST", json: input });
        return d && ["none", "possible", "exact"].includes(d.status) ? { kind: "ok", data: d, demo: false } : BAD_SHAPE;
      } catch (e) { return readFail(e); }
    },

    async create(input: FarmerCreateInput, idempotencyKey: string): Promise<MutationResult<Farmer>> {
      if (isMock) { await delay(500); return demoStore.create(input, idempotencyKey); }
      try {
        const d = await apiFetch<unknown>(apiUrl, "/ipit/farmers", { method: "POST", json: input, headers: { "Idempotency-Key": idempotencyKey } });
        return isFarmer(d) ? { kind: "ok", data: d, demo: false, persisted: true } : { kind: "error", message: BAD_SHAPE.message };
      } catch (e) { return writeFail(e); }
    },

    /** Berkas diunggah ke penyimpanan privat; UI tidak pernah menerima URL berkas. */
    async uploadConsentEvidence(id: string, file: File): Promise<MutationResult<null>> {
      if (isMock) return { kind: "ok", data: null, demo: true, persisted: false };
      try {
        const body = new FormData();
        body.append("file", file);
        await apiFetch<unknown>(apiUrl, `/ipit/farmers/${encodeURIComponent(id)}/consent-evidence`, { method: "POST", body });
        return { kind: "ok", data: null, demo: false, persisted: true };
      } catch (e) { return writeFail(e); }
    },

    async update(id: string, input: FarmerUpdateInput): Promise<MutationResult<Farmer>> {
      if (isMock) { await delay(400); return demoStore.update(id, input); }
      try {
        const d = await apiFetch<unknown>(apiUrl, `/ipit/farmers/${encodeURIComponent(id)}`, { method: "PATCH", json: input });
        return isFarmer(d) ? { kind: "ok", data: d, demo: false, persisted: true } : { kind: "error", message: BAD_SHAPE.message };
      } catch (e) { return writeFail(e); }
    },

    async reassign(id: string, input: ReassignInput): Promise<MutationResult<AssignmentRecord[]>> {
      if (isMock) { await delay(400); return demoStore.reassign(id, input); }
      try {
        const d = await apiFetch<unknown>(apiUrl, `/ipit/farmers/${encodeURIComponent(id)}/assignments`, { method: "POST", json: input });
        return Array.isArray(d) ? { kind: "ok", data: d as AssignmentRecord[], demo: false, persisted: true } : { kind: "error", message: BAD_SHAPE.message };
      } catch (e) { return writeFail(e); }
    },

    async requestCapacityIncrease(input: CapacityRequestInput): Promise<MutationResult<CompanionCapacity>> {
      if (isMock) { await delay(300); return demoStore.requestCapacity(input); }
      try {
        const d = await apiFetch<CompanionCapacity>(apiUrl, "/ipit/companions/me/capacity-requests", { method: "POST", json: input });
        return typeof d?.maxActiveFarmers === "number" ? { kind: "ok", data: d, demo: false, persisted: true } : { kind: "error", message: BAD_SHAPE.message };
      } catch (e) { return writeFail(e); }
    },

    /** NIK lengkap: hanya pengguna berwenang dan wajib alasan. Tidak ada NIK pada data demo. */
    async revealNik(id: string, reason: string): Promise<MutationResult<{ nik: string }>> {
      if (isMock) return { kind: "rejected", code: "NOT_AVAILABLE_IN_DEMO", message: "Data demo tidak memiliki NIK sungguhan, sehingga tidak ada yang dapat ditampilkan." };
      try {
        const d = await apiFetch<{ nik?: unknown }>(apiUrl, `/ipit/farmers/${encodeURIComponent(id)}/nik-reveal`, { method: "POST", json: { reason } });
        return typeof d?.nik === "string" ? { kind: "ok", data: { nik: d.nik }, demo: false, persisted: true } : { kind: "error", message: BAD_SHAPE.message };
      } catch (e) { return writeFail(e); }
    },
  };
}

export const farmerService = createFarmerService(IPIT_API_URL);
