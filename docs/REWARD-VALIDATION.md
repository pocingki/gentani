# REWARD & EVIDENCE VALIDATION

> **DEMO POLICY — NOT OFFICIAL PROGRAM POLICY.** Semua aturan reward, nominal, dan ambang pada fixture/seed adalah **contoh demo**, bukan kebijakan resmi program. Aturan demo ditandai `policyLabel` di API dan UI (Ledger).

## Lima nilai terpisah (tidak digabung)
| Nilai | Sumber | Catatan |
|---|---|---|
| Evidence Score | `evidence.ts` (deterministik) | kelengkapan, dokumentasi, relasi, waktu, lokasi, duplikasi |
| Risk Score / level | bendera + poin | tidak berarti "kecurangan"; hanya prioritas tinjauan |
| AI Confidence | keluaran AI | disimpan terpisah; tidak mengubah skor |
| Reward Eligibility | aturan versi + bukti | `eligible / ineligible / needs-review`; deterministik |
| Human Review Decision | reviewer | satu-satunya yang membuat/menyetujui entri ledger |

Tes `validation.test.ts` menegaskan tidak ada "skor gabungan fraud" dan bahwa jumlah reward tidak pernah berasal dari AI (AI dengan `amountIdr` ekstra **ditolak** skema).

## Bahasa
Bendera memakai bahasa netral: "Perlu verifikasi…", "Bukti belum memadai…", bukan tuduhan. `PHOTO_TIME_MISMATCH` secara eksplisit: "bukan bukti pemalsuan". Foto/GPS tidak ada ≠ dihukum: metadata kosong tidak memunculkan bendera waktu.

## Hasil validasi (13 tes di `validation.test.ts`, lulus)
- Parsing EXIF DateTimeOriginal/Digitized; ketidaksesuaian tanggal foto vs laporan (>1 hari) → bendera *medium* netral, **bukan** penolakan otomatis.
- Metadata/GPS kosong tidak dihukum; laporan sah tidak ditandai (false-positive check pada skenario legit yang diuji).
- **False negative yang didokumentasikan:** foto dirotasi/di-crop lolos dari deteksi dHash (tes menyatakan perilaku ini apa adanya).
- Unggah ulang foto sama → `REUSED_PHOTO`.
- Reproduksibilitas: input sama + aturan sama → kelayakan sama; perubahan versi aturan **tidak** mengubah ledger lama.
- Bukti tidak lengkap → *ineligible*; alur koreksi (request-correction → kirim ulang) lengkap; risiko tinggi → ditahan (*hold*) sampai manusia memutuskan.
- Persetujuan serentak dan idempotensi: `security.test.ts` SEC-14 (satu keputusan menang, tidak ada ledger ganda).

## Batas yang harus dipahami
- Ambang `EVIDENCE_CONFIG` (jarak lahan 2000 m, Hamming 6, dsb.) **tidak dikalibrasi dengan data lapangan**.
- Waktu EXIF adalah waktu lokal kamera tanpa zona waktu dan dapat diubah pengguna; hanya sinyal, bukan bukti.
- dHash tidak menangkap rotasi/crop/foto layar.
- Laporan yang ditolak bersifat final; koreksi lewat alur request-correction sebelum penolakan.
- Tidak ada pembayaran nyata: ledger adalah catatan, bukan transfer dana.
