/**
 * Jadwal pemantauan hasil pemeriksaan otomatis setelah perbaikan dikirim (POST /ipit/registrations/status).
 * Berbatas & melambat: 6 permintaan dalam ±2,6 menit — di bawah batas server (10 cek per nomor per jam, termasuk cek awal & muat ulang).
 * Setelah habis, pendaftar memperbarui manual; status selalu dibaca ulang dari server (aman setelah halaman ditutup/di-refresh).
 */
export const STATUS_POLL_DELAYS_MS = [5_000, 10_000, 15_000, 25_000, 40_000, 60_000] as const;
