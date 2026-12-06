import type { AiChannel, AiSettings, AiTestResult, ContributionAmounts, ContributionPhoto, ContributionRewardPage, OutstandingContribution, FarmerAiReviews, Appeal, AppealKind, AuditItem, LedgerPage, OpsDashboard, Paged, QueueItem, ReviewDetail, ReviewResult, RewardSetting } from "@/features/ipit/review/types";
import { ApiError, apiFetch, IPIT_API_URL } from "../api-client";

/**
 * Layanan tinjauan, ledger reward, audit, dan dasbor operasi. SEMUA data berasal dari backend IPIT.
 * Tanpa NEXT_PUBLIC_IPIT_API_URL layanan ini mengembalikan { kind: "unconfigured" } — tidak ada data pengganti.
 * Otorisasi ada di server; UI hanya menyembunyikan aksi.
 */
function fail<T>(e: unknown): ReviewResult<T> {
  if (e instanceof ApiError) {
    if (e.status === 401) return { kind: "unauthenticated" };
    if (e.status === 403) return { kind: "forbidden", message: e.message };
    if (e.status === 409 || e.status === 400 || e.status === 422 || e.status === 404) return { kind: "rejected", code: e.code ?? "REJECTED", message: e.message };
    return { kind: "error", message: "Terjadi kesalahan pada server. Coba lagi nanti." };
  }
  return { kind: "error", message: "Tidak dapat terhubung ke server. Periksa koneksi Anda lalu coba lagi." };
}
const qs = (o: Record<string, string | number | undefined>) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== "") p.set(k, String(v)); const s = p.toString(); return s ? `?${s}` : ""; };

export function createReviewService(apiUrl: string) {
  const configured = apiUrl !== "";
  async function call<T>(path: string, init: Parameters<typeof apiFetch>[2] = {}): Promise<ReviewResult<T>> {
    if (!configured) return { kind: "unconfigured" };
    try { return { kind: "ok", data: await apiFetch<T>(apiUrl, path, init) }; } catch (e) { return fail<T>(e); }
  }
  const post = <T,>(path: string, json: unknown) => call<T>(path, { method: "POST", json });
  return {
    configured,
    queue: (p: { status?: string; risk?: string; page?: number }) => call<Paged<QueueItem>>(`/ipit/review/queue${qs(p)}`),
    detail: (id: string) => call<ReviewDetail>(`/ipit/review/reports/${encodeURIComponent(id)}`),
    decideReport: (id: string, action: "approve" | "request-correction" | "reject" | "escalate", reason: string, expectedVersion: number) => post<unknown>(`/ipit/review/reports/${encodeURIComponent(id)}/decision`, { action, reason, expectedVersion }),
    retryAiJob: (jobId: string) => post<unknown>(`/ipit/review/ai-jobs/${encodeURIComponent(jobId)}/retry`, {}),
    ledger: (p: { status?: string; period?: string; page?: number }) => call<LedgerPage>(`/ipit/rewards/ledger${qs(p)}`),
    decideReward: (id: string, action: "approve" | "reject" | "hold", reason: string) => post<unknown>(`/ipit/rewards/${encodeURIComponent(id)}/decision`, { action, reason }),
    reverseReward: (id: string, reason: string) => post<unknown>(`/ipit/rewards/${encodeURIComponent(id)}/reverse`, { reason }),
    adjustReward: (id: string, amountIdr: number, reason: string) => post<unknown>(`/ipit/rewards/${encodeURIComponent(id)}/adjust`, { amountIdr, reason }),
    rewardSetting: () => call<RewardSetting>("/ipit/reward-settings"),
    aiSettings: () => call<AiSettings>("/ipit/ai-settings"),
    saveAiChannel: (channel: AiChannel, input: { baseUrl: string; model: string; apiKey: string }) => post<AiSettings>(`/ipit/ai-settings/${channel}`, input),
    testAiChannel: (channel: AiChannel) => post<AiTestResult>(`/ipit/ai-settings/${channel}/test`, {}),
    farmerAiReviews: (farmerId: string) => call<FarmerAiReviews>(`/ipit/farmers/${encodeURIComponent(farmerId)}/ai-reviews`),
    requestFarmerAiReview: (farmerId: string, kind: "data" | "progress") => post<FarmerAiReviews>(`/ipit/farmers/${encodeURIComponent(farmerId)}/ai-reviews`, { kind }),
    setRewardSetting: (input: { amountIdr: number; reference: string; reason: string }) => post<RewardSetting>("/ipit/reward-settings", input),
    disableRewardSetting: (reason: string) => post<RewardSetting>("/ipit/reward-settings/disable", { reason }),
    contributionAmounts: () => call<ContributionAmounts>("/ipit/reward-settings/contributions"),
    setContributionAmount: (input: { kind: string; amountIdr: number | null; reference: string; reason: string }) => post<ContributionAmounts>("/ipit/reward-settings/contributions", input),
    outstandingContributions: () => call<{ items: OutstandingContribution[] }>("/ipit/rewards/contributions/outstanding"),
    contributionRewards: (p: { status?: string; kind?: string; page?: number }) => call<ContributionRewardPage>(`/ipit/rewards/contributions${qs(p)}`),
    decideContributionReward: (id: string, action: "approve" | "reject", reason: string) => post<unknown>(`/ipit/rewards/contributions/${encodeURIComponent(id)}/decision`, { action, reason }),
    reverseContributionReward: (id: string, reason: string) => post<unknown>(`/ipit/rewards/contributions/${encodeURIComponent(id)}/reverse`, { reason }),
    /** Foto kamera aplikasi untuk petani ("farmers") / unit usaha ("business-units"). */
    contributionPhotos: (target: "farmers" | "business-units", id: string) => call<{ items: ContributionPhoto[] }>(target === "farmers" ? `/ipit/farmers/${encodeURIComponent(id)}/photos` : `/ipit/business-units/${encodeURIComponent(id)}/photos`),
    uploadContributionPhoto: (target: "farmers" | "business-units", id: string, p: { clientId: string; blob: Blob; capture: { lat: number; lng: number; accuracyM: number | null; capturedAt: string } }) => {
      const body = new FormData(); body.append("file", p.blob, "foto.jpg"); body.append("metadata", JSON.stringify({ id: p.clientId, capture: { source: "camera", ...p.capture } }));
      const init = { method: "POST", body, headers: { "Idempotency-Key": p.clientId } };
      return target === "farmers" ? call<ContributionPhoto>(`/ipit/farmers/${encodeURIComponent(id)}/photos`, init) : call<ContributionPhoto>(`/ipit/business-units/${encodeURIComponent(id)}/photos`, init);
    },
    /** Berkas foto (sesi + cakupan) sebagai URL objek lokal untuk pratinjau. */
    contributionPhotoBlob: async (url: string): Promise<string | null> => {
      if (!configured) return null;
      try { const r = await fetch(`${apiUrl}${url}`, { credentials: "include" }); return r.ok ? URL.createObjectURL(await r.blob()) : null; } catch { return null; }
    },
    appeals: (p: { status?: string; reportId?: string } = {}) => call<{ items: Appeal[] }>(`/ipit/appeals${qs(p)}`),
    fileAppeal: (input: { reportId: string; kind: AppealKind; reason: string }) => post<Appeal>("/ipit/appeals", input),
    startAppeal: (id: string) => post<Appeal>(`/ipit/appeals/${encodeURIComponent(id)}/start`, {}),
    resolveAppeal: (id: string, input: { outcome: "upheld" | "overturned"; resolution: string; adjustmentIdr?: number; expectedVersion: number }) => post<Appeal>(`/ipit/appeals/${encodeURIComponent(id)}/resolve`, input),
    withdrawAppeal: (id: string, reason: string) => post<Appeal>(`/ipit/appeals/${encodeURIComponent(id)}/withdraw`, { reason }),
    dashboard: () => call<OpsDashboard>("/ipit/dashboard/operations"),
    audit: (p: { entityType?: string; entityId?: string; action?: string; page?: number }) => call<Paged<AuditItem>>(`/ipit/audit${qs(p)}`),
    verifyAudit: () => call<{ intact: boolean; firstBrokenSeq: number | null; checkedAt: string }>("/ipit/audit/verify"),
  };
}
export const reviewService = createReviewService(IPIT_API_URL);
