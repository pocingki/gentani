# BACKUP, RESTORE & AUDIT-ANCHOR VALIDATION

> **Diperbarui 2026-12-03:** isi dokumen ini dapat sudah usang. Status terkini ada di [`PILOT-BLOCKER-CLOSURE-REPORT.md`](PILOT-BLOCKER-CLOSURE-REPORT.md).

Dijalankan pada **satu mesin sandbox, data sintetis, disk lokal** (`npm run db:restore-drill`, dan tes `anchor.test.ts` yang memanggilnya sebagai proses nyata). Ini membuktikan **mekanisme** berfungsi; **bukan** pemulihan di lingkungan sasaran/produksi, bukan uji pada volume data besar, bukan uji waktu pemulihan (RTO) atau titik pemulihan (RPO).

## 1. Latihan backup → restore (hasil nyata, 12/12 lulus)
Instansi A (DB berkas SQLite + `LocalFileStore` di disk) diisi lewat alur domain nyata: 3 petani/lahan, 3 laporan, 4 lampiran foto, pengiriman, pipeline bukti, persetujuan laporan oleh reviewer + persetujuan reward (36 entri audit). Lalu: jangkar audit → backup `VACUUM INTO` saat A masih terbuka → salin folder berkas → buka salinan sebagai instansi B **terpisah**.

| Pemeriksaan | Hasil |
|---|---|
| A sehat sebelum backup (4 lampiran, 36 entri audit) | PASS |
| Backup dibuat; menolak menimpa berkas yang ada | PASS |
| B: `integrity_check`, `foreign_key_check`, rantai audit, hash berkas, ledger | PASS |
| B: jumlah baris **semua 22 tabel** sama dengan A | PASS (tanpa selisih) |
| B: kepala rantai audit identik (seq 36 + hash) | PASS |
| B: hash 4/4 berkas unggahan cocok | PASS |
| B: jangkar audit yang dibuat sebelum backup cocok | PASS |
| B: ledger approved dan keputusan manusia terpulihkan | PASS |
| Negatif: berkas diubah → terdeteksi | PASS |
| Negatif: ekor audit dihapus → **verifikasi internal tetap melaporkan "utuh"** (keterbatasan nyata) | PASS (perilaku terdokumentasi) |
| Negatif: jangkar eksternal **mendeteksi** pemotongan itu | PASS |
| Negatif: jangkar dimanipulasi → terdeteksi lewat rantai berkas jangkar | PASS |

Konsistensi relasional dicakup oleh `foreign_key_check` + pemeriksaan reversal ledger; **tidak** ada pemeriksaan semantik lain (mis. kecocokan jumlah reward dengan aturan) selain tes domain.

## 2. Jangkar audit (`src/anchor.ts`, `npm run db:anchor` / `db:verify-anchor`)
**Dibuat di fase ini.** Setiap jangkar = `{at, headSeq, headHash, entries, prevAnchor, anchor}` yang dirantai hash dalam berkas JSONL (append-only secara konvensi). `verifyAnchors` memeriksa: (a) rantai berkas jangkar, (b) baris audit pada `headSeq` masih ada dan hash-nya sama, (c) kepala rantai saat ini tidak lebih pendek dari jangkar terakhir. `writeAnchor` menolak menjangkarkan rantai yang sudah rusak.

### Apa yang dicegah dan apa yang tidak
- Mendeteksi **pemotongan ekor** dan **penulisan ulang** entri yang sudah dijangkarkan, yang lolos dari verifikasi internal.
- **TIDAK tamper-proof.** Jangkar hanya berarti bila berkas disalin **ke luar host** secara berkala ke penyimpanan yang tidak dapat diubah oleh operator/penyerang host (object-lock/WORM, sistem pihak lain, atau dikirim ke pihak ketiga yang menyimpannya). Berkas lokal bisa diubah bersama DB oleh pihak yang menguasai host.
- Entri yang dibuat **setelah** jangkar terakhir tidak terlindungi sampai jangkar berikutnya; frekuensi jangkar = jendela risiko.
- Setelah restore dari backup lama, jangkar yang lebih baru akan melaporkan "kepala lebih pendek / entri tidak ada": itu **benar** (ada data hilang sejak backup) dan harus ditangani sebagai insiden kehilangan data, bukan diabaikan.
- Belum ada otomatisasi: **tidak ada penjadwal dan tidak ada pengiriman otomatis ke penyimpanan eksternal.** Itu harus dipasang operator (cron + unggah ke penyimpanan immutable) — **belum dilakukan**.

### Desain minimal yang aman untuk pilot
1. Cron setiap jam: `npm run db:anchor -- /var/lib/ipit/anchors/audit.jsonl`, lalu unggah **baris baru** ke bucket object-lock (retensi ≥ masa pilot) atau kirim ke alamat/sistem yang dikelola pihak lain.
2. Harian: `npm run db:verify-anchor -- <salinan jangkar dari penyimpanan eksternal>` (bukan salinan lokal) + `npm run db:check`; alarm bila exit ≠ 0.
3. Setelah setiap backup: simpan `headSeq/headHash` bersama backup.
4. Simpan `NIK_ENC_KEY` dan `HMAC_KEY` terpisah dari backup; tanpa kunci, NIK terenkripsi tidak dapat dipulihkan.

## 3. Risiko tersisa
| Risiko | Catatan |
|---|---|
| Backup & berkas bukti **tidak dienkripsi** oleh aplikasi | gunakan enkripsi disk/penyimpanan; DB berisi nama, telepon, alamat dalam bentuk terbaca |
| Salinan folder berkas dan DB tidak atomik | backup DB konsisten, tetapi berkas disalin terpisah; berkas yang diunggah di antaranya dapat tidak sinkron → `db:check` melaporkan `missingFile` |
| Restore belum diuji di host target, di bawah beban, atau dengan data besar | wajib sebelum pilot |
| Tidak ada otomatisasi backup/jangkar/monitor | operasional, belum ada |
| Rollback migrasi (`db:rollback`) destruktif | hanya untuk lingkungan terencana, selalu setelah backup |
