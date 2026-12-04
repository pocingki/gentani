# Operasi Jangkar Audit

> **Bukan klaim immutable/tamper-proof.** Rantai hash audit internal dan jangkar eksternal **mendeteksi** jenis perusakan tertentu; keduanya **tidak mencegah** perusakan. Penyerang yang menguasai host DB **dan** semua salinan jangkar dapat menulis ulang keduanya secara konsisten tanpa terdeteksi. Nilai jangkar bergantung sepenuhnya pada penyimpanan salinannya **di luar** kendali host aplikasi. Lokasi penyimpanan & penanggung jawab adalah **DRAFT** sampai disetujui pemilik program.

Implementasi: `backend/src/anchor.ts`. Bukti uji: `tests/anchor.test.ts`, `tests/dataprotection.test.ts → DP-ANCHOR`, restore drill, smoke CLI.

## 1. Apa yang dideteksi
| Kode | Kondisi | Arti |
|---|---|---|
| `AUDIT_ENTRY_MISSING` | Entri `seq` yang dijangkarkan tidak ada | Pemotongan/penghapusan ekor rantai audit (**tidak** terdeteksi oleh verifikasi internal saja — dibuktikan oleh drill) |
| `AUDIT_REWRITTEN` | Hash entri `seq` berbeda dari jangkar | Penulisan ulang rantai |
| `HEAD_SHORTER` | Kepala rantai < jangkar terakhir | Pemotongan |
| `ANCHOR_CHAIN_BROKEN` | Rantai hash berkas jangkar rusak | Berkas jangkar diubah |
| `MIRROR_MISMATCH` | Salinan cermin hilang/berbeda | Salah satu salinan diubah/dipotong |
| `ANCHOR_FILE_MISSING` / `NO_ANCHORS` | Berkas jangkar tidak ada / kosong | Jangkar hilang |
| `ANCHOR_STALE` | Jangkar terakhir lebih tua dari `AUDIT_ANCHOR_MAX_AGE_MIN` | Penjadwal mati atau jangkar terbaru hilang |

## 2. Konfigurasi
```
AUDIT_ANCHOR_FILE=/mnt/anchor-a/ipit-anchors.jsonl        # di LUAR direktori DB & berkas (ditolak bila di dalamnya)
AUDIT_ANCHOR_MIRROR_FILE=/mnt/anchor-b/ipit-anchors.jsonl # lokasi kedua, berbeda dari utama
AUDIT_ANCHOR_INTERVAL_MIN=60                              # penjadwal dalam proses; 0 = mati (pakai cron)
AUDIT_ANCHOR_MAX_AGE_MIN=180                              # default 3× interval
```
- Bila penjadwal aktif (`INTERVAL_MIN > 0`), server menolak start jika berkas jangkar berada di direktori DB/berkas atau cermin = utama; perintah `db:anchor` menerapkan pemeriksaan yang sama. `db:verify-anchor` tidak memeriksa lokasi.
- Penjadwal dalam proses menulis jangkar saat start lalu setiap interval; kegagalan dicatat ke log **tanpa isi audit**; penulisan ditolak bila cermin tidak sama dengan utama (agar perusakan tidak tertutupi).
- Alternatif (atau tambahan): cron `npm run db:anchor` (mis. `0 * * * *`).

**Lokasi yang disarankan (DRAFT):** object storage dengan **object lock / WORM** (retensi kepatuhan) di akun terpisah; atau host lain dengan hak tulis append-only; ditambah salinan berkala yang dikirim ke pihak ketiga (mis. email ke pemilik program). Disk lokal yang sama dengan DB **tidak** memadai.

## 3. Perintah
```
cd backend
npm run db:anchor                          # tulis jangkar (utama + cermin)
npm run db:verify-anchor                   # verifikasi: rantai, cocok DB, cermin, basi; exit 1 bila ada masalah
npm run db:verify-anchor -- --restore      # mode restore (lihat §4)
npm run db:check                           # integritas internal (rantai audit, FK, berkas, ledger)
```
Pantau: jalankan `db:verify-anchor` terjadwal (mis. tiap jam) dan alarm bila exit ≠ 0 → SOP Respons Insiden Keamanan (DRAFT).

## 4. Verifikasi setelah restore
Restore dari backup selalu "memundurkan" rantai audit ke titik backup, sehingga jangkar yang dibuat **setelah** titik itu menunjuk entri yang tidak ada. Mode restore membedakan ini dari perusakan:
- Jangkar dengan `headSeq` > kepala rantai terpulihkan → dilaporkan sebagai **jendela kehilangan data yang diketahui** (`restoreWindow: {anchorsAfterRestorePoint, fromSeq, toSeq}` + peringatan), **bukan** galat.
- Semua jangkar sampai kepala rantai terpulihkan tetap harus cocok persis; ketidakcocokan = galat (`AUDIT_REWRITTEN`).
- `npm run db:restore` menjalankan ini otomatis dan juga mencocokkan kepala audit dengan manifest backup ber-MAC.
- Dicatat dalam laporan insiden: rentang `seq` yang hilang dan perkiraan waktu.

## 5. Bukti eksekusi (2026-12-03)
- Restore drill: pemotongan ekor **lolos** verifikasi internal (keterbatasan nyata) tetapi **terdeteksi** jangkar; jangkar yang dimanipulasi terdeteksi.
- `DP-ANCHOR`: lokasi di dalam direktori DB ditolak; cermin = utama ditolak; berkas hilang → `ANCHOR_FILE_MISSING`; jangkar berumur 3 jam dengan batas 60 menit → `ANCHOR_STALE`; cermin dikosongkan → `MIRROR_MISMATCH` dan penulisan jangkar ditolak; DB versi lama tanpa mode restore → `AUDIT_ENTRY_MISSING`, dengan mode restore → ok + `anchorsAfterRestorePoint = 1`.
- Smoke CLI: `anchor` → `verify-anchor` ok; cermin dipotong → `MIRROR_MISMATCH` (exit 1); `restore` → jendela restore `seq 9–10` terdeteksi.

## 6. Keterbatasan
- Jangkar hanya membuktikan kondisi rantai pada waktu jangkar; perubahan di antara dua jangkar pada entri yang belum dijangkarkan hanya terdeteksi oleh rantai internal.
- Jam sistem dipakai untuk stempel waktu jangkar (bukan layanan timestamp tepercaya/RFC 3161).
- Penjadwal dalam proses berhenti bila server berhenti — itu sebabnya `ANCHOR_STALE` dan verifikasi terjadwal dari luar diperlukan.
