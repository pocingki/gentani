# Audit Keamanan Retensi — 2026-12-04

> Tidak ada purge yang dijalankan pada data nyata. Semua bukti berasal dari tes otomatis dengan data **sintetis**: penyimpanan terenkripsi di disk sementara (`retention-safety.test.ts`) dan penyimpanan in-memory (`governance-closure.test.ts`, `dataprotection.test.ts`).

## Ringkasan syarat

| Syarat | Status | Bukti |
|---|---|---|
| Tidak ada penghapusan tanpa masa retensi yang dikonfigurasi | ✅ (diperbarui 2026-12-05) Foto lahan, bukti consent, dokumen pendaftaran, lampiran aktivitas: masa dari `RETENTION_*_DAYS` env yang diisi operator; kosong = tidak pernah di-purge. Tidak ada job terjadwal; purge hanya lewat `retention --execute` manual. | RET-FILES, RET-ATTACH |
| Legal hold tidak dapat dilewati | ✅ Dikecualikan di rencana **dan** diperiksa ulang per baris di dalam transaksi (**diperbaiki**, lihat R-1). Hold tidak dapat dihapus (trigger), hanya dilepas dengan alasan + audit. | RS-RACE, RET-FILES |
| Dry-run menghasilkan inventaris akurat | ✅ `retention-report` = rencana = hasil eksekusi; dry-run tidak mengubah data. | RS-INVENTORY |
| Penghapusan memiliki audit trail | ✅ `retention.purge` (ID yang **benar-benar** di-purge, jumlah yang dilewati sejak rencana), `retention.file_delete_failed`, tabel `retention_runs`. | RS-RACE, DP-RETENTION |
| Kegagalan audit/DB tidak menyebabkan purge tak terkendali | ✅ Audit ditulis di dalam transaksi purge. Audit gagal → rollback dan tidak ada berkas dihapus (berkas dihapus hanya setelah commit). | RS-AUDITFAIL |
| Tidak ada berkas/metadata orphan | ✅ (**diperbaiki**, R-2 & R-3) Objek dihapus hanya untuk baris yang benar-benar berubah. Kegagalan hapus terdeteksi `db:check` (`purgedButPresent`) dan dicoba ulang otomatis pada run berikutnya. | RS-ORPHAN |
| Retensi saat emergency stop | ✅ `--execute` ditolak | ES-RETENTION, ES-CLI |
| Register & hold bertahan backup/restore | ✅ Termasuk trigger append-only | RS-BACKUP |

## Temuan & perbaikan

| ID | Severity | Temuan | Perbaikan | Tes |
|---|---|---|---|---|
| R-1 | **Tinggi** | Rencana dihitung di luar transaksi lalu dieksekusi per ID tanpa memeriksa ulang syarat. Legal hold (atau banding/reward pending) yang muncul di antara rencana dan eksekusi diabaikan. | UPDATE per baris memuat ulang syarat (`NOT_HELD`, laporan final, tanpa banding terbuka) di dalam `BEGIN IMMEDIATE`. | RS-RACE (gagal di kode lama) |
| R-2 | **Tinggi** | Objek berkas dihapus untuk **semua** ID di rencana, walaupun UPDATE metadata mengubah 0 baris (sudah purged / tidak lagi memenuhi syarat). Berkas bisa hilang sementara metadatanya masih "hidup". | Hanya baris dengan `changes = 1` yang objeknya dihapus. Audit mencatat ID aktual. | RS-RACE |
| R-3 | Sedang | Kegagalan hapus berkas hanya dicatat; tidak ada deteksi atau coba ulang, sehingga objek tertinggal permanen. | `checkIntegrity` melaporkan `purgedButPresent`; setiap `--execute` mencoba ulang semua objek ber-metadata purged (hapus idempoten). | RS-ORPHAN |
| R-4 | Rendah | Audit eksekusi mencantumkan ID **rencana**, bukan ID yang benar-benar di-purge. | Dicatat `fileIds`/`attachmentIds` aktual + `skippedSincePlan`. | RS-RACE |

## Yang tidak ditetapkan sistem

- Angka masa retensi dan kebijakan legal hold ditetapkan operator sesuai kebijakan yang berlaku. Sistem tidak menetapkan angka.
- Retensi dihitung sejak unggah untuk foto lahan, bukti consent, dan dokumen pendaftaran. Bila pemilik program menetapkan titik mulai lain (mis. sejak pencabutan persetujuan), implementasi perlu disesuaikan lewat perubahan kode dan tes.
- Hasil AI, sesi, dan kunci idempotensi memakai `RETENTION_*_DAYS` env (data teknis, bukan berkas bukti). Nilai produksinya ditetapkan operator.

## Belum divalidasi

- Purge pada penyimpanan produksi atau staging sungguhan.
- Perilaku hapus pada sistem berkas jaringan atau objek (hanya disk lokal yang diuji).
- Kinerja pada volume besar.
