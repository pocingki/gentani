# Checklist Deployment STAGING — Pilot IPIT

> Status: **belum dijalankan.** Otomasi tersedia di `deploy/` (runbook `docs/STAGING-DEPLOYMENT-RUNBOOK.md`): `deploy.sh`, `backup.sh`, `restore-to-new-host.sh`, `rollback.sh`, `emergency-stop.sh`, `monitor.sh`, `preflight.sh`. Otomasi ini belum pernah dijalankan di server. Checklist ini dijalankan operator pada server staging dengan **data sintetis**.
> Evidence hasil uji dicatat di **Dashboard → Uji Lapangan → Pilot Terkendali** (append-only, verifikasi pihak kedua; `docs/CONTROLLED-PILOT-EXECUTION.md`). Status tidak boleh ditandai manual.
> Tidak ada langkah di sini yang menyentuh produksi. Setiap butir wajib meninggalkan bukti: keluaran perintah, tangkapan layar, atau berkas JSON.

**Templat:** `deploy/env/*.example` dan `deploy/nginx/templates/ipit.conf.template` (dipakai otomasi). `docs/staging/*` = templat lama untuk instalasi manual tanpa Docker.

**Sebelum S-01 (di mesin operator):** `cd backend && npm run ops:prod-mode-verify -- --out pmv.json` menjalankan server nyata dalam mode produksi secara lokal (28 pemeriksaan). Lulus di sini adalah syarat awal, **bukan** pengganti staging. Hasil 2026-12-04: 28/28 PASS (Windows, Node 24; lihat `docs/STAGING-VERIFICATION-STATUS.md`).

**Kolom Hasil:** diisi operator dengan tanggal, nama/jabatan, dan rujukan bukti.

## S-01 Kebutuhan server

| Butir | Nilai | Hasil |
|---|---|---|
| OS | Linux x86_64 64-bit (yang teruji di repo: Windows dev; **Linux belum diuji** → buktikan di sini) | |
| Node.js | 24 LTS (dipakai di semua uji; `engines` ≥ 22.5; `node:sqlite` wajib) | |
| Modul native | `sharp` (prebuilt linux-x64) terpasang saat `npm ci` | |
| Disk | Volume data terenkripsi (S-04); ruang ≥ 3× ukuran data perkiraan (DB + berkas + backup lokal sementara) | |
| Jam | NTP aktif (stempel audit, jangkar, TTL URL bertanda tangan) | |
| Proses | Dijalankan sebagai user non-root khusus; restart otomatis (systemd) | |

## S-02 Build & instalasi

1. Checkout commit bertanda dan catat hash commit.
2. Backend: `cd backend && npm ci && npx tsc -p tsconfig.json && npm test` (opsional di server).
3. Frontend: set `NEXT_PUBLIC_IPIT_API_URL`, `NEXT_PUBLIC_SITE_URL`, lalu `npm ci && npm run build`.
4. Env backend: salin templat ke `/etc/ipit/staging.env` (0600, milik user layanan). Rahasia hanya via `*_FILE`.

Hasil: ______

## S-03 Reverse proxy, TLS, CORS, TRUST_PROXY

1. Pasang nginx sesuai `docs/staging/nginx.example.conf`. Backend hanya mendengar `127.0.0.1`; firewall menutup port backend dari luar.
2. Proxy **menimpa** `X-Forwarded-For` dengan IP klien. Backend memakai entri **terakhir** saat `TRUST_PROXY=true`.
3. `CORS_ORIGINS` hanya origin HTTPS frontend staging.
4. Bukti:
   ```
   npm run ops:env-drill -- --base https://api-staging… --allowed-origin https://app-staging… --burst --i-confirm-staging --out s03.json
   ```
   Harus PASS: TLS, HSTS, NOSNIFF, NO-STORE, CORS-DENY, CORS-ALLOW, AUTH-REQUIRED, RATE-LIMIT.

Hasil: ______

## S-04 Enkripsi disk (atestasi)

Volume `DATA_DIR`, `DATABASE_PATH`, dan lokasi backup terenkripsi (LUKS / enkripsi disk penyedia cloud).

Bukti: keluaran `lsblk -f`/`cryptsetup status` atau konfigurasi penyedia. Baru setelah itu set `VOLUME_ENCRYPTION_ATTESTED=true`.

Hasil: ______

## S-05 Rahasia & kustodi kunci (DEC-15 menentukan kustodian final)

1. Buat kunci staging baru (base64 32 byte). **Jangan** memakai kunci produksi atau kunci dari dokumen/tiket.
2. Simpan di secret manager atau berkas 0400 di `/run/secrets`. Catat kustodian (jabatan, ≥ 2 orang) dan lokasi salinan kunci untuk pemulihan backup.
3. Verifikasi: `npm run keys:status`.

Hasil: ______

## S-06 Migrasi & akun

1. `npm start` sekali: migrasi 001–010 diterapkan otomatis.
2. Super admin via `SEED_ADMIN_*` dari secret; hapus nilainya dari env setelah seed.
3. **Jangan** `--demo` bila staging dipakai sebagai gladi pilot. Bila `--demo` dipakai untuk uji fungsi, preflight akan FAIL (DATA-DEMO-USERS / DATA-REWARD-RULES); itu memang diharapkan.

Hasil: ______

## S-07 Preflight

```
npm run pilot:preflight -- --verify-files --json > s07.json
```

Diharapkan pada staging saat ini:
- tidak ada FAIL **teknis**;
- `owner` DEC-xx = DECISION (belum ada keputusan);
- MANUAL dilampiri bukti S-03/S-04/S-09/S-10.

Hasil: ______

## S-08 Backup

Otomasi: `deploy/scripts/backup.sh` + `ipit-backup.timer`. Rincian: `docs/STAGING-DEPLOYMENT-RUNBOOK.md` §5.

```
npm run db:backup -- /srv/ipit/backup/$(date +%F)
npm run db:verify-backup -- /srv/ipit/backup/<tgl>
```

Jadwalkan harian (cron/systemd timer) dan salin ke lokasi terpisah.

Hasil: ______

## S-09 Restore ke instance TERPISAH

Otomasi & RPO/RTO: `deploy/scripts/restore-to-new-host.sh`, `docs/CROSS-HOST-BACKUP-RESTORE.md`. Wajib di **host berbeda**.

Di host lain atau direktori lain:

```
npm run db:restore -- <dir-backup> /srv/ipit-restore/ipit.sqlite /srv/ipit-restore/files
```

Wajib: `integrity.ok: true` dan `auditHeadMatchesManifest: true`. Lalu jalankan `pilot:preflight` dengan `DATABASE_PATH`/`DATA_DIR` hasil restore. Register keputusan dan legal hold harus ikut terpulihkan (diuji otomatis: RS-BACKUP).

Hasil: ______

## S-10 Jangkar audit

1. `AUDIT_ANCHOR_FILE` dan cerminnya di volume/host berbeda dari data.
2. `npm run db:anchor`, lalu `npm run db:verify-anchor`. Pada instance hasil restore: `npm run db:verify-anchor -- --restore`.

Hasil: ______

## S-11 Pemantauan galat

1. Pemantau eksternal `GET /ipit/health` tiap 1–5 menit. Alarm bila `status≠ok`, `database≠true`, atau `emergencyStop=true` tanpa insiden terdaftar.
2. Alarm log untuk baris `[server-error]` dan `[ai-worker]`.
3. Redaksi log: kumpulkan log 1 hari, lalu `npm run ops:env-drill -- … --log <berkas>` (LOG-REDACTION PASS).

Hasil: ______

## S-12 Emergency stop

1. `npm run ops:emergency-stop -- status`, lalu `on --reason "drill staging"`.
2. Dalam ≤ 2 detik: health `emergencyStop: true`; POST laporan → 503; GET & login tetap; draf di perangkat tetap (uji dengan Android, lihat D14).
3. `off --reason "drill selesai"` → penulisan pulih. Kedua aksi tercatat di audit.
4. Verifikasi izin: user layanan dapat **membaca**, operator dapat **menulis** direktori berkas penanda. Bila tidak dapat dibaca, stop gagal-terbuka.

Hasil: ______

## S-13 Rollback

- **Aplikasi:** deploy ulang commit/tag sebelumnya (frontend & backend bersamaan); konfirmasi `pilot:preflight`.
- **Data:** **jangan** memakai `db:rollback` (menghapus data). Pulihkan dari backup terverifikasi ke lokasi baru (S-09), lalu alihkan `DATABASE_PATH`/`DATA_DIR` setelah verifikasi. Migrasi hanya maju; skema baru yang ditambah aditif (tabel/trigger baru) kompatibel dengan kode lama.
- Uji sekali di staging: deploy versi N → N-1 → N.

Hasil: ______

## S-14 Respons insiden (tabletop)

Skenario: dugaan kebocoran kunci data.
1. `ops:emergency-stop on`.
2. Kumpulkan log dan audit.
3. `keys:rotate` dengan kunci baru (diizinkan saat darurat).
4. `db:check` + `db:verify-anchor`.
5. Laporan sesuai SOP-12 (DRAFT, menunggu DEC-05).
6. `ops:emergency-stop off`.

Catat waktu tiap langkah.

Hasil: ______

## S-15 Persetujuan keputusan pemilik (governance)

1. `GOVERNANCE_REQUIRED_APPROVALS` diisi (minimal 2 di produksi; server menolak start bila kurang).
2. Uji dengan akun dan SK **sintetis** di staging:
   - `governance:approver-grant` untuk dua akun uji pada satu keputusan uji;
   - kedua approver uji mendaftarkan MFA di **Dashboard → Keamanan Akun (MFA)** dengan **memindai QR** memakai aplikasi autentikator **nyata** di ponsel (bukan simulasi). Prosedur lengkap RA-01..RA-13: `docs/REAL-AUTHENTICATOR-VALIDATION.md`;
   - proposal lewat UI **Dashboard → Keputusan Pemilik** (Super Admin);
   - Super Admin yang tidak ditunjuk tidak diberi tombol setujui; panggilan API langsung → 403;
   - OTP salah → ditolak; 5× salah → terkunci 15 menit;
   - dua approver menyetujui lewat UI (kata sandi + OTP) → APPROVED & terverifikasi;
   - drill pemulihan: satu approver memakai kode pemulihan → wajib daftar ulang, persetujuan ditahan `MFA_RECOVERY_HOLD_HOURS`;
   - `npm run governance:verify` → ok.
3. Cabut penunjukan uji (`governance:approver-revoke`) dan cabut keputusan uji (`/revoke`) **sebelum** data pilot masuk. Catatan uji tetap ada (append-only), jadi DB staging gladi pilot sebaiknya dibuat ulang.
4. Pemilik program menerima `governance:approvers` dan memverifikasinya terhadap SK asli.
5. `pilot:preflight`: `GOV-APPROVER-MFA` = PASS (semua approver aktif ber-MFA).

Hasil: ______

## Kriteria selesai staging

Semua butir S-01..S-15 punya bukti, dan `pilot:preflight` di staging tanpa FAIL teknis. Ini **bukan** Gate B: Gate B tetap memerlukan keputusan pemilik (DEC-xx) dan uji perangkat lapangan.
