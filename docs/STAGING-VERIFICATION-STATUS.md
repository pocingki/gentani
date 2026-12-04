# Status Verifikasi Staging — 2026-12-04

## Status: **STAGING NOT VERIFIED**

Tidak ada server staging yang tersedia atau diberikan aksesnya. Tidak ada deployment yang dilakukan, dan produksi tidak disentuh.

## Yang benar-benar dijalankan (lokal, data sintetis)

`npm run ops:prod-mode-verify` (`backend/scripts/prod-mode-verify.ts`) menjalankan **proses server nyata** dengan `NODE_ENV=production`, konfigurasi mirip produksi, kunci acak sekali pakai, dan direktori sementara di localhost (Windows 11, Node 24).

Hasil: **26 PASS / 0 FAIL** (run 2026-12-05 setelah penghapusan sistem DEC; langkah governance diganti MFA step-up + kuorum sign-off pilot. Sebelumnya 28/28 run 2026-12-04 fase persiapan deployment; sebelumnya 22/22 setelah MFA, 20/20 awal).

Tambahan fase ini (masing-masing PASS):
- `migrate --status` tanpa migrasi tertunda;
- `/ipit/ready` (DB, migrasi, storage, kunci, rilis);
- `X-Request-Id` (diterima/dibuat);
- graceful shutdown (ready → 503 saat drain, keluar 0; via pesan IPC di Windows, **jalur SIGTERM Linux belum diuji**);
- log JSON terstruktur;
- restore dengan potret DB, legal hold, dan sidik jari kunci cocok.

| Butir | Hasil |
|---|---|
| Fail-fast konfigurasi: tanpa atestasi volume / kuorum 1 / MFA governance dimatikan / tanpa `DATA_ENC_KEYS` → server menolak start | PASS (4) |
| Migrasi 001–010 | PASS |
| Health (`env=production`, DB, AI `none`, emergencyStop) | PASS |
| Header: HSTS, nosniff, no-store, X-Frame-Options | PASS |
| CORS menolak origin asing | PASS |
| Cookie sesi `HttpOnly; Secure; SameSite=Lax` | PASS |
| CSRF: mutasi ber-cookie tanpa header → 403 | PASS |
| Kredensial salah → 401 seragam | PASS |
| RBAC: pendamping 403 ke admin | PASS |
| Step-up MFA (diperbarui 2026-12-05, menggantikan uji governance yang dihapus): reviewer → `PILOT_SIGNER`; penanda tangan tanpa MFA ditolak → pendaftaran TOTP via API → OTP salah ditolak → OTP benar diterima → OTP dipakai ulang ditolak | PASS (2026-12-05, `ops:prod-mode-verify`) |
| Kuorum sign-off pilot: `PILOT_SIGNOFFS_REQUIRED=2` terbaca di setiap area & kesiapan penanda tangan (2/2); approve tanpa hasil aktual PASS → `PILOT_AREA_NOT_PASS`; 9 tahap tanpa tahap governance | PASS (2026-12-05) |
| Emergency stop on/off lewat CLI terhadap server berjalan (POST 503, GET 200, pulih) | PASS |
| Log server tanpa kata sandi/token/kunci/rahasia TOTP | PASS |
| Backup → verify → restore ke lokasi terpisah (integritas + kepala audit cocok) | PASS |
| Jangkar audit + cermin ditulis penjadwal; `verify-anchor` | PASS |
| Preflight: tanpa FAIL teknis; tanpa pemeriksaan DEC/GOV; SEC-MFA PASS | PASS (2026-12-05) |

Dependensi produksi (`npm audit --omit=dev`, 2026-12-04): frontend 0 dan backend 0 kerentanan.

## Artefak deployment yang disiapkan (belum dijalankan)

`deploy/`: Docker Compose, Dockerfile, nginx/TLS, skrip deploy/rollback/backup/restore lintas-host/monitor/emergency-stop/preflight, dan timer systemd. Semua lolos validasi statis (`node deploy/validate-deploy.mjs`, `bash -n`, `backend/tests/deploy-config.test.ts`). **Docker, nginx, dan Linux tidak tersedia di mesin ini**, jadi image, Compose, dan nginx **belum pernah dijalankan**. Runbook: `docs/STAGING-DEPLOYMENT-RUNBOOK.md`.

## Yang TIDAK terbukti (butuh infrastruktur/akses)

| Pemeriksaan staging | Mengapa belum | Langkah |
|---|---|---|
| TLS, sertifikat, HSTS di balik proxy, DNS | Tidak ada server/domain | S-03 + `ops:env-drill` |
| Nginx: `X-Forwarded-For` ditimpa, `TRUST_PROXY`, batas body | Tidak ada proxy | S-03 |
| Enkripsi disk (LUKS/penyedia cloud) | Tidak ada volume | S-04 |
| Izin berkas: user layanan vs operator, berkas penanda emergency stop | Diuji di Windows dev, bukan Linux dengan user terpisah | S-01, S-12 |
| Kustodi rahasia (`*_FILE`, secret manager) | Tidak ada secret manager | S-05 |
| Restore di **host lain** | Hanya direktori lain di mesin yang sama | S-09 |
| Jangkar di volume/host terpisah | Hanya direktori lain | S-10 |
| Pemantauan & alarm | Tidak ada sistem pemantauan | S-11 |
| Rollback versi N → N-1 → N | Tidak ada pipeline deploy | S-13 |
| Respons insiden (tabletop) | Butuh tim operator | S-14 |
| Step-up MFA dengan akun uji dan **aplikasi autentikator nyata** di staging; drill pemulihan MFA | Butuh staging & ponsel | S-15 |
| Perangkat Android, GPS, kamera, jaringan seluler | Tidak ada perangkat/lapangan | D1–D15 |
| AI live | Tidak ada AI di produksi; tidak ada kunci; transport tiruan | `ai:live` |

## Prasyarat produksi yang belum terpenuhi

1. Penanda tangan pilot (Super Admin/Admin Provinsi) belum mendaftarkan MFA (`SEC-MFA`).
2. Staging S-01..S-15 belum dijalankan.
3. Uji perangkat lapangan belum dilakukan.
4. Kustodian kunci dan jangkar belum ditetapkan.
5. MFA penanda tangan belum diuji dengan aplikasi autentikator nyata dan belum ada drill pemulihan nyata.
