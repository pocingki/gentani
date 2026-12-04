# REGRESSION REPORT — Phase 01 → AI Field Operations MVP → Hardening

## Aturan
Tidak ada tes lama dihapus. Tidak ada fitur dihapus. Satu tes lama **diubah** karena perilaku sengaja diperketat (dijelaskan di §3).

## 1. Hasil (dijalankan di lingkungan ini)
| Suite | Hasil | Catatan |
|---|---|---|
| Backend `npm test` (`tsx --test tests/*.test.ts`) | **130/130 lulus** | beberapa run penuh berturut-turut; 1 kegagalan awal tak tereproduksi (VALIDATION-AUDIT §4) |
| Backend `tsc --noEmit` | **bersih** | |
| Frontend unit (`tests/unit/*.test.ts`) | **143/143 lulus** | memakai stub `lucide-react` (hanya ikon) |
| Frontend typecheck penuh, ESLint, `next build` | **NOT RUN** | `npm install` gagal (jaringan) |
| Playwright E2E (5 spec lama, demo-mode) | **NOT RUN** | memerlukan Next dev server |
| Kontrak browser nyata vs backend | 11/11 lulus | bukan E2E Next |
| Harness AI (transport palsu) | 13/13 lulus; live SKIPPED | |

## 2. Perbandingan jumlah tes backend
Baseline MVP sebelum fase ini: 110 tes. Ditambah fase ini: maintenance +5, validation +13, ai (strict schema) +1, eval-harness +1 = **130**. (Tes keamanan SEC-01…SEC-19 dibuat pada tahap hardening dalam fase ini dan sudah termasuk dalam 110→130 hitungan akhir per berkas di VALIDATION-AUDIT §4.)

## 3. Perubahan pada tes yang sudah ada
- `http.test.ts` — tes "unggah multipart + tautan berkas bertanda": sebelumnya mengunduh lewat tautan bertanda **tanpa sesi**. Sekarang mengirim `{token}` karena unduhan tanpa sesi dianggap celah (SECURITY-REVIEW F-01). Ini perubahan perilaku yang disengaja, bukan pelonggaran tes.
- `ai.test.ts` — hanya penambahan satu tes.
- `nav.test.ts` (tahap sebelumnya) — nav operasi dipisah ke ekspor `operationsNav` agar tes lama tetap valid.

## 4. Perilaku yang berubah (kompatibilitas)
1. `GET /ipit/files/:id` kini **wajib sesi** (cookie/Bearer). Klien yang memakai tautan bertanda tanpa kredensial akan mendapat 401. `<img src>` bekerja bila origin/situs sama dan cookie `SameSite=Lax` terkirim.
2. Unggahan terpotong/dimensi ekstrem kini ditolak (sebelumnya 201).
3. Paginasi pecahan dibulatkan ke bawah (sebelumnya 500).
4. Respons membawa header keamanan tambahan.
5. Kunci penyimpanan lampiran kini memuat awalan hash (objek lama tetap terbaca lewat catatan DB).
6. Migrasi 002 menambah kolom `captured_at`; `*.down.sql` diabaikan oleh `migrate`.

## 5. Regresi per fase (cakupan nyata)
| Fase | Bukti regresi |
|---|---|
| 01 petani/NIK | `farmers.test.ts`, SEC-17 |
| 02/03 lahan, unit usaha, aktivitas | `activity.test.ts`, `sync.test.ts`, frontend unit (land-*, business, activity) |
| AI Field Ops (tinjauan, reward, ledger, audit) | `evidence`, `reward`, `ai`, `http`, `security`, `validation`, `misc` |
| Antarmuka (Next) | **hanya tes unit logika**; tampilan/rute tidak diverifikasi (NOT RUN) |
