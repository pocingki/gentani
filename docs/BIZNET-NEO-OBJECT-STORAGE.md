# Object Storage Biznet Gio NEO — GENTANI/IPIT

Status per 2026-12-06: kode selesai dan teruji dengan **server S3 tiruan** (memverifikasi SigV4) dan proses CLI nyata.
**Belum pernah diuji ke bucket Biznet Gio sungguhan** (belum ada bucket/kredensial). Produksi masih `STORAGE_DRIVER=local`; tidak ada yang dideploy.

## 1. Arsitektur

```
Browser ──(sesi + tautan bertanda aplikasi, 5 menit)──▶ Backend IPIT ──(SigV4, HTTPS)──▶ Bucket PRIVAT (Biznet NEO)
                                                          │  AES-256-GCM di sini (kunci tetap di VPS)      hanya ciphertext
                                                          └─ cek sesi, cakupan wilayah, SHA-256, audit
```

- `S3FileStore` (`backend/src/storage-s3.ts`) mengimplementasikan antarmuka `FileStore` yang sudah ada. Ia selalu dibungkus `EncryptedFileStore`, sehingga Biznet hanya menerima ciphertext.
- Kunci objek = `S3_PREFIX` + `storage_key` dari DB. Skema DB, alur laporan, dan frontend **tidak berubah**.
- **Tidak ada presigned URL S3** untuk browser. Semua unduhan tetap lewat `/ipit/files/:id` (sesi + cakupan + SHA-256 + audit).
- Unggahan: objek ditulis dulu, baru metadata DB. Bila penyedia gagal → HTTP 503 `STORAGE_UNAVAILABLE` dan **tidak ada baris DB yatim**.
- Galat penyedia diklasifikasikan menjadi `network | timeout | auth | bucket | config | provider` (log & CLI). Kredensial tidak pernah ditulis ke log.

## 2. Fakta Biznet Gio: terverifikasi vs belum

| Item | Nilai | Status |
|---|---|---|
| Endpoint | `https://nos.wjv-1.neo.id` | Terverifikasi (KB resmi Biznet: panduan rclone) |
| Tanda tangan | SigV4 | Contoh resmi rclone memakai v4 |
| Region | `ap-southeast-1`? `idn`? `ID`? kosong? | **BELUM PASTI** → uji dengan `storage-check` |
| Gaya alamat | virtual-hosted didukung (cuplikan s3cmd `host_bucket`); path-style belum disebut | **BELUM PASTI** → uji keduanya |
| Checksum CRC32 SDK baru | tidak diketahui | Bawaan aman `S3_CHECKSUM=when_required` (Content-MD5 tetap dikirim) |
| Versioning / lifecycle / object lock | tidak disebut di dokumentasi | `storage-check` melaporkan status versioning |
| Harga | Single Region Rp 1.000/GB/bulan | Halaman produk; bandwidth & biaya request **belum terverifikasi** |

Tidak ada nilai yang belum terverifikasi yang dijadikan bawaan di kode: `S3_REGION` dan `S3_FORCE_PATH_STYLE` **wajib diisi eksplisit**.

## 3. Menyiapkan bucket (portal Biznet Gio)

1. Buat bucket **privat** khusus staging (mis. `ipit-staging`), lalu nanti bucket terpisah untuk produksi. Jangan pakai satu bucket untuk keduanya.
2. Buat access key khusus aplikasi IPIT. Bila portal mendukung pembatasan, batasi key hanya ke bucket itu.
3. Jangan aktifkan akses publik, website hosting, atau CORS (browser tidak pernah mengakses bucket).
4. **Versioning: biarkan mati** di bucket utama (lihat §9). Jangan aktifkan object lock.
5. Untuk cermin berkas (§8), siapkan bucket kedua, sebaiknya di **penyedia atau region lain** (independen dari replikasi Biznet).

## 4. Variabel lingkungan

Di `IPIT_BACKEND_ENV_FILE` (mis. `/etc/ipit/staging.env`). Templat: `deploy/env/backend.staging.env.example`.

| Variabel | Contoh | Keterangan |
|---|---|---|
| `STORAGE_DRIVER` | `local` / `s3` | Bawaan `local` |
| `BACKUP_FILES_MODE` | `external` | Bawaan `external` untuk s3, `inline` untuk local |
| `S3_ENDPOINT` | `https://nos.wjv-1.neo.id` | Produksi wajib https; tanpa path |
| `S3_REGION` | hasil uji | Wajib |
| `S3_BUCKET` | `ipit-staging` | Wajib |
| `S3_PREFIX` | `ipit/` | Opsional; dinormalisasi berakhiran `/` |
| `S3_FORCE_PATH_STYLE` | `true` / `false` | Wajib, hasil uji |
| `S3_CHECKSUM` | `when_required` | `when_supported` hanya bila penyedia terbukti menerima CRC32 |
| `S3_TIMEOUT_MS` / `S3_MAX_ATTEMPTS` | `15000` / `3` | Batas waktu per operasi / percobaan (retry SDK) |
| `S3_ACCESS_KEY_ID_FILE` / `S3_SECRET_ACCESS_KEY_FILE` | `/run/secrets/ipit_s3_*` | Diset compose; **produksi menolak nilai env langsung** |
| `S3_MIRROR_*` | sama seperti di atas | Bucket cermin untuk `files-mirror --to s3mirror` |

Di `deploy/env/compose.env`: `IPIT_S3_ACCESS_KEY_ID_FILE`, `IPIT_S3_SECRET_ACCESS_KEY_FILE` (dan `IPIT_S3_MIRROR_*`) = path berkas di host; `IPIT_FILE_MIRROR=s3mirror`.

## 5. Kredensial

```bash
sudo install -m 0600 -o root -g root /dev/null /etc/ipit/secrets/s3_access_key_id
sudo install -m 0600 -o root -g root /dev/null /etc/ipit/secrets/s3_secret_access_key
sudo nano /etc/ipit/secrets/s3_access_key_id      # tempel access key (satu baris) — ketik sendiri, jangan lewat chat/log
sudo nano /etc/ipit/secrets/s3_secret_access_key
```

Lalu di `compose.env`: `IPIT_S3_ACCESS_KEY_ID_FILE=/etc/ipit/secrets/s3_access_key_id` dan `IPIT_S3_SECRET_ACCESS_KEY_FILE=/etc/ipit/secrets/s3_secret_access_key`.
Secret compose bawaannya `/dev/null`, jadi deploy dengan `STORAGE_DRIVER=local` tidak memerlukan berkas ini.
Jaringan: backend menjangkau endpoint S3 lewat egress yang sudah ada. Kontainer CLI `ops` mendapat jaringan khusus `storage-egress` (tanpa port masuk). Validator deploy melarang layanan lain memakai jaringan itu.
Rotasi access key: buat key baru di portal → tulis ke berkas → recreate backend → hapus key lama di portal.

## 6. Prosedur STAGING dengan bucket & kredensial asli

Jalankan di host staging, **bukan** produksi. Perintah CLI dijalankan lewat `ipit_cli` (kontainer `ops`) atau `npm run …` di `backend/`.

1. **Uji koneksi + tentukan region/gaya alamat.** Coba kombinasi sampai semua langkah `ok`:
   ```bash
   # S3_REGION=ap-southeast-1 S3_FORCE_PATH_STYLE=false → storage-check; lalu true; lalu region lain (idn, ID, us-east-1)
   ipit_cli storage-check            # HeadBucket, versioning, put/head/get/delete objek uji .ipit-probe/… (dihapus lagi)
   ```
   Catat kombinasi yang lolos, status versioning, dan apakah metadata `sha256` dikembalikan (langkah `head`).
2. **Uji integrasi nyata** (opsional, dari mesin pengembang): isi `S3_IT_*` (lihat `backend/tests/storage-s3-live.test.ts`) → `npm run test:s3-live`.
3. **Migrasi dry-run → execute → verifikasi** (aplikasi masih `local`):
   ```bash
   ipit_cli storage-migrate                                         # rencana, tidak menulis
   ipit_cli storage-migrate --execute --report /srv/ipit/backups/migrasi-$(date +%F).json
   ipit_cli storage-verify --target s3                              # setiap berkas: ada, terdekripsi, SHA-256 = DB
   ```
4. **Alihkan staging ke S3:** `STORAGE_DRIVER=s3` → recreate backend → `/ipit/ready` harus `storage: ok`.
   Uji di aplikasi: unggah foto laporan, foto lahan, foto petani/unit (kamera), unduh/preview, dan pastikan audit `file.download` tercatat.
5. **Backup + cermin + restore lintas host:**
   ```bash
   sudo deploy/scripts/backup.sh --label uji-s3         # format ipit-backup/3 + files-mirror ke IPIT_FILE_MIRROR
   # di host/VM TERPISAH (bucket lain atau disk lokal):
   sudo deploy/scripts/restore-to-new-host.sh <dir-backup> --release <tag> --files-from s3mirror
   ```
6. Baru setelah langkah 1–5 lulus: pertimbangkan `storage-local-prune` (§7.3).

## 7. Migrasi produksi (keputusan pemilik; belum dijalankan)

### 7.1 Urutan tanpa kehilangan unggahan
1. `storage-migrate --execute` (salinan massal; aplikasi tetap melayani).
2. `ipit_cli emergency-stop on --reason "pindah penyimpanan"` (hanya-baca: unggahan berhenti).
3. `storage-migrate --execute` lagi (delta; berkas yang sudah valid dilewati) → `storage-verify --target s3` harus `ok`.
4. `STORAGE_DRIVER=s3` + `BACKUP_FILES_MODE=external` + `IPIT_FILE_MIRROR` → recreate backend → `/ipit/ready` ok.
5. `emergency-stop off`. Jalankan `backup.sh` dan pastikan cermin berhasil.

### 7.2 Sifat alat migrasi
- Menyalin **byte terenkripsi apa adanya** (tanpa dekripsi/enkripsi ulang). `storage_key` tidak berubah.
- Membaca dari `stored_files` (termasuk `contribution_photos` sejak migrasi 021). Berkas yang sudah di-purge dilewati.
- Setiap salinan dibaca ulang: byte identik + dekripsi + SHA-256 plaintext cocok DB; bila tidak → `unverified`.
- Dapat dilanjutkan: objek target yang valid dilewati (termasuk yang isinya berbeda karena sudah dirotasi); objek rusak/terpotong diganti (`repaired`).
- Laporan: `copied / repaired / skipped-valid / failed / unverified` + daftar masalah; exit≠0 bila ada `failed`/`unverified`.
- **Tidak pernah menghapus berkas lokal.**

### 7.3 Menghapus salinan lokal (langkah terpisah)
```bash
ipit_cli storage-local-prune --backup /srv/ipit/backups/<backup-terbaru> --restore-tested --staging-read-ok            # dry-run
ipit_cli storage-local-prune --backup … --restore-tested --staging-read-ok --apply --confirm HAPUS-LOKAL-<n>
```
Ditolak bila: aplikasi belum `s3`; ada berkas yang tidak identik/terverifikasi di S3; backup tidak lolos `verify-backup`; operator belum menyatakan restore diuji dan staging membaca dari S3; frasa konfirmasi salah.
Hanya berkas milik baris `stored_files` yang terverifikasi yang dihapus.

## 8. Backup & restore setelah migrasi

| Mode | Isi backup | Perlindungan berkas |
|---|---|---|
| `inline` (`ipit-backup/2`, disk lokal) | DB + setiap berkas (dienkripsi ulang khusus backup) | ikut backup |
| `external` (`ipit-backup/3`, S3) | DB + manifest ber-MAC: setiap berkas (`key`, SHA-256 plaintext, ukuran & SHA-256 objek dari HEAD) | **cermin inkremental** (`files-mirror`) |

- Backup external **tidak mengunduh berkas**: hanya HEAD per objek. Objek hilang → backup GAGAL (alarm).
- `files-mirror --to s3mirror --execute` (dijalankan `backup.sh`) hanya menyalin objek baru/berubah. Perbandingannya memakai metadata SHA-256 dari HEAD, jadi tidak mengunduh ulang seluruh bucket setiap malam. Objek yang di-purge retensi ikut dihapus dari cermin.
- `files-mirror … --verify` mengunduh & mendekripsi setiap objek cermin untuk mendeteksi kerusakan. Jalankan berkala (mis. mingguan).
- `storage-verify --target s3` memeriksa penyimpanan utama dengan cara yang sama.
- Restore **tidak pernah menimpa objek yang sudah ada** di target (dicatat sebagai `conflicts`). Restore ke data produksi tidak dilakukan otomatis; skrip restore menolak direktori target yang berisi data.
- Backup DB+manifest tetap disalin ke luar host oleh `offsite.sh` (§5a runbook staging). **Salinan luar host belum dianggap valid sampai restore drill di host terpisah lulus.**

### Skenario pemulihan
| Kejadian | Langkah |
|---|---|
| VPS hilang, bucket Biznet sehat | Host baru → `restore-to-new-host.sh <backup> --release <tag> --target-s3 --files-in-place` (bucket yang sama; isi diverifikasi `checkIntegrity`) |
| Biznet gangguan sementara | Aplikasi tetap melayani login & data non-berkas; unggah/unduh berkas → 503; `/ipit/ready` → `storage: fail` (monitor memberi alarm). Tidak ada data yang rusak; coba ulang setelah pulih. Deploy sebaiknya ditunda (healthcheck memakai `/ipit/ready`). |
| Biznet gangguan lama / bucket hilang | Pulihkan dari cermin ke disk lokal: `STORAGE_DRIVER=local`, lalu `storage-migrate --from s3mirror --to local --execute` (atau restore ke host baru `--files-from s3mirror`) → `storage-verify --target local` |
| Bucket & cermin hilang | Tidak dapat dipulihkan dari backup external saja. Karena itu cermin **harus** di penyedia/region lain. |

## 9. Retensi & versioning
- Purge retensi: metadata ditandai dulu, lalu `DeleteObject`. Bila penyedia gagal, penghapusan dicatat (`retention.file_delete_failed`) dan dicoba ulang setiap run (termasuk foto kontribusi sejak migrasi 021). `check` melaporkan `purgedButPresent`.
- **Versioning harus mati** di bucket utama dan cermin. Bila versioning aktif, `DeleteObject` hanya membuat *delete marker*; versi lama ciphertext tetap tersimpan sehingga purge tidak tuntas. Bila versioning terpaksa aktif, wajib ada aturan lifecycle `NoncurrentVersionExpiration` (dukungan Biznet belum terverifikasi). Purge baru tuntas setelah masa itu, dan hal ini harus dicatat di kebijakan retensi.
- Data tetap terenkripsi dengan kunci di VPS; versi lama tanpa kunci tidak dapat dibaca.

## 10. Rotasi kunci
- `keys-rotate` membaca, mendekripsi, mengenkripsi ulang, menulis, lalu **membaca ulang & memverifikasi** setiap objek (termasuk foto kontribusi).
- Kegagalan per berkas dicatat (`filesFailed`, `failures`, audit `failedKeys`). Berkas yang gagal tetap memakai kunci lama dan tidak dianggap selesai; exit≠0. Jalankan ulang sampai `complete: true`, lalu `keys-status` → `notOnActiveKey: 0` sebelum membuang kunci lama.
- Setelah rotasi, jalankan `files-mirror --execute` agar cermin memuat objek baru.

## 11. Rollback ke penyimpanan lokal
- **Sebelum** `storage-local-prune`: berkas lama masih ada di disk. `storage-migrate --from s3 --to local --execute` (menyalin unggahan sejak peralihan) → `STORAGE_DRIVER=local` → recreate backend → `storage-verify --target local`.
- **Sesudah** prune: sama, `storage-migrate --from s3 --to local --execute` mengunduh semuanya kembali (periksa ruang disk).
- Migrasi 021 hanya mengubah view; rollback kode ke rilis sebelum 021 aman (view mencakup lebih banyak sumber).

## 12. Bukti pengujian (2026-12-06)
| Lapisan | Hasil |
|---|---|
| Server S3 tiruan (verifikasi SigV4, Content-MD5, path-style & virtual-hosted, penolakan CRC32, 5xx, lambat, putus) | PASS (mock) — `backend/tests/storage-s3.test.ts` |
| CLI nyata (proses terpisah) terhadap S3 tiruan: check → migrate → verify → backup external → mirror → restore host B → prune (gerbang) | PASS (mock) |
| MinIO | NOT TESTED (tidak ada Docker/MinIO di lingkungan pengembang) |
| Biznet Gio NEO nyata | **NOT TESTED** — butuh bucket + kredensial staging (§6) |
