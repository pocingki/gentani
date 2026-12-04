# Independent Security Review — 2026-12-04

> **Catatan 2026-12-05 (dokumen historis):** sistem register Keputusan Pemilik Program (DEC-01..18, proposal/kuorum approver, rute `/ipit/governance/*`) telah dihapus — migrasi `016_remove_owner_decisions`. Rujukan DEC, approver governance, dan dokumen governance yang dihapus di bawah ini hanya mencatat keadaan saat dokumen ditulis. Keadaan terkini: `README.md` bagian "Operasi pilot" dan `docs/CONTROLLED-PILOT-EXECUTION.md`.

**Metode:**
- Kode sumber backend diperiksa langsung, tidak mengandalkan laporan audit sebelumnya.
- Setiap dugaan **direproduksi** dengan tes atau skrip lebih dulu, lalu diperbaiki.
- Untuk temuan yang dapat dibalik, tes regresinya dibuktikan **gagal pada kode lama** sebelum perbaikan dikembalikan.

Semua data sintetis. **Gerbang tetap A — NOT READY.**

## 1. Temuan

| ID | Area | Temuan | Direproduksi | Risiko sebelum → sesudah | Perbaikan | Tes |
|---|---|---|---|---|---|---|
| ISR-01 | Governance | **Persetujuan keputusan pemilik dapat dibuat oleh siapa pun yang punya akses shell** lewat CLI `decision-record --status approved`. Identitas approver hanya teks bebas, pencatat = user OS (dinyatakan sendiri), tanpa pemeriksaan kewenangan, cukup satu orang. Keputusan seperti itu langsung mengaktifkan masa retensi, kapasitas, dan syarat reward. | Ya (tes lama GOV-DEC1 mencatat `approved` dengan aktor `cli:uji`) | **Tinggi → Rendah–Sedang** (risiko sisa: akar kepercayaan penunjukan) | Alur proposal → approver yang **ditunjuk** (akun terautentikasi + re-auth) → kuorum ≥ 2 → catatan terikat hash isi + MAC; CLI approve ditutup; trigger DB (migrasi 009) | GA-* (12 tes), GOV-DEC1/2, REG-TRANSITION |
| ISR-02 | Governance / integritas data | Nilai keputusan APPROVED **dibaca tanpa verifikasi**. Penyerang dengan akses tulis berkas DB (mis. DB hasil restore yang diubah, atau sisipan SQL setelah mematikan trigger) dapat mengubah masa retensi/kapasitas yang langsung dipakai sistem. | Ya (GA-TAMPER pada kode baru mensimulasikan; pada kode lama nilai apa pun di baris terakhir berlaku) | **Sedang → Rendah** | `effectiveDecision` memverifikasi proposal, hash isi, penutupan, kuorum, MAC setiap pembacaan; gagal → `invalid` (tidak berlaku) + preflight `GOV-APPROVAL-INTEGRITY` FAIL | GA-TAMPER, RS-BACKUP |
| ISR-03 | RBAC / cakupan wilayah | Akun **non-super-admin dengan provinsi NULL** lolos pemeriksaan wilayah saat membuat petani (`u.province && …`). Ia dapat membuat petani di **provinsi mana pun**. Super Admin dapat mengosongkan provinsi admin/pendamping lewat `PATCH /ipit/admin/users/:id`. | Ya (petani dibuat di "Papua" oleh admin provinsi berprovinsi NULL) | **Sedang → Rendah** | Provinsi NULL = tanpa akses (`!u.province \|\| …`); admin tidak dapat mengosongkan provinsi peran non-super-admin; perubahan cakupan mencabut sesi | SEC-SCOPE-NULL (gagal di kode lama) |
| ISR-04 | Reward | Di produksi, kebijakan reward dapat **diaktifkan** (`approvePolicy`) tanpa DEC-01/02/17. Hanya preflight yang menandai FAIL; preflight tidak memblokir runtime. | Ya (kode: tidak ada guard) | **Sedang → Rendah** | `approvePolicy` di produksi → 409 `OWNER_DECISION_REQUIRED` sebelum DEC-01/02/17 APPROVED & terverifikasi | GA-CONFIG & REWARD |
| ISR-05 | Kunci | (Baru, akibat ISR-01) persetujuan di-MAC dengan kunci keyring. Membuang kunci lama setelah rotasi membuat persetujuan `invalid`. | Analisis | Rendah (gagal-aman) | `keys:status` melaporkan `retainKidsForApprovals`; rotasi sengaja tidak me-MAC ulang | — |
| ISR-06 | Sesi | Perubahan provinsi pengguna tidak mencabut sesi. Cakupan dibaca ulang per permintaan, jadi bukan celah; dicabut sebagai penguatan agar perubahan cakupan tegas & teraudit. | — | Info | Sesi dicabut saat provinsi berubah | SEC-SCOPE-NULL |

Temuan dari audit sebelumnya (G-01..G-15: retensi, unggahan, emergency stop) sudah diperbaiki pada fase sebelumnya. Rinciannya di `docs/GOVERNANCE-IMPLEMENTATION-AUDIT.md`, dan tesnya tetap dijalankan di regresi ini.

## 2. Kontrol keamanan yang BENAR-BENAR diuji (otomatis)

| Area | Kontrol | Tes |
|---|---|---|
| Autentikasi | 401 tanpa sesi; kredensial salah seragam; penguncian 5× gagal; sesi kedaluwarsa/dicabut; token di URL ditolak | http: autentikasi; SEC-17, SEC-18 |
| Re-autentikasi | Kata sandi wajib untuk approve/reject/revoke; gagal → 403 + audit + penghitung penguncian bersama | GA-FLOW, GA-REVOKE-API |
| CSRF | Mutasi ber-cookie tanpa header → 403 (termasuk governance) | http: sesi cookie; GA-CSRF |
| RBAC | Matriks peran × endpoint; eskalasi hak; lintas provinsi; mass assignment; provinsi NULL | http: RBAC; SEC-09, SEC-10; SEC-SCOPE-NULL |
| IDOR | Pendamping/admin provinsi lain 404 (laporan, berkas, reward) | http: IDOR; SEC-10 |
| Berkas | Tautan bertanda + sesi + cakupan; integritas SHA-256; path traversal; nama berkas; unggahan berbahaya; batas ukuran; balapan unggah | SEC-05..08, SEC-11..13; UP-* |
| Pembatas laju | XFF tidak dapat dipalsukan tanpa TRUST_PROXY; NAT bersama; login 429 | SEC-02, SEC-RL1/2; http: pembatas laju login |
| Emergency stop | 74 rute mutasi dari router (66 → 503, 8 allowlist); worker AI; retensi; CLI | ES-* |
| Governance | Lihat `docs/GOVERNANCE-APPROVAL-INTEGRITY.md` §3 | GA-*, REG-*, GOV-* |
| Retensi & legal hold | Race hold, audit gagal, orphan, inventaris, backup | RS-*, GOV-RET1/2, DP-RETENTION |
| Audit | Ubah/hapus/sisip terdeteksi; konsistensi setelah transaksi gagal; potong ekor & tulis ulang terdeteksi jangkar; mode restore | SEC-15/16, ANCHOR, DP-ANCHOR |
| Perlindungan data | AES-256-GCM + AAD; at-rest; rotasi; backup ber-MAC; consent & consent AI; kebocoran PII (log, audit, payload AI, galat) | DP-* |
| Rahasia | Tidak ada di kode frontend/paket; log server tanpa sandi/token/kunci | SEC-19; prod-mode-verify LOG-NO-SECRETS |
| Dependensi | `npm audit --omit=dev`: 0 kerentanan (frontend & backend) | 2026-12-04 |

## 3. Belum terselesaikan / risiko sisa

| Risiko | Tingkat | Alasan tidak diselesaikan di kode | Tindakan |
|---|---|---|---|
| **Rantai audit memakai SHA-256 tanpa kunci.** Penulis DB dapat menghitung ulang rantai; hanya jangkar eksternal yang mendeteksi. | Sedang | Mengubah format rantai = migrasi data audit + jangkar; perlu keputusan kustodian kunci (DEC-15) | Jangkar di host/volume terpisah atau penyimpanan WORM; pertimbangkan rantai ber-HMAC |
| Jangkar audit bisa berada di lingkungan yang sama bila salah konfigurasi | Sedang | Hanya dicegah jika path di volume sama (`assertSeparateLocation`); host terpisah tidak dapat diverifikasi aplikasi | Staging S-10 |
| Akar kepercayaan penunjukan approver = operator + SK ber-hash | Sedang | Membutuhkan keputusan siapa yang berwenang menunjuk; tanda tangan digital pemilik belum ada | Verifikasi manual `GOV-APPROVERS`; DEC-15 |
| Root server + kunci = dapat memalsukan apa pun | Sedang | Batas fundamental aplikasi di server yang sama | Kustodi kunci dua orang, jangkar eksternal |
| ~~Tidak ada MFA~~ → MFA TOTP wajib untuk approver governance (2026-12-04, `docs/GOVERNANCE-APPROVAL-UI-MFA.md`); peran lain & Super Admin belum wajib | Rendah–Sedang | MFA untuk semua peran = keputusan pemilik (tidak dipaksakan agar akun lapangan tidak terkunci) | Pertimbangkan MFA wajib untuk Super Admin; WebAuthn untuk tahan phishing |
| Emergency stop gagal-terbuka bila berkas penanda tak terbaca | Rendah | Dipilih agar salah izin tidak mematikan layanan; diverifikasi drill | Staging S-12 |
| Kredensial stuffing lintas banyak akun dari satu IP dibatasi plafon IP (3000/menit) + penguncian per akun | Rendah | Trade-off NAT bersama pendamping | Pemantauan `auth.login_failed` |
| Super Admin dapat menugaskan pendamping lintas provinsi | Info | Desain (wewenang Super Admin) | DEC-11 |

## 4. Batasan review

- Tidak ada uji penetrasi terhadap staging atau produksi.
- Tidak ada fuzzing jangka panjang.
- Tidak ada review infrastruktur (OS, nginx, cloud).
- AI hanya diuji dengan provider tiruan.
- Review frontend terbatas pada tes yang ada (CSRF header, penyimpanan draf, tidak ada rahasia di bundel).
