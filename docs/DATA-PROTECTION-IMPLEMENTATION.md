# Implementasi Perlindungan Data — IPIT AI Field Operations

> **Status dokumen: DRAFT.** Bagian teknis menjelaskan apa yang *diimplementasikan dan diuji* di kode. Semua bagian **kebijakan** (masa retensi, teks pemberitahuan persetujuan, dasar hukum, prosedur pengarsipan kunci) adalah **DRAFT sampai disetujui pemilik program**. Dokumen ini **bukan** pendapat hukum dan tidak menyatakan kepatuhan terhadap UU PDP atau regulasi lain.

Tanggal: 2026-12-03 · Lingkup: `backend/` (Node 24, `node:sqlite`) · Bukti uji: `backend/tests/dataprotection.test.ts` (11 tes), `backend/scripts/restore-drill.ts` (16 pemeriksaan), smoke test CLI (lihat §11).

---

## 1. Ringkasan kontrol

| # | Persyaratan | Implementasi | Bukti uji | Status |
|---|---|---|---|---|
| 1 | Enkripsi at-rest: database | Field sensitif petani (NIK, telepon, alamat) dienkripsi AES-256-GCM per-field, terikat konteks (AAD). Berkas SQLite **utuh** tidak dienkripsi oleh aplikasi → bergantung pada enkripsi volume (atestasi operator). | `DP-AT-REST`, `DP-KEY` | **Sebagian** — lihat §2.3 |
| 1 | Enkripsi at-rest: foto bukti | Setiap objek dienkripsi AES-256-GCM (`EncryptedFileStore`), AAD = `file:<storage_key>`. | `DP-AT-REST`, `DP-STORE`, drill | Diimplementasikan |
| 1 | Enkripsi at-rest: backup | Bundle backup terenkripsi (DB + berkas) + manifest ber-MAC. | `DP-BACKUP`, drill | Diimplementasikan |
| 2 | Manajemen kunci | `DATA_ENC_KEYS` (keyring `kid:base64`), `DATA_ENC_ACTIVE_KID`; setiap rahasia dapat dibaca dari berkas secret-manager lewat `<NAMA>_FILE`. Produksi gagal-tertutup tanpa kunci. | `DP-KEY` | Diimplementasikan |
| 3 | Rotasi kunci | `npm run keys:status`, `npm run keys:rotate [-- --rehash-nik]`; idempoten; tercatat di audit. | `DP-ROTATE`, smoke CLI | Diimplementasikan |
| 4 | Retensi terkonfigurasi | `RETENTION_{ATTACHMENTS,AI_RESULTS,SESSIONS,IDEMPOTENCY}_DAYS`; kosong = tidak dihapus. | `DP-RETENTION` | Mekanisme siap; **nilai = DRAFT, belum ditetapkan pemilik** |
| 5 | Purge job + jejak audit | `npm run db:retention` (dry-run default) / `-- --execute`; tabel `retention_runs` + entri audit. | `DP-RETENTION`, `GOV-APPEAL` | Diimplementasikan |
| 6 | Catatan persetujuan pengumpulan data | `consent_records` append-only; wajib saat pendataan; pencabutan menghentikan laporan/unggahan baru. | `DP-CONSENT` | Diimplementasikan; **teks pemberitahuan = DRAFT** |
| 7 | Catatan persetujuan penyedia AI | Tujuan `ai_processing` terpisah; tanpa itu **tidak ada** permintaan ke penyedia AI (termasuk job yang sudah antre). | `DP-CONSENT-AI` | Diimplementasikan |
| 8 | Minimisasi data | Payload AI tanpa NIK/telepon/alamat/nama; EXIF/GPS dihapus dari gambar; audit diff menyamarkan telepon/alamat/tanggal lahir; NIK selalu tersamar di API. | `DP-LEAK` | Diimplementasikan (lihat sisa risiko §10) |
| 9 | Enkripsi backup | Lihat #1. Kunci **tidak** ikut ke backup. | `DP-BACKUP` | Diimplementasikan |
| 10 | Keterbatasan penghapusan aman | Didokumentasikan di §8. | — | Didokumentasikan |

---

## 2. Enkripsi at-rest

### 2.1 Field sensitif petani
- Kolom `farmers.nik_enc`, `farmers.phone`, `farmers.address` disimpan dalam format `v2.<kid>.<iv>.<tag>.<ciphertext>` (base64url), AES-256-GCM, IV acak 12 byte per nilai.
- **AAD** = `farmers.<kolom>:<farmer_id>` → nilai terenkripsi yang disalin ke baris/kolom lain **gagal didekripsi** (diuji).
- Kompatibilitas: format lama `v1` (kunci `NIK_ENC_KEY`, tanpa AAD) dan nilai teks biasa lama tetap terbaca, lalu dienkripsi ulang ke `v2` oleh `keys:rotate`.
- Pencarian NIK memakai **indeks buta** HMAC-SHA256 (`HMAC_KEY`); NIK tidak pernah dicari dalam bentuk teks biasa.
- **Tidak dienkripsi** (sengaja, dibutuhkan untuk pencarian/daftar/cakupan wilayah): `full_name`, `birth_date`, `province`, `regency`. Dicatat sebagai sisa risiko (§10).

### 2.2 Berkas bukti (foto/PDF)
- `EncryptedFileStore` membungkus `LocalFileStore`: format objek `IPE2|kidLen|kid|iv|tag|ciphertext`, AAD = `file:<storage_key>`.
- Objek yang diubah/dipindah → `FileIntegrityError` → `db:check` melaporkannya sebagai `decryptFailed`, unduhan mengembalikan galat integritas (diaudit).
- Berkas lama yang belum terenkripsi hanya dibaca bila `ALLOW_PLAINTEXT_FILES=true` **dan** bukan produksi (masa migrasi); `keys:rotate` mengenkripsinya.
- Berkas ditulis dengan mode `0600` (POSIX; di Windows bergantung ACL direktori).

### 2.3 Berkas database utuh — **keterbatasan**
Aplikasi **tidak** mengenkripsi berkas SQLite secara keseluruhan (tidak memakai SQLCipher). Metadata lain (nama petani, laporan, jejak audit, kunci sesi ter-hash) tersimpan sebagai teks biasa di berkas DB. Kontrol yang dipakai:
- Produksi **menolak start** kecuali `VOLUME_ENCRYPTION_ATTESTED=true` — **atestasi operator** bahwa volume DB/berkas/backup terenkripsi di tingkat disk (LUKS, BitLocker, enkripsi volume cloud). **Perangkat lunak tidak memverifikasi atestasi ini.** Bukti enkripsi volume harus disimpan operator (lihat SOP Akses Data).
- `PRAGMA secure_delete = ON` (halaman yang dihapus ditimpa nol oleh SQLite).

---

## 3. Manajemen kunci

| Variabel | Fungsi | Produksi |
|---|---|---|
| `DATA_ENC_KEYS` | Keyring `kid:base64(32 byte)` dipisah koma | **Wajib** |
| `DATA_ENC_ACTIVE_KID` | Kunci untuk enkripsi baru (kunci lain hanya dekripsi) | Wajib bila >1 kunci |
| `NIK_ENC_KEY` | Kunci format lama `v1` (dekripsi data lama) | Wajib (kompatibilitas) |
| `HMAC_KEY` | Indeks buta NIK, tanda tangan URL berkas; subkunci MAC manifest backup diturunkan via HKDF dari kunci keyring | **Wajib** |
| `<NAMA>_FILE` | Baca rahasia dari berkas (Docker/K8s secret, Vault agent). Didukung untuk `DATA_ENC_KEYS`, `NIK_ENC_KEY`, `HMAC_KEY`, `OPENAI_API_KEY`. Mengisi `X` dan `X_FILE` sekaligus = galat. | Disarankan |

Aturan validasi (diuji): setiap kunci tepat 32 byte; `kid` `[A-Za-z0-9_-]{1,32}`; produksi gagal-tertutup tanpa `DATA_ENC_KEYS`, tanpa atestasi volume, atau dengan `REQUIRE_CONSENT=false`. Di dev/test tanpa `DATA_ENC_KEYS`, server memakai **kunci sementara per proses** dan mencetak peringatan (data tidak terbaca setelah restart — sengaja).

**DRAFT — kebijakan kunci (perlu persetujuan pemilik):** siapa pemegang kunci, tempat penyimpanan (secret manager), pemisahan tugas, dan **pengarsipan kunci lama** (lihat §4 peringatan).

---

## 4. Rotasi kunci

Prosedur (diuji end-to-end pada smoke CLI, §11):
1. Buat kunci baru: `node -e "console.log('k2027a:'+require('crypto').randomBytes(32).toString('base64'))"`.
2. Tambahkan ke keyring, jadikan aktif: `DATA_ENC_KEYS=k2026a:…,k2027a:…`, `DATA_ENC_ACTIVE_KID=k2027a`; restart.
3. `npm run keys:status` → lihat `notOnActiveKey`.
4. `npm run keys:rotate` → mengenkripsi ulang NIK/telepon/alamat dan setiap berkas bukti (yang belum di-purge) ke kunci aktif. Idempoten; tercatat `keys.rotate` di audit (hanya jumlah, tanpa isi).
5. `npm run keys:status` → `notOnActiveKey: 0`, lalu `npm run db:check`.
6. Baru setelah itu kunci lama boleh dikeluarkan dari `DATA_ENC_KEYS`.

Rotasi `HMAC_KEY`: ganti nilai, lalu `npm run keys:rotate -- --rehash-nik` (NIK didekripsi lalu indeks buta dihitung ulang).

> ⚠️ **Temuan smoke test:** backup yang dibuat dengan kunci lama **tidak dapat diverifikasi/dipulihkan** setelah kunci itu dibuang (`verify-backup` → "kunci k1 tidak tersedia"). Kunci lama **wajib diarsipkan** selama masa simpan backup yang memakainya. Ini perilaku yang benar secara kriptografis, tetapi harus diatur SOP (DRAFT).

---

## 5. Retensi & purge

- Kebijakan: `RETENTION_ATTACHMENTS_DAYS`, `RETENTION_AI_RESULTS_DAYS`, `RETENTION_SESSIONS_DAYS`, `RETENTION_IDEMPOTENCY_DAYS` (bilangan bulat ≥ 1; kosong = kategori itu tidak pernah dihapus). **Sistem tidak menetapkan masa retensi resmi; nilai harus ditetapkan pemilik program (DRAFT).**
- `npm run db:retention` → **dry-run** (default): menghitung dan mencatat apa yang *akan* dihapus. `npm run db:retention -- --execute` → menerapkan.
- Berkas bukti hanya di-purge bila laporannya **final** (ditinjau `approved`/`rejected` atau diarsipkan), **tidak** ada reward `pending`/`on-hold`, dan **tidak** ada banding terbuka. Baris metadata lampiran **tetap** (SHA-256 = bukti bahwa berkas pernah ada) dengan `purged_at` + `purge_run_id`; unduhan mengembalikan **410 FILE_PURGED**; job AI melewati lampiran ter-purge; `db:check` tidak menganggapnya hilang.
- Hasil AI lama, sesi kedaluwarsa/dicabut, dan kunci idempotensi lama dihapus.
- Jejak: setiap run tercatat di `retention_runs` (kebijakan, cutoff, hasil, aktor) **dan** di rantai audit (`retention.dry_run` / `retention.purge` berisi ID & jumlah, tanpa isi). Penghapusan berkas yang gagal dicatat `retention.file_delete_failed` dan CLI keluar dengan kode 1.
- Penjadwalan: belum ada penjadwal internal untuk retensi; jalankan via cron/systemd timer (lihat SOP Penghapusan Data, DRAFT).
- **Belum dicakup:** penghapusan data petani atas permintaan subjek data (hak hapus). Petani memiliki relasi ke laporan, ledger, dan audit yang append-only; prosedurnya memerlukan keputusan pemilik program/hukum → lihat SOP Penghapusan Data (DRAFT) dan sisa risiko.

---

## 6. Persetujuan (consent)

- Tabel `consent_records` **append-only** (trigger menolak UPDATE/DELETE). Status terkini = catatan terbaru per (petani, tujuan).
- Tujuan: `data_collection` (pengumpulan data lapangan) dan `ai_processing` (pengiriman ke penyedia AI). Status: `granted` / `refused` / `withdrawn`. Metode: `tertulis`, `lisan-direkam`, `digital`, `lainnya` (+ catatan).
- Validasi: `givenOn` wajib bila `granted`, tidak boleh di masa depan; `withdrawn` wajib alasan; `noticeVersion` harus sama dengan `CONSENT_NOTICE_VERSION` bila diisi; `evidenceRef` = nomor formulir fisik (bukan unggahan, bukan nama saksi).
- Penegakan: pendaftaran petani tanpa `data_collection: granted` → **422 CONSENT_REQUIRED**. Setelah pencabutan, laporan baru dan unggahan baru → **409 CONSENT_REQUIRED** (data lama tidak otomatis dihapus — lihat SOP). Tanpa `ai_processing: granted` → job AI ditandai `unavailable` (tinjauan manual) dan **nol** permintaan ke penyedia; pencabutan setelah job antre juga dihormati.
- API: `GET/POST /ipit/farmers/{id}/consents`; payload wizard frontend (`consent: {informed, given, consentDate, method, textVersion}`) diterima saat pendaftaran dan dipetakan ke `data_collection`. Frontend **belum** memiliki UI untuk `ai_processing` → di mode live, petani dari wizard tidak akan diproses AI sampai persetujuan AI dicatat lewat API (aman secara default).
- **DRAFT:** teks pemberitahuan, versi, dan dasar hukum pemrosesan ditetapkan pemilik program; sistem hanya mencatat.

---

## 7. Backup terenkripsi & restore

- `npm run db:backup -- <dir>` → `db.sqlite.enc` (VACUUM INTO → AES-256-GCM, AAD `backup:db`), `files/*.enc` (setiap berkas bukti yang belum di-purge, AAD `backup:file:<key>`), `manifest.json` (SHA-256 tiap berkas terenkripsi, SHA-256 DB teks biasa, kepala rantai audit, **HMAC** dengan subkunci HKDF). Menolak menimpa tujuan yang ada. Salinan DB teks biasa sementara ditimpa nol lalu dihapus (upaya terbaik, §8).
- `npm run db:verify-backup -- <dir>` → verifikasi MAC + hash + dekripsi **tanpa** memulihkan.
- `npm run db:restore -- <dir> <db-baru.sqlite> <dir-berkas-baru>` → verifikasi penuh dahulu, tulis ke lokasi **baru** (tidak menimpa produksi), lalu `checkIntegrity` + cocokkan kepala audit dengan manifest + verifikasi jangkar mode restore (lihat `AUDIT-ANCHOR-OPERATIONS.md`).
- Kunci **tidak** ikut ke backup; simpan keyring terpisah.
- Bukti: `npm run db:restore-drill` (16/16 PASS, termasuk kunci salah ditolak, berkas backup diubah → restore menolak, berkas terenkripsi diubah → terdeteksi).

---

## 8. Keterbatasan penghapusan aman (secure deletion)

Penghapusan pada sistem ini **tidak dapat dijamin tak-terpulihkan**. Yang dilakukan:
- Berkas bukti: sebelum `unlink`, isi ditimpa nol (upaya terbaik). Pada SSD (wear-leveling, TRIM), filesystem copy-on-write/journaling (btrfs, ZFS, APFS, NTFS dengan shadow copy), snapshot volume, dan penyimpanan cloud, **salinan lama dapat tetap ada** di media.
- SQLite: `PRAGMA secure_delete = ON` menimpa halaman yang dibebaskan; namun **WAL**, jurnal, dan salinan halaman lama di media dapat bertahan sampai checkpoint/penimpaan; `VACUUM` membuat salinan baru.
- **Backup** yang sudah dibuat sebelumnya tetap memuat data yang di-purge sampai backup itu kedaluwarsa/dihapus. Purge tidak menjangkau backup.
- Karena berkas & backup **dienkripsi**, mitigasi utama adalah *crypto-shredding*: data yang tertinggal di media tidak terbaca tanpa kunci. Ini hanya efektif bila kunci lama benar-benar dimusnahkan setelah semua backup terkait kedaluwarsa (bertentangan dengan kebutuhan arsip §4 → keputusan pemilik program, DRAFT).
- Log/stdout server (yang dikelola platform hosting) di luar kendali aplikasi; aplikasi tidak menulis NIK/telepon/alamat ke log (diuji `DP-LEAK`).

---

## 9. Minimisasi data (diuji `DP-LEAK`)
Satu alur HTTP lengkap dengan nilai penanda sintetis (NIK, telepon, alamat, nama) — termasuk galat validasi, duplikat NIK, PATCH telepon/alamat, unggah, kirim, pemrosesan AI, daftar, antrean, audit, riwayat, persetujuan — lalu dipindai di: **log konsol**, **jejak audit**, **payload AI** (semua permintaan), **hasil AI tersimpan**, dan **respons API**. Hasil: tidak ada NIK lengkap di respons mana pun; tidak ada NIK/telepon/alamat di log, audit, atau payload AI; nama petani tidak dikirim ke AI. Detail petani yang diminta pengguna berizin memang menampilkan telepon/alamat (fungsi yang dimaksud).

---

## 10. Sisa risiko
1. Berkas DB utuh tidak dienkripsi aplikasi; bergantung pada atestasi enkripsi volume yang tidak diverifikasi perangkat lunak.
2. `full_name`, `birth_date`, wilayah, isi laporan (teks bebas yang dapat memuat data pribadi yang diketik pendamping) tidak dienkripsi per-field; teks laporan **dikirim ke AI** bila persetujuan AI ada (redaksi pola NIK/telepon berlaku, tetapi tidak dapat menjamin semua data pribadi dalam teks bebas).
3. Tidak ada penjadwal internal untuk retensi; hak hapus subjek data belum diimplementasikan.
4. Kunci dalam variabel lingkungan dapat terbaca oleh proses dengan hak yang sama; HSM/KMS tidak dipakai.
5. Pemindaian kebocoran memakai nilai penanda sintetis pada alur yang diuji; jalur kode yang tidak dilalui tes tidak terjamin.
6. Tidak ada audit keamanan/pentest independen.

## 11. Bukti eksekusi (2026-12-03, Windows 11, Node 24.19.0)
- `npm test` (backend): **150/150 lulus** — termasuk `dataprotection.test.ts` 11/11.
- `npm run db:restore-drill`: **16/16 PASS**.
- Smoke CLI pada DB sintetis (seed admin + `--demo`): `anchor`, `check`, `backup`, `verify-backup`, `keys-status`, `retention` (dry-run), `keys-rotate` (k1→k2: 1 field), `keys-status` (`notOnActiveKey: 0`), `check` setelah kunci lama dibuang → ok, `verify-anchor` → ok, cermin dipotong → `MIRROR_MISMATCH`, `verify-backup` backup lama tanpa k1 → gagal (temuan §4), `restore` dengan keyring k1+k2 → integritas ok, kepala audit cocok manifest, jendela restore terdeteksi (1 jangkar setelah titik backup). Seed `--demo` tidak membuat lampiran; jalur berkas diuji oleh drill & tes.
