# SOP 05 — Tinjauan Manusia

> **STATUS: DRAFT — BELUM DISETUJUI PEMILIK PROGRAM.** Disusun dari perilaku sistem yang diimplementasikan; bukan kebijakan resmi, bukan nasihat hukum.
> Isian bertanda **[DITETAPKAN PEMILIK]** wajib diputuskan pemilik program. Persetujuan: Nama/Jabatan ____ · Tanggal ____ · Rujukan dokumen ____

**Tujuan:** Keputusan laporan yang konsisten, beralasan, dan dapat diaudit.

**Peran:** Reviewer; Admin Provinsi (eskalasi).

## Langkah
1. Tinjau laporan dalam cakupan wilayah: uraian, bukti, bendera deterministik, saran AI (bila ada).
2. Putuskan: setujui / minta koreksi / tolak / eskalasi. **Alasan wajib**; pilih **kode alasan** (daftar DRAFT) untuk penolakan.
3. Jangan meninjau laporan yang Anda terlibat (sistem menolak laporan milik sendiri).
4. Eskalasi laporan berisiko tinggi atau meragukan ke Admin Provinsi.

## Kontrol yang ditegakkan sistem / larangan
- Semua keputusan tersimpan di `review_decisions` dan audit.

## Keluaran & catatan
- Status tinjauan laporan.
