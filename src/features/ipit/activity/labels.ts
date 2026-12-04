import { getActivityType, reportStatusOptions } from "@/config/activity";
import type { ReportStatus } from "./types";

export const STATUS_LABEL = Object.fromEntries(reportStatusOptions.map((s) => [s.value, s.label])) as Record<ReportStatus, string>;
/** Label tipe; nilai tak dikenal (mis. tipe lama dari server) ditampilkan apa adanya. */
export const typeLabel = (v: string) => getActivityType(v)?.label ?? v;
export const STATUS_HELP: Record<ReportStatus, string> = {
  draft: "Belum dikirim. Dapat diubah bebas.",
  submitted: "Sudah dikirim. Perubahan hanya lewat koreksi dengan alasan dan riwayat.",
  "needs-correction": "Ditandai perlu koreksi. Ubah melalui koreksi dengan alasan.",
  corrected: "Sudah dikoreksi. Riwayat koreksi tercatat.",
  archived: "Diarsipkan dan final. Tidak dapat diubah.",
};
export const timeRange = (s: string, e: string) => (s && e ? `${s}–${e}` : s || e || "");
