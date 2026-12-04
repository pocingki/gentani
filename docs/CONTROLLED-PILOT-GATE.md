# CONTROLLED PILOT GATE

> **Catatan 2026-12-05 (dokumen historis):** sistem register Keputusan Pemilik Program (DEC-01..18, proposal/kuorum approver, rute `/ipit/governance/*`) telah dihapus — migrasi `016_remove_owner_decisions`. Rujukan DEC, approver governance, dan dokumen governance yang dihapus di bawah ini hanya mencatat keadaan saat dokumen ditulis. Keadaan terkini: `README.md` bagian "Operasi pilot" dan `docs/CONTROLLED-PILOT-EXECUTION.md`.

> **Diperbarui 2026-12-03:** isi dokumen ini dapat sudah usang. Status terkini ada di [`PILOT-BLOCKER-CLOSURE-REPORT.md`](PILOT-BLOCKER-CLOSURE-REPORT.md).

## KEPUTUSAN: **A. NOT READY**
Bukan "B. Technically Ready for Controlled Pilot", dan jelas bukan "C. Production Ready". Keputusan didasarkan pada bukti di bawah, bukan pada penilaian independen. Beberapa syarat B tidak terpenuhi **dan tidak dapat dipenuhi dari lingkungan ini**.

## 1. Syarat B vs bukti
| Syarat | Status | Bukti |
|---|---|---|
| Build frontend (`next build`) | **TIDAK TERBUKTI** | jaringan npm diblokir → NOT RUN (DEPENDENCY-AUDIT) |
| TypeScript penuh frontend | **TIDAK TERBUKTI** | hanya modul non-React; TSX tidak dikompilasi |
| ESLint | **TIDAK TERBUKTI** | NOT RUN |
| E2E UI nyata | **TIDAK TERBUKTI** | NOT RUN; hanya 3 spec live ditulis, belum jalan (PLAYWRIGHT-E2E-REPORT) |
| Backend tests | **TERPENUHI** | 134/134, `tsc` bersih (pemeriksaan lokal) |
| Security checks (backend) | **TERPENUHI sebagian** | SEC-01…19 + kontrak Chromium; bukan pentest independen; dependensi tidak diaudit |
| AI smoke test live | **TIDAK TERPENUHI** | SKIPPED (tanpa kunci) |
| Benchmark berlabel manusia | **NOT READY** | 0 sampel berlabel |
| Backup/restore | **TERPENUHI sebagai mekanisme (sandbox)** | restore drill 12/12; belum di host target; otomatisasi/jangkar eksternal belum dipasang |
| SOP minimal | **ADA sebagai draf** | PILOT-READINESS §5; belum disepakati/dilatihkan |

## 2. Prasyarat non-teknis pilot (semuanya **BELUM**)
Persetujuan penggunaan data (dasar hukum/persetujuan petani; tinjauan hukum), reviewer manusia terlatih, **kebijakan reward demo yang jelas** (aturan saat ini ber-label "DEMO POLICY — NOT OFFICIAL PROGRAM POLICY" dan tidak boleh memicu pembayaran), SOP koreksi dan sengketa yang disepakati, monitoring + alarm, backup terjadwal, dan pembatasan jumlah pengguna (disarankan satu provinsi, sejumlah kecil pendamping).

## 3. Audit gerbang keamanan pilot (internal; bukan pentest independen)
Penilaian per area, lalu daftar temuan menurut severity. "Terbukti" = ada tes otomatis yang lulus.

| Area | Penilaian | Dasar |
|---|---|---|
| Authentication | Cukup untuk prototipe; MFA hanya untuk approver governance | scrypt, sesi buram, cookie HttpOnly/SameSite, lockout (terbukti); MFA TOTP wajib untuk tindakan approver governance (2026-12-04, `docs/GOVERNANCE-APPROVAL-UI-MFA.md`), belum untuk peran lain |
| RBAC | Terbukti di API | matriks peran, SEC-10; UI tidak diuji |
| Enkripsi NIK | Ada (AES-GCM); **tanpa rotasi kunci** | `farmers.test`, SEC-17 |
| Privasi bukti | Perlu sesi + cakupan + audit; **tidak terenkripsi at-rest** | SEC-11/12 |
| Signed URL | Terbukti (sesi + tanda tangan + cakupan) | SEC-11 |
| Integritas audit | Terdeteksi untuk perubahan/penghapusan tengah; **ekor hanya dengan jangkar eksternal** | SEC-15, `anchor.test`; jangkar belum otomatis |
| Minimisasi payload AI | Terbukti pada payload yang dibangun | `ai.test` privasi |
| Backup/restore | Mekanisme terbukti di sandbox | BACKUP-RESTORE-VALIDATION |
| Keamanan dependensi | **Tidak diketahui** | tanpa lockfile, tanpa `npm audit` |
| Rate limiting | Ada; **dalam memori, satu instance**; lockout memungkinkan DoS terarah | SEC-02, `http.test` |
| Retensi data | **Konfigurasi ada, tidak ada job purge** | — |
| Consent & privasi | **Tidak ada alur persetujuan terverifikasi; tinjauan hukum belum** | proses, bukan kode |

### Critical
Tidak ada yang ditemukan **dalam cakupan tinjauan ini**. Ini bukan pernyataan bahwa tidak ada.

### High (blokir pilot)
- **H-1** Dependensi frontend tanpa lockfile/pin dan tanpa audit kerentanan (supply-chain; build tidak reproduksibel).
- **H-2** Persetujuan penggunaan data/privasi untuk NIK, foto, dan (bila AI aktif) pengiriman ke penyedia model belum ada.
- **H-3** Tidak ada enkripsi at-rest untuk foto bukti, DB, dan backup (nama/telepon/alamat terbaca) — wajib mitigasi di tingkat disk/penyimpanan sebelum data nyata.
- **H-4** Retensi: tidak ada penghapusan terjadwal; data tertahan melebihi tujuan.

### Medium
- **M-1** Jangkar audit belum otomatis/eksternal → pemotongan ekor tidak terdeteksi sampai dipasang.
- **M-2** Tanpa MFA untuk reviewer/admin.
- **M-3** Kunci NIK/HMAC tanpa rotasi; hilangnya kunci = NIK tidak dapat dipulihkan.
- **M-4** Lockout akun memungkinkan DoS terarah.
- **M-5** Pembatas laju dan antrean AI dalam proses (tidak aman untuk >1 instance).
- **M-6** Skema strict OpenAI belum diverifikasi live; perilaku AI sesungguhnya tidak diketahui.
- **M-7** Header keamanan **halaman Next.js** (CSP, dsb.) belum dikonfigurasi/diuji.
- **M-8** Tidak ada pemindaian malware/PDF aktif pada unggahan.

### Low
- **L-1** ID lampiran yang sama dengan isi berbeda mengembalikan rekaman lama secara diam-diam.
- **L-2** EXIF tanpa zona waktu; dHash lemah terhadap rotasi/crop.
- **L-3** Satu kegagalan tes `http` awal tak tereproduksi (kemungkinan flaky).

### Accepted Risk (usulan; **perlu tanda tangan pemilik program**, belum diterima siapa pun)
SQLite satu-instance dan penyimpanan lokal untuk pilot kecil; ambang bukti tidak terkalibrasi selama setiap keputusan melewati reviewer manusia; tidak ada klaim keandalan sinkronisasi offline/GPS latar belakang.

## 4. Jalur dari A ke B
1. Lingkungan berjaringan: `npm install`, `scripts/pin-deps.mjs`, lockfile, `npm audit`, typecheck, lint, build, tes unit **tanpa stub**.
2. Tulis dan jalankan E2E live penuh; lampirkan trace dan hasil di PLAYWRIGHT-E2E-REPORT.
3. Jalankan `eval:ai --live` dengan kunci sah; perbarui LIVE-AI-VALIDATION.
4. Pasang cron jangkar + penyimpanan immutable + backup terjadwal + alarm; uji restore di host target.
5. Tutup H-2…H-4 (persetujuan, enkripsi at-rest, purge retensi) dan sepakati SOP.
6. Ulangi gerbang ini dengan bukti baru. Benchmark manusia boleh paralel, tetapi AI tetap hanya pendukung (keputusan oleh manusia).

## 5. Produksi
**C. Production Ready: TIDAK.** Tidak ada bukti untuk persyaratan produksi.
