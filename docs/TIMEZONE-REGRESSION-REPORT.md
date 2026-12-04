# Laporan Regresi Zona Waktu — 2026-12-04

> **Catatan 2026-12-05 (dokumen historis):** sistem register Keputusan Pemilik Program (DEC-01..18, proposal/kuorum approver, rute `/ipit/governance/*`) telah dihapus — migrasi `016_remove_owner_decisions`. Rujukan DEC, approver governance, dan dokumen governance yang dihapus di bawah ini hanya mencatat keadaan saat dokumen ditulis. Keadaan terkini: `README.md` bagian "Operasi pilot" dan `docs/CONTROLLED-PILOT-EXECUTION.md`.

## Aturan yang berlaku

**Tanggal input** (tanggal aktivitas, tanggal persetujuan, tanggal lahir, tanggal siklus produksi, tanggal keputusan pemilik/kebijakan) mengikuti **kalender Indonesia WIB (UTC+7)**.

- "Hari ini" = tanggal WIB saat ini, dihitung sama persis di browser dan server (`src/lib/field-date.ts`, `todayIso()`), tidak bergantung pada zona waktu perangkat atau server.
- Tanggal lebih besar dari "hari ini" WIB ditolak "masa depan".
- Penyimpanan: tanggal input disimpan sebagai string `YYYY-MM-DD` tanpa zona waktu. Stempel waktu sistem (`created_at`, audit, sesi) tetap ISO-8601 UTC.

## Riwayat & koreksi dokumentasi

| Versi | Aturan | Masalah |
|---|---|---|
| Awal | Tanggal UTC (`toISOString()`) | **Bug** (ditemukan E2E live): pukul 00:00–06:59 WIB, tanggal hari ini ditolak di browser **dan** server, termasuk persetujuan petani. |
| 2026-12-04 (perbaikan pertama) | UTC+9 (tanggal terbaru di Indonesia) | Pukul 22:00–23:59 WIB tanggal **esok** diterima. |
| **2026-12-04 (berlaku)** | **WIB / UTC+7** | Sesuai instruksi. Konsekuensi: lihat "Risiko". |

Dokumen yang menyebut UTC+9 sudah dikoreksi:
- `docs/GOVERNANCE-CLOSURE-REPORT.md` (baris tabel perubahan diberi catatan koreksi)
- `docs/GATE-B-REVIEW.md` (catatan koreksi + risiko diperbarui)

Komentar kode di `src/lib/field-date.ts` mencatat riwayat ini.

## Matriks uji (enam titik waktu wajib)

| Waktu WIB | UTC | "Hari ini" | Frontend validator | Backend domain (laporan + persetujuan) | API HTTP | DB | UI (browser, jam dikendalikan) |
|---|---|---|---|---|---|---|---|
| 00:00 | 2026-12-03 17:00Z | 2026-12-04 | ✅ hari ini & kemarin diterima, esok ditolak | ✅ | — | ✅ tersimpan `2026-12-04` | — |
| 06:59 | 2026-12-03 23:59Z | 2026-12-04 | ✅ | ✅ | ✅ 201 / esok 422 | ✅ | ✅ (06:30 WIB: `max`=2026-12-04, esok ditolak) |
| 07:00 | 2026-12-04 00:00Z | 2026-12-04 | ✅ | ✅ | — | ✅ | — |
| 21:59 | 2026-12-04 14:59Z | 2026-12-04 | ✅ | ✅ | — | ✅ | — |
| 22:00 | 2026-12-04 15:00Z | 2026-12-04 | ✅ | ✅ | ✅ 201 / esok 422 | ✅ | ✅ (22:30 WIB: `max`=2026-12-04, esok ditolak) |
| 23:59 | 2026-12-04 16:59Z | 2026-12-04 | ✅ | ✅ | — | ✅ | — |

**Tes**
- `tests/unit/activity.test.ts`: 6 kasus + kasus batas WIT
- `backend/tests/timezone.test.ts`: TZ-WIB domain (6 titik) dan TZ-WIB API HTTP (2 titik)
- `tests/e2e/activity.spec.ts`: "UI tanggal laporan …" (2 kasus, `page.clock`)

**Komponen yang memakai aturan ini:**
- Validator laporan aktivitas, siklus/unit usaha, petani (lahir, persetujuan), dan pendaftaran pemuda.
- Atribut `max` input tanggal di wizard laporan, wizard petani, dan pendaftaran.
- Backend `consent.ts` (givenOn), `farmers.ts` (birthDate), `governance.ts` (tanggal persetujuan kebijakan), `decisions.ts` (decidedOn).

**Diperiksa, tidak diubah:**
- `backend/src/evidence.ts` membandingkan tanggal EXIF foto dengan tanggal laporan dengan toleransi ±1 hari. Pergeseran zona ≤ 1 hari terserap.
- Data demo `seed.ts` memakai tanggal UTC. Tanggal UTC tidak pernah lebih besar dari tanggal WIB, sehingga tidak pernah ditolak.
- Periode reward (minggu/bulan) dihitung dari string tanggal laporan, tidak bergantung zona waktu.

## Risiko yang memerlukan keputusan pemilik program

Pengguna di **WITA** pukul 00:00–00:59 dan **WIT** pukul 00:00–01:59 waktu setempat belum dapat memasukkan tanggal lokal "hari ini", karena menurut WIB masih tanggal kemarin. Mereka masih dapat menginput tanggal kemarin, atau menunggu.

Bila pilot mencakup wilayah WITA/WIT, pemilik program perlu memutuskan salah satu:
- (a) aturan WIB tetap berlaku untuk semua wilayah; atau
- (b) zona per provinsi, yang membutuhkan perubahan kode dan tes.

**Belum divalidasi:** perangkat Android nyata dengan zona waktu WITA/WIT, dan perilaku pemilih tanggal bawaan browser seluler terhadap atribut `max`.
