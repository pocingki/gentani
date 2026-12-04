# SOP 11 — Penanganan Kegagalan AI

> **STATUS: DRAFT — BELUM DISETUJUI PEMILIK PROGRAM.** Disusun dari perilaku sistem yang diimplementasikan; bukan kebijakan resmi, bukan nasihat hukum.
> Isian bertanda **[DITETAPKAN PEMILIK]** wajib diputuskan pemilik program. Persetujuan: Nama/Jabatan ____ · Tanggal ____ · Rujukan dokumen ____

**Tujuan:** Operasi tetap berjalan saat AI gagal.

**Peran:** Reviewer; Super Admin / operator.

## Langkah
1. Job AI gagal/tidak tersedia → laporan ditinjau **manual**; tidak ada laporan yang tertahan karena AI.
2. Reviewer dapat meminta coba ulang job AI (`ai:retry`).
3. Kegagalan berulang (401/429/5xx/skema): operator memeriksa kunci, kuota, status penyedia; bila perlu set `AI_PROVIDER=none` sementara.
4. Keluaran AI yang tampak tidak masuk akal tidak boleh dijadikan dasar keputusan; catat contoh (tanpa data pribadi) untuk evaluasi.

## Kontrol yang ditegakkan sistem / larangan
- AI tidak pernah menjadi satu-satunya dasar keputusan.

## Keluaran & catatan
- Status job AI; audit `ai.job.*`.
