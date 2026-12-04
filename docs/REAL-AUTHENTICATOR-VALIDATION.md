# Prosedur Validasi MFA dengan Aplikasi Autentikator NYATA (S-15) — 2026-12-04

> **Status: BELUM DIJALANKAN.** Belum ada staging, ponsel uji, atau approver uji. Semua tes yang ada memakai **algoritma TOTP yang sama di kode tes**, bukan aplikasi autentikator. QR code divalidasi secara otomatis memakai dekoder independen (OpenCV, 18/18). Ini **bukan** bukti pemindaian dengan aplikasi ponsel.
> Prosedur ini hanya memakai data **sintetis**: akun uji, SK uji, dan keputusan uji.
> Evidence hasil uji dicatat di **Dashboard → Uji Lapangan → Pilot Terkendali** (append-only, verifikasi pihak kedua; `docs/CONTROLLED-PILOT-EXECUTION.md`). Status tidak boleh ditandai manual.

## 0. Prasyarat

| Butir | Nilai |
|---|---|
| Lingkungan | Staging (runbook `docs/STAGING-DEPLOYMENT-RUNBOOK.md`) dengan HTTPS valid. **Bukan** produksi. |
| Akun | `SA-UJI` (super admin pengusul, tidak ditunjuk) dan `AP1-UJI`, `AP2-UJI` (reviewer/admin provinsi), dibuat dengan kata sandi kuat sekali pakai. |
| Penunjukan | `governance:approver-grant --email <AP1/AP2> --decisions DEC-13 --title "Approver UJI" --appointment-ref "SK-UJI-…" --appointment-file sk-uji.pdf` (lewat `ipit_cli` di staging). |
| Ponsel | ≥ 2 ponsel Android. Jam **otomatis** (jaringan). Catat merek/model/versi OS. |
| Aplikasi | Minimal 2 dari: Google Authenticator, Microsoft Authenticator, Aegis, FreeOTP+. Catat versi. |
| Konfigurasi | `GOVERNANCE_MFA_REQUIRED=true`, `GOVERNANCE_REQUIRED_APPROVALS=2`, `MFA_RECOVERY_HOLD_HOURS=24` (boleh 1 untuk mempersingkat RA-09 di staging; dicatat). |
| Bukti | Tangkapan layar **tanpa** QR/kunci/kode pemulihan (tutup/buramkan), stempel waktu, `X-Request-Id` dari DevTools bila ada, ekspor audit `mfa.*`/`governance.*`. |

**Larangan saat uji:**
- Jangan memotret QR atau kunci penyiapan dengan kamera lain.
- Jangan menempelkan kunci ke chat.
- Jangan menyimpan kode pemulihan di ponsel yang sama.

## 1. Langkah uji

Hasil diisi per baris: PASS/FAIL, waktu, penguji, aplikasi + versi, bukti.

| ID | Langkah | Hasil yang diharapkan |
|---|---|---|
| RA-01 Enrollment | AP1 login → **Dashboard → Keamanan Akun (MFA)** → kata sandi → *Mulai pendaftaran* | Langkah 2 tampil: **QR code** + kunci tersembunyi (•••) + tautan `otpauth://`. Tab Network: respons `enroll` memuat `Cache-Control: no-store`. |
| RA-02 Scan QR | Aplikasi #1 → tambah akun → **pindai QR** | Akun **GENTANI IPIT (email AP1)**, 6 digit, 30 detik. Ulangi dengan aplikasi #2 di ponsel lain memakai **kunci penyiapan manual**; kedua aplikasi menampilkan kode yang **sama** pada waktu yang sama. |
| RA-03 Verifikasi OTP | Masukkan kode dari aplikasi → *Aktifkan MFA* | MFA aktif. 10 kode pemulihan tampil **sekali**. QR & kunci hilang dari layar. Muat ulang halaman → status "MFA aktif", **tanpa** QR/kunci. `POST /ipit/auth/mfa/enroll` lagi → 409 `MFA_ALREADY_ACTIVE`. Ulangi RA-01..03 untuk AP2. |
| RA-04 Approval dengan MFA | SA-UJI membuat proposal DEC-13 (dokumen sintetis). AP1: detail → *Muat & verifikasi dokumen* → *Setujui* (centang + kata sandi + OTP) | "1 dari 2 — belum berlaku". AP2 setuju dengan OTP-nya → **Disetujui & terverifikasi**. `governance:verify` → `ok: true`. |
| RA-05 OTP invalid | AP1 (proposal baru): OTP salah 1× | Pesan "Kode MFA salah…", tidak ada persetujuan. Audit `mfa.verify_failed`. Lalu 5× salah berturut-turut → `MFA_LOCKED`; kode **benar** pun ditolak selama 15 menit. |
| RA-06 OTP replay | AP2 menyetujui proposal A dengan kode X, lalu **dalam 30 detik yang sama** memakai kode X lagi untuk proposal B (atau tolak) | Ditolak "Kode MFA salah atau sudah dipakai". Audit `mfa.verify_failed` + `possibleReplay: true`. Kode berikutnya (setelah berganti) diterima. |
| RA-07 Jam bergeser | (Opsional) Matikan jam otomatis di ponsel, geser +3 menit → coba OTP | Ditolak (jendela ±30 detik). Kembalikan jam otomatis → diterima. Catat sebagai panduan dukungan. |
| RA-08 Recovery code | AP1: *Ponsel hilang? Gunakan kode pemulihan* → kata sandi + satu kode pemulihan | Faktor dihapus. Sesi di perangkat lain dicabut (buka sesi kedua sebelumnya → 401). Status: wajib daftar ulang. Kode yang sama dipakai lagi → ditolak. |
| RA-09 Recovery hold | AP1 mendaftar ulang (RA-01..03 dengan **QR baru**; QR lama di aplikasi #1 **tidak** berlaku) → coba setujui | Ditolak `MFA_RECOVERY_HOLD` sampai `holdUntil`. Setelah masa tahan lewat → persetujuan dengan OTP baru diterima. |
| RA-10 Reset MFA resmi | AP2 "kehilangan ponsel dan kode". Operator: `ipit_cli mfa-reset --email <AP2> --reason "drill RA-10 perangkat hilang"` | Semua sesi AP2 dicabut (401). Audit `mfa.reset` dengan operator & alasan. Masa tahan berlaku. Wajib daftar ulang lewat QR baru. Saat emergency stop aktif, CLI menolak (exit 3). |
| RA-11 Session revocation | Login AP1 di 2 perangkat → RA-08 di perangkat A | Perangkat B → "Sesi Anda telah berakhir" (401) pada aksi berikutnya. Perangkat A tetap masuk. |
| RA-12 Non-approver | SA-UJI (tidak ditunjuk) memanggil `POST /ipit/governance/proposals/:id/approve` langsung (curl dengan token) | 403 `NOT_DESIGNATED_APPROVER`. |
| RA-13 Kebocoran | Kumpulkan log backend & nginx selama uji (`compose logs`), ekspor `audit_logs` | Tidak ada kunci TOTP, `otpauth://`, `data:image`, kata sandi, OTP, atau kode pemulihan (`grep`). Rantai audit utuh (`db:check`). |

## 2. Penutupan

1. Cabut penunjukan uji (`governance:approver-revoke`) dan cabut keputusan uji (`/revoke` dengan OTP).
2. Hapus akun uji dari aplikasi autentikator.
3. Musnahkan kertas kode pemulihan uji.
4. Catat hasil di `docs/STAGING-DEPLOYMENT-CHECKLIST.md` S-15. **Jangan** menandai MFA "production-ready" sebelum RA-01..RA-13 PASS dengan ≥ 2 aplikasi di ≥ 2 ponsel.

## 3. Yang sudah diuji otomatis (bukan pengganti prosedur ini)

| Aspek | Tes |
|---|---|
| QR = `otpauth://` yang sama dari backend, no-store, hanya di respons pendaftaran sah | `backend/tests/mfa-qr.test.ts` QR-ENROLL |
| QR dapat dibaca dekoder independen (OpenCV, 2 detektor) untuk URI otpauth nyata (versi 8–10) | `scripts/qr-crosscheck.py`: **18/18 PASS** (2026-12-04) |
| Rahasia/QR tidak di log, audit, status | QR-ENROLL |
| OTP salah / rahasia lain / format salah → tidak aktif; kedaluwarsa 15 menit | QR-INVALID-OTP |
| Replay kode aktivasi; QR tidak dapat diambil lagi setelah aktif | QR-REPLAY & NO-REACCESS |
| Daftar ulang → rahasia & QR baru, yang lama tidak berlaku; masa tahan pemulihan tetap | QR-REENROLL |
| UI hanya merender data URI SVG yang sah; QR dibuang saat aktif/batal | `tests/unit/governance.test.ts` GOV-FE MFA QR |
| MFA governance (lockout, recovery, reset, sesi, CSRF, emergency stop) | `backend/tests/governance-mfa.test.ts` (fase sebelumnya) |
