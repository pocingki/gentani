# Backup & Restore Lintas-Host (S-08/S-09, D13) — 2026-12-04

> **Status: ALAT SIAP; RESTORE LINTAS-HOST NYATA BELUM DIJALANKAN.** Semua pengukuran di bawah dilakukan di **satu mesin Windows** dengan dua akar direktori terpisah (A = sumber, B = target), proses CLI terpisah, dan data seed sintetis. Ini mensimulasikan pemisahan host (kunci dipasang ulang, berkas disalin), tetapi **bukan** host berbeda: tanpa jaringan, OS, atau disk yang berbeda. Status lintas-host tetap **NOT VERIFIED**.
> Evidence hasil uji dicatat di **Dashboard → Uji Lapangan → Pilot Terkendali** (append-only, verifikasi pihak kedua; `docs/CONTROLLED-PILOT-EXECUTION.md`). Status tidak boleh ditandai manual.

## 1. Apa yang dibawa dan apa yang tidak

| Ikut backup (terenkripsi + MAC) | TIDAK ikut |
|---|---|
| DB (`VACUUM INTO`, AES-256-GCM dengan kunci data), berkas bukti (tetap terenkripsi), `manifest.json` ber-MAC: SHA-256 berkas, kepala rantai audit, **potret DB** (jumlah baris per tabel, legal hold aktif, migrasi), **sidik jari kunci** (data/HMAC/NIK) | Kunci (`DATA_ENC_KEYS`, `NIK_ENC_KEY`, `HMAC_KEY`). Dipasang terpisah oleh kustodian di host target. File jangkar audit: disalin terpisah dari `IPIT_ANCHOR_DIR`/cermin. |

## 2. Prosedur

**Host sumber** (otomatis harian `ipit-backup.timer` dan sebelum tiap deploy):

```bash
deploy/scripts/backup.sh [--label manual-<alasan>]
```

Perintah ini menjalankan backup → `verify-backup` → `SHA256SUMS` → `backup.meta.json` → `rsync` ke `IPIT_BACKUP_REMOTE` (host lain) → pemangkasan.

**Host target** (kosong; Docker; repo checkout pada commit yang sama atau lebih baru):

1. `deploy/scripts/init-host.sh`.
2. Kustodian memasang kunci ke `IPIT_SECRETS_DIR`. **Jangan** membuat kunci baru: `generate-secrets.sh` menolak bila kunci sudah ada. Jika kunci hilang, data tidak dapat dipulihkan.
3. `deploy/scripts/keys-fingerprint.sh`: bandingkan dengan sidik jari yang dicatat di host sumber.
4. Salin backup (`rsync`/media) ke `IPIT_BACKUP_ROOT/<nama>` dan jangkar ke `IPIT_ANCHOR_DIR`.
5. `deploy/scripts/build.sh` lalu `deploy/scripts/restore-to-new-host.sh <dir-backup> --release <tag>`.

Skrip `restore-to-new-host.sh` melakukan:
- menolak bila DB target sudah ada;
- `sha256sum -c`;
- `restore` di kontainer `ops`;
- memeriksa integritas SQLite, FK, rantai audit, hash & dekripsi berkas, kepala audit vs manifest, jangkar, **potret tabel**, **legal hold**, dan **sidik jari kunci**;
- start;
- `pilot-preflight`;
- readiness.

Hasilnya laporan JSON di `IPIT_BACKUP_ROOT/restore-reports/` (memuat `rtoSec` dan `dataAgeAtRestoreSec`).

Restore **gagal (exit ≠ 0)** bila:
- HMAC salah. Ini akan merusak pencarian NIK diam-diam.
- Kunci data salah atau hilang.
- MAC manifest dirusak.
- Hash berkas tidak cocok.
- Potret atau legal hold tidak cocok.
- Jangkar audit tidak ada atau tidak cocok.
- DB target sudah ada.

Semua ini diuji di `backend/tests/backup-crosshost.test.ts`. Kasus jangkar hilang teramati langsung pada pengukuran §3 (exit 1, `ANCHOR_FILE_MISSING`).

## 3. Hasil terukur (lokal, 2026-12-04)

Lingkungan: Windows 11, Node 24, SSD lokal. Data: `seed --demo` (DB 636 KB, 8 entri audit, 0 lampiran berkas). Backup 644 KB.

| Langkah | Run 1 | Run 2 | Run 3 |
|---|---|---|---|
| `backup` (wall, termasuk start proses ~1,3 s) | 1438 ms | 1418 ms | 1553 ms |
| `restore` + semua verifikasi (wall) | 1360 ms | 1532 ms | 1509 ms |
| `restore` internal (`durationMs`) | 12 ms | 12 ms | 11 ms |
| Hasil | exit 0; potret, legal hold, kunci (data/HMAC/NIK): match; jangkar ok | idem | idem |

Run sebelumnya **tanpa** salinan jangkar: exit 1 (`ANCHOR_FILE_MISSING`). Ini perilaku yang benar.

Batasan pengukuran:
- Dataset sangat kecil dan tanpa berkas bukti.
- Tanpa transfer jaringan, tanpa build image, tanpa pemasangan kunci manual.
- Angka ini **tidak** boleh dipakai sebagai RTO produksi/staging.

## 4. RPO / RTO

| Ukuran | Nilai yang dapat dinyatakan sekarang | Dasar |
|---|---|---|
| **RPO (rancangan)** | ≤ 24 jam + waktu sejak backup terakhir yang berhasil. Ditambah titik pra-deploy di setiap deploy. `monitor.sh` alarm bila backup terakhir > 26 jam | Jadwal `ipit-backup.timer` (01:30 WIB). **Belum** terbukti berjalan di server. |
| **RPO (terukur)** | **Belum ada.** Diukur di staging sebagai `dataAgeAtRestoreSec` di laporan restore | — |
| **RTO komputasi restore (lokal)** | ~1,5 s per restore (dataset kecil); bagian verifikasi internal ~12 ms | §3 |
| **RTO end-to-end (terukur)** | **Belum ada.** Komponen yang belum terukur: transfer backup, pemasangan kunci oleh kustodian (manusia), build/pull image, DNS/TLS, start & preflight | `rtoSec` dari `restore-to-new-host.sh` di host target nyata |
| **Target usulan** | RPO ≤ 24 jam; RTO ≤ 4 jam. **Keputusan pemilik** (DEC terkait tetap PENDING); tidak diasumsikan disetujui | — |

## 5. Bukti yang harus dikumpulkan saat drill nyata (S-09)

1. `backup.meta.json` sumber dan sidik jari kunci sumber/target (keduanya cocok).
2. Laporan `restore-reports/restore-*.json` dengan `ok: true`, `rtoSec`, dan `dataAgeAtRestoreSec`.
3. `monitor.sh` di host target: ready, rilis, jangkar (`--deep`).
4. Uji fungsional pasca-restore: login akun uji, buka laporan/foto dari sesi D13, cari petani berdasarkan NIK sintetis (membuktikan HMAC benar).
5. Catat waktu manusia: pemasangan kunci, transfer, keputusan alih.
