# SOP 10 — Penghapusan Data

> **STATUS: DRAFT — BELUM DISETUJUI PEMILIK PROGRAM.** Disusun dari perilaku sistem yang diimplementasikan; bukan kebijakan resmi, bukan nasihat hukum.
> Isian bertanda **[DITETAPKAN PEMILIK]** wajib diputuskan pemilik program. Persetujuan: Nama/Jabatan ____ · Tanggal ____ · Rujukan dokumen ____

**Tujuan:** Penghapusan sesuai masa retensi dan permintaan yang sah.

**Peran:** Super Admin / operator.

## Langkah
1. Masa retensi per kategori: **[DITETAPKAN PEMILIK]** → isi `RETENTION_*_DAYS`.
2. Jalankan `npm run db:retention` (dry-run), tinjau jumlah, lalu `npm run db:retention -- --execute`; simpan keluaran. Jadwalkan via cron **[frekuensi DITETAPKAN PEMILIK]**.
3. Pencabutan persetujuan menghentikan pengumpulan baru; penghapusan data yang sudah ada atas permintaan petani: **[DITETAPKAN PEMILIK + pertimbangan hukum]** — belum diotomasi sistem (relasi ke ledger/audit append-only).
4. Backup memuat data yang sudah di-purge sampai backup itu dihapus; masa simpan backup & pemusnahan kunci lama: **[DITETAPKAN PEMILIK]**.
5. Pahami keterbatasan penghapusan aman (docs/DATA-PROTECTION-IMPLEMENTATION.md §8).

## Kontrol yang ditegakkan sistem / larangan
- Tidak ada penghapusan langsung di DB; selalu lewat job yang tercatat.

## Keluaran & catatan
- `retention_runs` + audit `retention.*`.
