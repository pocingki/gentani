# SOP 06 — Pengesahan Reward

> **STATUS: DRAFT — BELUM DISETUJUI PEMILIK PROGRAM.** Disusun dari perilaku sistem yang diimplementasikan; bukan kebijakan resmi, bukan nasihat hukum.
> Isian bertanda **[DITETAPKAN PEMILIK]** wajib diputuskan pemilik program. Persetujuan: Nama/Jabatan ____ · Tanggal ____ · Rujukan dokumen ____

**Tujuan:** Reward hanya sesuai kebijakan yang disetujui pemilik program.

**Peran:** Super Admin (kebijakan/aturan, pencatat persetujuan — empat mata); Reviewer/Admin Provinsi (pengesah).

## Langkah
1. Kebijakan & nominal: **[DITETAPKAN PEMILIK]**. Buat draf kebijakan + aturan; petugas **lain** mencatat persetujuan dengan rujukan dokumen resmi (docs/REWARD-POLICY-GOVERNANCE.md).
2. Di produksi, reward hanya dihitung dari aturan di bawah kebijakan yang disetujui dan berlaku.
3. Pengesah memeriksa entri `pending`/`on-hold`; setujui/tahan/tolak dengan alasan; patuhi batas nominal akun.
4. Pembayaran di luar sistem: **[DITETAPKAN PEMILIK]** (sistem tidak memproses pembayaran).

## Kontrol yang ditegakkan sistem / larangan
- Tidak ada pengesahan reward milik sendiri; risiko tinggi hanya oleh Admin Provinsi/Super Admin.

## Keluaran & catatan
- Ledger append-only; audit `reward.*`.
