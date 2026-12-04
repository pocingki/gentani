# SECURITY REVIEW — IPIT AI Field Operations MVP

> **Catatan 2026-12-05 (dokumen historis):** sistem register Keputusan Pemilik Program (DEC-01..18, proposal/kuorum approver, rute `/ipit/governance/*`) telah dihapus — migrasi `016_remove_owner_decisions`. Rujukan DEC, approver governance, dan dokumen governance yang dihapus di bawah ini hanya mencatat keadaan saat dokumen ditulis. Keadaan terkini: `README.md` bagian "Operasi pilot" dan `docs/CONTROLLED-PILOT-EXECUTION.md`.

**Ini BUKAN uji penetrasi independen.** Ini tinjauan internal oleh pengembang (kode + tes otomatis + satu uji kontrak browser). Tidak ada pemindaian dependensi (`npm audit` tidak bisa dijalankan — jaringan diblokir), tidak ada DAST/ZAP, tidak ada uji beban, tidak ada tinjauan infrastruktur. Jangan dibaca sebagai jaminan keamanan.

Regresi untuk tiap temuan ada di `backend/tests/security.test.ts` (SEC-xx) kecuali disebut lain.

## Temuan yang diperbaiki

### F-01 — Berkas bukti dapat diunduh tanpa sesi
- **Severity:** High · **Komponen:** `GET /ipit/files/:id` (`src/app.ts`)
- **Deskripsi:** Rute hanya memverifikasi tanda tangan URL; siapa pun yang memegang tautan (log, riwayat peramban, pesan terusan) dapat mengunduh foto lapangan tanpa login dan tanpa pengecekan cakupan.
- **Dampak:** Kebocoran bukti (foto petani/lahan, kemungkinan data pribadi) lintas peran/provinsi.
- **Reproduksi:** buat laporan + unggah; ambil URL bertanda; `GET` tanpa token → sebelumnya 200.
- **Perbaikan:** wajib sesi; tanda tangan tetap diverifikasi; `readableReport` memeriksa cakupan (provinsi/peran/kepemilikan); audit `file.download` dengan aktor.
- **Regresi:** SEC-11 (sesi+cakupan+audit) dan SEC-10 (lintas provinsi) (+ penyesuaian `http.test.ts`).
- **Risiko tersisa:** `<img>` mengandalkan cookie sesi `SameSite=Lax` pada origin yang sama/situs yang sama; klien lintas-origin harus memakai fetch+Bearer. Tautan bertanda masih berlaku dalam masa kedaluwarsa bagi pemegang sesi berwenang.

### F-02 — Tidak ada pengecekan integritas berkas saat unduh
- **Severity:** Medium · **Komponen:** file download
- **Deskripsi:** Berkas yang rusak/diganti di penyimpanan akan dikirim apa adanya.
- **Dampak:** Bukti dapat diubah diam-diam di disk tanpa terdeteksi.
- **Reproduksi:** ubah byte berkas di `FileStore`, unduh → sebelumnya 200 dengan isi berubah.
- **Perbaikan:** SHA-256 dibandingkan dengan catatan; ketidakcocokan → audit `file.integrity_failed` + 500 `FILE_INTEGRITY`.
- **Regresi:** SEC-12. · **Tersisa:** penyerang yang juga dapat mengubah DB dapat mengubah hash; `db:check` memverifikasi hash lampiran secara massal.

### F-03 — Header keamanan HTTP tidak ada
- **Severity:** Medium · **Komponen:** `createHandler`
- **Perbaikan:** `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, CSP `default-src 'none'; frame-ancestors 'none'`, `Cross-Origin-Resource-Policy: same-site`, `Permissions-Policy` (geolocation/camera/microphone/payment dimatikan), HSTS hanya di production. Terbaca browser sungguhan di uji kontrak.
- **Regresi:** SEC-01. · **Tersisa:** header untuk **halaman Next.js** (CSP penuh, dsb.) belum dikonfigurasi dan tidak diuji (build tidak bisa dijalankan).

### F-04 — Pembatas laju dapat dilewati lewat `X-Forwarded-For`
- **Severity:** Medium · **Komponen:** rate limiter / `clientIp`
- **Deskripsi:** IP klien diambil dari header yang dapat dipalsukan.
- **Dampak:** pembatasan percobaan masuk per-IP bisa dielakkan.
- **Perbaikan:** header hanya dipercaya bila `TRUST_PROXY=true` (entri terakhir); default memakai alamat socket.
- **Regresi:** SEC-02. · **Tersisa:** di belakang proxy tanpa `TRUST_PROXY`, semua klien tampak satu IP (efek: pembatasan terlalu ketat, bukan terlalu longgar). Pembatas ada di memori → hanya satu instance.

### F-05 — Unggahan terpotong/berukuran piksel ekstrem diterima
- **Severity:** Medium · **Komponen:** `sniff` (`src/images.ts`)
- **Deskripsi:** Pengenalan hanya dari magic bytes; JPEG terpotong lolos, dimensi raksasa (decompression bomb) tidak dibatasi.
- **Perbaikan:** validasi struktur PNG (IHDR, IEND, batas `MAX_PIXELS=100.000.000`), JPEG (SOF, EOI, batas dimensi), PDF (`%%EOF`).
- **Regresi:** SEC-07. · **Tersisa:** bukan pemindaian malware; PDF tidak di-sanitasi (tidak ada pengecekan JavaScript/embedded) — disajikan sebagai unduhan dengan `nosniff` + CSP ketat.

### F-06 — Balapan unggahan menimpa objek tersimpan
- **Severity:** Medium · **Komponen:** `addAttachment`
- **Deskripsi:** Dua unggahan ID lampiran yang sama bersamaan memakai kunci penyimpanan sama; pemenang DB bisa menunjuk objek milik pengunggah lain.
- **Perbaikan:** kunci memuat awalan SHA-256; objek yatim dibersihkan; ID milik laporan lain → konflik.
- **Regresi:** SEC-13. · **Tersisa:** ID lampiran yang sama dengan isi berbeda mengembalikan catatan yang ada secara diam-diam (idempoten-per-ID).

### F-07 — Paginasi pecahan menyebabkan HTTP 500
- **Severity:** Low · `num()` kini `Math.trunc`. **Regresi:** SEC-03.

### F-08 — Verifikasi rantai audit tanpa head hash
- **Severity:** Low · `auditChainStatus` mengembalikan `{intact, firstBrokenSeq, entries, headSeq, headHash}`. **Regresi:** SEC-15/16.
- **Tersisa:** pemotongan ekor (menghapus entri terakhir bersama trigger) hanya terdeteksi bila `headHash` dicatat di luar sistem. Belum ada jangkar eksternal otomatis.

### F-09 — Unduhan berkas tidak diaudit
- **Severity:** Low · diaudit sebagai `file.download`. **Regresi:** SEC-11.

### F-10 — Server tanpa batas waktu & penghentian anggun
- **Severity:** Low · `headersTimeout` 20 dtk, `requestTimeout` 120 dtk, `keepAliveTimeout` 5 dtk, `maxHeadersCount` 100; SIGINT/SIGTERM menutup koneksi, DB, keluar 0. **Regresi:** `maintenance.test.ts` (proses nyata).

## Yang diuji dan **tidak** ditemukan celah (dalam batas tes)
SQL injection (parameter terikat; SEC-04), path traversal pada ID/kunci berkas (SEC-05), CR/LF pada nama berkas & pantulan JSON (SEC-06), badan terlalu besar (SEC-08), mass assignment (SEC-09), IDOR/eskalasi lintas provinsi (SEC-10), konkurensi persetujuan/kirim/ubah (SEC-14), kebocoran hash sandi/token/NIK terenkripsi di respons (SEC-17), sesi kedaluwarsa/dicabut & flag cookie (SEC-18), rahasia di `src/` (SEC-19), eskalasi peran (matriks RBAC di `http.test.ts`), CSRF & CORS di browser nyata (`browser-contract.ts`).

## Privasi NIK
NIK dienkripsi AES-GCM saat disimpan; respons petani memuat `nikMasked` (bukan NIK utuh) dan SEC-17 menegaskan NIK terenkripsi tidak bocor. Kunci enkripsi berasal dari konfigurasi lingkungan. **Tidak ada rotasi kunci** dan tidak ada enkripsi at-rest untuk data lain (foto, laporan, DB).

## Risiko tersisa (belum diperbaiki)
| ID | Risiko | Catatan |
|---|---|---|
| R-1 | Penguncian akun setelah 5 gagal memungkinkan *targeted lockout DoS* | trade-off sadar; butuh CAPTCHA/unlock admin |
| R-2 | Pemotongan ekor rantai audit | mitigasi tersedia (`db:anchor`/`db:verify-anchor`, diuji) tetapi **belum otomatis dan belum ada penyimpanan eksternal** |
| R-3 | SQLite tunggal, FS lokal, pembatas & antrean dalam proses | hanya 1 instance |
| R-4 | Tanpa enkripsi at-rest selain NIK; tanpa rotasi kunci | |
| R-5 | Retensi tanpa job purge | |
| R-6 | Dependensi frontend `latest`, tanpa lockfile; `npm audit` belum dijalankan | supply-chain |
| R-7 | UI/Next tidak dibuild, tidak di-lint, header halaman tidak diuji | |
| R-8 | Pemindaian malware/PDF aktif tidak ada | |
| R-9 | Tidak ada MFA | Sebagian ditangani 2026-12-04: MFA TOTP wajib untuk approver governance (`docs/GOVERNANCE-APPROVAL-UI-MFA.md`); peran lain belum |
| R-10 | Kebijakan kata sandi/pemulihan akun belum ditinjau menyeluruh | |
