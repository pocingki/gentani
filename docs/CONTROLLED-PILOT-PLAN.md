# Rencana Pilot Terkendali — IPIT

> Status: **DRAFT usulan teknis.** Angka-angka di bawah adalah **usulan untuk dibahas**, bukan keputusan resmi.
> Pilot hanya dimulai bila tahapan pilot (infrastruktur, hasil uji aktual, evidence, sign-off) terpenuhi. Lihat `docs/CONTROLLED-PILOT-EXECUTION.md` dan `docs/PILOT-TEST-PLAN.md`.
>
> **Tidak ada transaksi reward nyata** sampai kebijakan reward disetujui (empat mata, `REWARD-POLICY-GOVERNANCE.md`), mekanisme pembayaran ditetapkan, dan pembayaran uji telah diverifikasi. Selama itu, ledger reward hanya bersifat pencatatan.

## 1. Tahapan

| Tahap | Lingkup (usulan) | Durasi (usulan) | Syarat masuk |
|---|---|---|---|
| T0 Persiapan | Staging drill P1–P13, uji perangkat D1–D15, pelatihan | 2–3 minggu | Preflight tanpa FAIL; tahap staging & MFA PASS |
| T1 Pilot kecil | 1 kabupaten, 3–5 pendamping, 10–15 petani per pendamping (≤ `COMPANION_MAX_ACTIVE_FARMERS`) | 4 minggu | Tahapan pilot PASS; preflight produksi tanpa FAIL |
| T2 Evaluasi | Tinjauan kualitas data, insiden, umpan balik | 1–2 minggu | T1 selesai atau dihentikan |
| T3 Perluasan terbatas | Hanya bila kriteria keluar T1 terpenuhi & disetujui pemilik program | — | Keputusan tertulis pemilik program |

## 2. Kriteria pemilihan peserta (usulan)

- **Pendamping:** sudah terverifikasi, punya Android yang memenuhi matriks uji, bersedia mengikuti pelatihan dan pelaporan harian.
- **Petani:** sukarela, menerima penjelasan dan memberi persetujuan sesuai teks pemberitahuan persetujuan (`CONSENT_NOTICE_VERSION`), berada di wilayah dengan cakupan seluler minimal (dicatat).
- **Reviewer:** minimal 2 orang agar prinsip empat mata berlaku.

## 3. Pelatihan

- Materi SOP-01, 02, 03, 05, 07 (setelah SOP final).
- Praktik langsung: login, petani, lahan/poligon, laporan, foto, mode offline, emergency stop.
- Pelatihan perlindungan data: NIK, foto, persetujuan.
- Uji pemahaman sederhana sebelum akun pilot diaktifkan.

## 4. Persetujuan

- Teks persetujuan versi final dibacakan dan dijelaskan.
- Bukti persetujuan diunggah.
- Penolakan atau pencabutan dihormati dan dicatat.
- Tidak ada pengumpulan data sebelum persetujuan tercatat. Produksi mewajibkan ini (`REQUIRE_CONSENT`).

## 5. Pendampingan & tinjauan kualitas data

- **Harian:** reviewer meninjau antrean (target ≤ 2 hari kerja, usulan). Laporan tanpa foto atau dengan akurasi GPS rendah ditandai.
- **Mingguan:** sampel 10% laporan diverifikasi ulang (usulan).
- **Metrik yang dicatat:** % laporan dikembalikan untuk koreksi, duplikasi, konflik sinkron, waktu tinjau.

## 6. Penanganan insiden

- Mengikuti SOP-12 (setelah SOP final) dan `docs/PRODUCTION-ENVIRONMENT-DRILL.md` P12/P13.
- Langkah pertama untuk insiden data: `ops:emergency-stop on`.
- Semua insiden dicatat beserta waktu deteksi dan pemulihan.

## 7. Umpan balik

- Formulir umpan balik mingguan pendamping dan reviewer.
- Sesi retrospektif di akhir T1.
- Galat dicatat dengan rujukan perangkat dan ID laporan.

## 8. Kondisi berhenti (stop conditions) — usulan

Pilot dihentikan sementara (emergency stop dan evaluasi) bila:
1. ada dugaan kebocoran data pribadi atau kunci;
2. rantai audit atau integritas DB gagal (`db:check`);
3. backup harian gagal 2 hari berturut-turut;
4. lebih dari 20% laporan dalam seminggu hilang, ganda, atau tidak tersinkron;
5. ada transaksi reward nyata yang terjadi tanpa kebijakan reward yang disetujui dan mekanisme pembayaran yang ditetapkan;
6. pemilik program meminta penghentian.

## 9. Kriteria keluar T1 (usulan)

- Tidak ada insiden data pribadi.
- Integritas dan audit utuh selama pilot.
- Restore staging dari backup pilot berhasil.
- ≥ 90% laporan tersinkron tanpa intervensi manual.
- Semua butir D1–D15 punya hasil lapangan.
- Umpan balik dirangkum dan perbaikan prioritas tinggi selesai.

## 10. Evaluasi sebelum perluasan

Laporan evaluasi T2 berisi metrik di atas, insiden, keputusan tertunda, dan rekomendasi. Perluasan memerlukan keputusan tertulis pemilik program yang dicatat di register sebagai butir baru.
