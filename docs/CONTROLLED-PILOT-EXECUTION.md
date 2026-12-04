# Eksekusi Controlled Pilot & Pengumpulan Evidence (2026-12-04)

> **Status pilot saat ini: BELUM DIMULAI di lingkungan nyata.** Tooling sudah tersedia. Belum ada evidence pilot nyata yang dicatat: tidak ada staging, ponsel uji, atau host kedua. Tes otomatis di repo membuktikan bahwa **aturan** workflow ditegakkan. Tes itu **bukan** hasil pilot.
> DEC-01..18 tetap PENDING sampai disetujui lewat governance resmi (proposal + kuorum approver + MFA). Reward produksi tetap **DISABLED**. Tidak ada deployment produksi.

## 1. Komponen

| Komponen | Lokasi |
|---|---|
| Rencana uji (sumber tunggal) | `backend/src/pilot-plan.ts`. Dokumen hasil generator: `docs/PILOT-TEST-PLAN.md` (`npm run pilot:plan-doc`; tes memeriksa keduanya sinkron) |
| Evidence, status, sign-off, laporan | `backend/src/pilot.ts`, migrasi `011_pilot_evidence.sql` |
| API | `/ipit/pilot/{workflow, tests/:id, attachments, attachments/:id, evidence, evidence/:id/review, signoffs, integrity, report}` (OpenAPI tag *Pilot*) |
| UI | **Dashboard → Uji Lapangan → Pilot Terkendali** (`/ipit/dashboard/pilot`, detail `/ipit/dashboard/pilot/<ID>`) dan **Diagnostik Perangkat** |
| CLI operator (di server) | `npm run pilot:status [-- --json]`, `npm run pilot:report -- [--md] [--out f]`, `npm run pilot:verify` (exit 1 bila rantai/lampiran rusak). Di Docker: `ipit_cli pilot-status`, dst. |

## 2. Workflow 10 tahap

| # | Tahap | Sumber status |
|---|---|---|
| 1 | Kesiapan infrastruktur | S-01, S-04, S-05, INF-01..03 |
| 2 | Deployment staging | S-02, S-03, S-06 (migrasi, login/sesi, RBAC, CSRF), S-07, S-11..S-14 |
| 3 | Kesiapan keputusan governance | **Dihitung** dari register governance (`effectiveDecision`). Semua DEC Gate B harus APPROVED; tidak dapat ditandai manual |
| 4 | Kesiapan approver & MFA | **Dihitung**: jumlah approver aktif dengan MFA aktif dan tanpa masa tahan ≥ kuorum. Ditambah S-15 |
| 5 | Backup & restore | S-08, S-09 (host berbeda), S-10 |
| 6 | Autentikator nyata | RA-01..RA-13 |
| 7 | Android | D1–D15 |
| 8 | Alur lapangan | F-01..F-07 (registri petani, unit usaha, poligon + foto survei, laporan + unggah, draf offline → sinkron, review/koreksi, reward tetap nonaktif) |
| 9 | Pengumpulan evidence | **Dihitung**: rantai hash utuh, hash lampiran cocok, tahap 1–8 PASS |
| 10 | Penyelesaian & sign-off | OPS-01/02, OPR-01/02, ditambah sign-off 7 area |

### Status

| Status | Arti |
|---|---|
| NOT STARTED | Prasyarat belum PASS dan belum ada evidence |
| READY | Prasyarat PASS, belum ada evidence |
| IN PROGRESS | Sebagian uji sudah punya evidence |
| NOT VERIFIED | Status bawaan setiap uji. Juga dipakai bila evidence belum memenuhi syarat atau belum diverifikasi |
| BLOCKED | Evidence terakhir BLOCKED, atau syarat sistem belum terpenuhi (DEC pending, approver/MFA kurang) |
| FAIL | Evidence terakhir FAIL, rantai/lampiran rusak, atau sign-off ditolak |
| PASS | Lihat aturan di bawah |

**Aturan PASS per uji.** Semua syarat ini harus terpenuhi sekaligus:
1. Evidence **terakhir** = PASS.
2. Lingkungan `staging`/`field`. Evidence `local`/`ci` dicatat tetapi **tidak pernah** dihitung.
3. Ada ≥ 1 lampiran atau rujukan dengan SHA-256. Centang tanpa bukti tidak dihitung.
4. Perangkat (model & OS) tercatat untuk uji perangkat. Aplikasi autentikator + versi tercatat untuk RA.
5. Bila diwajibkan, ada laporan **Diagnostik Perangkat** dengan:
   - `isAndroid=true` dengan user agent Android;
   - `webdriver` bukan `true` (laporan buatan Playwright/Selenium ditolak);
   - sampel GPS berhasil (D4/D5/F-03);
   - foto baru dari kamera (D3/F-03; foto galeri/lama tidak dihitung);
   - IndexedDB lulus (D6/D14/F-05);
   - data baterai (D15).
6. Diterima **verifikator pihak kedua** (super admin / admin provinsi, bukan pencatat; ditegakkan API **dan** trigger DB). Penolakan verifikator → NOT VERIFIED.

## 3. Evidence capture

Setiap evidence menyimpan:
- **Identitas uji:** Test ID, judul, deskripsi, dan hasil yang diharapkan. Bagian ini diisi **server dari rencana**; nilai dari klien diabaikan.
- **Konteks pelaksanaan:** lingkungan, host/perangkat, operator, waktu pelaksanaan (UTC, tidak di masa depan), versi aplikasi yang diuji, dan rilis server (`IPIT_RELEASE`).
- **Hasil:** hasil aktual, PASS/FAIL/BLOCKED, dan alasan (wajib untuk FAIL/BLOCKED).
- **Bukti:** lampiran (SHA-256 dihitung server) dan rujukan eksternal (label + SHA-256 opsional).
- **Jejak pencatatan:** pencatat (akun), stempel waktu, dan hash catatan.

Integritas:
- `pilot_records` dan `pilot_attachments` append-only (trigger UPDATE/DELETE).
- `pilot_records` berantai hash (`ipit-pilot-v1`).
- Lampiran masuk `stored_files`, sehingga ikut backup terenkripsi, `db:check`, dan rotasi kunci.
- Lampiran diverifikasi hash setiap kali diunduh dan saat laporan dibuat.
- Setiap aksi dicatat di `audit_logs` (`pilot.evidence`, `pilot.review`, `pilot.signoff`, `pilot.attachment(.read)`, `pilot.report`).

Data yang ditolak (422 `PILOT_SENSITIVE_DATA`, di isian **dan** isi lampiran teks/JSON; nilainya tidak dipantulkan atau dicatat):
- URI `otpauth://`, kunci TOTP base32, gambar `data:` URI (QR);
- kode pemulihan MFA;
- NIK (struktur 16 digit);
- `password:`/`kata sandi:`, field JSON `password/otp/secret/token/recoveryCode`, kode OTP;
- token bearer, kunci privat, nilai `NIK_ENC_KEY/HMAC_KEY/DATA_ENC_KEYS`, cookie sesi.

**Batasan yang diketahui:**
- Isi **gambar/PDF tidak dapat dipindai**. Penguji wajib memburamkan QR, kunci, dan kode di tangkapan layar. UI menampilkan peringatan ini.
- Laporan diagnostik JSON **dapat dipalsukan** oleh orang yang berniat curang. Pemeriksaan `webdriver/isAndroid` menangkap otomasi dan desktop yang tidak disengaja, bukan pemalsuan. Pengamannya adalah verifikasi pihak kedua dan lampiran pendukung (foto/video uji).

## 4. Sign-off

- Ada 7 area: keputusan pemilik, staging, MFA, Android & alur lapangan, backup/restore, SOP, dan operator.
- Siapa yang boleh: **Super Admin atau approver governance aktif**, dengan kata sandi + MFA (step-up yang sama dengan governance).
- `approve` ditolak `409 PILOT_AREA_NOT_PASS` bila hasil aktual area belum PASS. Tes otomatis yang lulus tidak pernah cukup karena tidak menghasilkan evidence `staging`/`field`.
- Sign-off terikat **potret hasil area** (`snapshotHash`). Bila evidence atau status berubah, sign-off lama **kedaluwarsa**.
- Kuorum per area = `GOVERNANCE_REQUIRED_APPROVALS`.
- `reject` selalu boleh dan membuat tahap 10 FAIL.
- Area **keputusan pemilik** hanya PASS bila register governance menunjukkan semua DEC Gate B APPROVED. Modul pilot tidak dapat membuat atau menyetujui keputusan.
- Pilot selesai = tahap 10 PASS, yaitu OPS/OPR PASS, tahap 9 PASS, dan semua area tertanda.

## 5. Prosedur operator (ringkas)

1. **Sebelum pilot:** deploy staging sesuai `docs/STAGING-DEPLOYMENT-RUNBOOK.md`.
2. **Setiap uji S-xx:**
   - jalankan skrip `deploy/scripts/*`;
   - simpan keluaran JSON;
   - di Pilot Terkendali → uji terkait → *Catat evidence* (lingkungan `staging`, lampirkan keluaran, isi versi rilis);
   - minta verifikator lain menerima.
3. **RA-xx:** ikuti `docs/REAL-AUTHENTICATOR-VALIDATION.md`. Catat aplikasi autentikator + versi dan ponsel. Lampirkan tangkapan layar yang **sudah diburamkan**.
4. **D-xx / F-xx:** di ponsel uji:
   - buka **Diagnostik Perangkat**, lalu *Unduh JSON*;
   - di Pilot Terkendali → uji → lampirkan JSON + foto/video pendukung;
   - isi model/OS/browser, lingkungan `field`.
5. **Uji yang tidak dapat dijalankan:** catat **BLOCKED** dengan alasan. Jangan dibiarkan kosong dan jangan ditandai PASS.
6. **Laporan:**
   - *Unduh laporan (Markdown/JSON)* atau `npm run pilot:report -- --md --out laporan.md`;
   - `npm run pilot:verify` harus exit 0;
   - simpan laporan bersama backup harian.
7. **Sign-off:** setelah tahap 1–9 PASS dan OPS/OPR PASS, penanda tangan memberi sign-off per area.

## 6. Yang sudah diuji otomatis (aturan, bukan hasil pilot)

| Tes | Hasil |
|---|---|
| `backend/tests/pilot.test.ts`: rencana, status bawaan, aturan PASS (lokal/tanpa bukti/tanpa verifikasi/verifikasi sendiri/ditolak), FAIL/BLOCKED, data sensitif, diagnostik Android (webdriver/desktop/GPS/kamera), autentikator, append-only, rantai hash, lampiran diubah, akses unduh, sign-off (MFA, kuorum, potret kedaluwarsa, DEC tidak dapat di-sign-off), laporan, emergency stop, CLI | 9/9 PASS |
| `tests/unit/pilot.test.ts` (status, validasi form, layanan tanpa mode demo, menu/breadcrumb) | 4/4 PASS |
| `tests/e2e-live/pilot.spec.ts` (Next + backend nyata): 10 tahap, governance BLOCKED, evidence `ci` + verifikasi pihak kedua tetap NOT VERIFIED, verifikasi sendiri ditolak, BLOCKED dengan alasan | desktop 2/2 PASS; mobile 1 PASS + 1 SKIP (alur mutasi hanya desktop) |
