# Job pemeriksaan otomatis pendaftaran (tahan crash)

Berlaku sejak migrasi `017_registration_check_jobs.sql`. Pemeriksaan otomatis pendaftaran Pemuda Pendamping meliputi aturan NIK dan isian, kualitas foto, foto ganda, dan OCR KTP. Pemeriksaan ini tidak lagi berjalan di dalam permintaan HTTP. Untuk foto yang sulit dibaca, OCR bisa memakan waktu lebih dari 30 detik.

## Alur

1. `POST /ipit/registrations` dan `POST /ipit/registrations/resubmit` memvalidasi isian dan dokumen, lalu menyimpan pendaftaran atau perbaikannya. Pada transaksi yang sama, sistem membuat satu baris `registration_check_jobs` dengan status `pending` untuk pasangan (pendaftaran, putaran). Jika baris job gagal dibuat, pendaftaran dibatalkan dan berkasnya dihapus. Tidak ada pendaftaran yang tersimpan tanpa job.
2. Respons dikirim segera:
   - Kirim: `201 { registrationNumber, submittedAt }`.
   - Perbaikan: `202 { registrationNumber, status: "menunggu-verifikasi", revisionCount, checkInProgress: true }`. Respons ini **bukan** hasil final.
3. Worker (`src/registration-jobs.ts`, dijalankan `startHttp`) mengambil job dengan `UPDATE` bersyarat di dalam `BEGIN IMMEDIATE`, sehingga dua worker tidak pernah memegang job yang sama. Worker memegang sewa (`lease_until`) dan memperpanjangnya tiap ¼ sewa.
4. Hasil ditulis dalam **satu transaksi**, dan hanya jika sewa masih dipegang worker tersebut. Transaksi itu berisi:
   - baris `registration_checks`;
   - `applyOutcome`, yang menerapkan hasil hanya jika status masih `menunggu-verifikasi` dan putarannya sama;
   - perubahan job menjadi `completed`.
5. Pendaftar melihat `checkInProgress: true` di `POST /ipit/registrations/status` selama job belum selesai. Halaman status memantau hasilnya dengan jadwal berbatas: 6 permintaan dalam sekitar 2,6 menit. Status selalu dibaca dari server, jadi tetap benar setelah halaman di-refresh atau ditutup.

## Status job

| status | arti |
|---|---|
| `pending` | menunggu diambil (atau menunggu jeda percobaan ulang `next_run_at`) |
| `processing` | dipegang worker `lease_owner` sampai `lease_until` |
| `completed` | hasil tertulis (`check_id`); tidak diproses lagi |
| `failed` | batas percobaan habis; admin menerima notifikasi, dan detail pendaftaran menampilkan "Pemeriksaan otomatis gagal" |
| `superseded` | pendaftaran berubah (keputusan admin atau putaran baru) sebelum diperiksa, jadi OCR tidak dijalankan |

## Pemulihan dan batasan

- **Crash / SIGKILL / listrik padam:** job tetap `processing` sampai sewanya habis, lalu diambil ulang oleh worker berikutnya, termasuk saat server start lagi. Saat start, server mencatat log `pemulihan job pemeriksaan saat start`. Setiap pengambilan ulang tercatat di jejak audit sebagai `registration.check_job.recovered`. Pendaftaran tetap terlihat di antrean admin.
- **Worker lama yang "bangun" setelah sewanya diambil** tidak menulis apa pun (`LeaseLost`).
- **Percobaan ulang:**
  - Galat sementara memicu percobaan ulang dengan jeda `REG_CHECK_RETRY_BASE_MS × 2^(n−1)`, maksimum `REG_CHECK_RETRY_MAX_MS`, dan tercatat di audit sebagai `registration.check_job.retry`.
  - Setelah `REG_CHECK_MAX_ATTEMPTS` percobaan, job menjadi `failed` dan tercatat sebagai `registration.check_job.failed`.
  - Pengambilan oleh proses yang mati juga dihitung sebagai percobaan, sehingga foto yang membuat proses crash tidak memicu crash berulang tanpa akhir.
- **Periksa ulang (admin):**
  - Ditolak dengan `409 CHECK_IN_PROGRESS` selama job putaran itu masih `pending` atau `processing`, sehingga OCR tidak berjalan dua kali.
  - Setelah job `failed`, Periksa ulang menandai job tersebut tertangani (`completed`).
- **Kirim ulang perbaikan:**
  - Header `Idempotency-Key` (dibuat sekali per formulir) membuat kiriman ulang setelah timeout menerima respons yang sama (`replayed: true`), tanpa perbaikan, putaran, atau job ganda.
  - `UNIQUE(registration_id, revision)` menjamin satu job per putaran.
- **Shutdown rapi (SIGTERM / IPC `shutdown`):**
  - Worker berhenti mengambil job dan menunggu job aktif sampai `SHUTDOWN_TIMEOUT_MS`.
  - Job yang belum selesai dilepas kembali ke `pending` tanpa menulis hasil. Percobaan tidak dihitung, karena shutdown bukan kegagalan.
  - Setelah itu WAL di-checkpoint dan DB ditutup.
  - Batas paksa: drain + timeout + 5 dtk. Docker `stop_grace_period` harus lebih besar dari nilai ini (staging: 30 dtk > 3 + 15 + 5).
  - Shutdown rapi **tidak** melindungi dari SIGKILL atau listrik padam. Untuk kondisi itu, perlindungannya adalah sewa dan pemulihan di atas.
- **Emergency stop:** worker tidak mengambil job. Job tetap tersimpan dan diproses setelah emergency stop dimatikan.
- **Satu proses backend (VPS tunggal):** sudah didukung. Beberapa proses yang memakai berkas SQLite yang sama juga aman (klaim di dalam `BEGIN IMMEDIATE`), tetapi tidak diuji di staging.

## Konfigurasi (env, opsional)

`REG_CHECK_LEASE_MS` (120000), `REG_CHECK_MAX_ATTEMPTS` (3), `REG_CHECK_RETRY_BASE_MS` (30000), `REG_CHECK_RETRY_MAX_MS` (900000), `REG_CHECK_CONCURRENCY` (2), `REG_CHECK_POLL_MS` (2000).

Sewa harus jauh lebih panjang dari ¼ sewa ditambah jeda event loop terlama. Nilai bawaan 120 dtk sudah aman. Sewa yang lebih pendek mempercepat pemulihan setelah crash.

## Migrasi

- **`017`:**
  - Membuat tabel `registration_check_jobs` beserta indeksnya.
  - **Tidak ada backfill:** pendaftaran yang sudah ada tidak dibuatkan job dan tidak diperiksa ulang otomatis saat start. Detail admin pendaftaran lama tetap menampilkan "Belum ada pemeriksaan otomatis… (dikirim sebelum fitur ini aktif)", dan admin dapat memakai Periksa ulang.
  - Data operasional tidak berubah. Pelacakan migrasi tetap memakai `schema_migrations` (idempoten: dilewati jika sudah diterapkan).
- **Backup/restore:** tabel ikut dalam backup SQLite biasa. Setelah restore, job `pending` atau `processing` dari backup dilanjutkan oleh worker. Hasilnya hanya diterapkan jika pendaftaran masih pada status dan putaran yang sama.
- **Rollback:**
  1. Hentikan backend.
  2. Backup terlebih dahulu, lalu `npm run db:rollback -- --yes-delete-data` (membatalkan migrasi terakhir = 017), yang menjalankan `017_registration_check_jobs.down.sql` dan menghapus tabel job. Pastikan 017 memang migrasi terakhir (`npm run db:migrate-status`).
  3. Deploy versi aplikasi sebelumnya.
  4. Untuk pendaftaran `menunggu-verifikasi` yang job-nya belum `completed` saat rollback, jalankan **Periksa ulang** dari admin.
  Pendaftaran dan `registration_checks` tidak tersentuh oleh rollback.

## Pengujian

- `backend/tests/registration-jobs.test.ts` (bagian dari `npm test`) mencakup:
  - atomisitas;
  - dua worker paralel (diulang 3×);
  - sewa habis dan worker lama;
  - crash berulang;
  - retry/backoff dan `failed`, lalu Periksa ulang;
  - hasil basi;
  - idempotensi perbaikan;
  - penghentian worker (cukup waktu / batas habis).
- `backend/tests/lifecycle/registration-jobs-lifecycle.test.ts` (`npm run test:lifecycle`, sekitar 2 menit) memakai proses server sungguhan, SQLite berkas, dan OCR sungguhan:
  - SIGKILL saat OCR berjalan → restart → hasil diterapkan tepat sekali → restart kedua tidak memproses ulang;
  - shutdown rapi dengan 1 dan 2 OCR aktif;
  - shutdown dengan batas pendek → job dilepas → restart menyelesaikan tanpa duplikasi.
