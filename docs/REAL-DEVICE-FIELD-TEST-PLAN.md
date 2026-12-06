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
| D3 | Kamera & unggah | Ambil foto langsung dari kamera (bukan galeri) untuk bukti aktivitas, foto lahan, petani & unit usaha; foto dikompres (sisi ≤ 1600 px); progres unggah tampil | E2E live C, F2, H+I, J+K (kamera PALSU Chromium) | Ya | — |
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
| D16 | Izin kamera ditolak | Tolak izin kamera di prompt Chrome → pesan "Izin kamera ditolak…"; izinkan dari ikon gembok → buka kamera lagi berhasil tanpa memuat ulang | Kode: `CameraCapture` (NotAllowedError) — belum ada tes otomatis | Ya | — |
| D17 | Izin lokasi ditolak / GPS mati | Tolak izin lokasi → pesan jelas, tombol Jepret nonaktif (foto wajib ber-GPS); matikan GPS di setelan → pesan "Lokasi GPS belum didapat…"; nyalakan lagi → titik diterima | Unit `land-survey` (izin ditolak); E2E J+K (geolokasi emulasi) | Ya | — |
| D18 | Akurasi GPS | Catat akurasi (±m) yang tampil di layar vs kondisi: terbuka, bawah pohon, dekat bangunan; laporan di luar lahan > 5 m ditolak di perangkat & server | Unit geofence; E2E J+K | Ya | — |
| D19 | Kamera saat aplikasi ke latar belakang | Buka kamera → pindah ke aplikasi lain 10–30 dtk → kembali: pratinjau **tidak boleh** beku dengan tombol Jepret aktif. Harus tampil "Kamera terputus…" + buka ulang, **atau** pratinjau tetap hidup. Catat perilaku per perangkat | E2E `camera-lifecycle.spec.ts` (penghentian track DISIMULASIKAN) | Ya | — |
| D20 | Survei poligon: layar mati / latar belakang / muat ulang | Saat merekam keliling: layar mati 1 menit, pindah aplikasi, lalu muat ulang halaman → titik yang sudah terekam pulih dari draf; tombol "Hapus" per titik & "Hapus semua" berfungsi; luas dihitung server | Unit `land-offline`, `land-track`; E2E F2 (emulasi) | Ya | — |
| D21 | Simpan lahan & muat ulang | Setelah kirim ukuran: muat ulang → status "Menunggu verifikasi", poligon tampil di peta; tidak ada lahan ganda | E2E F2, G2 | Ya | — |
| D22 | Wizard petani/lahan/unit dimuat ulang di tengah | Isi setengah jalan lalu muat ulang → **saat ini isian HILANG** (wizard ini belum punya draf; temuan UX-01 audit). Catat dampaknya di lapangan | — (temuan terbuka) | Ya | — |

> Prosedur eksekusi, instrumentasi (Dashboard → Uji Lapangan → Diagnostik Perangkat), dan lembar hasil: `docs/ANDROID-FIELD-VALIDATION.md`, `docs/field/android-results-template.csv`.

## Status saat ini (diperbarui 2026-12-06)

> 2026-12-06: ditemukan & diperbaiki lewat emulasi (D19) — bila track kamera berhenti, tombol Jepret tetap aktif dan **bingkai beku terunggah** dengan waktu/GPS baru (terbukti: tes `camera-lifecycle.spec.ts` gagal pada kode lama, 1 unggahan tercatat). Kini jepret ditolak dan kamera diminta dibuka ulang. Perilaku di Android fisik **belum diuji**.

| Kategori | Butir |
|---|---|
| Otomatis (bukan perangkat) | D1–D6, D8–D14, D17–D21 sebagian (emulasi Chromium) |
| Manual di perangkat | **Belum dilakukan sama sekali** |
| Belum diuji sama sekali | D7, D15, D16 |
| Hasil lapangan nyata | **Tidak ada** |

## Pelaporan hasil

Catat di bagian "Hasil" dokumen ini atau di lampiran `docs/field-results/<tanggal>-<perangkat>.md`. Setiap entri berisi:
- perangkat, OS, browser, jaringan;
- butir yang diuji, hasil, dan bukti;
- galat yang ditemukan beserta rujukan perbaikannya.

Butir FAIL diperbaiki lalu diuji ulang di perangkat yang sama.
