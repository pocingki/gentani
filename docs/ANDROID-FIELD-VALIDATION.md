# Validasi Lapangan Android D1–D15 — Rencana Eksekusi & Instrumentasi (2026-12-04)

> **Status: BELUM DIJALANKAN DI PERANGKAT NYATA.** Hasil Playwright (emulasi viewport Chromium desktop, geolokasi dipalsukan) **bukan** validasi Android. Tidak ada butir D1–D15 yang boleh ditandai PASS sebelum diuji di ponsel Android fisik, dengan bukti di lembar hasil.
> Definisi butir ada di `docs/REAL-DEVICE-FIELD-TEST-PLAN.md`. Dokumen ini menambahkan **cara mengukur, alat bukti, dan kriteria lulus**.
> Uji hanya dilakukan di **staging** dengan data **sintetis** (petani/lahan fiktif, tanpa NIK nyata). Uji tidak dilakukan di produksi.
> Evidence hasil uji dicatat di **Dashboard → Uji Lapangan → Pilot Terkendali** (append-only, verifikasi pihak kedua; `docs/CONTROLLED-PILOT-EXECUTION.md`). Status tidak boleh ditandai manual.

## 0. Matriks perangkat (minimum)

| Kode | Kelas | Contoh kriteria | Wajib |
|---|---|---|---|
| HP-01 | Android kelas bawah | RAM ≤ 3 GB, Android 10–12, Chrome terbaru | Ya |
| HP-02 | Android kelas menengah | RAM 4–6 GB, Android 13–14 | Ya |
| HP-03 | Browser lain | Samsung Internet atau WebView aplikasi pesan (buka tautan dari chat) | Disarankan |

Catat merek/model/OS/browser persis. **Jangan** menebak; ambil dari laporan diagnostik (`env.userAgent`).

## 1. Alat instrumentasi (baru)

**Dashboard → Uji Lapangan → Diagnostik Perangkat** (`/ipit/dashboard/diagnostik-perangkat`, semua peran IPIT).
- Hanya **membaca** perangkat dan menjalankan uji lokal.
- **Tidak mengirim** data ke server. Satu-satunya permintaan jaringan adalah `GET /ipit/ready` untuk rilis dan selisih jam.
- Foto uji **tidak** diunggah dan tidak disimpan; yang dicatat hanya ukuran dan dimensinya.
- Koordinat **tidak** masuk laporan kecuali dicentang. Bila dicentang, koordinat dibulatkan ke 5 desimal (~1 m) dan hanya dipakai untuk D5.
- **Tidak pernah membuat** basis IndexedDB aplikasi. Jumlah draf hanya dibaca dari basis yang sudah ada. Uji tulis/baca memakai basis terpisah `gentani-ipit-diagnostik` yang dihapus setelahnya.

Isi laporan JSON (`IPIT-DEVICE-DIAGNOSTIC/1`), yang **disalin atau diunduh** lalu dilampirkan ke kolom `berkas_diagnostik_json`:

| Bagian | Isi | Butir |
|---|---|---|
| `env` | userAgent, Android?, viewport & DPR, online, `connection` (effectiveType/downlink/rtt/saveData), status izin geolokasi/kamera, kuota & `persisted` penyimpanan, baterai | D1, D4, D7, D15 |
| `idb` | uji tulis/baca/hapus IndexedDB | D6, D8 |
| `localDrafts` | jumlah entri per basis aplikasi yang sudah ada | D6, D8, D14 |
| `geo` | 5 posisi akurasi tinggi tanpa cache: median/min/maks akurasi, waktu fix pertama, jumlah ≤ ambang 20 m, galat izin/timeout | D4, D5 |
| `camera` | tipe, KB, dimensi, > 5 MB?, foto baru dari kamera atau dari galeri | D3 |
| `clock` | selisih jam perangkat vs server (OK ≤ 30 detik), RTT | D2, D7, MFA (`docs/REAL-AUTHENTICATOR-VALIDATION.md` RA-07) |
| `timing` | TTFB, DOMContentLoaded, load, ukuran transfer halaman | D7 |
| `release` | rilis backend yang diuji (`IPIT_RELEASE`) | semua |

Alat pendukung:
- Chrome remote debugging (`chrome://inspect`, USB) untuk konsol, jaringan, dan `X-Request-Id`;
- Android "Battery usage" dan "Data usage" per aplikasi (D15);
- log server (`docker compose logs backend`, filter `reqId`).

## 2. Prosedur per butir

Ambil laporan diagnostik **di awal sesi** setiap perangkat, lalu sekali lagi untuk butir yang ditandai ⓓ.

| ID | Langkah konkret | Terukur / kriteria lulus | Bukti |
|---|---|---|---|
| D1 ⓓ | Buka `/ipit/login` dan 5 halaman utama dashboard dalam potret & lanskap | Tanpa gulir horizontal/terpotong; target sentuh ≥ 44 px; teks terbaca tanpa zoom | diagnostik `env.viewport`, tangkapan layar |
| D2 | Login → tutup Chrome (swipe) → buka lagi; logout; tunggu TTL (atau cabut sesi via `mfa-reset` akun uji) | Sesi pulih/berakhir sesuai TTL; setelah logout, kembali ke URL dashboard → login; draf tetap ada | waktu, tangkapan layar |
| D3 ⓓ | Bukti aktivitas: *Ambil foto* dari kamera belakang; ulangi dengan foto > 5 MB (mode resolusi tertinggi); ulangi memilih dari galeri | Kamera terbuka langsung; > 5 MB dikompres/ditolak dengan pesan jelas; progres unggah tampil; hash berkas di server cocok | diagnostik `camera`, respons unggah |
| D4 ⓓ | Uji GPS di diagnostik: (a) izin ditolak, (b) luar ruangan terbuka, (c) di bawah atap/pohon | (a) pesan + jalur manual; (b) median ≤ 20 m dicatat; (c) peringatan akurasi rendah muncul di formulir lahan | diagnostik `geo` per kondisi |
| D5 ⓓ | Survei keliling lahan referensi 0,1–1 ha (patok/ukuran meteran atau GNSS referensi) | Selisih luas aplikasi vs referensi **dicatat dalam %**, bukan diasumsikan lulus. Titik menyilang ditolak | `geo` dengan koordinat, luas aplikasi & referensi |
| D6 ⓓ | Isi wizard laporan setengah → kunci layar 5 menit → tutup tab → restart ponsel → buka lagi | Draf pulih utuh. `localDrafts` bertambah. `idb.ok=true` | diagnostik sebelum/sesudah |
| D7 ⓓ | Sinyal lemah nyata (atau throttling 3G di remote debugging): muat dashboard, kirim laporan dengan 1 foto | Waktu muat & kirim dicatat (`timing`, stopwatch); tidak ada kiriman ganda | `timing`, `env.connection` |
| D8 ⓓ | Mode pesawat saat mengirim laporan → status "menunggu sinkron" → matikan mode pesawat | Terkirim **sekali**; draf lokal hilang setelah sukses | `localDrafts` sebelum/sesudah, ID laporan di server |
| D9 | Ketuk *Kirim* 5× cepat; kirim lalu matikan data sebelum respons → nyalakan | Satu laporan di server (Idempotency-Key). Log menunjukkan respons ulang, bukan insert baru | log backend `reqId`, jumlah baris |
| D10 | HP-01 & HP-02 membuka laporan/lahan yang sama, keduanya mengubah, kirim berurutan | Kiriman kedua → konflik (409) dengan pesan jelas; tidak ada tulis-timpa diam-diam | tangkapan layar, audit |
| D11 | Akun reviewer di ponsel: antrean → detail → foto → setujui/tolak dengan kode alasan | Foto termuat; aksi tercatat | audit `review.*` |
| D12 | Reviewer mengembalikan untuk koreksi → pendamping memperbaiki di ponsel → kirim | Riwayat versi & audit lengkap | audit |
| D13 | Setelah sesi: `deploy/scripts/backup.sh` → pulihkan di host lain (`docs/CROSS-HOST-BACKUP-RESTORE.md`) | Laporan & foto dari sesi uji ada; hash cocok; potret & legal hold cocok | laporan `restore-reports/*.json` |
| D14 ⓓ | Operator `emergency-stop.sh on` saat pendamping mengirim → coba kirim → `off` → kirim ulang | Pesan mode darurat; draf tetap (`localDrafts`); setelah `off` terkirim sekali | diagnostik, audit |
| D15 ⓓ | 1 jam kerja lapangan berkelanjutan (≥ 5 laporan, ≥ 1 survei lahan) | Baterai awal/akhir (`env.battery`) & data seluler Chrome (Pengaturan Android) dicatat | diagnostik awal & akhir, tangkapan layar Pengaturan |

## 3. Pencatatan & penanganan galat

1. Isi `docs/field/android-results-template.csv` satu baris per butir per perangkat. Simpan JSON diagnostik ke `docs/field-results/<tanggal>-<kode-perangkat>/`.
2. **FAIL** → buat catatan bug (langkah, perangkat, `reqId`, JSON). Perbaiki dengan **tes regresi**, lalu uji ulang di perangkat yang sama. Jangan menghapus atau melonggarkan tes.
3. **BLOCKED** (mis. tidak ada lahan referensi) dicatat apa adanya. BLOCKED bukan PASS.
4. Gate B tidak boleh menyatakan "validasi Android selesai" sampai D1–D15 PASS di HP-01 dan HP-02.

## 4. Yang sudah dilakukan di repo (persiapan, bukan hasil lapangan)

- Halaman Diagnostik Perangkat dan modul `src/features/ipit/diagnostics/device-diagnostics.ts`:
  - tes unit `tests/unit/device-diagnostics.test.ts` (4/4);
  - poin keamanan: basis aplikasi tidak pernah dibuat, koordinat diredaksi bawaan, tanpa POST, `localStorage`, atau `console.log`.
- `/ipit/ready` menyediakan `release` & `time` untuk korelasi rilis dan selisih jam.
- Hasil Playwright yang relevan (emulasi): demo 25/25; live governance 5 PASS / 1 SKIP (by design). **Bukan** bukti perangkat.
- Galat yang ditemukan selama persiapan: header `Date` tidak terbaca lintas-origin (CORS). Diperbaiki dengan memakai field `time` dari `/ipit/ready`; tes `clockSkew` mencakupnya.
