import type { Tone } from "@/components/ui/Badge";

/** Status pilot — DIHITUNG server dari evidence; UI tidak pernah menetapkan status sendiri. */
export type PilotStatus = "NOT STARTED" | "BLOCKED" | "READY" | "IN PROGRESS" | "PASS" | "FAIL" | "NOT VERIFIED";
export const PILOT_STATUSES: PilotStatus[] = ["NOT STARTED", "BLOCKED", "READY", "IN PROGRESS", "PASS", "FAIL", "NOT VERIFIED"];
export const STATUS_TONE: Record<PilotStatus, Tone> = { "NOT STARTED": "neutral", BLOCKED: "action", READY: "pending", "IN PROGRESS": "pending", PASS: "success", FAIL: "danger", "NOT VERIFIED": "neutral" };
export const STATUS_HINT: Record<PilotStatus, string> = {
  "NOT STARTED": "Prasyarat belum PASS dan belum ada evidence.", BLOCKED: "Terhambat (evidence BLOCKED atau syarat sistem belum terpenuhi).", READY: "Prasyarat terpenuhi; siap diuji.",
  "IN PROGRESS": "Sebagian evidence sudah dicatat.", PASS: "Evidence nyata memenuhi syarat dan diverifikasi pihak kedua.", FAIL: "Evidence terakhir FAIL.", "NOT VERIFIED": "Belum ada evidence yang memenuhi syarat/terverifikasi.",
};
export type PilotEnv = "staging" | "field" | "local" | "ci";
export type TestReq = { envs: PilotEnv[]; minEvidence: number; device?: boolean; authenticator?: boolean; diagnostic?: string[]; roles: string[] };
export type TestDef = { id: string; stage: string; title: string; description: string; expected: string; checks: string[]; ref: string; req: TestReq };
export type Review = { id: string; by: string; decision: "accept" | "reject"; note: string | null; at: string };
export type TestState = { id: string; stage: string; title: string; status: PilotStatus; reasons: string[]; evidenceCount: number;
  latest: null | { id: string; at: string; recordedBy: string; result: "PASS" | "FAIL" | "BLOCKED"; environment: string; hash: string; reviews: Review[] } };
export type StageState = { id: string; n: number; title: string; description: string; status: PilotStatus; reasons: string[]; prerequisites: string[]; tests: TestState[]; computed?: Record<string, unknown> };
export type AreaState = { id: string; title: string; status: PilotStatus; reasons: string[]; snapshotHash: string; required: number; approvals: { by: string; at: string; note: string }[]; rejections: { by: string; at: string; note: string }[]; staleSignoffs: number; signed: boolean };
export type Workflow = { planVersion: string; generatedAt: string; stages: StageState[]; areas: AreaState[]; chain: { intact: boolean; firstBrokenSeq: number | null; entries: number; headHash: string | null };
  decisions: { id: string; title: string; gateB: boolean; status: string }[]; approverReadiness: { required: number; ready: number; approvers: { name: string; mfa: boolean; hold: string | null }[] }; pilotComplete: boolean; rewardProduction: { status: "DISABLED"; reason: string } };
export type DiagSummary = { isAndroid: boolean; webdriver: boolean | null; geoOk: number; cameraFresh: boolean; idbOk: boolean; battery: boolean; deviceLabel: string | null };
export type Attachment = { id: string; sha256: string; mime: string; fileName: string; size: number; diagnostic: DiagSummary | null };
export type Evidence = { planVersion: string; testId: string; environment: PilotEnv; target: string; operator: string; executedAt: string; expected: string; actual: string; result: "PASS" | "FAIL" | "BLOCKED"; reason: string | null;
  appVersion: string; serverRelease: string | null; device: { model: string; os: string; browser: string } | null; authenticator: { app: string; version: string } | null; attachments: Attachment[]; references: { label: string; sha256: string | null }[] };
export type TestDetail = { test: TestDef; state: TestState; history: { id: string; seq: number; at: string; recordedBy: string; recordedRole: string; hash: string; evidence: Evidence; qualification: string[]; reviews: Review[] }[] };
export type EvidenceInput = { testId: string; environment: PilotEnv; target: string; operator: string; executedAt: string; actual: string; result: "PASS" | "FAIL" | "BLOCKED"; reason?: string; appVersion: string;
  device?: { model: string; os: string; browser: string }; authenticator?: { app: string; version: string }; attachments: string[]; references: { label: string; sha256?: string }[] };

/** datetime-local (waktu lokal perangkat) → UTC ISO berakhiran Z. */
export function localToUtcIso(v: string): string | null { if (!v) return null; const t = new Date(v); return Number.isNaN(t.getTime()) ? null : t.toISOString(); }
/** Validasi sisi klien (server tetap memvalidasi ulang). */
export function evidenceErrors(i: EvidenceInput, req: TestReq): Record<string, string> {
  const e: Record<string, string> = {};
  if (i.target.trim().length < 2) e.target = "Host/perangkat yang diuji wajib.";
  if (i.operator.trim().length < 2) e.operator = "Nama operator wajib.";
  if (!i.executedAt) e.executedAt = "Waktu pelaksanaan wajib.";
  if (i.actual.trim().length < 10) e.actual = "Tuliskan hasil aktual (min. 10 karakter).";
  if ((i.result === "FAIL" || i.result === "BLOCKED") && (i.reason ?? "").trim().length < 10) e.reason = "Alasan wajib untuk FAIL/BLOCKED.";
  if (!/^[\w.+-]{1,64}$/.test(i.appVersion)) e.appVersion = "Versi aplikasi yang diuji wajib.";
  if (i.result === "PASS" && req.device && !(i.device?.model && i.device?.os)) e.device = "Model & OS perangkat wajib untuk uji ini.";
  if (i.result === "PASS" && req.authenticator && !(i.authenticator?.app && i.authenticator?.version)) e.authenticator = "Aplikasi autentikator & versi wajib.";
  return e;
}
