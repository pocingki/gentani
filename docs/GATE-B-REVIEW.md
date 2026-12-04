# Tinjauan Gate B (2026-12-04)

> **Koreksi:** versi awal dokumen ini menyebut toleransi "pukul 22–24 WIB tanggal esok diterima" (aturan UTC+9). Aturan kini **WIB / UTC+7**; lihat `docs/TIMEZONE-REGRESSION-REPORT.md`. Tinjauan terbaru: `docs/FINAL-TECHNICAL-READINESS.md`.

## Keputusan: **Gate A — NOT READY dipertahankan. Gate B TIDAK direkomendasikan.**

Gate B hanya dapat direkomendasikan bila semua syarat wajib di bawah terpenuhi **dengan bukti**. Saat ini syarat governance belum ada satu pun yang terpenuhi, dan validasi lingkungan nyata belum dimulai.

## Syarat wajib & status

### A. Teknis (repository)

| Syarat | Status | Bukti |
|---|---|---|
| Regresi penuh lulus | ✅ | Backend 167, frontend 145, E2E demo 23, live 21, build, kontrak 48/48 |
| Restore terverifikasi | ⚠️ simulasi satu mesin saja | restore drill |
| Batas laju aman untuk NAT | ✅ (loopback) | SEC-RL1/2, pilot-load |
| Emergency stop | ✅ (otomatis) | GOV-STOP; belum di-drill di staging |
| Register keputusan append-only & teraudit | ✅ | GOV-DEC1/2, preflight GOV-AUDIT |
| Retensi terkunci pada keputusan + legal hold | ✅ | GOV-RET1/2 |
| Bug tanggal WIB | ✅ diperbaiki | TZ-01, unit, E2E live |

### B. Governance (pemilik program)

| Syarat | Status |
|---|---|
| DEC-01..12, 14..17 APPROVED dengan bukti di register | ❌ **0 dari 16**: tidak ada keputusan yang dicatat |
| Kebijakan reward approved via API kebijakan + DEC-01 | ❌ |
| Aturan reward DEMO dinonaktifkan di DB pilot | ❌ (DB pilot belum ada) |

### C. Lingkungan nyata

| Syarat | Status |
|---|---|
| Drill staging P1–P13 dengan bukti | ❌ belum dijalankan |
| `pilot:preflight` di server sasaran: 0 FAIL, `gateBDecisionsOpen` kosong | ❌ |
| Uji perangkat Android D1–D15 dengan hasil lapangan | ❌ |
| Kustodian kunci & jangkar ditetapkan (DEC-15) | ❌ |

## Risiko

**Diterima secara resmi:** tidak ada. Belum ada keputusan pemilik program yang menerima risiko apa pun, dan dokumen ini tidak menerima risiko atas nama pemilik.

**Belum dapat diterima (menghalangi Gate B):**
1. Pemrosesan data pribadi tanpa teks persetujuan yang disetujui (DEC-03/04).
2. Reward tanpa kebijakan dan mekanisme pembayaran yang disetujui (DEC-01/02/17).
3. Data disimpan tanpa batas retensi (DEC-06..09).
4. Operasi tanpa SOP yang disetujui (DEC-05) dan tanpa kustodian kunci (DEC-15).
5. Tidak ada bukti kinerja di perangkat dan jaringan nyata.
6. Restore belum pernah dibuktikan di host terpisah.

**Risiko teknis sisa (diketahui, dapat dikelola setelah keputusan):**
- UI pemilih penugasan ulang belum ada.
- Peninjauan pendaftaran pemuda belum ada di aplikasi.
- Notifikasi dan peta dasar belum ada.
- Permintaan tambahan kapasitas manual.
- Aturan tanggal WIB (UTC+7): pengguna WITA 00:00–00:59 dan WIT 00:00–01:59 waktu setempat belum dapat memasukkan tanggal lokal "hari ini" (koreksi 2026-12-04, lihat TIMEZONE-REGRESSION-REPORT).

## Jalur menuju Gate B

1. Pemilik program menunjuk approver (SK), lalu memutuskan DEC-01..17. Approver yang ditunjuk menyetujui lewat API `/ipit/governance` (kuorum, re-autentikasi; lihat `docs/GOVERNANCE-APPROVAL-INTEGRITY.md`). Jalur CLI `governance:record` sudah ditutup.
2. Siapkan staging produksi-serupa, jalankan P1–P13 dan `ops:env-drill`, lalu lampirkan hasil.
3. Jalankan uji perangkat D1–D15 dan isi hasil lapangan.
4. Jalankan `pilot:preflight -- --verify-files --json` di server sasaran: 0 FAIL dan `gateBDecisionsOpen` kosong.
5. Tinjau ulang dokumen ini dengan bukti dari langkah 1–4. Keputusan Gate B dibuat oleh pemilik program, bukan oleh sistem atau laporan ini.
