/** Tipe respons backend IPIT AI Field Operations (lihat backend/openapi.yaml). Bentuk dicek ringan di service. */
export type IpitRole = "super_admin" | "provincial_admin" | "youth_companion" | "reviewer";
export type RiskLevel = "low" | "medium" | "high";
export type Severity = "info" | "medium" | "high";

export type QueueItem = { id: string; reportNumber: string | null; title: string; activityType: string; date: string; farmerName: string; companionName: string; provinceName: string; reviewStatus: string; submittedAt: string | null; riskScore: number | null; riskLevel: RiskLevel | null; evidenceScore: number | null; flagCount: number };
export type Paged<T> = { total: number; page: number; pageSize: number; items: T[] };
export type Flag = { id: string; code: string; severity: Severity; message: string; detail: Record<string, unknown> };
export type Assessment = { id: string; reportVersion: number; evidenceScore: number; riskScore: number; riskLevel: RiskLevel; aiConfidence: number | null; factors: Record<string, unknown>; flags: Flag[]; createdAt: string };
export type Eligibility = { status: "eligible" | "ineligible" | "needs-review"; amountIdr: number; period: string | null; reasons: string[]; missing: string[]; isDemoRule: boolean; holdRecommended: boolean; ruleKey: string | null; ruleVersion: number | null };
export type LedgerEntry = { id: string; companionName: string; farmerName: string; reportId: string; reportNumber: string | null; reportTitle: string; ruleKey: string; ruleVersion: number; isDemoRule: boolean; policyLabel?: string | null; entryType: "reward" | "reversal" | "adjustment"; amountIdr: number; eligibilityStatus: string; approvalStatus: string; period: string | null; reason: string | null; reversesId: string | null; version: number; createdAt: string; approvedAt: string | null; approvedByName: string | null };
export type Decision = { id: string; targetType: string; action: string; byName: string; at: string; reason: string; prevStatus: string; newStatus: string };
export type AiJob = { id: string; kind: string; status: string; attempts: number; error: string | null; current: boolean; createdAt: string };
export type AiResult = { id: string; kind: string; attachmentId: string | null; reportVersion: number; provider: string; model: string; promptVersion: string; output: Record<string, unknown>; confidence: number | null; tokensIn: number | null; tokensOut: number | null; costUsd: number | null; createdAt: string };
export type EvidenceFile = { id: string; fileName: string; mimeType: string; sizeBytes: number; url?: string; sha256: string; perceptualHash: string | null; width: number | null; height: number | null };
export type ReviewDetail = {
  report: { id: string; reportNumber: string | null; title: string; description: string; date: string; version: number; status: string; farmerName?: string; [k: string]: unknown };
  reviewStatus: string; activityTypeLabel: string; evidenceFiles: EvidenceFile[];
  assessment: Assessment | null; assessmentIsCurrent: boolean; eligibility: Eligibility | null; ledger: LedgerEntry[]; decisions: Decision[];
  ai: { configured: boolean; unavailableReason?: string; jobs: AiJob[]; results: AiResult[]; notice: string };
};
export type OpsDashboard = {
  source: string; generatedAt: string; containsDemoData: boolean; farmers: number; companions: number;
  reports: { total: number; incoming: number; draft: number; validated: number; awaitingReview: number; escalated: number; needsCorrection: number; rejected: number; suspicious: number };
  photosNeedingReview: number; rewards: { pending: { count: number; amountIdr: number }; approved: { count: number; amountIdr: number }; onHold: { count: number; amountIdr: number }; rejected: { count: number } };
  byType: { type: string; label: string; count: number }[]; byRegion: { province: string; count: number }[]; byCompanion: { companionId: string; name: string; reports: number; approved: number }[];
  ai: null | { configured: boolean; jobsByStatus: Record<string, number>; manualFallback: number; results: number; tokensIn: number; tokensOut: number; costUsd: number | null; costNote: string | null };
  definitions: Record<string, string>;
};
export type AuditItem = { seq: number; at: string; actorName: string | null; actorRole: string | null; action: string; entityType: string; entityId: string | null; detail: unknown; hash: string };
export type LedgerPage = Paged<LedgerEntry> & { totals: { approvedIdr: number; pendingIdr: number; onHoldIdr: number; counts: Record<string, number> } };
export type ReviewResult<T> = { kind: "ok"; data: T } | { kind: "unconfigured" } | { kind: "unauthenticated" } | { kind: "forbidden"; message: string } | { kind: "rejected"; code: string; message: string } | { kind: "error"; message: string };

/** GET /ipit/reward-settings — nominal reward seragam untuk semua jenis laporan (diatur Super Admin). */
export type RewardSetting = {
  current: { amountIdr: number; version: number; reference: string | null; setBy: string; setAt: string } | null;
  conditions: { minAttachments: number; needsReportApproval: boolean; needsHumanRewardApproval: boolean; perMonthLimit: number | null };
  otherActiveRules: number;
  history: { version: number; amountIdr: number; active: boolean; reference: string | null; reason: string; setBy: string; setAt: string; endedAt: string | null }[];
};
export type AiChannel = "text" | "image";
export type AiChannelSetting = {
  channel: AiChannel; label: string; active: boolean; source: "aplikasi" | "env" | null; baseUrl: string; model: string;
  keyHint: string | null; keyStored: boolean; updatedBy: string | null; updatedAt: string | null;
  last7Days: { succeeded: number; failed: number; unavailable: number; queued: number };
  lastError: { last_error: string | null; finished_at: string | null } | null;
};
export type AiSettings = { channels: AiChannelSetting[]; agents: { id: string; name: string; channel: AiChannel; does: string }[]; requeued?: number };
export type AiTestStage = { key: "reachable" | "auth" | "model" | "request" | "response"; label: string; status: "ok" | "fail" | "unknown" };
/** real=false → server memakai penyedia tiruan (tes/dev): hasil BUKAN bukti koneksi ke penyedia sungguhan. */
export type AiTestResult = { ok: boolean; message: string; model?: string; latencyMs?: number; real?: boolean; stages?: AiTestStage[]; requestId?: string | null };
export type FarmerAiReview = { id: string; status: string; output: Record<string, unknown> | null; model: string | null; promptVersion: string | null; error: string | null; requestedAt: string; finishedAt: string | null };
export type FarmerAiReviews = { data: FarmerAiReview | null; progress: FarmerAiReview | null; available: { available: boolean; reason: string | null } };
export type AppealKind = "report-decision" | "reward-decision" | "reward-amount";
export type AppealStatus = "open" | "in-review" | "upheld" | "overturned" | "withdrawn";
export type Appeal = {
  id: string; reportId: string; ledgerId: string | null; kind: AppealKind; filedBy: string; reason: string; status: AppealStatus; handledBy: string | null;
  resolution: string | null; resolvedBy: string | null; resolvedAt: string | null; outcomeLedgerId: string | null; createdAt: string; version: number;
  reportTitle?: string; reportNumber?: string | null; filedByName?: string | null; handledByName?: string | null; resolvedByName?: string | null;
};

/** REWARD KONTRIBUSI pemuda pendamping: pendaftaran petani, pengukuran lahan, unit usaha (nominal per jenis dari Super Admin). */
export type ContributionKind = "farmer" | "land" | "unit";
export type ContributionAmounts = {
  kinds: { kind: ContributionKind; label: string; current: { amountIdr: number; reference: string | null; reason: string; setBy: string; setAt: string } | null }[];
  history: { kind: ContributionKind; label: string; amountIdr: number | null; reference: string | null; reason: string; setBy: string; setAt: string }[];
  /** Jumlah reward yang tercatat susulan saat nominal disimpan (kontribusi yang sudah memenuhi syarat). */
  created?: number;
};
/** Kontribusi pendamping yang belum menghasilkan reward + syarat yang kurang. */
export type OutstandingContribution = { kind: ContributionKind; kindLabel: string; sourceId: string; sourceTitle: string; sourceLink: string; missing: string };
export type ContributionReward = {
  id: string; kind: ContributionKind; kindLabel: string; sourceId: string; sourceTitle: string; sourceLink: string; companionId: string; companionName: string; farmerId: string; farmerName: string;
  entryType: "reward" | "reversal"; amountIdr: number; status: "pending" | "approved" | "rejected"; reason: string; reversesId: string | null; reversed: boolean; version: number; createdAt: string; decidedAt: string | null; decidedBy: string | null;
};
export type ContributionRewardPage = { items: ContributionReward[]; total: number; page: number; pageSize: number; totals: { approvedIdr: number; pendingIdr: number; counts: { pending: number; approved: number; rejected: number } } };
export type ContributionPhoto = { id: string; fileName: string; sizeBytes: number; capturedAt: string; lat: number; lng: number; accuracyM: number | null; uploadedAt: string; url: string; purged: boolean };
