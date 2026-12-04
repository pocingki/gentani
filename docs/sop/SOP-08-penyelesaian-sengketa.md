# SOP 08 — Penyelesaian Sengketa (Banding)

> **STATUS: DRAFT — BELUM DISETUJUI PEMILIK PROGRAM.** Disusun dari perilaku sistem yang diimplementasikan; bukan kebijakan resmi, bukan nasihat hukum.
> Isian bertanda **[DITETAPKAN PEMILIK]** wajib diputuskan pemilik program. Persetujuan: Nama/Jabatan ____ · Tanggal ____ · Rujukan dokumen ____

**Tujuan:** Jalur banding yang independen dan tercatat.

**Peran:** Pemuda pendamping / Admin (pengaju); peninjau independen; Admin Provinsi/Super Admin (pemutus).

## Langkah
1. Ajukan banding di sistem (`POST /ipit/appeals`): keputusan laporan, keputusan reward, atau nominal reward; alasan ≥10 karakter.
2. Peninjau yang **tidak** terlibat keputusan awal memulai penanganan.
3. Pemutus independen memutuskan: dikuatkan (upheld) atau dikabulkan (overturned). Dikabulkan → laporan/reward kembali ke antrean manusia, atau penyesuaian nominal sebagai entri ledger baru.
4. Batas waktu penanganan dan jalur banding lanjutan di luar sistem: **[DITETAPKAN PEMILIK]**.

## Kontrol yang ditegakkan sistem / larangan
- Bukti tidak di-purge selama banding terbuka.

## Keluaran & catatan
- Status banding; audit `appeal.*`.
