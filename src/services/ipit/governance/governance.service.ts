import type { DecisionDetail, GovernanceMe, MfaEnrollment, MfaStatus, ProposalView, Register, RegisterItem } from "@/features/ipit/governance/types";
import type { ReviewResult } from "@/features/ipit/review/types";
import { ApiError, apiFetch, IPIT_API_URL } from "../api-client";

/**
 * Layanan keputusan pemilik program (DEC-01..18) dan MFA. SEMUA data dan SETIAP keputusan otorisasi berasal dari backend.
 * Tanpa NEXT_PUBLIC_IPIT_API_URL hasilnya { kind: "unconfigured" } — persetujuan tidak dapat dipalsukan di UI.
 * Kata sandi dan kode OTP hanya diteruskan ke server dalam badan permintaan; tidak pernah disimpan atau dicatat di klien.
 */
function fail<T>(e: unknown): ReviewResult<T> {
  if (e instanceof ApiError) {
    if (e.status === 401) return { kind: "unauthenticated" };
    if (e.status === 403 || e.status === 409 || e.status === 400 || e.status === 422 || e.status === 404 || e.status === 429 || e.status === 503)
      return e.status === 403 && (!e.code || e.code === "FORBIDDEN") ? { kind: "forbidden", message: e.message } : { kind: "rejected", code: e.code ?? (e.status === 503 ? "EMERGENCY_STOP" : "REJECTED"), message: e.message };
    return { kind: "error", message: "Terjadi kesalahan pada server. Coba lagi nanti." };
  }
  return { kind: "error", message: "Tidak dapat terhubung ke server. Periksa koneksi Anda lalu coba lagi." };
}
const enc = encodeURIComponent;

export type StepUp = { password: string; otp: string };
export type EvidenceDownload = { blob: Blob; serverSha256: string | null; fileName: string };

export function createGovernanceService(apiUrl: string) {
  const configured = apiUrl !== "";
  async function call<T>(path: string, init: Parameters<typeof apiFetch>[2] = {}): Promise<ReviewResult<T>> {
    if (!configured) return { kind: "unconfigured" };
    try { return { kind: "ok", data: await apiFetch<T>(apiUrl, path, init) }; } catch (e) { return fail<T>(e); }
  }
  const post = <T,>(path: string, json: unknown) => call<T>(path, { method: "POST", json });
  return {
    configured,
    me: () => call<GovernanceMe>("/ipit/governance/me"),
    register: () => call<Register>("/ipit/governance/decisions"),
    decision: (id: string) => call<DecisionDetail>(`/ipit/governance/decisions/${enc(id)}`),
    /** Multipart: bagian 'payload' (JSON) + 'file'. Hash dokumen dihitung SERVER; klien tidak mengirim hash. */
    propose: (id: string, payload: { value: Record<string, unknown>; summary: string; decidedOn: string; evidenceRef: string }, file: File) => {
      const f = new FormData(); f.set("payload", JSON.stringify(payload)); f.set("file", file, file.name);
      return call<ProposalView>(`/ipit/governance/decisions/${enc(id)}/proposals`, { method: "POST", body: f });
    },
    /** contentSha256 = hash isi yang DITAMPILKAN ke approver; server menolak bila isi tersimpan berbeda (CONTENT_MISMATCH). */
    approve: (pid: string, contentSha256: string, s: StepUp) => post<ProposalView & { finalized: boolean }>(`/ipit/governance/proposals/${enc(pid)}/approve`, { contentSha256, password: s.password, otp: s.otp, confirmOwnerApproved: true }),
    reject: (pid: string, reason: string, s: StepUp) => post<ProposalView>(`/ipit/governance/proposals/${enc(pid)}/reject`, { reason, password: s.password, otp: s.otp }),
    withdraw: (pid: string, reason: string) => post<ProposalView>(`/ipit/governance/proposals/${enc(pid)}/withdraw`, { reason }),
    revoke: (id: string, reason: string, s: StepUp) => post<RegisterItem>(`/ipit/governance/decisions/${enc(id)}/revoke`, { reason, password: s.password, otp: s.otp }),
    /** Unduh dokumen bukti (sesi cookie). Server memverifikasi SHA-256 sebelum mengirim; UI menghitung ulang untuk ditampilkan. */
    evidence: async (pid: string): Promise<ReviewResult<EvidenceDownload>> => {
      if (!configured) return { kind: "unconfigured" };
      try {
        const res = await fetch(`${apiUrl}/ipit/governance/proposals/${enc(pid)}/evidence`, { credentials: "include", headers: { "X-IPIT-CSRF": "1" } });
        if (!res.ok) { let code: string | undefined, message = "Dokumen tidak dapat dibuka."; try { const j = await res.json(); code = j?.code; if (typeof j?.message === "string") message = j.message; } catch { /* bukan JSON */ } return fail(new ApiError(res.status, message, undefined, code)); }
        const cd = res.headers.get("content-disposition") ?? ""; const m = /filename="([^"]+)"/.exec(cd);
        return { kind: "ok", data: { blob: await res.blob(), serverSha256: res.headers.get("x-content-sha256"), fileName: m?.[1] ?? "dokumen-keputusan" } };
      } catch (e) { return fail(e); }
    },
    // ---- MFA (TOTP)
    mfaStatus: () => call<MfaStatus>("/ipit/auth/mfa"),
    /** Rahasia dikembalikan SEKALI; UI tidak menyimpannya di storage dan membuangnya setelah aktivasi. */
    mfaEnroll: (password: string) => post<MfaEnrollment>("/ipit/auth/mfa/enroll", { password }),
    mfaActivate: (code: string) => post<{ enrolled: true; recoveryCodes: string[] }>("/ipit/auth/mfa/activate", { code: code.replace(/\s/g, "") }),
    mfaRecover: (password: string, recoveryCode: string) => post<{ recovered: true; reenrollRequired: true; holdUntil: string | null }>("/ipit/auth/mfa/recover", { password, recoveryCode }),
    mfaDisable: (password: string, code: string) => post<{ enrolled: false }>("/ipit/auth/mfa/disable", { password, code: code.replace(/\s/g, "") }),
  };
}
export const governanceService = createGovernanceService(IPIT_API_URL);
export type GovernanceService = ReturnType<typeof createGovernanceService>;
