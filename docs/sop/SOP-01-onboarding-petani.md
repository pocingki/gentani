# SOP 01 — Onboarding Petani

> **STATUS: DRAFT — BELUM DISETUJUI PEMILIK PROGRAM.** Disusun dari perilaku sistem yang diimplementasikan; bukan kebijakan resmi, bukan nasihat hukum.
> Isian bertanda **[DITETAPKAN PEMILIK]** wajib diputuskan pemilik program. Persetujuan: Nama/Jabatan ____ · Tanggal ____ · Rujukan dokumen ____

**Tujuan:** Mendaftarkan petani secara sah, dengan persetujuan tercatat, tanpa duplikasi.

**Peran:** Pemuda pendamping (pelaksana); Admin Provinsi (penugasan, verifikasi).

## Langkah
1. Jelaskan program dan pemberitahuan persetujuan versi **[DITETAPKAN PEMILIK]** secara lisan dalam bahasa yang dipahami petani; serahkan salinan tertulis.
2. Catat persetujuan **pengumpulan data** (wajib) dan, terpisah, persetujuan **pemrosesan AI** (opsional). Metode: tertulis / lisan-direkam / digital / lainnya (+ catatan). Isi nomor formulir fisik sebagai rujukan bukti. Jangan unggah foto KTP.
3. Bila petani menolak pengumpulan data: **hentikan**; sistem menolak pendaftaran (CONSENT_REQUIRED).
4. Isi data minimum: nama, NIK (tersamar setelah disimpan), wilayah; telepon/alamat bila perlu. Sistem menolak NIK duplikat dan meminta konfirmasi bila nama+tanggal lahir mirip.
5. Penugasan pendamping oleh Admin Provinsi bila bukan otomatis; verifikasi oleh reviewer/Admin Provinsi.

## Kontrol yang ditegakkan sistem / larangan
- Tidak ada data petani tanpa persetujuan.
- NIK lengkap hanya dapat dibuka Super Admin dengan alasan ≥10 karakter (tercatat audit `farmer.reveal_nik`).

## Keluaran & catatan
- Data dan persetujuan tercatat; audit `farmer.create` dan `consent.granted` / `consent.refused` / `consent.withdrawn`.
