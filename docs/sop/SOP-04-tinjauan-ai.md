# SOP 04 — Tinjauan AI

> **STATUS: DRAFT — BELUM DISETUJUI PEMILIK PROGRAM.** Disusun dari perilaku sistem yang diimplementasikan; bukan kebijakan resmi, bukan nasihat hukum.
> Isian bertanda **[DITETAPKAN PEMILIK]** wajib diputuskan pemilik program. Persetujuan: Nama/Jabatan ____ · Tanggal ____ · Rujukan dokumen ____

**Tujuan:** Memakai AI sebagai **saran** untuk reviewer, bukan pengambil keputusan.

**Peran:** Super Admin (konfigurasi); Reviewer (pembaca saran).

## Langkah
1. AI hanya berjalan bila: `AI_PROVIDER=openai`, model dikonfigurasi, **dan** petani memberi persetujuan pemrosesan AI.
2. Model, penyedia, dan persetujuan pengiriman data ke penyedia: **[DITETAPKAN PEMILIK]** (termasuk residensi data dan ketentuan penyedia).
3. Keluaran yang tidak sesuai skema ditolak otomatis; laporan tetap dapat ditinjau manual.
4. Sebelum produksi dan setiap ganti model/prompt: jalankan `npm run ai:live` (docs/AI-LIVE-VALIDATION-PROCEDURE.md); simpan berkas hasil.

## Kontrol yang ditegakkan sistem / larangan
- AI tidak pernah menyetujui laporan, membuat/mengubah ledger, atau menerima NIK/telepon/alamat/nama petani.

## Keluaran & catatan
- `ai_results` dengan versi prompt dan model.
