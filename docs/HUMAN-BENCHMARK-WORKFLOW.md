# Workflow Benchmark Berlabel Manusia

> **Status data: TIDAK ADA dataset lapangan berlabel manusia.** Workflow sudah diimplementasikan dan diuji dengan data **sintetis** (uji teknis). **Tidak ada angka akurasi yang dapat dikutip** untuk sistem ini sampai dataset `field` dikumpulkan, dilabeli dua reviewer independen, dibekukan, dan dievaluasi. Kriteria sampel minimum, definisi label, dan ambang penerimaan adalah **DRAFT** sampai disetujui pemilik program.

Implementasi: `backend/src/benchmark.ts`, migrasi `005_benchmark.sql`. Bukti uji: `backend/tests/governance.test.ts` → `BENCH-METRICS`, `BENCH-WORKFLOW`.

## 1. Prinsip
- **Sintetis vs lapangan.** `source = "synthetic"` hanya untuk uji teknis; setiap hasil evaluasi diberi label validitas *"UJI TEKNIS SAJA — … TIDAK boleh dikutip sebagai akurasi lapangan"*. Hanya `source = "field"` yang dapat menjadi bukti validasi lapangan; bila N < 30, hasil ditandai *"TIDAK memadai untuk klaim akurasi; hanya deskriptif"*.
- **Label = penilaian manusia**, bukan keluaran sistem. Pelabel **buta** terhadap keluaran sistem/AI dan label reviewer lain.
- **Independensi**: label primer dan sekunder oleh orang berbeda; adjudikasi oleh orang ketiga berperan ≥ Admin Provinsi; tidak ada yang melabeli laporan miliknya sendiri; satu orang satu label per item.
- **Tidak dapat diubah**: label, item, dan run append-only (trigger DB); dataset yang dibekukan terkunci dan di-hash; perubahan = versi baru.
- **Tidak ada angka karangan**: metrik dihitung dari label tersimpan; pembagian dengan nol → `null`.

## 2. Label (DRAFT — definisi operasional perlu disetujui)
| Field | Nilai | Arti (usulan) |
|---|---|---|
| `riskLevel` | `low` / `medium` / `high` | Penilaian reviewer atas risiko laporan tidak sesuai kenyataan / tidak layak reward, **berdasarkan laporan & bukti saja** |
| `evidenceSufficient` | `true` / `false` | Bukti cukup untuk mendukung klaim aktivitas |
| `notes` | teks ≤1000 | Alasan singkat (tanpa data pribadi) |

Kesepakatan = primer dan sekunder sama pada **kedua** field; selain itu perlu adjudikasi.

## 3. Alur
| Langkah | Siapa | API | Aturan |
|---|---|---|---|
| 1. Impor | Super Admin | `POST /ipit/benchmark/datasets` `{name, source, reportIds[], notes}` | Laporan harus sudah dinilai sistem; snapshot keluaran sistem (risk level/skor/bendera/rekomendasi AI) disimpan saat impor → evaluasi dapat direproduksi |
| 2. Label primer | Reviewer dalam cakupan wilayah | `GET …/datasets/{id}/tasks` → `POST /ipit/benchmark/items/{id}/labels {round:"primary", …}` | Tugas tidak memuat keluaran sistem |
| 3. Verifikasi sekunder | Reviewer **lain** | sama, `round:"secondary"` | Reviewer primer tidak mendapat tugas sekunder; ditolak `NOT_INDEPENDENT` |
| 4. Resolusi perbedaan | Admin Provinsi / Super Admin, bukan A/B | `round:"adjudication"` | Hanya untuk item yang berbeda |
| 5. Pembekuan | Super Admin | `POST …/datasets/{id}/freeze` | Semua item berlabel final; SHA-256 isi kanonik dicatat |
| 6. Versi dataset | Super Admin | `POST …/datasets/{id}/versions {addReportIds[]}` | Salinan item + label dari versi beku; item baru perlu dilabeli |
| 7. Evaluasi | Super Admin | `POST …/datasets/{id}/runs` | Hanya dataset beku; hash diverifikasi ulang (`DATASET_TAMPERED` bila berbeda); hasil append-only di `benchmark_runs` |

Semua langkah tercatat di jejak audit (`benchmark.import/label/freeze/new_version/evaluate`).

## 4. Metrik (`computeMetrics`)
- **N**, jumlah ber-prediksi, tanpa prediksi.
- **Akurasi** multi-kelas (risk level sistem vs label final manusia).
- **Matriks kebingungan** 3×3 (baris = label manusia, kolom = prediksi sistem).
- **Presisi/recall per kelas**, TP/FP/FN per kelas.
- **Biner "risiko tinggi"** (positif = `high`): TP, FP, FN, TN, presisi, recall, false-positive rate, false-negative rate.
- **Kesepakatan antar-penilai**: persentase kesepakatan & Cohen's κ (primer vs sekunder).
- Diverifikasi terhadap perhitungan tangan di `BENCH-METRICS` (mis. akurasi 0,6; presisi/recall biner 0,5; κ 0,3333).

Sistem yang dievaluasi saat ini: `evidence-risk-level@snapshot` (risk level pipeline bukti deterministik). Rekomendasi AI tersimpan di snapshot untuk analisis lanjutan, tetapi belum dihitung sebagai prediksi terpisah.

## 5. Rencana pengumpulan data lapangan (DRAFT)
1. Pemilik program menetapkan: ukuran sampel minimum (usulan ≥ 100 laporan, ≥ 30 per kelas risiko bila memungkinkan), stratifikasi wilayah/tipe aktivitas, definisi label final, dan ambang penerimaan per metrik.
2. Laporan diambil dari pilot dengan **persetujuan** `data_collection` yang berlaku; pelabel terlatih dengan panduan label tertulis.
3. Ukur kesepakatan antar-penilai dahulu (κ). Bila rendah, perbaiki panduan sebelum mengevaluasi sistem.
4. Hasil dilaporkan dengan N, label validitas, dan run ID; tidak boleh dibulatkan menjadi klaim umum.

## 6. Status saat ini
| Item | Status |
|---|---|
| Workflow (impor → label → verifikasi → adjudikasi → beku → versi → evaluasi) | Diimplementasikan; diuji sintetis (5 tes lulus) |
| Dataset lapangan berlabel manusia | **Tidak ada** |
| Angka akurasi lapangan | **Tidak tersedia** |
| UI frontend untuk pelabelan | **Tidak ada** (hanya API) |
