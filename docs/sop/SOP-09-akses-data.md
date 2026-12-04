# SOP 09 — Akses Data

> **STATUS: DRAFT — BELUM DISETUJUI PEMILIK PROGRAM.** Disusun dari perilaku sistem yang diimplementasikan; bukan kebijakan resmi, bukan nasihat hukum.
> Isian bertanda **[DITETAPKAN PEMILIK]** wajib diputuskan pemilik program. Persetujuan: Nama/Jabatan ____ · Tanggal ____ · Rujukan dokumen ____

**Tujuan:** Akses data pribadi sesuai kebutuhan dan tercatat.

**Peran:** Super Admin (akun & peran); semua pengguna.

## Langkah
1. Akun dibuat Super Admin dengan peran minimum; cakupan wilayah untuk Admin Provinsi/Reviewer.
2. Buka NIK lengkap hanya bila perlu, dengan alasan (tercatat audit).
3. Permintaan akses/salinan data oleh petani (subjek data): prosedur, tenggat, dan verifikasi identitas **[DITETAPKAN PEMILIK]**.
4. Akses server/DB/kunci: hanya operator yang ditunjuk; kunci di secret manager; bukti enkripsi volume disimpan (dasar `VOLUME_ENCRYPTION_ATTESTED=true`).
5. Tinjau daftar akun & peran berkala: **[frekuensi DITETAPKAN PEMILIK]**.

## Kontrol yang ditegakkan sistem / larangan
- Ekspor massal data pribadi di luar sistem dilarang tanpa persetujuan tertulis.

## Keluaran & catatan
- Audit `farmer.reveal_nik`, akses admin.
