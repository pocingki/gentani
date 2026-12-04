/**
 * ATURAN TANGGAL INPUT: tanggal lapangan (aktivitas, persetujuan, lahir, siklus, keputusan) mengikuti KALENDER INDONESIA WIB (UTC+7).
 * "Hari ini" = tanggal WIB saat ini — sama di browser dan server, tidak bergantung zona waktu perangkat/server.
 *
 * Riwayat: (1) awalnya tanggal UTC → pukul 00:00–06:59 WIB tanggal hari ini ditolak "masa depan" (bug, ditemukan E2E live 2026-12-04);
 * (2) sempat UTC+9 (2026-12-04) → pukul 22:00–23:59 WIB tanggal ESOK diterima; (3) sekarang UTC+7 sesuai keputusan pemilik tugas.
 * Konsekuensi yang diketahui: pengguna WITA (UTC+8) 00:00–00:59 dan WIT (UTC+9) 00:00–01:59 waktu setempat belum dapat memasukkan
 * tanggal lokal "hari ini" (masih tanggal kemarin menurut WIB). Lihat docs/TIMEZONE-REGRESSION-REPORT.md.
 * Penyimpanan: tanggal disimpan sebagai string YYYY-MM-DD tanpa zona; stempel waktu sistem tetap ISO-8601 UTC.
 */
export const FIELD_UTC_OFFSET_H = 7;
export const todayIso = (now: Date = new Date()) => new Date(now.getTime() + FIELD_UTC_OFFSET_H * 3_600_000).toISOString().slice(0, 10);
