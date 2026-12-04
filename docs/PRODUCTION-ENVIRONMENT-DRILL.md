# Drill Lingkungan Produksi — Checklist (STAGING/TEST SAJA)

> Status: **DRAFT**. Semua drill dijalankan pada staging/test dengan data sintetis.
> Tidak ada langkah di dokumen ini yang mengubah atau menghapus data produksi. Restore selalu ditulis ke **lokasi/instance baru**.

## Alat yang tersedia (`cd backend`)

| Alat | Fungsi | Sifat |
|---|---|---|
| `npm run pilot:preflight [-- --verify-files --json]` | Konfigurasi, DB, register keputusan; kategori teknis/pemilik/manual | Read-only |
| `npm run ops:env-drill -- --base <url-staging> --allowed-origin <origin> [--burst] [--log <berkas>] --i-confirm-staging` | TLS, health, HSTS/header, CORS, auth, batas laju, redaksi log | Read-only HTTP; `--burst` hanya staging |
| `npm run ops:emergency-stop -- on\|off --reason ".." \| status` | Mode hanya-baca tanpa restart; teraudit | Mengubah status layanan staging |
| `npm run db:backup/db:verify-backup/db:restore` | Backup terenkripsi, verifikasi, restore ke lokasi baru | Restore tidak menyentuh DB sumber |
| `npm run db:anchor/db:verify-anchor` | Jangkar audit eksternal | — |
| `npm run db:retention-report [-- --assume land_photo=N]` | Inventaris retensi; nilai `--assume` berlabel HIPOTETIS | Read-only |
| `npm run pilot:load -- --companions 30` | Beban N pendamping dari satu IP | Instance sementara sendiri |

Uji coba lokal 2026-12-04 terhadap backend dev (HTTP), hanya untuk membuktikan alatnya bekerja:
- `ops:env-drill`: 10 PASS, 4 FAIL, 2 MANUAL. FAIL pada TLS, HSTS, mode produksi, dan satu baris ganda yang sudah diperbaiki; semuanya diharapkan karena lokal tanpa HTTPS.
- CORS, auth, dan batas laju (429 walau XFF dipalsukan): PASS.
- Redaksi log: PASS.

Ini **bukan** hasil staging.

## Checklist drill

| # | Area | Langkah | Bukti yang dilampirkan | Hasil staging |
|---|---|---|---|---|
| P1 | Deploy server pilot | Deploy dari commit bertanda; `NODE_ENV=production`; migrasi via start; `pilot:preflight` | Hash commit, keluaran preflight JSON | — |
| P2 | Reverse proxy & TRUST_PROXY | Proxy meneruskan `X-Forwarded-For`; `TRUST_PROXY=true` hanya bila server tidak dapat diakses langsung | `env-drill --burst` (429 walau XFF palsu); konfigurasi proxy | — |
| P3 | TLS & CORS | Sertifikat valid; HSTS; CORS hanya origin aplikasi | `env-drill` TLS/HSTS/CORS-DENY/CORS-ALLOW | — |
| P4 | Atestasi enkripsi disk | Volume data & backup terenkripsi (LUKS/BitLocker/penyedia cloud) | Tangkapan konfigurasi; `VOLUME_ENCRYPTION_ATTESTED=true` | — |
| P5 | Kustodi rahasia/kunci | `DATA_ENC_KEYS`, `HMAC_KEY`, `NIK_ENC_KEY` di secret manager; ≥ 2 kustodian (DEC-15) | Daftar kustodian (jabatan), lokasi penyimpanan, tanpa nilai kunci | — |
| P6 | Backup | `db:backup` terjadwal → `db:verify-backup` | Keluaran JSON verifikasi | — |
| P7 | Restore ke instance terpisah | `db:restore -- <dir> <db-baru> <dir-baru>` di host lain → `pilot:preflight` di instance itu | Keluaran restore (`auditHeadMatchesManifest: true`) | — |
| P8 | Verifikasi jangkar audit | `db:verify-anchor` (dan `--restore` pada instance hasil restore) | Keluaran verifikasi | — |
| P9 | Redaksi log | Kumpulkan log 1 hari staging → `env-drill --log` | LOG-REDACTION PASS | — |
| P10 | Batas laju | `env-drill --burst`; `pilot:load` dari jaringan seluler/NAT nyata bila memungkinkan | Hasil 429/latensi | — |
| P11 | Pemantauan galat | Pemantau eksternal `GET /ipit/health` tiap 1–5 menit; alarm `[server-error]` di log | Konfigurasi pemantau, alarm uji | — |
| P12 | Emergency shutdown | `ops:emergency-stop on` → tulis ditolak 503, baca jalan, draf perangkat aman → `off` | Keluaran CLI + entri audit `emergency_stop.on/off` | — |
| P13 | Respons insiden | Simulasi meja (tabletop) SOP-12: dugaan kebocoran kunci → emergency stop → `keys:rotate` → laporan | Notulen simulasi | — |

## Larangan

- Jangan menjalankan `db:rollback`, `retention --execute`, atau `--burst` terhadap produksi.
- Jangan menyalin DB produksi ke staging. Staging memakai data sintetis.
- Jangan menaruh nilai kunci di dokumen, tiket, atau log.
