import { STATUS_ROUTE } from "@/features/ipit/status";
import { contactHref, links } from "@/lib/site";
import type { SessionResult, SessionUser } from "./types";

/**
 * Keputusan akses dashboard. DEFAULT-DENY: hanya akun berstatus "aktif" yang diizinkan.
 *
 * PENTING: ini hanya lapisan UX di sisi klien. Penegakan akses yang sebenarnya WAJIB
 * dilakukan server-side (validasi sesi pada setiap request data + proteksi route di
 * server/middleware). Menyembunyikan halaman di klien bukan mekanisme keamanan.
 */
export type AccessDecision =
  | { allowed: true; user: SessionUser }
  | {
      allowed: false;
      reason: "unauthenticated" | "pending" | "suspended" | "rejected" | "forbidden" | "error";
      title: string;
      message: string;
      action?: { label: string; href: string };
    };

export function resolveAccess(session: SessionResult): AccessDecision {
  switch (session.kind) {
    case "unauthenticated":
      return {
        allowed: false,
        reason: "unauthenticated",
        title: "Masuk untuk membuka dashboard",
        message: "Sesi Anda tidak ditemukan atau telah berakhir. Silakan login kembali.",
        action: { label: "Login Pemuda", href: links.ipitLogin },
      };
    case "forbidden":
      return {
        allowed: false,
        reason: "forbidden",
        title: "Akses tidak diizinkan",
        message: session.message ?? "Akun Anda tidak memiliki izin untuk membuka dashboard.",
        action: { label: "Lihat Status Pendaftaran", href: STATUS_ROUTE },
      };
    case "error":
      return {
        allowed: false,
        reason: "error",
        title: "Sesi tidak dapat diperiksa",
        message: session.message,
      };
    case "ok": {
      const status = session.user.accountStatus;
      if (status === "aktif") return { allowed: true, user: session.user };
      if (status === "menunggu-verifikasi")
        return {
          allowed: false,
          reason: "pending",
          title: "Pendaftaran Anda masih diperiksa",
          message: "Dashboard dapat dibuka setelah pendaftaran disetujui dan akun diaktifkan.",
          action: { label: "Lihat Status Pendaftaran", href: STATUS_ROUTE },
        };
      if (status === "ditangguhkan")
        return {
          allowed: false,
          reason: "suspended",
          title: "Akun Anda sedang ditangguhkan",
          message: "Anda belum dapat membuka dashboard. Hubungi admin GENTANI untuk tindak lanjut.",
          ...(contactHref ? { action: { label: "Hubungi Admin GENTANI", href: contactHref } } : {}),
        };
      if (status === "ditolak")
        return {
          allowed: false,
          reason: "rejected",
          title: "Pendaftaran tidak dapat dilanjutkan",
          message: "Akun ini tidak memiliki akses ke dashboard.",
          action: { label: "Lihat Status Pendaftaran", href: STATUS_ROUTE },
        };
      // Status tak dikenal: tolak (default-deny)
      return {
        allowed: false,
        reason: "forbidden",
        title: "Akses tidak diizinkan",
        message: "Status akun tidak dikenali sehingga akses ditolak.",
        action: { label: "Lihat Status Pendaftaran", href: STATUS_ROUTE },
      };
    }
  }
}
