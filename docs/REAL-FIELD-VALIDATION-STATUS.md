# Status Validasi Lapangan Nyata (2026-12-04)

> **Catatan 2026-12-05 (dokumen historis):** sistem register Keputusan Pemilik Program (DEC-01..18, proposal/kuorum approver, rute `/ipit/governance/*`) telah dihapus — migrasi `016_remove_owner_decisions`. Rujukan DEC, approver governance, dan dokumen governance yang dihapus di bawah ini hanya mencatat keadaan saat dokumen ditulis. Keadaan terkini: `README.md` bagian "Operasi pilot" dan `docs/CONTROLLED-PILOT-EXECUTION.md`.

> Ringkasan jujur: **belum ada satu pun validasi di lingkungan nyata.** Semua bukti yang ada berasal dari data sintetis di satu mesin pengembangan.

## Test lulus (otomatis, data sintetis)

| Lingkup | Bukti |
|---|---|
| Backend unit/integrasi/keamanan/tata kelola | 167/167 |
| Frontend unit | 145/145 |
| E2E demo (Chromium desktop + emulasi mobile) | 23 |
| E2E live (Next.js + backend nyata, localhost, batas laju bawaan) | 21 |
| Restore drill (backup terenkripsi → restore instance terpisah, satu mesin) | LULUS |
| Uji beban 30 pendamping satu IP (loopback) | 0 × 429, 0 × 5xx |
| Kontrak frontend ↔ backend | 48/48 |

## Test gagal

- Tidak ada pada run akhir.
- Pada run pertama, E2E live J+K gagal dan menemukan **bug nyata zona waktu**. Bug sudah diperbaiki dan diberi tes regresi (lihat GOVERNANCE-CLOSURE-REPORT §1).

## Test belum dijalankan

| Butir | Alasan |
|---|---|
| Uji perangkat Android D1–D15 | Belum ada sesi lapangan |
| Drill staging P1–P13 | Belum ada server staging |
| Validasi AI live L0–L7 | Butuh kunci API & keputusan DEC-14; AI tetap `none` |
| Restore di host terpisah | Butuh staging |
| Preflight dengan env produksi | Butuh server sasaran |
| Jaringan seluler nyata / NAT operator | Butuh lapangan |

## Data sintetis vs validasi live

| Jenis | Status |
|---|---|
| Data sintetis (NIK `9999…`/`3201…` uji, akun `@demo.ipit.local`/`@t.id`/`@sintetis.invalid`) | Seluruh bukti saat ini |
| Validasi live (perangkat, jaringan, server sasaran, AI) | **Tidak ada** |

## Hasil lapangan nyata

Kosong. Akan diisi menurut format di `docs/REAL-DEVICE-FIELD-TEST-PLAN.md` § Pelaporan hasil.
