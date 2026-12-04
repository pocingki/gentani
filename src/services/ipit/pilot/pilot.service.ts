import type { Attachment, AreaState, EvidenceInput, TestDetail, TestState, Workflow } from "@/features/ipit/pilot/types";
import type { ReviewResult } from "@/features/ipit/review/types";
import { ApiError, apiFetch, IPIT_API_URL } from "../api-client";

/**
 * Layanan Controlled Pilot. Status SELALU dihitung server dari evidence; tanpa NEXT_PUBLIC_IPIT_API_URL hasilnya { kind: "unconfigured" }
 * (evidence pilot tidak dapat dipalsukan di UI). Kata sandi & OTP sign-off hanya diteruskan ke server.
 */
function fail<T>(e: unknown): ReviewResult<T> {
  if (e instanceof ApiError) {
    if (e.status === 401) return { kind: "unauthenticated" };
    if (e.status === 403 && (!e.code || e.code === "FORBIDDEN")) return { kind: "forbidden", message: e.message };
    if (e.status < 500) return { kind: "rejected", code: e.code ?? (e.status === 503 ? "EMERGENCY_STOP" : "REJECTED"), message: e.message };
    if (e.status === 503) return { kind: "rejected", code: e.code ?? "EMERGENCY_STOP", message: e.message };
    return { kind: "error", message: "Terjadi kesalahan pada server. Coba lagi nanti." };
  }
  return { kind: "error", message: "Tidak dapat terhubung ke server. Periksa koneksi Anda lalu coba lagi." };
}
const enc = encodeURIComponent;

export function createPilotService(apiUrl: string) {
  const configured = apiUrl !== "";
  async function call<T>(path: string, init: Parameters<typeof apiFetch>[2] = {}): Promise<ReviewResult<T>> {
    if (!configured) return { kind: "unconfigured" };
    try { return { kind: "ok", data: await apiFetch<T>(apiUrl, path, init) }; } catch (e) { return fail<T>(e); }
  }
  const post = <T,>(path: string, json: unknown) => call<T>(path, { method: "POST", json });
  async function download(path: string, fallback: string): Promise<ReviewResult<{ blob: Blob; fileName: string; sha256: string | null }>> {
    if (!configured) return { kind: "unconfigured" };
    try {
      const res = await fetch(apiUrl + path, { credentials: "include", headers: { "X-IPIT-CSRF": "1" } });
      if (!res.ok) { let code: string | undefined, message = "Berkas tidak dapat diunduh."; try { const j = await res.json(); code = j?.code; if (typeof j?.message === "string") message = j.message; } catch { /* bukan JSON */ } return fail(new ApiError(res.status, message, undefined, code)); }
      const m = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "");
      return { kind: "ok", data: { blob: await res.blob(), fileName: m?.[1] ?? fallback, sha256: res.headers.get("x-content-sha256") } };
    } catch (e) { return fail(e); }
  }
  return {
    configured,
    workflow: () => call<Workflow>("/ipit/pilot/workflow"),
    test: (id: string) => call<TestDetail>(`/ipit/pilot/tests/${enc(id)}`),
    /** Lampiran: server menghitung SHA-256 dan menolak isi sensitif; klien tidak mengirim hash. */
    upload: (file: File) => { const f = new FormData(); f.set("file", file, file.name); return call<Attachment>("/ipit/pilot/attachments", { method: "POST", body: f }); },
    record: (i: EvidenceInput) => post<{ id: string; hash: string; test: TestState }>("/ipit/pilot/evidence", i),
    review: (evidenceId: string, decision: "accept" | "reject", note: string) => post<{ id: string; test: TestState }>(`/ipit/pilot/evidence/${enc(evidenceId)}/review`, { decision, note }),
    signoff: (area: string, decision: "approve" | "reject", note: string, s: { password: string; otp: string }) => post<{ id: string; area: AreaState }>("/ipit/pilot/signoffs", { area, decision, note, password: s.password, otp: s.otp }),
    attachment: (id: string) => download(`/ipit/pilot/attachments/${enc(id)}`, "lampiran"),
    reportMarkdown: () => download("/ipit/pilot/report?format=md", "laporan-pilot.md"),
    reportJson: () => download("/ipit/pilot/report", "laporan-pilot.json"),
  };
}
export const pilotService = createPilotService(IPIT_API_URL);
export type PilotService = ReturnType<typeof createPilotService>;
