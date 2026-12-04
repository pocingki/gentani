# Cakupan Emergency Stop (Mode Hanya-Baca) — 2026-12-04

> Semua hasil di dokumen ini berasal dari tes otomatis **sintetis** (`backend/tests/emergency.test.ts`) terhadap server HTTP sungguhan (in-process, DB in-memory).
> Belum di-drill di staging (lihat `docs/STAGING-DEPLOYMENT-CHECKLIST.md` S-12).

## Mekanisme

- **Pemicu:** berkas `EMERGENCY_STOP_FILE` ada. Dinyalakan dan dimatikan dengan `npm run ops:emergency-stop -- on|off --reason "…"`; keduanya tercatat di audit. Status dicek ulang paling lama tiap 2 detik.
- **Satu sumber kebenaran:** `backend/src/emergency.ts`, dipakai oleh HTTP, worker AI, retensi, dan CLI.
- **HTTP:** setiap metode selain GET/HEAD ditolak `503 { code: "EMERGENCY_STOP" }` **kecuali allowlist eksplisit per rute**. Cek dilakukan setelah rute dikenali, tetapi **sebelum** autentikasi dan sebelum isi permintaan dibaca, sehingga unggahan multipart tidak dibaca dan tidak disimpan.
  - *Perbaikan audit:* sebelumnya allowlist berupa regex `.*/search`, sehingga rute mutasi baru yang namanya berakhiran `/search` akan lolos. Sekarang daftarnya eksplisit dan tes memastikan setiap entri allowlist adalah rute yang benar-benar ada.
- **Frontend:** 503 `EMERGENCY_STOP` diperlakukan sebagai galat yang dapat dicoba ulang. Draf tetap di perangkat dan pesan server ditampilkan (`tests/unit/emergency-stop.test.ts`).

## Kebijakan implementasi (tetap tersedia saat darurat)

| Tetap tersedia | Alasan |
|---|---|
| Semua `GET`/`HEAD` (baca, unduh berkas bertanda tangan, health) | Mode hanya-baca; investigasi insiden |
| `POST /ipit/auth/login`, `/auth/token`, `/auth/logout` | Akses operator & pencabutan sesi |
| `POST …/search` (petani, lahan, unit, laporan), `POST /ipit/farmers/duplicate-check` | Pencarian berbentuk POST tetapi hanya membaca |

Efek samping yang tetap terjadi pada jalur baca: entri audit akses (mis. unduh berkas) dan sesi login baru. Keduanya disengaja, karena jejak akses justru dibutuhkan saat insiden.

## Matriks rute mutasi (78 rute dari router, bukan daftar manual) — hasil uji

Diperbarui 2026-12-04 setelah rute `/ipit/governance/*` dan `/ipit/auth/mfa/*` ditambahkan. Hasil: **70 rute → 503 EMERGENCY_STOP**, **8 rute allowlist** tetap tersedia.
Pendaftaran/pemulihan/penonaktifan MFA ikut diblokir (mode darurat = hanya-baca); status MFA (`GET /ipit/auth/mfa`) dan register governance tetap dapat dibaca.

Status allowlist (401/204) adalah respons normal: tes memanggil semua rute dengan `body: {}` setelah logout ikut dipanggil di loop. Yang diuji hanyalah bahwa respons **bukan** 503.

| # | Area | Metode & rute | Hasil uji (status) | Keterangan |
|---|---|---|---|---|
| 1 | Sesi | `POST /ipit/auth/login` | ✅ 401 | Tetap tersedia (allowlist); status = respons normal tanpa sesi |
| 2 | Sesi | `POST /ipit/auth/token` | ✅ 401 | Tetap tersedia (allowlist); status = respons normal tanpa sesi |
| 3 | Sesi | `POST /ipit/auth/logout` | ✅ 204 | Tetap tersedia (allowlist); status = respons normal tanpa sesi |
| 4 | Keamanan akun (MFA) | `POST /ipit/auth/mfa/enroll` | ✅ 503 EMERGENCY_STOP |  |
| 5 | Keamanan akun (MFA) | `POST /ipit/auth/mfa/activate` | ✅ 503 EMERGENCY_STOP |  |
| 6 | Keamanan akun (MFA) | `POST /ipit/auth/mfa/recover` | ✅ 503 EMERGENCY_STOP |  |
| 7 | Keamanan akun (MFA) | `POST /ipit/auth/mfa/disable` | ✅ 503 EMERGENCY_STOP |  |
| 8 | Admin pengguna | `POST /ipit/admin/users` | ✅ 503 EMERGENCY_STOP |  |
| 9 | Admin pengguna | `PATCH /ipit/admin/users/:id` | ✅ 503 EMERGENCY_STOP |  |
| 10 | Petani | `POST /ipit/farmers` | ✅ 503 EMERGENCY_STOP |  |
| 11 | Petani | `POST /ipit/farmers/search` | ✅ 401 | Tetap tersedia (allowlist); status = respons normal tanpa sesi |
| 12 | Petani | `POST /ipit/farmers/duplicate-check` | ✅ 401 | Tetap tersedia (allowlist); status = respons normal tanpa sesi |
| 13 | Petani | `PATCH /ipit/farmers/:id` | ✅ 503 EMERGENCY_STOP |  |
| 14 | Petani | `POST /ipit/farmers/:id/verification` | ✅ 503 EMERGENCY_STOP |  |
| 15 | Petani | `POST /ipit/farmers/:id/reveal-nik` | ✅ 503 EMERGENCY_STOP |  |
| 16 | Petani | `POST /ipit/farmers/:id/consents` | ✅ 503 EMERGENCY_STOP |  |
| 17 | Petani | `POST /ipit/farmers/:id/consent-evidence` | ✅ 503 EMERGENCY_STOP | Unggahan: ditolak sebelum isi dibaca |
| 18 | Petani | `POST /ipit/farmers/:id/assignments` | ✅ 503 EMERGENCY_STOP |  |
| 19 | Lahan | `POST /ipit/farmers/:id/lands` | ✅ 503 EMERGENCY_STOP |  |
| 20 | Unit usaha | `POST /ipit/farmers/:id/business-units` | ✅ 503 EMERGENCY_STOP |  |
| 21 | Lahan | `POST /ipit/land/search` | ✅ 401 | Tetap tersedia (allowlist); status = respons normal tanpa sesi |
| 22 | Lahan | `POST /ipit/land/validate-geometry` | ✅ 503 EMERGENCY_STOP |  |
| 23 | Lahan | `POST /ipit/land` | ✅ 503 EMERGENCY_STOP |  |
| 24 | Lahan | `PATCH /ipit/land/:id` | ✅ 503 EMERGENCY_STOP |  |
| 25 | Lahan | `POST /ipit/land/:id/survey/start` | ✅ 503 EMERGENCY_STOP |  |
| 26 | Lahan | `PUT /ipit/land/:id/survey-draft` | ✅ 503 EMERGENCY_STOP |  |
| 27 | Lahan | `POST /ipit/land/:id/survey/submit` | ✅ 503 EMERGENCY_STOP |  |
| 28 | Lahan | `POST /ipit/land/:id/photos` | ✅ 503 EMERGENCY_STOP | Unggahan: ditolak sebelum isi dibaca |
| 29 | Lahan | `POST /ipit/land/:id/overlap-check` | ✅ 503 EMERGENCY_STOP |  |
| 30 | Lahan | `POST /ipit/land/:id/verification-requests` | ✅ 503 EMERGENCY_STOP |  |
| 31 | Lahan | `POST /ipit/land/:id/review` | ✅ 503 EMERGENCY_STOP |  |
| 32 | Unit usaha | `POST /ipit/business-units/search` | ✅ 401 | Tetap tersedia (allowlist); status = respons normal tanpa sesi |
| 33 | Unit usaha | `POST /ipit/business-units` | ✅ 503 EMERGENCY_STOP |  |
| 34 | Unit usaha | `PATCH /ipit/business-units/:id` | ✅ 503 EMERGENCY_STOP |  |
| 35 | Unit usaha | `POST /ipit/business-units/:id/commodities` | ✅ 503 EMERGENCY_STOP |  |
| 36 | Unit usaha | `PATCH /ipit/business-units/:id/commodities/:cid` | ✅ 503 EMERGENCY_STOP |  |
| 37 | Unit usaha | `DELETE /ipit/business-units/:id/commodities/:cid` | ✅ 503 EMERGENCY_STOP |  |
| 38 | Unit usaha | `POST /ipit/business-units/:id/production-cycles` | ✅ 503 EMERGENCY_STOP |  |
| 39 | Unit usaha | `PATCH /ipit/business-units/:id/production-cycles/:cid` | ✅ 503 EMERGENCY_STOP |  |
| 40 | Unit usaha | `POST /ipit/business-units/:id/production-cycles/:cid/status` | ✅ 503 EMERGENCY_STOP |  |
| 41 | Lahan | `POST /ipit/business-units/:id/lands` | ✅ 503 EMERGENCY_STOP |  |
| 42 | Lahan | `DELETE /ipit/business-units/:id/lands/:landId` | ✅ 503 EMERGENCY_STOP |  |
| 43 | Unit usaha | `POST /ipit/commodities/:id/cycles` | ✅ 503 EMERGENCY_STOP |  |
| 44 | Laporan aktivitas | `POST /ipit/activity-reports/search` | ✅ 401 | Tetap tersedia (allowlist); status = respons normal tanpa sesi |
| 45 | Laporan aktivitas | `POST /ipit/activity-reports/validate` | ✅ 503 EMERGENCY_STOP |  |
| 46 | Laporan aktivitas | `POST /ipit/activity-reports` | ✅ 503 EMERGENCY_STOP |  |
| 47 | Laporan aktivitas | `PATCH /ipit/activity-reports/:id` | ✅ 503 EMERGENCY_STOP |  |
| 48 | Laporan aktivitas | `POST /ipit/activity-reports/:id/submit` | ✅ 503 EMERGENCY_STOP |  |
| 49 | Laporan aktivitas | `POST /ipit/activity-reports/:id/corrections` | ✅ 503 EMERGENCY_STOP |  |
| 50 | Laporan aktivitas | `POST /ipit/activity-reports/:id/needs-correction` | ✅ 503 EMERGENCY_STOP |  |
| 51 | Laporan aktivitas | `POST /ipit/activity-reports/:id/archive` | ✅ 503 EMERGENCY_STOP |  |
| 52 | Laporan aktivitas | `POST /ipit/activity-reports/:id/attachments` | ✅ 503 EMERGENCY_STOP | Unggahan: ditolak sebelum isi dibaca |
| 53 | Laporan aktivitas | `DELETE /ipit/activity-reports/:id/attachments/:attId` | ✅ 503 EMERGENCY_STOP |  |
| 54 | Keputusan tinjauan | `POST /ipit/review/reports/:id/decision` | ✅ 503 EMERGENCY_STOP |  |
| 55 | Keputusan tinjauan | `POST /ipit/review/ai-jobs/:id/retry` | ✅ 503 EMERGENCY_STOP |  |
| 56 | Keputusan reward | `POST /ipit/rewards/:id/decision` | ✅ 503 EMERGENCY_STOP |  |
| 57 | Keputusan reward | `POST /ipit/rewards/:id/reverse` | ✅ 503 EMERGENCY_STOP |  |
| 58 | Keputusan reward | `POST /ipit/rewards/:id/adjust` | ✅ 503 EMERGENCY_STOP |  |
| 59 | Tata kelola reward | `POST /ipit/reward-policies` | ✅ 503 EMERGENCY_STOP |  |
| 60 | Tata kelola reward | `POST /ipit/reward-policies/:id/approve` | ✅ 503 EMERGENCY_STOP |  |
| 61 | Tata kelola reward | `POST /ipit/reward-policies/:id/retire` | ✅ 503 EMERGENCY_STOP |  |
| 62 | Keputusan pemilik (governance) | `POST /ipit/governance/decisions/:id/proposals` | ✅ 503 EMERGENCY_STOP | Unggahan: ditolak sebelum isi dibaca |
| 63 | Keputusan pemilik (governance) | `POST /ipit/governance/proposals/:id/approve` | ✅ 503 EMERGENCY_STOP |  |
| 64 | Keputusan pemilik (governance) | `POST /ipit/governance/proposals/:id/reject` | ✅ 503 EMERGENCY_STOP |  |
| 65 | Keputusan pemilik (governance) | `POST /ipit/governance/proposals/:id/withdraw` | ✅ 503 EMERGENCY_STOP |  |
| 66 | Keputusan pemilik (governance) | `POST /ipit/governance/decisions/:id/revoke` | ✅ 503 EMERGENCY_STOP |  |
| 67 | Banding | `POST /ipit/appeals` | ✅ 503 EMERGENCY_STOP |  |
| 68 | Banding | `POST /ipit/appeals/:id/start` | ✅ 503 EMERGENCY_STOP |  |
| 69 | Banding | `POST /ipit/appeals/:id/resolve` | ✅ 503 EMERGENCY_STOP |  |
| 70 | Banding | `POST /ipit/appeals/:id/withdraw` | ✅ 503 EMERGENCY_STOP |  |
| 71 | Benchmark | `POST /ipit/benchmark/datasets` | ✅ 503 EMERGENCY_STOP |  |
| 72 | Benchmark | `POST /ipit/benchmark/datasets/:id/freeze` | ✅ 503 EMERGENCY_STOP |  |
| 73 | Benchmark | `POST /ipit/benchmark/datasets/:id/versions` | ✅ 503 EMERGENCY_STOP |  |
| 74 | Benchmark | `POST /ipit/benchmark/datasets/:id/runs` | ✅ 503 EMERGENCY_STOP |  |
| 75 | Benchmark | `POST /ipit/benchmark/items/:id/labels` | ✅ 503 EMERGENCY_STOP |  |
| 76 | Tata kelola reward | `POST /ipit/reward-rules` | ✅ 503 EMERGENCY_STOP |  |
| 77 | Tata kelola reward | `POST /ipit/reward-rules/:id/active` | ✅ 503 EMERGENCY_STOP |  |
| 78 | Pendaftaran publik | `POST /ipit/registrations` | ✅ 503 EMERGENCY_STOP | Unggahan: ditolak sebelum isi dibaca |


## Di luar HTTP

| Komponen | Perilaku saat darurat | Bukti |
|---|---|---|
| Worker AI (antrean) | Tidak memproses (tidak menulis DB / memanggil provider); lanjut otomatis setelah dimatikan | ES-WORKER |
| Retensi `--execute` | Ditolak (fungsi & CLI); dry-run tetap boleh | ES-RETENTION, ES-CLI |
| CLI `decision-record` (ditutup permanen), `approver-grant`, `rollback` | Ditolak, exit 3 | ES-CLI, GA-CLI |
| CLI `approver-revoke` | **Tetap** (protektif: mencabut wewenang) | — |
| CLI `mfa-reset` | Ditolak, exit 3 | — (daftar `BLOCKED_IN_EMERGENCY`) |
| Persetujuan governance (propose/approve/reject/withdraw/revoke) | 503; baca register tetap | GA-CSRF & EMERGENCY |
| CLI `legal-hold-place/release` | **Tetap** (protektif: mengamankan data sengketa) | ES-CLI |
| CLI `keys-rotate` | **Tetap** (remediasi insiden kunci; stop mencegah tulis bersamaan) | runbook SOP-12 |
| CLI `backup`, `verify-backup`, `restore` (ke lokasi baru), `check`, `anchor` | Tetap (baca / tulis ke lokasi lain) | — |
| Penjadwal jangkar audit | **Tetap** berjalan (hanya membaca DB, menulis berkas jangkar eksternal) | desain |
| Pendaftaran publik & unggahan multipart | 503 sebelum isi dibaca | ES-ROUTES |

## Batasan yang diketahui

1. **Jendela 2 detik:** permintaan yang sudah lewat pengecekan sebelum stop aktif tetap diselesaikan. Ini tidak dibatalkan di tengah jalan.
2. **Gagal-terbuka:** bila berkas penanda tidak dapat dibaca (mis. izin direktori salah), `existsSync` mengembalikan false dan layanan dianggap normal. Drill staging S-12 wajib memverifikasi path dan izinnya.
3. **Proses lain:** skrip yang menulis DB langsung tanpa melalui backend atau CLI tidak tercakup. Tidak ada skrip semacam itu di repository.
