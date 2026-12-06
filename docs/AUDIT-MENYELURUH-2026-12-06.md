# Audit Menyeluruh GENTANI / IPIT — 2026-12-06

**Repository:** branch `main`, commit `10de4c6` (sama dengan yang aktif di produksi, rilis `10de4c6af131`).
**Mode:** audit dan diagnosis. Tidak ada logika bisnis yang diubah, tidak ada deploy, dan tidak ada perubahan pada server.
**Data uji:** seluruhnya sintetis (seed E2E `@demo.ipit.local`). Pemeriksaan produksi hanya membaca: header, status HTTP, metadata log, dan pemakaian disk. Database produksi tidak dibaca.

Status yang dipakai: **PASS** = sudah diuji dan berfungsi · **PARTIAL** = berfungsi dengan keterbatasan · **FAIL** = ditemukan kegagalan · **NOT TESTED** = belum dapat diuji.

---

## A. Executive Summary

| Aspek | Kondisi |
|---|---|
| Fitur utama | Seluruh alur inti berfungsi end-to-end di browser sungguhan dengan backend sungguhan: pendaftaran pemuda, petani, lahan + survei GPS, unit usaha, laporan aktivitas (geofence + kamera), tinjauan, reward (laporan dan kontribusi), banding, pengaturan, peta nasional, dan audit. Buktinya E2E 43/43 lulus. |
| UI/UX | 222 pemeriksaan halaman di 4 peran dan hingga 6 ukuran layar: **0 galat JavaScript**, 0 halaman tanpa judul, 0 input tanpa label, 0 gambar tanpa alt, 0 loading yang macet. Ada 1 luapan horizontal kecil (3 px) dan beberapa target sentuh di bawah 44 px. |
| Bug kritis aplikasi | **Tidak ditemukan bug P0** pada kode aplikasi. |
| Risiko paling kritis | **Operasional**: disk VPS 86% dan tidak pernah dibersihkan otomatis; alarm monitoring tidak terkirim ke siapa pun; backup hanya di host yang sama; AI produksi belum terbukti berjalan setelah perbaikan jaringan. |
| Keamanan | Kontrol utama terbukti: 401 tanpa sesi, RBAC server, CSRF, CORS tertutup, HSTS, dan TLS ≥ 1.2. Sisa risiko: CSP frontend masih *Report-Only*. Dependensi: 0 kerentanan (`npm audit`). |
| Kesiapan | Staging: **PASS WITH LIMITATIONS** · Pilot: **PASS WITH LIMITATIONS** (dengan syarat P1 diselesaikan) · Produksi penuh: **FAIL** (lihat L). |

---

## B. Feature Coverage Matrix

| Fitur | Route | Peran | Status | Bukti uji | Isu | Rekomendasi |
|---|---|---|---|---|---|---|
| Login / logout / sesi | `/ipit/login` | semua | PASS | auth.spec (3), backend http "autentikasi", "sesi cookie"; audit: sesi dihapus → halaman gerbang + tautan masuk | — | — |
| Pendaftaran pemuda pendamping (publik) | `/ipit/register`, `/ipit/application-status` | publik → SA/PA | PASS | field-flow A, A2 | — | — |
| Manajemen akun | `/pengguna` | SA | PASS | account.spec (buat, muat ulang, reset sandi) | — | — |
| Data petani + wizard + verifikasi | `/petani`, `/petani/tambah`, `/petani/[id]` | Pendamping, PA, SA, Reviewer (baca) | PASS | field-flow C, D+E, E2, R; reward-appeal "PERSETUJUAN PETANI" | Wizard tidak menyimpan draf (UX-01) | Simpan draf lokal |
| Foto kamera pendataan (petani / unit) | detail petani / unit | Pendamping | PASS | field-flow C, H+I; backend CONTRIB-PHOTO | Pesan "Foto tidak dapat dimuat" tanpa tombol ulang (UX-06) | Tambah tombol "Coba lagi" |
| Lahan + survei GPS + verifikasi | `/lahan/*`, `/lahan/[id]/ukur` | Pendamping, Reviewer | PASS | field-flow F+G, F2, G2 | Belum diuji di HP Android nyata | Uji perangkat lapangan |
| Unit usaha + komoditas + siklus | `/unit-usaha/*` | Pendamping | PASS | field-flow H+I, H2 | Tombol "Ubah" 36 px di HP (UX-04) | Perbesar target sentuh |
| Laporan aktivitas (geofence ≤ 5 m, kamera saja) | `/laporan/*` | Pendamping | PASS | field-flow J+K; backend field-evidence | Belum diuji di HP nyata | Uji perangkat lapangan |
| Tinjauan laporan | `/tinjauan/*` | Reviewer, PA | PASS | field-flow L+M; account "notifikasi nyata" | — | — |
| Reward laporan + ledger | `/ledger-reward` | semua (cakupan berbeda) | PASS | field-flow N; reward-appeal | — | — |
| Reward kontribusi (petani / lahan / unit) | `/pengaturan-reward`, `/ledger-reward` | SA, Reviewer, Pendamping | PASS (uji) / PARTIAL (produksi) | field-flow B0, S; backend CONTRIB-* | Di produksi 0 reward tercatat karena data lama belum berfoto kamera | Pendamping melengkapi foto dari daftar "belum menghasilkan reward" |
| Banding reward | `/banding` | Pendamping, PA | PASS | reward-appeal "BANDING" | — | — |
| Pengaturan AI | `/pengaturan-ai` | SA | PASS (uji, gateway tiruan) / NOT TESTED (produksi) | zz-pengaturan-ai; lihat G | — | Tekan "Tes koneksi" di produksi |
| Dashboard Nasional + peta + fokus provinsi | `/nasional` | SA | PASS | roles.spec SA (peta, fokus provinsi, tautan dasbor); backend ROLE-NATIONAL-MAP | Pencocokan provinsi lahan ≠ provinsi petani (DATA-01) | Samakan sumber provinsi |
| Dashboard Provinsi / Lapangan | `/provinsi`, `/lapangan` | PA, Pendamping | PASS | roles.spec; backend role-dashboards | — | — |
| Pemuda pendamping & pendaftaran | `/pendamping`, `/pendaftaran/*` | SA, PA | PASS | field-flow A; audit UI | — | — |
| Jejak audit | `/jejak-audit` | SA | PASS | field-flow O | — | — |
| Operasi, notifikasi, keamanan (MFA), profil | `/operasi`, `/notifikasi`, `/keamanan`, `/profil` | semua | PASS | account.spec; audit UI (render tanpa galat) | — | — |
| Pilot terkendali | `/pilot/*` | SA | PASS | pilot.spec (2) | — | — |
| Diagnostik perangkat | `/diagnostik-perangkat` | SA | PARTIAL | audit UI | Luapan 3 px di layar 360 px (UX-05) | Perbaiki lebar input |
| Retensi / legal hold / backup terenkripsi | (CLI / ops) | operator | PASS (lokal) | backend DP-BACKUP, retensi, legal-hold; prod-mode-verify 27 PASS | Backup belum disalin ke luar host (OPS-03) | Isi `IPIT_BACKUP_REMOTE` |
| Mode offline / aplikasi dibuka tanpa sinyal | — | Pendamping | NOT TESTED / PARTIAL | Tidak ada service worker. Draf survei dan laporan tersimpan di IndexedDB setelah halaman sempat terbuka. | UX-02 | Lihat roadmap |

---

## C. UI/UX Findings

Diperoleh dari 222 pemeriksaan otomatis di browser (Chromium, dev server). Super Admin: 23 halaman × 6 ukuran layar (1920, 1366, 1024, 768, 390, 360). Admin Provinsi: 17 halaman × 2. Reviewer: 12 × 2. Pendamping: 13 × 2. Ditambah uji galat dan lambat.

| ID | Halaman | Komponen | Masalah | Dampak | Rekomendasi | Bukti |
|---|---|---|---|---|---|---|
| UX-01 | Wizard petani, lahan, unit usaha | Form bertahap | Tidak ada penyimpanan draf (hanya wizard laporan yang punya). Isian dan foto kamera hilang bila halaman tertutup atau dimuat ulang. | Pendamping di lapangan dengan sinyal lemah bisa kehilangan isian dan harus memotret ulang. | Simpan draf ke IndexedDB, seperti wizard laporan. | `grep` draf: FarmerWizard / BusinessWizard / LandWizard = 0; ActivityWizard = 2 |
| UX-02 | Seluruh aplikasi | PWA | Tidak ada service worker. Aplikasi tidak dapat dibuka tanpa koneksi. | Pendamping harus membuka halaman saat ada sinyal. | Pertimbangkan app-shell offline untuk halaman lapangan (P2, keputusan produk). | Tidak ditemukan `serviceWorker` di `src` |
| UX-03 | Data Petani, Tambah Petani | CapacityBanner | Memanggil `/ipit/companions/me/capacity` untuk semua peran: 403 untuk SA/PA/Reviewer, 404 untuk pendamping karena batas belum ditetapkan. Tampilan aman (disembunyikan), tetapi menghasilkan galat konsol dan request sia-sia. Saat backend putus, Admin Provinsi melihat dua pesan galat, salah satunya soal kapasitas. | Galat konsol, membingungkan saat diagnosis. | Panggil hanya untuk peran pendamping; tampilkan 404 sebagai "belum ditetapkan". | 12× 403 (SA), 4× 403 (PA), 4× 403 (Reviewer), 4× 404 (Pendamping) |
| UX-04 | HP (390 / 360 px) | Target sentuh | Di bawah 44 px: tombol zoom MapLibre 29×29, tombol provinsi di tabel nasional (tinggi 20), "Ubah" / "Ubah status" siklus (tinggi 36), checkbox native 16×16. | Sulit diketuk dengan jari di lapangan. | Perbesar area sentuh menjadi minimal 44 px. | 8 dari 46 halaman HP (SA), 1–2 halaman per peran lain |
| UX-05 | `/diagnostik-perangkat` @ 360 px | Input | Luapan horizontal 3 px. | Halaman dapat bergeser sedikit ke samping. | Beri `min-w-0` / `w-full` pada input. | `docOverflow = 3` |
| UX-06 | Detail unit usaha | Foto kontribusi | Bila memuat foto gagal (teramati saat API membalas 429), muncul "Foto tidak dapat dimuat." tanpa tombol ulang. | Pengguna harus memuat ulang seluruh halaman. | Tambah tombol "Coba lagi". | alert pada `/unit-usaha/:id` (SA) |
| UX-07 | Semua | Batas laju API | Navigasi otomatis yang sangat cepat (± 1 halaman per 2 detik di banyak ukuran layar) memicu 429 dari batas 300 permintaan per menit per pengguna. Halaman detail memanggil 5–8 API. | Rendah untuk manusia, tetapi pengguna sangat aktif bisa terkena. | Pantau 429 di log; pertimbangkan menaikkan batas atau menggabungkan request di halaman detail. | 18× 429 selama audit |
| UX-08 | Dev server | `<html>` | Peringatan Next.js: `scroll-behavior: smooth` tanpa `data-scroll-behavior`. | Hanya kosmetik (transisi rute). | Tambah atribut `data-scroll-behavior="smooth"`. | Log dev server |

**Lulus (terbukti):** setiap halaman punya tepat satu `h1`. Tidak ada tombol atau tautan tanpa nama. Tidak ada input tanpa label dan tidak ada gambar tanpa alt. Tidak ada indikator "Memuat…" yang macet. Tidak ada luapan horizontal pada halaman lain di semua ukuran layar. Saat backend tidak terjangkau, muncul pesan jelas dengan tombol **Coba lagi**. Saat API lambat 3 detik, indikator memuat tampil. Muat ulang di halaman detail tetap benar. Tombol back/forward browser berfungsi.

---

## D. Bug & Error Register

| ID | Severity | Area | Bug | Langkah reproduksi | Expected | Actual | Akar masalah (terbukti) | Rekomendasi |
|---|---|---|---|---|---|---|---|---|
| BUG-01 | P3 | Frontend | Request kapasitas untuk peran non-pendamping | Login SA → Data Petani → lihat konsol / jaringan | Tidak ada request yang ditolak | `GET /ipit/companions/me/capacity` → 403 | `CapacityBanner` dirender untuk semua peran | Render hanya untuk `youth_companion` |
| BUG-02 | P3 | Frontend | Luapan 3 px | Buka `/ipit/dashboard/diagnostik-perangkat` di layar 360 px | Tidak bergeser | `scrollWidth` = viewport + 3 | Input lebih lebar dari wadah | Perbaiki lebar input |
| BUG-03 | P3 | Data | Fokus provinsi di peta bisa kosong walau lahan ada | Lahan dengan provinsi yang diketik berbeda dari provinsi petani (mis. "Prov. Jawa Barat" vs "Jawa Barat") → klik provinsi di tabel | Lahan provinsi itu tersorot | "Belum ada lahan terverifikasi…" | Tabel memakai `farmers.province`, peta memakai `lands.province` (teks bebas pada form lahan) | Ambil provinsi lahan dari petani, atau pakai kode wilayah |
| BUG-04 | P3 | Kode | 11 peringatan lint (variabel tidak dipakai; `window.location.href` untuk navigasi internal) | `npx eslint .` | 0 peringatan | 11 | — | Bersihkan |

Tidak ditemukan runtime error, page error, galat hidrasi, galat TypeScript, galat build, rute rusak, atau form yang macet selama audit.

---

## E. API & Database Findings

- **Kontrak:** 99 jalur dipanggil frontend, 99 dilayani backend, 0 tidak dilayani (`contract:check`). Backend: 155 rute (62 GET, 85 POST, 7 PATCH, 1 PUT); semuanya tercatat di OpenAPI (dibuktikan oleh tes cakupan OpenAPI).
- **Autentikasi produksi:** 9 endpoint sensitif → 401 tanpa sesi; POST tanpa sesi / CSRF → 401; origin asing tidak mendapat `Access-Control-Allow-Origin`.
- **Database:** 20 migrasi, semuanya punya berkas `.down.sql`; 91 foreign key, 50 indeks, 62 trigger (append-only / immutable untuk ledger, audit, dan revisi geometri). `foreign_keys = ON` saat runtime. Idempotensi (Idempotency-Key, client photo id) dan satu reward per sumber dijamin oleh indeks unik dan diuji.
- **Data dari database, bukan mock:** semua halaman memuat data dari API. Panel Operasi menampilkan peringatan bila database berisi data demo. Pencarian `TODO` / `mock` / `dummy` di `src` tidak menemukan data palsu operasional.
- **DATA-01 (P3):** sumber provinsi lahan berbeda dari provinsi petani (lihat BUG-03).
- **DATA-02 (P3, skala):** tidak ada indeks `lands(verification_status)`. Pencarian kandidat reward kontribusi memakai subquery per baris dengan LIMIT 5000. Wajar untuk skala pilot; perlu indeks bila data puluhan ribu.
- **Database produksi tidak diperiksa langsung** (akses baca SSH ke DB tidak diizinkan). Integritas di produksi: **NOT TESTED** dalam audit ini.

## F. Role & Permission Findings

- **Super Admin, Admin Provinsi, Reviewer, Pendamping:** dashboard awal, menu, URL terlarang (halaman ditolak), dan API terlarang (403) terbukti oleh roles.spec (4 tes), field-flow P dan Q, dan backend "RBAC: matriks peran × endpoint", ROLE-NATIONAL, ROLE-PROVINCE, ROLE-ESCALATION, dan ROLE-NATIONAL-MAP.
- **Lintas wilayah:** Admin Provinsi lain tidak melihat data Provinsi Demo (UI dan API) — field-flow Q.
- **Lintas pengguna:** pendamping lain tidak melihat petani, lahan, atau unit (field-flow P). Daftar kontribusi "belum ber-reward" hanya milik sendiri (backend CONTRIB-REWARD).
- **Penegakan di server, bukan hanya frontend:** terbukti. Panggilan API langsung dengan sesi sah tetap 403 / 404.
- Tidak ditemukan celah baru. Rujukan audit keamanan sebelumnya: `docs/INDEPENDENT-SECURITY-REVIEW.md` (2026-12-04, ISR-01..06 sudah ditutup); tesnya tetap lulus di regresi ini.

## G. AI Agent Findings

| Item | Status | Bukti |
|---|---|---|
| 4 agen (Data Petani, Aktivitas Lapangan, Verifikasi Bukti, Kelayakan Reward) — alur, validasi JSON, antrean, fallback "AI tidak tersedia" | PASS (provider tiruan) | Tes backend AI, AGEN DATA PETANI, AI-SETTINGS; E2E L+M |
| Identitas petani tidak dikirim ke AI | PASS | Tes "muatan hanya struktur (tanpa nama/NIK/telepon/alamat)" |
| Keputusan reward tetap di aturan + manusia | PASS | E2E N (tidak ada reward otomatis dari AI), tes pengesahan reward |
| Provider sungguhan (Helipod, `deepseek-v4.1-flash`) | PASS — **hanya lokal** | Dijalankan pemilik: HTTP 200, mode `json_schema`, 1,65 detik, 119 / 43 token |
| AI di produksi end-to-end | **NOT TESTED** | Tidak ada log `ai-request` di backend produksi sejak perbaikan jaringan `ai-egress` (`732b636`). Backend sudah dapat menjangkau `ai.helipod.io` (401 tanpa kunci = terjangkau). |
| Galat gateway (402 saldo, 403 limit, retired, invalid key), `max_tokens`, `x-request-id` | PASS (transport tiruan) | AI-PROVIDER gateway (Helipod) |

## H. Performance Findings

Angka di bawah ini hasil pengukuran sungguhan.

- **Produksi:** `GET /ipit/health` 33–42 ms; halaman `/ipit/login` 45–50 ms, 19 KB (diukur 3× dengan curl dari luar).
- **Sumber daya produksi:** backend 59 MiB RAM (batas 1 GiB), frontend 53 MiB, CPU ≈ 0%. RAM host: 2,9 GB tersedia dari 3,9 GB.
- **Bundle:** total chunk JS 3,6 MB. Chunk terbesar 1.080 KB (296 KB gzip) = MapLibre, dimuat dinamis hanya di halaman peta. Worker peta 556 KB. Chunk berikutnya ≤ 224 KB.
- **Dev server:** tiap halaman dimuat 0,6–1,9 detik (paling lambat `/nasional` dengan peta). Angka dev **bukan** angka produksi.
- **Waktu uji:** backend 269 tes dalam 45,8 detik; unit 172 tes dalam 0,6 detik; E2E 43 tes dalam ± 3 menit.
- Tidak diukur: Lighthouse, profil memori browser, dan beban data besar di produksi (**NOT TESTED**). Uji beban pilot ada di `npm run pilot:load` tetapi tidak dijalankan dalam audit ini.

## I. Operational Findings

| ID | Severity | Temuan | Bukti | Rekomendasi |
|---|---|---|---|---|
| OPS-01 | **P1** | Disk VPS **86%** (49 GB dari 58 GB, sisa 8,2 GB). Image Docker lama dan cache build **tidak pernah dibersihkan**: 23 image (3,5 GB, 80% bisa diklaim) + 200 entri cache build (6,1 GB, 3,3 GB bisa diklaim). Setiap deploy menambah ± ratusan MB. Volume data terenkripsi `/var/lib/ipit-vault.img` 34 GB (memang dirancang begitu). | `df -h`, `docker system df`, `du` | Tambahkan `docker image prune` (sisakan N rilis untuk rollback) + `docker builder prune` di `deploy.sh`; bersihkan sekali sekarang setelah ada instruksi. |
| OPS-02 | **P1** | Alarm monitoring **tidak terkirim**: `IPIT_ALERT_WEBHOOK_URL` kosong. Monitor sudah mendeteksi `disk … 86% terpakai` (warn) tetapi hanya tercatat di journal. | `journalctl -u ipit-monitor`, `compose.env` | Isi webhook (mis. Telegram / Slack / WhatsApp gateway) dan uji satu alarm. |
| OPS-03 | **P1** | Backup harian berjalan (`ipit-backup.timer`) tetapi **hanya di host yang sama** (`IPIT_BACKUP_REMOTE` kosong). Bila VPS hilang, data dan backup hilang bersama. | Log `backup.sh`: "backup hanya di host ini" | Isi target backup jarak jauh (object storage / host lain) dan jalankan uji restore lintas host (`docs/CROSS-HOST-BACKUP-RESTORE.md`). |
| OPS-04 | P1 | AI produksi belum diverifikasi setelah perbaikan jaringan. | Lihat G | Super Admin menekan **Tes koneksi** di kedua kanal. |
| OPS-05 | P2 | Header `Cache-Control: s-maxage=31536000` pada halaman HTML (mis. `/ipit/login`, `/ipit/dashboard/nasional`). Aman tanpa CDN, tetapi bila kelak memakai CDN atau cache bersama, HTML lama bisa tersaji setelah deploy. | `curl -I` | Set `no-cache` / `s-maxage` pendek untuk HTML di nginx. |
| — | OK | HTTPS + redirect 301, HSTS, TLS ≥ 1.2 (TLS 1.1 ditolak), sertifikat Let's Encrypt s.d. 4 Mar 2027 + timer perpanjangan, healthcheck kontainer, timer monitor (5 menit) + deep (1 jam), backup harian, 0 galat 5xx dan 0 `server-error` dalam 24 jam terakhir. | curl, systemctl, docker logs | — |

## J. Test Results

| Suite | Total | Pass | Fail | Skipped | Catatan |
|---|---|---|---|---|---|
| Backend (node:test) | 269 | 269 | 0 | 0 | 45,8 detik |
| Backend typecheck | — | 0 galat | — | — | |
| Unit frontend | 172 | 172 | 0 | 0 | |
| Typecheck frontend | — | 0 galat | — | — | |
| Lint | — | 0 galat | — | — | 11 peringatan (BUG-04) |
| Build produksi Next.js 16.5 | 45 halaman | lulus | — | — | |
| Kontrak frontend ↔ backend | 99 jalur | 99 | 0 | — | |
| Validasi berkas deploy | — | lulus | — | — | statis, bukan bukti staging |
| Verifikasi mode produksi lokal | 27 | 27 | 0 | — | |
| `npm audit --omit=dev` (frontend + backend) | — | 0 kerentanan | — | — | |
| E2E live (Chromium, backend + Next.js sungguhan) | 70 | 43 | 0 | 27 | Skip = sengaja: proyek *mobile* hanya menjalankan tes tampilan; alur mutasi sekali di desktop |
| Audit UI browser (sementara, sudah dihapus) | 222 pemeriksaan | — | — | — | 0 page error; temuan di C |
| Tidak dijalankan | — | — | — | — | Uji di HP Android nyata, Firefox / Safari, Lighthouse, uji beban, uji restore di produksi |

Tidak ada tes yang diubah agar lulus dalam audit ini. Sebelum audit, ada dua perbaikan pada skrip uji yang sudah di-commit (`10de4c6`): jeda jepretan kamera palsu dan penanganan batas laju login. Keduanya menyangkut skrip uji, bukan aturan aplikasi.

## K. Priority Fix Roadmap

**P0** — tidak ada.

| Prio | Item | Dampak | File / modul | Rekomendasi | Kompleksitas | Dependensi | Kriteria terima |
|---|---|---|---|---|---|---|---|
| P1 | OPS-01 Disk & pembersihan image | Disk penuh → deploy dan backup gagal, aplikasi berhenti | `deploy/scripts/deploy.sh`, `build.sh` | Prune image (simpan 3 rilis terakhir) + cache build setelah deploy sukses | Rendah | — | Disk < 70% setelah deploy; `docker images` ≤ 3 rilis |
| P1 | OPS-02 Alarm monitoring | Masalah tidak diketahui sampai terlambat | `deploy/env/compose.env` (`IPIT_ALERT_WEBHOOK_URL`) | Isi webhook + uji alarm | Rendah | Pilihan kanal oleh pemilik | Alarm uji diterima di kanal pemilik |
| P1 | OPS-03 Backup di luar host | Kehilangan data total bila VPS hilang | `IPIT_BACKUP_REMOTE`, `backup.sh`, runbook | Salin backup terenkripsi ke lokasi lain + uji restore | Sedang | Penyimpanan eksternal | Backup harian ada di 2 lokasi; restore lintas host berhasil |
| P1 | OPS-04 AI produksi | Agen AI tidak berjalan tanpa disadari | Pengaturan AI | Tes koneksi kedua kanal + 1 laporan nyata diproses | Rendah | Key Helipod baru | Log `ai-request` status 200; hasil AI tampil di tinjauan |
| P1 | Uji perangkat lapangan | GPS, kamera, dan geofence belum terbukti di HP nyata | `docs/REAL-DEVICE-FIELD-TEST-PLAN.md` | Jalankan rencana uji di 2–3 HP Android kelas bawah | Sedang | Pendamping + lokasi | Daftar uji lulus dan terdokumentasi |
| P2 | UX-01 Draf wizard petani / lahan / unit | Isian dan foto hilang di lapangan | `FarmerWizard`, `LandWizard`, `BusinessWizard` | Draf IndexedDB (pola ActivityWizard) | Sedang | — | Muat ulang di tengah wizard → isian dan foto kembali |
| P2 | SEC-01 CSP ditegakkan | Perlindungan XSS lapis kedua belum aktif | `deploy/nginx/templates/ipit.conf.template` | Pantau laporan, lalu ubah ke `Content-Security-Policy` (enforce); kurangi `unsafe-inline` bertahap | Sedang | Uji semua halaman | Header enforce aktif; E2E tetap lulus |
| P2 | UX-02 Akses offline | Aplikasi tidak terbuka tanpa sinyal | frontend (PWA) | Keputusan produk: app-shell offline untuk halaman lapangan | Tinggi | Keputusan pemilik | Halaman lapangan terbuka dalam mode pesawat |
| P2 | OPS-05 Cache HTML | Risiko HTML basi bila memakai CDN | nginx | `Cache-Control: no-cache` untuk HTML | Rendah | — | `curl -I` menunjukkan `no-cache` |
| P3 | UX-03 / BUG-01 Request kapasitas | Galat konsol | `CapacityBanner.tsx` | Hanya untuk pendamping | Rendah | — | 0 respons 403 / 404 di halaman petani |
| P3 | UX-04 Target sentuh | Sulit diketuk | `UnitManagers`, `NationalDashboard`, CSS kontrol MapLibre | Minimal 44 px | Rendah | — | Pemeriksaan otomatis 0 target < 40 px |
| P3 | UX-05 / BUG-02 Luapan 3 px | Kosmetik | halaman diagnostik | `w-full min-w-0` | Rendah | — | `docOverflow = 0` di 360 px |
| P3 | UX-06 Tombol ulang foto | Kenyamanan | `CameraPhotos.tsx` | Tambah "Coba lagi" | Rendah | — | Galat → tombol ulang tersedia |
| P3 | BUG-03 Provinsi lahan | Fokus peta bisa kosong | `lands.ts`, form lahan | Turunkan provinsi lahan dari petani | Rendah–Sedang | Migrasi data ringan | Jumlah lahan per provinsi di peta = di tabel |
| P3 | BUG-04 Lint, UX-08 | Kebersihan kode | 8 berkas | Bersihkan | Rendah | — | 0 peringatan lint |
| P3 | DATA-02 Indeks | Skala | migrasi baru | Indeks `lands(verification_status)` | Rendah | — | `EXPLAIN` memakai indeks |

## L. Final Assessment

| Pertanyaan | Status | Alasan |
|---|---|---|
| Fitur utama berfungsi | **PASS** | E2E 43/43 dan backend 269/269 pada alur nyata browser + backend. |
| UI/UX layak digunakan | **PASS WITH LIMITATIONS** | 0 galat JavaScript di 222 pemeriksaan. Ada draf wizard yang belum ada, target sentuh kecil, dan aplikasi tidak bisa dipakai offline. |
| Masih ada bug kritis | **PASS** (tidak ada P0) | Temuan terberat bersifat operasional (P1), bukan bug kode. |
| Cakupan tes memadai | **PASS WITH LIMITATIONS** | Cakupan otomatis luas. Belum ada uji HP nyata, browser lain, uji beban di produksi, atau AI produksi. |
| Siap staging | **PASS WITH LIMITATIONS** | Sudah berjalan stabil (0 galat 5xx dalam 24 jam); perlu OPS-01 dan OPS-02. |
| Siap pilot | **PASS WITH LIMITATIONS** | Dengan syarat: OPS-01..04 selesai + uji perangkat lapangan + nominal reward kontribusi diisi. |
| Siap produksi penuh | **FAIL** | Backup belum di luar host, alarm tidak terkirim, CSP belum ditegakkan, belum ada bukti uji lapangan nyata dan bukti AI produksi. |

**Bagian yang tidak dapat diuji dan alasannya:** HP Android nyata (tidak ada perangkat di lingkungan audit); Firefox / Safari (hanya Chromium terpasang); isi database produksi (akses baca DB tidak diizinkan); AI produksi (menunggu Tes koneksi oleh Super Admin); uji restore produksi (tidak dilakukan tanpa instruksi karena berisiko).
