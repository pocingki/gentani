/**
 * Tipe & helper murni untuk MFA (TOTP) — lihat backend/openapi.yaml (/ipit/auth/mfa*). Status berasal dari SERVER.
 * MFA dipakai untuk tindakan ber-step-up (kata sandi + kode TOTP), mis. sign-off pilot.
 */
/** Respons pendaftaran MFA — SEKALI tampil, hanya di state komponen. qrCodeDataUri = SVG dari backend (bukan dibuat ulang di browser). */
export type MfaEnrollment = { secret: string; otpauthUri: string; qrCodeDataUri?: string; expiresAt?: string };
/** Hanya QR SVG dari server yang diterima sebagai sumber <img> (bukan URL jaringan / skema lain). */
export const isSafeQrDataUri = (v: unknown): v is string => typeof v === "string" && /^data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+$/.test(v) && v.length < 200_000;
export type MfaStatus = {
  enrolled: boolean; pending: boolean; activatedAt: string | null; lockedUntil: string | null; recoveryCodesRemaining: number;
  /** MFA wajib untuk tindakan ber-step-up (false hanya di lingkungan non-produksi). */
  required: boolean; holdUntil: string | null;
};
export const isOtp = (s: string) => /^\d{6}$/.test(s.replace(/\s/g, ""));

/** Pesan pengguna untuk kode galat MFA / step-up (kode mesin tidak ditampilkan mentah). */
export const ERROR_TEXT: Record<string, string> = {
  REAUTH_FAILED: "Kata sandi salah.",
  MFA_INVALID: "Kode MFA salah atau sudah dipakai. Tunggu kode berikutnya di aplikasi autentikator.",
  MFA_LOCKED: "Terlalu banyak kode MFA salah. Coba lagi setelah 15 menit.",
  MFA_ENROLLMENT_REQUIRED: "MFA belum aktif. Daftarkan aplikasi autentikator di menu Keamanan Akun (MFA).",
  MFA_RECOVERY_HOLD: "MFA baru dipulihkan/direset. Tindakan ini ditahan sementara demi keamanan.",
  RATE_LIMITED: "Terlalu banyak percobaan. Tunggu sebentar.",
  ACCOUNT_LOCKED: "Akun dikunci sementara karena terlalu banyak percobaan gagal.",
  EMERGENCY_STOP: "Sistem dalam mode darurat (hanya-baca). Tindakan ini tidak dapat dilakukan saat ini.",
};
export const errorText = (code: string | undefined, fallback: string) => (code && ERROR_TEXT[code]) || fallback;
