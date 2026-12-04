# SOP 12 — Respons Insiden Keamanan

> **STATUS: DRAFT — BELUM DISETUJUI PEMILIK PROGRAM.** Disusun dari perilaku sistem yang diimplementasikan; bukan kebijakan resmi, bukan nasihat hukum.
> Isian bertanda **[DITETAPKAN PEMILIK]** wajib diputuskan pemilik program. Persetujuan: Nama/Jabatan ____ · Tanggal ____ · Rujukan dokumen ____

**Tujuan:** Membatasi dampak insiden dan memulihkan secara terverifikasi.

**Peran:** Penanggung jawab insiden **[DITETAPKAN PEMILIK]**; operator; Super Admin.

## Langkah
1. Pemicu: alarm `db:verify-anchor`/`db:check` gagal, kebocoran kunci/kredensial, perangkat hilang, akses mencurigakan.
2. Tahan: cabut sesi/akun terkait; nonaktifkan AI bila relevan; isolasi host.
3. Kunci bocor: buat kunci baru → `keys:rotate` → buang kunci bocor (perhatikan backup lama, DATA-PROTECTION §4); ganti `HMAC_KEY` → `--rehash-nik`; ganti kunci API penyedia.
4. Bukti: simpan salinan DB, berkas jangkar (utama & cermin), log; jangan mengubah bukti.
5. Pulihkan: `db:verify-backup` → `db:restore` ke lokasi baru → `db:check` → `db:verify-anchor -- --restore`; catat jendela kehilangan data.
6. Notifikasi kepada pihak terdampak/otoritas dan tenggatnya: **[DITETAPKAN PEMILIK + pertimbangan hukum]**.
7. Kajian pasca-insiden dan tindakan perbaikan tercatat.

## Kontrol yang ditegakkan sistem / larangan
- Insiden tidak ditutup tanpa verifikasi integritas.

## Keluaran & catatan
- Laporan insiden.
