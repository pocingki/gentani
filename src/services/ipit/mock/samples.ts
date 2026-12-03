import type { ApplicationRecord, ApplicationStatus } from "@/features/ipit/types";

/** Data contoh untuk MODE DEMO. Bukan data pendaftar sesungguhnya. */
export function sampleApplication(status: ApplicationStatus): ApplicationRecord {
  const notes: Partial<Record<ApplicationStatus, string>> = {
    "perlu-perbaikan": "Contoh catatan untuk pendaftar: mohon unggah ulang dokumen dengan gambar yang lebih jelas.",
    ditolak: "Contoh catatan untuk pendaftar: pendaftaran belum dapat dilanjutkan.",
  };
  return {
    registrationNumber: "DEMO-000000",
    applicantName: "Nama Pendaftar (contoh)",
    submittedAt: status === "draft" || status === "menunggu-pengiriman" ? null : "2026-01-01T00:00:00.000Z",
    status,
    publicNote: notes[status],
  };
}

const KEY = "ipit.demo.application";

/** Ringkasan non-sensitif pendaftaran demo (tanpa NIK, kontak, dokumen). Hanya di sessionStorage. */
export type DemoSummary = { registrationNumber: string; applicantName: string; submittedAt: string };

export function saveDemoSummary(s: DemoSummary) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage tidak tersedia */
  }
}

export function loadDemoSummary(): DemoSummary | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as DemoSummary) : null;
  } catch {
    return null;
  }
}
