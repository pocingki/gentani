# Runbook Deployment STAGING — GENTANI/IPIT (2026-12-04)

> **Status: DISIAPKAN, BELUM DIJALANKAN.** Belum ada server, domain, atau akses staging. Semua berkas di `deploy/` hanya lolos validasi **statis** dan uji lokal (Windows, tanpa Docker/nginx). Status staging tetap **NOT VERIFIED** sampai runbook ini dijalankan di server Linux nyata dan bukti S-01..S-15 terkumpul (`docs/STAGING-DEPLOYMENT-CHECKLIST.md`).
> Tidak ada domain, IP, kredensial, atau server yang dikarang. Templat memakai `CONTOH.invalid`; skrip **menolak berjalan** selama placeholder masih ada.
> Ini staging dengan data **sintetis**. Tidak ada deployment produksi. Reward produksi tidak diaktifkan.

## 0. Arsitektur

```
Internet ──443/80──► nginx (TLS, HSTS, XFF ditimpa, X-Request-Id, log JSON tanpa query)
                       ├── https://<IPIT_API_DOMAIN> ──► backend:4000  (Node 24, SQLite WAL, jaringan internal saja)
                       └── https://<IPIT_APP_DOMAIN> ──► frontend:3000 (Next.js standalone)
Volume host:  IPIT_DATA_ROOT/{data,files,run}  (terenkripsi disk, S-04)
              IPIT_BACKUP_ROOT                  (terenkripsi; + salinan rsync ke host lain)
              IPIT_ANCHOR_DIR / IPIT_ANCHOR_MIRROR_DIR (jangkar audit: disk lain / host lain)
Rahasia:      IPIT_SECRETS_DIR/{nik_enc_key,hmac_key,data_enc_keys} → Docker secrets → /run/secrets/* (*_FILE)
```

Frontend dan API memakai **dua host** karena keduanya memakai prefiks `/ipit/*`. Keduanya harus satu *site* (mis. `app-staging.<domain>` dan `api-staging.<domain>`), karena cookie sesi memakai `SameSite=Lax`.

| Berkas | Fungsi |
|---|---|
| `deploy/docker-compose.staging.yml` | backend, frontend, nginx, `ops` (CLI sekali pakai), `certbot` (profil `tls`). Hanya nginx yang membuka port. Backend: `read_only`, `cap_drop: ALL`, `no-new-privileges`, jaringan `internal: true` + `ai-egress` (hanya akses keluar untuk panggilan AI; tanpa port masuk). Frontend & `ops` hanya di jaringan internal. |
| `deploy/docker/{backend,frontend}.Dockerfile` | Image non-root (`USER node`), `tini` sebagai PID 1, `HEALTHCHECK` (`/ipit/ready`). Tag = git sha (`IPIT_RELEASE`). |
| `deploy/nginx/templates/ipit.conf.template`, `snippets/` | TLS 1.2/1.3, HTTP→HTTPS, ACME webroot, `ssl_reject_handshake` untuk host asing, batas laju tepi, header keamanan app (HSTS, Permissions-Policy geolokasi/kamera *self*, CSP **Report-Only**). |
| `deploy/env/*.example` | Templat env Compose, env backend (tanpa rahasia), dan argumen build frontend (`NEXT_PUBLIC_*`). |
| `deploy/scripts/*.sh` | `init-host`, `generate-secrets`, `preflight`, `build`, `deploy`, `rollback`, `tls`, `backup`, `restore-to-new-host`, `monitor`, `emergency-stop`, `keys-fingerprint`. Semua `set -Eeuo pipefail`, log JSON. |
| `deploy/systemd/*` | Timer: backup harian 01:30 WIB, monitor 5 menit, monitor mendalam per jam, pembaruan TLS harian. |
| `deploy/validate-deploy.mjs` | Validasi statis aturan keamanan berkas deploy (dipakai `preflight.sh` dan tes `backend/tests/deploy-config.test.ts`). |

## 1. Kebutuhan server (S-01)

- Linux x86_64. Docker Engine ≥ 24 dan Docker Compose v2.
- Alat: `git`, `curl`, `openssl`, `jq`, `sha256sum`, `rsync` (untuk salinan luar host), `bash` ≥ 4. `node` opsional (validasi statis).
- NTP aktif. TOTP, stempel audit, dan TTL bergantung pada jam.
- Disk data dan backup **terenkripsi** (LUKS atau enkripsi disk penyedia). Ini dibuktikan di S-04 sebelum `VOLUME_ENCRYPTION_ATTESTED=true`.
- Jangkar audit di disk lain. Cermin jangkar idealnya di **host lain** (NFS/SSHFS read-write terbatas, atau objek WORM yang di-mount).
- DNS A/AAAA untuk dua domain mengarah ke server. Port 80 & 443 terbuka; port lain tertutup.
- Repo di-checkout ke `/opt/ipit`. Jika path berbeda, ubah `ExecStart` di `deploy/systemd/*`.

## 2. Persiapan sekali (root)

```bash
cd /opt/ipit
cp deploy/env/compose.env.example deploy/env/compose.env              # isi domain & path NYATA
cp deploy/env/frontend.build.env.example deploy/env/frontend.build.env # NEXT_PUBLIC_IPIT_API_URL=https://<api>, NEXT_PUBLIC_SITE_URL=https://<app>
deploy/scripts/init-host.sh          # direktori + izin (uid 1000), membuat /etc/ipit/staging.env dari templat bila belum ada
deploy/scripts/generate-secrets.sh   # kunci staging BARU; tidak pernah menimpa; 0440 root:1000; tidak mencetak kunci
$EDITOR /etc/ipit/staging.env        # CORS_ORIGINS=https://<app>; VOLUME_ENCRYPTION_ATTESTED=true HANYA setelah bukti S-04
deploy/scripts/preflight.sh --host-only
```

Aturan rahasia:
- Kunci **tidak pernah** berada di env, image, repo, atau backup.
- Kunci dibaca lewat `*_FILE` dari Docker secrets.
- Simpan salinan kunci di lokasi kustodi terpisah (≥ 2 kustodian).
- Catat **sidik jari** dari `deploy/scripts/keys-fingerprint.sh`, bukan kuncinya.

## 3. Deploy (`deploy/scripts/deploy.sh`)

Urutan otomatis:

1. `preflight.sh --host-only`: alat, env tanpa placeholder/rahasia, izin kunci, direktori, pemisahan volume, NTP, `validate-deploy.mjs`, `docker compose config`.
2. `build.sh`: image bertag commit. Working tree kotor ditolak; jika dipaksa dengan `--allow-dirty`, tag diberi akhiran `-dirty`.
3. Emergency stop aktif → deploy ditolak (kecuali `--allow-during-emergency`).
4. **Backup pra-deploy** dengan rilis lama (`backup.sh --label pre-deploy-<rilis>`). Jika gagal, deploy batal dan tidak ada yang berubah.
5. **Migrasi eksplisit** dengan image baru: `migrate` dicatat di audit sebagai `system.migrate`. Jika gagal, kontainer lama tetap berjalan.
6. Ganti backend & frontend → tunggu `/ipit/ready` dengan `release` = rilis baru.
7. Deploy pertama: `tls.sh issue` (sertifikat sementara → nginx → Let's Encrypt HTTP-01 → reload). Jika `IPIT_TLS_EMAIL` kosong, sertifikat disediakan operator.
8. Verifikasi eksternal lewat HTTPS: readiness + rilis, halaman login 200, HSTS di API.
9. Langkah 6–8 gagal → **rollback otomatis** ke rilis sebelumnya, dan kegagalan dicatat di `/var/lib/ipit-deploy/releases.log`.

Setelah deploy, jalankan:

```bash
deploy/scripts/preflight.sh
```

Perintah ini sama dengan `--host-only`, ditambah `pilot-preflight --verify-files` di image terpasang.

- Hasil yang diharapkan: **tanpa FAIL teknis**.
- `ready` hanya `true` bila tidak ada FAIL; butir MANUAL (mis. versi pemberitahuan masih draft) dibuktikan terpisah.

## 4. Readiness, health, log, shutdown

| Aspek | Implementasi | Diuji |
|---|---|---|
| Liveness | `GET /ipit/health` (ada sebelumnya) | ya |
| Readiness | `GET /ipit/ready`: `database`, `migrations` (tidak ada tertunda), `storage` (R/W), `keys` (enkripsi pulang-pergi), `accepting` (bukan draining). 503 tanpa path/pesan internal. `emergencyStop` dilaporkan tetapi **tidak** membuat not-ready (hanya-baca tetap melayani). `release` = `IPIT_RELEASE`. | `ops-readiness.test.ts`, `prod-mode-verify` READY |
| Log terstruktur | `LOG_FORMAT=json` (default produksi): satu objek JSON per baris (`ts, level, event, service, reqId, …`). Kunci sensitif diredaksi otomatis (`password`, `otp`, `code`, `secret`, `token`, `nik`, `qr…`, `otpauth…`, `session…`). Access log: method, **path tanpa query**, status, ms, `userId` (pseudonim). Tanpa IP (dicatat nginx) dan tanpa isi. | `ops-readiness.test.ts`, `prod-mode-verify` LOG-JSON / LOG-NO-SECRETS |
| Korelasi | nginx `$request_id` → `X-Request-Id` → log backend & header respons. ID dari klien hanya diterima jika berformat aman. | REQUEST-ID |
| Graceful shutdown | SIGTERM (tini meneruskan) → `/ipit/ready` 503 → tunggu `SHUTDOWN_DRAIN_MS` → hentikan worker AI & penjadwal jangkar; worker job pemeriksaan pendaftaran berhenti mengambil job → `server.close` (permintaan berjalan diselesaikan) → tunggu job OCR aktif s.d. `SHUTDOWN_TIMEOUT_MS`, sisanya dilepas ke `pending` tanpa menulis hasil (lihat `docs/REGISTRATION-CHECK-JOBS.md`) → checkpoint WAL → tutup DB. Paksa setelah drain + timeout + 5 dtk. `stop_grace_period: 30s` (> 3 + 15 + 5 dtk). | `prod-mode-verify` GRACEFUL-SHUTDOWN (pesan IPC di Windows; jalur SIGTERM Linux **belum** diuji) |
| Konfigurasi salah | Server keluar dengan kode 78 (`config-invalid`). Pesan tanpa nilai rahasia. | CFG-FAILFAST-* |

## 5. Backup (S-08) — `deploy/scripts/backup.sh`

- Dijalankan timer harian (`ipit-backup.timer`, 01:30 WIB) dan sebelum setiap deploy.
- Isi backup:
  - DB (`VACUUM INTO`) dan berkas bukti, **terenkripsi** dengan keyring;
  - manifest ber-MAC yang memuat SHA-256 berkas, kepala rantai audit, **potret DB** (jumlah baris per tabel, legal hold aktif, migrasi), dan **sidik jari kunci** (data/HMAC/NIK).
- Setelah backup:
  - `verify-backup`;
  - `SHA256SUMS` untuk transfer;
  - `backup.meta.json` (rilis, host, durasi);
  - `rsync` ke `IPIT_BACKUP_REMOTE` (host lain) bila diisi. Jika kosong, muncul peringatan **tidak tahan kehilangan host**.
- Pemangkasan: lebih tua dari `IPIT_BACKUP_KEEP_DAYS` (≥ 7). **Selalu** menyisakan 7 backup terbaru.
- Kunci **tidak** ikut ke backup.

## 6. Restore ke host lain (S-09)

Lihat `docs/CROSS-HOST-BACKUP-RESTORE.md`. Ringkas, di host target yang kosong dengan kunci yang dipasang kustodian:

```bash
deploy/scripts/build.sh
deploy/scripts/restore-to-new-host.sh /srv/ipit-backups/<nama> --release <tag>
```

## 7. Rollback (S-13) — `deploy/scripts/rollback.sh --reason "..." [--to <rilis>]`

- **Aplikasi**: kembali ke image rilis sebelumnya yang masih ada di host. Readiness diverifikasi internal dan eksternal, lalu dicatat.
- **Skema**: migrasi hanya maju dan umumnya aditif. Kode lama tetap berjalan di skema yang lebih baru; `migrate --status` melaporkan `unknownInDb`.
- **Pengecualian migrasi 016** (menghapus tabel DEC): rilis sebelum 016 masih membaca tabel itu. `rollback.sh` berhenti dan meminta langkah ini dahulu, dengan rilis **aktif**: `ipit_cli rollback --yes-delete-data` → 016.down membuat ulang tabel DEC **kosong** (data operasional tidak disentuh; ditolak saat emergency stop). Lalu jalankan `rollback.sh` lagi. Lihat §12.
- **Data**: **jangan** `db:rollback` (menghapus data). Pulihkan backup `pre-deploy-<rilis>` ke instance baru (§6), verifikasi, lalu alihkan.
- Uji wajib di staging: deploy N → N-1 (rollback) → N.

## 8. Emergency stop (S-12) — `deploy/scripts/emergency-stop.sh on|off --reason ".." | status`

- Menulis atau menghapus berkas penanda di volume `run/` lewat CLI (tercatat di audit).
- Perubahan **diverifikasi lewat HTTPS**: `/ipit/ready` → `emergencyStop` dalam ≤ 10 detik.
- Saat aktif:
  - `deploy.sh` menolak berjalan;
  - `migrate` ditolak kecuali `--allow-during-emergency`;
  - `monitor.sh` membunyikan alarm.

## 9. Pemantauan dasar (S-11) — `deploy/scripts/monitor.sh [--deep]`

- Setiap pemeriksaan menghasilkan satu baris JSON di journald. Alarm `warn`/`critical` juga dikirim ke `IPIT_ALERT_WEBHOOK_URL` (opsional).
- Pemeriksaan:
  - readiness HTTPS + rilis + emergency stop;
  - halaman login;
  - sisa umur sertifikat (warn < 21 hari, critical < 7);
  - kesehatan kontainer;
  - disk (warn ≥ 80%, critical ≥ 90%);
  - umur backup terakhir (critical > 26 jam);
  - baris `"level":"error"` dalam 5 menit;
  - `--deep`: `verify-anchor` (rantai audit + jangkar + cermin).
- Ini pemantauan **dasar**: tanpa metrik deret waktu atau on-call. Sistem pemantauan penuh = infrastruktur yang masih dibutuhkan.

## 10. Preflight mode produksi

`deploy/scripts/preflight.sh` (tanpa `--host-only`) menjalankan:
- pemeriksaan host;
- `pilot-preflight --verify-files --json` di image terpasang;
- `migrate --status`.

Exit ≠ 0 bila ada FAIL teknis.

Di mesin operator, sebelum S-01, jalankan `cd backend && npm run ops:prod-mode-verify`. Ini proses server nyata `NODE_ENV=production` di localhost (28 pemeriksaan; lihat status).

## 11. Bukti yang harus dikumpulkan (per S-xx)

Simpan semua keluaran JSON berikut sebagai lampiran checklist:
- `preflight.sh`;
- `releases.log`;
- `ops:env-drill` (S-03);
- `lsblk -f`/`cryptsetup status` (S-04);
- sidik jari kunci (S-05);
- backup `backup.meta.json` (S-08);
- laporan `restore-reports/*.json` (S-09);
- `verify-anchor` (S-10);
- `monitor.sh` (S-11);
- `emergency-stop.sh` (S-12);
- `releases.log` rollback (S-13);
- prosedur autentikator nyata (S-15, `docs/REAL-AUTHENTICATOR-VALIDATION.md`).

## 12. Migrasi env VPS lama → variabel baru (rilis dengan migrasi 016)

Sistem register Keputusan Pemilik Program (DEC-01..18) dihapus. Variabel lama **tidak dibaca lagi**. Bila masih ada, server tetap berjalan: MFA tetap wajib dan jumlah penanda tangan tetap 2 (bawaan). `preflight.sh` memberi WARN sampai dibersihkan.

| Lama (hapus) | Baru | Nilai staging/produksi |
|---|---|---|
| `GOVERNANCE_MFA_REQUIRED=true` | `MFA_REQUIRED=true` | wajib `true` (produksi menolak start bila `false`) |
| `GOVERNANCE_REQUIRED_APPROVALS=2` | `PILOT_SIGNOFFS_REQUIRED=2` | ≥ 2 (penanda tangan berbeda per area sign-off pilot) |
| — (dulu dari DEC-06/08/09) | `RETENTION_LAND_PHOTOS_DAYS`, `RETENTION_CONSENT_EVIDENCE_DAYS`, `RETENTION_REGISTRATION_DOCUMENTS_DAYS` | opsional; **kosong = tidak pernah di-purge** (aman). Isi hanya sesuai kebijakan retensi yang berlaku |
| `MFA_RECOVERY_HOLD_HOURS` | tetap | tidak berubah |

Langkah di VPS (root), **sebelum** `deploy.sh` rilis baru:
```
cp -a /etc/ipit/staging.env /etc/ipit/staging.env.bak-$(date +%Y%m%d%H%M)
sed -i -e 's/^GOVERNANCE_MFA_REQUIRED=/MFA_REQUIRED=/' -e 's/^GOVERNANCE_REQUIRED_APPROVALS=/PILOT_SIGNOFFS_REQUIRED=/' /etc/ipit/staging.env
grep -E '^(MFA_REQUIRED|PILOT_SIGNOFFS_REQUIRED|GOVERNANCE_)' /etc/ipit/staging.env   # harus: MFA_REQUIRED=true, PILOT_SIGNOFFS_REQUIRED=2, tanpa GOVERNANCE_
deploy/scripts/preflight.sh --host-only                                            # tanpa FAIL; tanpa WARN GOVERNANCE_*
```

**Migrasi 016 saat deploy.** `deploy.sh` membuat backup `pre-deploy-<rilis>` dengan rilis lama, lalu menjalankan migrasi dalam satu transaksi:
- Bila kelima tabel DEC kosong, migrasi menghapusnya beserta sumber berkas `governance_evidence` di view `stored_files`. Tabel operasional tidak disentuh.
- Bila salah satu tabel DEC **berisi data**, migrasi dibatalkan seluruhnya (`CHECK constraint failed`). Tidak ada yang berubah, kontainer lama tetap berjalan, dan `deploy.sh` berhenti. Ekspor data itu untuk arsip lalu putuskan sebelum mengulang. Jangan menghapusnya diam-diam.
- Tidak perlu langkah manual: pengaman ada di dalam migrasi. Pada DB VPS kelima tabel DEC tercatat kosong saat diperiksa 2026-12-05. Setelah deploy, `ipit_cli migrate --status` harus menunjukkan `pending: []`.

**Setelah deploy:**
- `preflight.sh` (lengkap) → tanpa FAIL teknis.
- Tahap pilot "Kesiapan penanda tangan & MFA" tetap BLOCKED sampai ≥ `PILOT_SIGNOFFS_REQUIRED` akun Super Admin (akun berbeda) mendaftarkan MFA (Dashboard → Keamanan Akun). Ini benar, bukan kegagalan deploy.
