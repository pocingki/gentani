# Laporan Penutupan Integrasi Frontend–Backend (IPIT)

Tanggal: 2026-12-03 · Lingkungan uji: Windows 11, Node 24, Next.js 16.5 (dev & build), backend `node:http` + SQLite, **data sintetis saja**.
Matriks endpoint lengkap: [`FRONTEND-BACKEND-INTEGRATION-MATRIX.md`](FRONTEND-BACKEND-INTEGRATION-MATRIX.md).

> **Keputusan gate: A — NOT READY untuk pilot lapangan.**
> Integrasi teknis alur utama kini **berjalan dari UI ke backend nyata** (dibuktikan Playwright live), tetapi syarat non-teknis untuk B belum terpenuhi:
> kebijakan reward, teks persetujuan, dan SOP masih **DRAFT** (belum disetujui pemilik program). Brief menyatakan B tidak boleh diberikan dalam kondisi itu.
> AI **tidak** dinyatakan tervalidasi (validasi live sebelumnya terblokir 401; fase ini berjalan dengan `AI_PROVIDER=none`).

## 1. Ringkasan

| Area | Sebelum fase | Sesudah fase |
|---|---|---|
| Path frontend terlayani (pemeriksa literal) | 26 / 49 | **48 / 48** |
| Ketidakcocokan bentuk & path templat tersembunyi | tidak terdeteksi | 15 ditemukan; 14 diselesaikan, 1 ditolak jujur (E) |
| Alur UI live yang teruji (Playwright, Next + backend nyata) | login/logout saja (6) | **pendaftaran → petani → lahan → GPS → unit → laporan → bukti → tinjauan manual → ledger → audit + akses/provinsi/galat** (15 skenario + 6 auth) |
| Bug integrasi nyata ditemukan oleh E2E live | — | 1 (unggah foto lahan tanpa header CSRF) → diperbaiki |
| Tes backend | 150 | **156** |

## 2. Endpoint yang diselesaikan

Rinci per endpoint (kelas A–F, keputusan, otorisasi) ada di matriks. Ringkasnya:

- **Dibuat (A):** pendaftaran pemuda (publik, terenkripsi, batas laju) + status lamaran + daftar admin; pencarian petani via POST (NIK via HMAC, diaudit); cek duplikat (status saja); riwayat penugasan; bukti persetujuan (terenkripsi); **13 endpoint lahan** (termasuk PUT draf survei, kirim survei dengan konflik revisi, foto, overlap tersamar, tinjauan empat mata); **11 endpoint unit usaha/komoditas/siklus**; unit per petani; dashboard ringkas; jumlah notifikasi.
- **Disesuaikan (B):** bentuk `Farmer` dilengkapi; buat/ubah petani menerima payload wizard; `nik-reveal` → endpoint yang sudah ada `reveal-nik`; `audit` → `history` + adaptor; penugasan ulang memakai `companionId`; tambah komoditas mengembalikan unit lengkap; unggah foto XHR mengirim header CSRF.
- **Legacy dipertahankan (C):** `GET /ipit/farmers`, `POST /ipit/farmers/{id}/lands`, `POST /ipit/farmers/{id}/business-units`, `POST /ipit/commodities/{id}/cycles` (dipakai tes & seed; UI tidak memakainya).
- **Tidak dibuat, ditolak jujur (E):** permintaan tambahan kapasitas; alur peninjauan pendaftaran. Batas kapasitas dijadikan konfigurasi DRAFT yang **default tidak ditegakkan**.

## 3. Perubahan backend

| Berkas | Perubahan |
|---|---|
| `migrations/006_field_integration.sql` (+ `.down.sql`) | Kolom profil petani (gender, email terenkripsi, pekerjaan, detail alamat terenkripsi, sektor); tabel bukti persetujuan; kolom lahan lengkap + `land_geometry_revisions` (append-only via trigger), draf survei, foto lahan; kolom unit/komoditas/siklus (+ trigger siklus tak dapat dihapus); `youth_registrations` + dokumen; view `stored_files` (semua sumber berkas). Diuji up → down → up. |
| `src/farmers.ts` | Kontrak 03B penuh: `farmerView`, pencarian V2, cek duplikat, penugasan, kapasitas (konfigurasi), bukti persetujuan, riwayat ber-id. |
| `src/lands.ts` (baru) | Kontrak 03C; memakai modul frontend `geometry`, `overlap`, `rules`, `query`, `validation`. |
| `src/units.ts` (baru) | Kontrak 03D; memakai modul frontend `validation`, `rules`, `query`, `labels`. |
| `src/registrations.ts` (baru) | Phase 02: pendaftaran publik & status lamaran. |
| `src/overview.ts` (baru) | Dashboard ringkas dari data dalam cakupan. |
| `src/app.ts`, `src/http.ts` | 36 rute baru; metode **PUT** di router & CORS; helper multipart berkas tunggal. |
| `src/pii.ts`, `src/keyops.ts`, `src/maintenance.ts` | Kolom terenkripsi baru ikut status/rotasi kunci; backup, cek integritas, dan rotasi berkas memakai `stored_files` (bukan hanya lampiran aktivitas). |
| `src/activity.ts`, `src/master.ts` | Komoditas terhapus-lunak tidak lagi dapat direlasikan. |
| `src/config.ts`, `.env.example` | `COMPANION_MAX_ACTIVE_FARMERS` (DRAFT, kosong = tidak ditegakkan); catatan risiko `RATE_API_PER_MIN`. |
| `openapi.yaml` | Semua rute terdokumentasi (107). Tes cakupan OpenAPI kini juga memeriksa **DELETE** → menemukan & mendokumentasikan 1 rute lama yang terlewat. |
| `tests/integration.test.ts` (baru), `tests/dataprotection.test.ts`, `tests/misc.test.ts` | 5 tes integrasi HTTP + 1 tes backup semua sumber berkas + perbaikan tes OpenAPI. |

## 4. Perubahan frontend

| Berkas | Perubahan |
|---|---|
| `src/services/ipit/farmers/farmer.service.ts` | `reveal-nik`; `history` + `toAuditEntries`; reassign `{companionId}` lalu GET; kapasitas `null` saat `POLICY_NOT_SET`; permintaan kapasitas ditolak jujur `NOT_IMPLEMENTED` (tidak memalsukan). |
| `src/components/dashboard/farmers/CapacityBanner.tsx` | Tidak tampil bila batas belum ditetapkan. |
| `src/features/ipit/farmers/types.ts` | Kode `NOT_IMPLEMENTED`. |
| `src/services/ipit/land/land.service.ts` | Unggah XHR mengirim `X-IPIT-CSRF: 1` (**bug nyata** yang membuat foto survei tidak pernah tersimpan di mode live). |
| `playwright.live.config.ts`, `tests/e2e-live/field-flow.spec.ts` (baru) | Alur lapangan live A–R; opsi `PW_REUSE=1`; `RATE_API_PER_MIN` khusus E2E. |

Tidak ada fitur bisnis baru, tidak ada fitur yang dihapus, tidak ada mock untuk menutupi endpoint hilang. Mode demo (tanpa `NEXT_PUBLIC_IPIT_API_URL`) tetap berfungsi (Playwright demo 23/23).

## 5. Alur kerja yang diuji lewat UI (Playwright live)

Next.js dev (`localhost:3100`) → backend nyata (`localhost:4010`, `AI_PROVIDER=none`) → SQLite seed sintetis (`@demo.ipit.local`). Satu skenario berurutan di proyek desktop; data unik per run.

| # | Alur (brief) | Spec | Hasil |
|---|---|---|---|
| A | Pendaftaran pemuda (publik, dokumen) → akun dibuat Super Admin → status lamaran setelah login | `A.` | ✅ |
| B | Login / login salah / tanpa sesi / logout | `auth.spec.ts` (desktop + mobile) | ✅ 6/6 |
| C | Buat petani (wizard: cek duplikat, persetujuan, sektor) | `C.` | ✅ |
| D | Cari petani (nama & NIK; NIK tak pernah tampil penuh) | `D+E.` | ✅ |
| E | Detail petani + riwayat pendamping + riwayat audit | `D+E.` | ✅ |
| F | Buat lahan + **survei GPS di browser** (geolokasi terkendali) + foto | `F+G.`, `F2.` | ✅ (setelah perbaikan CSRF) |
| G | Detail lahan; verifikasi oleh reviewer (empat mata) → ID Lahan terbit | `F+G.`, `G2.` | ✅ |
| H | Buat unit usaha terhubung lahan; komoditas & siklus | `H+I.`, `H2.` | ✅ |
| I | Detail unit | `H+I.` | ✅ |
| J | Laporan aktivitas lewat wizard | `J+K.` | ✅ |
| K | Unggah foto bukti | `J+K.` | ✅ |
| L | AI tidak tersedia → tampil jelas, tanpa skor/saran AI | `L+M.` | ✅ |
| M | Persetujuan reviewer (manual) | `L+M.` | ✅ |
| N | Ledger reward: entri aturan DEMO berstatus Menunggu/Ditahan, tidak disahkan otomatis | `N.` | ✅ |
| O | Jejak audit (Super Admin) laporan & petani, tanpa NIK | `O.` | ✅ |
| P | Akses tanpa hak (pendamping lain, tanpa sesi, audit bagi pendamping) | `P.` | ✅ |
| Q | Batas provinsi (admin provinsi lain: daftar, detail, dashboard = 0) | `Q.` | ✅ |
| R | Penanganan galat (NIK terdaftar dihentikan di wizard dengan pesan jelas) | `R.` | ✅ |

Run final dari seed bersih: **21 lulus, 15 dilewati** (alur penuh sengaja hanya di proyek desktop; proyek mobile menjalankan spec auth). Catatan: perilaku benar yang muncul saat run berulang di server yang sama — peringatan tumpang-tindih lahan dan penahanan reward karena foto identik — dijadikan asersi, bukan disembunyikan.

## 6. Mode AI dinonaktifkan (`AI_PROVIDER=none`)

Diverifikasi oleh `INT-AI-NONE` (HTTP), tes AI yang sudah ada, dan Playwright `L+M.`/`N.`:

- Tidak ada panggilan penyedia; `ai_results` kosong; tidak ada nilai keyakinan atau saran AI.
- Laporan & bukti **tetap diterima**; laporan masuk **antrean tinjauan manual**.
- UI menampilkan "AI tidak tersedia … perlu ditinjau manual sepenuhnya".
- **Tanpa aturan reward aktif → tidak ada entri ledger.** Dengan aturan aktif, entri hanya terbentuk **setelah keputusan reviewer** dan berstatus `pending` (atau `on-hold`), menunggu keputusan reward oleh manusia. Aturan seed berlabel "DEMO POLICY — NOT OFFICIAL PROGRAM POLICY".
- Aturan deterministik (jumlah lampiran, batas periode, deteksi foto ganda) tetap berjalan. **Kebijakan resmi belum disetujui → pilot tidak boleh memakai aturan DEMO.**

## 7. Temuan keamanan & privasi

| # | Temuan | Status |
|---|---|---|
| S1 | Unggah foto lahan (XHR) tanpa header CSRF → selalu ditolak di mode cookie. Bukan celah keamanan (server menolak dengan benar), tetapi fitur rusak. | Diperbaiki (frontend) |
| S2 | Pencarian NIK lewat query string (GET) akan tercatat di log akses. | Dihindari: POST body; GET lama tidak menerima NIK; diaudit tanpa NIK |
| S3 | Cek duplikat dapat dipakai untuk enumerasi NIK. | Status saja, tanpa data orang lain; peran terbatas; 30/menit/pengguna; diaudit |
| S4 | Pendaftaran publik dapat disalahgunakan (spam, unggahan berbahaya). | 5/10 menit/IP; jenis berkas dari isi; ukuran dibatasi; terenkripsi; tanpa URL publik |
| S5 | Overlap lahan lintas petani dapat membocorkan data di luar cakupan. | Referensi lahan di luar cakupan disamarkan |
| S6 | Pengukur memverifikasi survei sendiri. | Ditolak `SELF_REVIEW` |
| S7 | Batas laju API **per IP** 300/menit: banyak pendamping di satu Wi-Fi/NAT dapat saling memblokir (satu alur UI lengkap memakai ratusan permintaan; E2E satu mesin melampauinya). | **Risiko pilot terbuka** — perlu uji beban & penyesuaian (`RATE_API_PER_MIN`, `TRUST_PROXY`, atau batas per pengguna) |
| S8 | Data pribadi baru (email petani, detail alamat, profil & NIK pendaftar, dokumen) | Terenkripsi (AAD per kolom/berkas), ikut rotasi kunci, backup terenkripsi (diuji) |

## 8. Hasil uji (run 2026-12-03)

| Uji | Hasil |
|---|---|
| Backend `tsc` | ✅ bersih |
| Backend `npm test` (termasuk keamanan, perlindungan data, backup/restore, jangkar audit, AI) | ✅ **156 / 156** |
| Frontend `tsc --noEmit` | ✅ bersih |
| Frontend ESLint | ✅ bersih |
| Frontend unit | ✅ **143 / 143** |
| `next build` | ✅ |
| Playwright demo | ✅ **23 / 23** |
| Playwright live (Next + backend nyata) | ✅ **21 lulus / 15 dilewati (disengaja)** |
| Restore drill (`db:restore-drill`) | ✅ **16 / 16** (simulasi satu mesin, bukan lingkungan sasaran) |
| Pemeriksa kontrak literal | ✅ 48 / 48 |
| Validasi AI live | ⛔ **tidak dijalankan / terblokir** (sebelumnya 401) — AI tidak dinyatakan tervalidasi |

## 9. Celah yang tersisa (jujur)

1. **Kebijakan belum disetujui:** reward (aturan seed = DEMO), teks persetujuan `draft-0.1`, SOP-01..12 — semuanya DRAFT. **Pemblokir gate B.**
2. **Alur peninjauan pendaftaran pemuda** dan **permintaan tambahan kapasitas** tidak ada (keputusan pemilik program dibutuhkan).
3. **Notifikasi:** tidak ada modul; dashboard menampilkan 0 / kosong secara faktual.
4. **Peta dasar:** belum dikonfigurasi (`NEXT_PUBLIC_MAP_STYLE_URL`); survei tetap berjalan dengan pratinjau titik.
5. **Retensi** hanya mencakup lampiran aktivitas; foto lahan, bukti persetujuan, dan dokumen pendaftaran belum punya aturan retensi (butuh keputusan kebijakan).
6. **Batas laju per IP** (S7) belum diuji beban untuk skenario NAT bersama.
7. **UX kecil (lama):** langkah "Tinjau dan kirim" di wizard laporan menampilkan ID mentah untuk lahan/unit/komoditas/siklus, bukan nama.
8. **Penugasan ulang dari UI:** UI admin belum memiliki pemilih pendamping tujuan (sudah tertulis di UI); API berfungsi dan teruji.
9. **Uji di perangkat/jaringan lapangan nyata** (GPS sungguhan, sinyal lemah, offline-sync) belum dilakukan; GPS di E2E disimulasikan.
10. **AI live** tidak divalidasi; pilot harus berjalan dengan `AI_PROVIDER=none` sampai validasi dan persetujuan terpenuhi.

## 10. Kesiapan pilot

- **Integrasi teknis:** alur utama lapangan berjalan **end-to-end dari UI ke backend nyata** dengan otorisasi, cakupan provinsi, penugasan, relasi, validasi, galat, audit, halaman, idempotensi, konflik versi, dan privasi — dibuktikan tes HTTP + Playwright live.
- **Manual review:** berfungsi dan teruji (UI + API) dengan AI nonaktif.
- **Backup:** tervalidasi (drill 16/16 + backup semua sumber berkas).
- **Pemblokir:** kebijakan reward, persetujuan, dan SOP belum disetujui; risiko batas laju per IP belum diuji beban.

**Gate: A — NOT READY.** Setelah pemilik program menyetujui kebijakan reward, teks persetujuan, dan SOP, serta uji beban/NAT dan uji perangkat lapangan dilakukan, penilaian ulang menuju B dapat dilakukan.

> **Pembaruan 2026-12-03:** risiko S7 (batas laju per IP pada NAT bersama) ditutup oleh batas laju berlapis; E2E live kini memakai batas bawaan. Lihat `docs/FIELD-PILOT-READINESS-REPORT.md`.
