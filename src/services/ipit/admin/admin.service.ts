import type { ReviewResult } from "@/features/ipit/review/types";
import { ApiError, apiFetch, IPIT_API_URL, serverMessage } from "../api-client";
import type { RegistrationDecision } from "@/features/ipit/registration-review";
import type { CheckFinding, CheckOutcome } from "@/features/ipit/registration-checks";
import type { ImageMetrics } from "@/features/ipit/image-quality";

/** Administrasi akun & pendaftaran (Super Admin). Semua dari backend: /ipit/admin/users*, /ipit/registrations. Otorisasi di server. */
export type AdminUser = { id: string; email: string; name: string; role: "super_admin" | "provincial_admin" | "youth_companion" | "reviewer"; province: string | null; reviewLimitIdr: number | null; active: boolean; createdAt: string };
export type RegistrationItem = { id: string; registrationNumber: string; fullName: string; nikMasked: string; provinceName: string; regencyName: string; status: string; submittedAt: string; updatedAt?: string | null; revisionCount?: number; checkOutcome?: CheckOutcome | null; documents: string[] };
export type RegistrationDocument = { id: string; docType: string; mime: string; sizeBytes: number; fileName: string; uploadedAt: string };
export type RegistrationHistory = { id: string; action: string; fromStatus: string; toStatus: string; note: string | null; fields: string[]; actorName: string; bySystem?: boolean; at: string };
export type RegistrationCheck = { id: string; trigger: "submit" | "resubmit" | "recheck"; outcome: CheckOutcome; applied: boolean; findings: CheckFinding[]; reason: string;
  metrics: { idPhoto?: ImageMetrics; profilePhoto?: ImageMetrics }; ocr: { ran: boolean; keywords: string[]; nikRead: boolean; nikMatch: boolean } | null; note: string | null; createdAt: string };
export type RegistrationDetail = { id: string; registrationNumber: string; fullName: string; nikMasked: string; provinceName: string; regencyName: string; status: "menunggu-verifikasi" | "perlu-perbaikan" | "disetujui" | "ditolak";
  publicNote: string | null; revisionFields: string[]; revisionCount: number; submittedAt: string; updatedAt: string | null; decidedAt: string | null; accountUserId: string | null; accountActivation: "pending" | "active" | "inactive" | null;
  profile: Record<string, string>; documents: RegistrationDocument[]; allowedDecisions: RegistrationDecision[]; history: RegistrationHistory[]; check?: RegistrationCheck | null; checkJob?: RegistrationCheckJob | null };
/** Job pemeriksaan otomatis putaran saat ini (server: registration_check_jobs). failed = perlu diperiksa manual / Periksa ulang. */
export type RegistrationCheckJob = { id: string; status: "pending" | "processing" | "completed" | "failed" | "superseded"; trigger: "submit" | "resubmit"; revision: number; attempts: number; nextRunAt: string | null; lastError: string | null; createdAt: string; finishedAt: string | null };
export type DecisionInput = { decision: RegistrationDecision; note: string; fields?: string[]; expectedStatus?: string };
export type DecisionResult = { id: string; status: string; account?: { userId: string; email: string; activationPending: true } };
export type RegistrationPage = { items: RegistrationItem[]; total: number; page: number; pageSize: number };
export type UserCreateInput = { email: string; name: string; role: AdminUser["role"]; province: string | null; password: string; reviewLimitIdr: number | null };
export type UserUpdateInput = Partial<Pick<AdminUser, "active" | "role" | "province" | "reviewLimitIdr">>;

function fail<T>(e: unknown): ReviewResult<T> {
  if (e instanceof ApiError) {
    if (e.status === 401) return { kind: "unauthenticated" };
    if (e.status === 403) return { kind: "forbidden", message: e.message };
    if ([400, 404, 409, 422, 429].includes(e.status)) {
      const detail = e.fieldErrors ? ` ${Object.values(e.fieldErrors).join(" ")}` : "";
      return { kind: "rejected", code: e.code ?? "REJECTED", message: `${e.message}${detail}` };
    }
    return { kind: "error", message: serverMessage(e, "Terjadi kesalahan pada server. Coba lagi nanti.") };
  }
  return { kind: "error", message: "Tidak dapat terhubung ke server. Periksa koneksi Anda lalu coba lagi." };
}

const isUser = (u: unknown): u is AdminUser => {
  const x = u as Record<string, unknown> | null;
  return !!x && typeof x.id === "string" && typeof x.email === "string" && typeof x.name === "string" && typeof x.role === "string" && typeof x.active === "boolean";
};

export function createAdminService(apiUrl: string) {
  async function call<T>(path: string, init: Parameters<typeof apiFetch>[2] = {}): Promise<ReviewResult<T>> {
    try { return { kind: "ok", data: await apiFetch<T>(apiUrl, path, init) }; } catch (e) { return fail<T>(e); }
  }
  const id = encodeURIComponent;
  return {
    /** Server: { items: AdminUser[] }. Bentuk lain → galat (tidak dirender). */
    users: async (): Promise<ReviewResult<AdminUser[]>> => {
      const r = await call<unknown>("/ipit/admin/users");
      if (r.kind !== "ok") return r;
      const items = (r.data as { items?: unknown } | null)?.items;
      return Array.isArray(items) && items.every(isUser) ? { kind: "ok", data: items } : { kind: "error", message: "Respons server tidak sesuai format daftar pengguna." };
    },
    createUser: (input: UserCreateInput) => call<AdminUser>("/ipit/admin/users", { method: "POST", json: input }),
    updateUser: (userId: string, input: UserUpdateInput) => call<AdminUser>(`/ipit/admin/users/${id(userId)}`, { method: "PATCH", json: input }),
    resetPassword: (userId: string, password: string, reason: string) => call<{ reset: true }>(`/ipit/admin/users/${id(userId)}/password-reset`, { method: "POST", json: { password, reason } }),
    registrations: (page: number, filter: { status?: string; q?: string } = {}) => {
      const p = new URLSearchParams({ page: String(page), pageSize: "20" }); if (filter.status) p.set("status", filter.status); if (filter.q?.trim()) p.set("q", filter.q.trim());
      return call<RegistrationPage>(`/ipit/registrations?${p}`);
    },
    registration: (regId: string) => call<RegistrationDetail>(`/ipit/registrations/${id(regId)}`),
    recheck: (regId: string) => call<RegistrationCheck>(`/ipit/registrations/${id(regId)}/recheck`, { method: "POST" }),
    decide: (regId: string, input: DecisionInput) => call<DecisionResult>(`/ipit/registrations/${id(regId)}/decision`, { method: "POST", json: input }),
    /** URL dokumen (dibuka di tab baru; cookie sesi ikut karena satu situs). */
    documentUrl: (regId: string, docId: string) => `${apiUrl}/ipit/registrations/${id(regId)}/documents/${id(docId)}`,
  };
}
export const adminService = createAdminService(IPIT_API_URL);
