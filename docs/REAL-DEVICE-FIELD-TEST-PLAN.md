# Rencana Uji Perangkat Nyata (Android) — Pilot IPIT

> Status: **RENCANA. Belum ada hasil lapangan.** Kolom "Hasil lapangan" kosong sampai pengujian nyata dilakukan dan buktinya dilampirkan.
> Tidak ada butir yang boleh dinyatakan lulus tanpa bukti: tangkapan layar/video, ID laporan, log server dengan stempel waktu, dan nama penguji.

## 0. Kondisi uji

- **Lingkungan:** staging dengan `NODE_ENV=production` dan **data sintetis**. Tidak memakai data petani nyata dan tidak menyentuh produksi.
- **Akun:** akun uji non-demo per peran (pendamping, reviewer, admin provinsi).
- **Matriks perangkat (usulan):** minimal 3 perangkat Android.
  - Satu kelas bawah: RAM ≤ 3 GB, Android 10–11.
  - Satu kelas menengah: Android 12–13.
  - Satu terbaru: Android 14+.
- **Browser:** Chrome stabil wajib. Tambahkan browser bawaan vendor (mis. Samsung Internet) bila dipakai pendamping.
- **Catat per sesi:** model, versi OS, versi browser, operator seluler, kekuatan sinyal, dan lokasi uji (desa/kabupaten tanpa koordinat rumah).

## Legenda

- **Otomatis:** sudah dicakup tes otomatis (rujukan tes); bukan bukti perangkat nyata.
- **Manual:** harus dilakukan di perangkat.
- **Belum diuji:** belum ada cakupan apa pun.
- **Hasil lapangan:** PASS/FAIL + rujukan bukti, diisi penguji.

## Checklist

| # | Area | Langkah & kriteria lulus | Otomatis | Manual | Hasil lapangan |
|---|---|---|---|---|---|
| D1 | Browser & OS | Aplikasi termuat, tata letak tidak terpotong pada 360×640, font terbaca, tombol ≥ 44 px | Playwright proyek mobile (emulasi Chromium, bukan perangkat) | Ya | — |
| D2 | Login & sesi | Login, tutup browser, buka lagi → sesi tetap/berakhir sesuai TTL; logout menghapus sesi; sesi kedaluwarsa menampilkan pesan login ulang tanpa kehilangan draf | `auth.spec.ts` (live), tes backend sesi | Ya | — |
| D3 | Kamera & unggah | Ambil foto langsung dari kamera (bukan galeri) untuk bukti aktivitas & foto lahan; foto > 5 MB dikompres/ditolak dengan pesan jelas; progres unggah tampil | E2E live J/K (berkas sintetis, bukan kamera) | Ya | — |
| D4 | GPS & izin lokasi | Izin ditolak → pesan & jalur manual; izin diberikan → akurasi tampil; akurasi > ambang → peringatan akurasi rendah | Unit: validasi akurasi | Ya | — |
| D5 | Poligon & luas | Keliling lahan nyata ±0,1–1 ha; bandingkan luas aplikasi dengan pengukuran referensi (selisih dicatat, bukan diasumsikan lulus); titik menyilang ditolak | Unit geometri, tes backend survei | Ya | — |
| D6 | Draf & autosave | Isi wizard setengah jalan, matikan layar/tutup tab/restart ponsel → draf pulih | Unit offline store | Ya | — |
| D7 | Seluler lambat | Profil 3G/EDGE (atau sinyal lemah nyata): waktu muat halaman utama dan kirim laporan dicatat; tidak ada kiriman ganda | — | Ya | — |
| D8 | Koneksi putus & pulih | Mode pesawat saat unggah/kirim → status "menunggu sinkron"; koneksi pulih → terkirim sekali | Unit sync (retryable) | Ya | — |
| D9 | Duplicate submission | Ketuk "Kirim" berulang & kirim ulang setelah timeout → satu laporan (Idempotency-Key) | Tes backend idempotensi; E2E | Ya | — |
| D10 | Sinkronisasi & konflik | Dua perangkat mengedit laporan/lahan yang sama → konflik terdeteksi (409), tidak ada tulis-timpa diam-diam | Tes backend konflik versi/geometri | Ya | — |
| D11 | Review laporan | Reviewer di perangkat: buka antrean, lihat foto, setujui/tolak dengan kode alasan | E2E live | Ya | — |
| D12 | Koreksi & audit | Laporan dikembalikan untuk koreksi → pendamping memperbaiki → riwayat & audit tercatat | Tes backend koreksi/audit | Ya | — |
| D13 | Backup & restore | Setelah sesi uji: `db:backup` → `db:restore` ke instance terpisah → laporan/foto dari perangkat tersedia & hash cocok | Restore drill (simulasi satu mesin) | Ya (staging) | — |
| D14 | Emergency stop | `ops:emergency-stop on` saat pendamping mengirim → pesan mode darurat, draf tetap di perangkat; `off` → terkirim | Tes GOV-STOP + unit frontend | Ya | — |
| D15 | Baterai & data | Konsumsi baterai/data selama 1 jam kerja lapangan dicatat | — | Ya | — |

> Prosedur eksekusi, instrumentasi (Dashboard → Uji Lapangan → Diagnostik Perangkat), dan lembar hasil: `docs/ANDROID-FIELD-VALIDATION.md`, `docs/field/android-results-template.csv`.

## Status saat ini (2026-12-04)

| Kategori | Butir |
|---|---|
| Otomatis (bukan perangkat) | D1–D6, D8–D14 sebagian |
| Manual di perangkat | **Belum dilakukan sama sekali** |
| Belum diuji sama sekali | D7, D15 |
| Hasil lapangan nyata | **Tidak ada** |

## Pelaporan hasil

Catat di bagian "Hasil" dokumen ini atau di lampiran `docs/field-results/<tanggal>-<perangkat>.md`. Setiap entri berisi:
- perangkat, OS, browser, jaringan;
- butir yang diuji, hasil, dan bukti;
- galat yang ditemukan beserta rujukan perbaikannya.

Butir FAIL diperbaiki lalu diuji ulang di perangkat yang sama.
