# SOP 03 — Pengiriman Bukti

> **STATUS: DRAFT — BELUM DISETUJUI PEMILIK PROGRAM.** Disusun dari perilaku sistem yang diimplementasikan; bukan kebijakan resmi, bukan nasihat hukum.
> Isian bertanda **[DITETAPKAN PEMILIK]** wajib diputuskan pemilik program. Persetujuan: Nama/Jabatan ____ · Tanggal ____ · Rujukan dokumen ____

**Tujuan:** Bukti kegiatan yang autentik, utuh, dan terenkripsi saat disimpan.

**Peran:** Pemuda pendamping.

## Langkah
1. Unggah foto JPEG/PNG atau PDF sesuai batas ukuran aplikasi; sistem memeriksa jenis berkas sebenarnya, menghitung SHA-256 & sidik gambar, dan mendeteksi bukti yang dipakai ulang.
2. Metadata lokasi (EXIF/GPS) **dihapus** sebelum dikirim ke AI; berkas asli disimpan terenkripsi (AES-256-GCM).
3. Kirim laporan; setelah dikirim, perubahan hanya melalui alur koreksi dengan alasan.
4. Jangan mengunggah ulang foto yang sama untuk kegiatan lain (ditandai risiko).

## Kontrol yang ditegakkan sistem / larangan
- Berkas tidak dapat diunduh tanpa sesi dan izin cakupan.

## Keluaran & catatan
- Lampiran + penilaian bukti deterministik tercatat.
