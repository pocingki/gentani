# HUMAN-ADJUDICATED AI BENCHMARK — STATUS

> **Diperbarui 2026-12-03:** isi dokumen ini dapat sudah usang. Status terkini ada di [`PILOT-BLOCKER-CLOSURE-REPORT.md`](PILOT-BLOCKER-CLOSURE-REPORT.md).

## Status: **NOT READY**
Tidak ada satu pun sampel berlabel manusia. Kami tidak mengarang label.

## Yang tersedia
- `backend/eval/benchmark.template.json` (format `ipit-ai-benchmark/1`): 16 sampel **input** sintetis (2 per kategori) untuk: report understanding, activity classification, evidence consistency, duplicate evidence, GPS/time mismatch, ambiguous activity, incomplete evidence, false-positive risk flags. Teks ditulis pembuat fixture; **semua field label (`expectedClassification`, `expectedRiskCategory`, `humanReviewedOutcome`, `labelSource`, `reviewerId`, `reviewedAt`) kosong**, begitu pula `aiOutput`/`aiConfidence`.
- `npm run benchmark:status`: menilai kesiapan. Sampel dihitung hanya bila `labelSource="human"` + `reviewerId` + `humanReviewedOutcome` + minimal satu label ekspektasi. Ambang kesiapan 30 sampel per kategori **ditetapkan skrip ini sebagai syarat minimum minimal, bukan standar statistik**. Output saat ini: `NOT READY` untuk semua 8 kategori (0/30).
- Pekerjaan reviewer: isi label, set `labelSource: "human"`, `reviewerId`, `reviewedAt`; untuk kategori yang membutuhkan bukti (duplikat, GPS/waktu), lampirkan berkas bukti yang sah lewat `evidenceRefs` — **sampel duplikat/waktu/GPS di template belum memiliki bukti terlampir, jadi belum dapat dijalankan sebagai uji bukti**.
- Dua reviewer independen per sampel dan pencatatan kesepakatan antar-penilai sangat disarankan; belum ada alat/kolom khusus untuk itu.

## Yang TIDAK dilakukan
Tidak ada akurasi, presisi, recall, atau kalibrasi confidence yang dihitung.
