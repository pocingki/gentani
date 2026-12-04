import type { AccountStatus, ApplicationStatus } from "./types";

export type StatusTone = "neutral" | "pending" | "action" | "success" | "danger";

export const STATUS_META: Record<
  ApplicationStatus,
  { label: string; tone: StatusTone; description: string }
> = {
  draft: {
    label: "Draft",
    tone: "neutral",
    description: "Pendaftaran Anda tersimpan sebagai draft dan belum dikirim.",
  },
  "menunggu-pengiriman": {
    label: "Menunggu Pengiriman",
    tone: "pending",
    description: "Data Anda hampir lengkap. Kirim pendaftaran agar dapat diperiksa.",
  },
  "menunggu-verifikasi": {
    label: "Menunggu Verifikasi",
    tone: "pending",
    description: "Pendaftaran Anda sudah diterima dan sedang diperiksa oleh admin GENTANI.",
  },
  "perlu-perbaikan": {
    label: "Perlu Perbaikan",
    tone: "action",
    description: "Ada data yang perlu Anda perbaiki sebelum pendaftaran dapat dilanjutkan.",
  },
  disetujui: {
    label: "Disetujui",
    tone: "success",
    description: "Pendaftaran Anda disetujui. Aktifkan akun dengan membuat kata sandi Anda sendiri, lalu masuk ke IPIT.",
  },
  aktif: {
    label: "Aktif",
    tone: "success",
    description: "Akun Anda aktif. Anda dapat masuk ke IPIT.",
  },
  ditolak: {
    label: "Ditolak",
    tone: "danger",
    description: "Pendaftaran Anda tidak dapat dilanjutkan.",
  },
};

export const ALL_STATUSES = Object.keys(STATUS_META) as ApplicationStatus[];

export type TimelineState = "done" | "current" | "upcoming" | "problem";
export type TimelineStep = { key: string; label: string; state: TimelineState };

/**
 * Menyusun timeline proses dari status terkini.
 * Alur normal: Draft → Menunggu Pengiriman → Menunggu Verifikasi → Disetujui → Aktif.
 * "Perlu Perbaikan" dan "Ditolak" menggantikan tahap yang bermasalah.
 */
export function buildTimeline(status: ApplicationStatus): TimelineStep[] {
  const base: { key: ApplicationStatus; label: string }[] = [
    { key: "draft", label: "Draft" },
    { key: "menunggu-pengiriman", label: "Menunggu Pengiriman" },
    { key: "menunggu-verifikasi", label: "Menunggu Verifikasi" },
    { key: "disetujui", label: "Disetujui" },
    { key: "aktif", label: "Aktif" },
  ];

  if (status === "perlu-perbaikan") {
    return [
      { key: "draft", label: "Draft", state: "done" },
      { key: "menunggu-pengiriman", label: "Menunggu Pengiriman", state: "done" },
      { key: "menunggu-verifikasi", label: "Menunggu Verifikasi", state: "done" },
      { key: "perlu-perbaikan", label: "Perlu Perbaikan", state: "problem" },
      { key: "disetujui", label: "Disetujui", state: "upcoming" },
      { key: "aktif", label: "Aktif", state: "upcoming" },
    ];
  }

  if (status === "ditolak") {
    return [
      { key: "draft", label: "Draft", state: "done" },
      { key: "menunggu-pengiriman", label: "Menunggu Pengiriman", state: "done" },
      { key: "menunggu-verifikasi", label: "Menunggu Verifikasi", state: "done" },
      { key: "ditolak", label: "Ditolak", state: "problem" },
    ];
  }

  const currentIndex = base.findIndex((b) => b.key === status);
  return base.map((b, i) => ({
    key: b.key,
    label: b.label,
    // Tahap "Aktif" yang sudah tercapai ditandai selesai
    state:
      status === "aktif" && i === base.length - 1
        ? "done"
        : i < currentIndex
          ? "done"
          : i === currentIndex
            ? "current"
            : "upcoming",
  }));
}

/** Tujuan setelah login berhasil. Dashboard dibangun pada tahap berikutnya. */
export const DASHBOARD_ROUTE = "/ipit/dashboard";
export const STATUS_ROUTE = "/ipit/application-status";

export function routeForAccount(status: AccountStatus): string | null {
  switch (status) {
    case "aktif":
      return DASHBOARD_ROUTE;
    case "menunggu-verifikasi":
      return STATUS_ROUTE;
    case "ditangguhkan":
      return null; // tetap di halaman login dan tampilkan informasi status
  }
}
