# Perbaikan P1 — Audit 2026-12-06

Acuan: `docs/AUDIT-MENYELURUH-2026-12-06.md` (OPS-01..04 + uji perangkat lapangan).
Basis kode: `10de4c6`. Perubahan kode **belum dideploy** ke produksi. Satu-satunya tindakan langsung di VPS: pembersihan disk P1.1 (diminta eksplisit).

Status: **PASS** = sudah diuji dan berfungsi · **PASS (mock)** = logika terbukti dengan endpoint/remote tiruan · **NOT TESTED** = belum diuji di lingkungan nyata.

## P1.1 — Disk VPS

| Item | Hasil |
|---|---|
| Penyebab | Volume data terenkripsi `/var/lib/ipit-vault.img` ± 34 GB (data persisten, **tidak disentuh**), 21 image IPIT (10 rilis), cache build 6,1 GB. Tidak ada volume Docker. |
| Alat | `deploy/scripts/cleanup.sh`: bawaan dry-run; `--apply` hanya menghapus image rilis lama yang tidak dipakai, image tanpa tag, dan cache build di atas batas. Rilis aktif, rilis rollback, dan 3 rilis terbaru selalu dilindungi. Tidak memakai `docker system prune`, tidak menyentuh volume. |
| Dijalankan di VPS | Dry-run dulu, lalu `--apply` (2026-12-06 15:14 WIB). Dihapus 15 image rilis lama dan cache build. |
| Sebelum → sesudah | **86% (sisa 8,0 GB) → 79% (sisa 12,3 GB)**. Image 23 → 9; cache build 6,1 → 3,0 GB. |
| Dampak | Health API 200 dan halaman login 200 sebelum dan sesudah; 3 kontainer tetap *healthy*; 12 backup tetap ada; image rollback `732b6363c999` tetap ada. Tidak ada downtime yang terdeteksi. |
| Berkala | Belum otomatis (sengaja: perlu kontrol). Monitor kini memberi alarm `disk:/` ≥ 80% dengan petunjuk menjalankan `cleanup.sh`. Prosedur ada di `docs/STAGING-DEPLOYMENT-RUNBOOK.md` §5b. |
| Catatan | Cache build tersisa 3,0 GB (di atas target 2 GB); sebagian cache masih direferensikan build terakhir. Disk masih **79%**, tepat di bawah ambang peringatan 80%, karena volume data 34 GB adalah porsi terbesar. Perlu rencana kapasitas: memperbesar disk atau memindahkan backup ke luar host. |

## P1.2 — Monitoring & alert

| Item | Hasil |
|---|---|
| Kode | `deploy/scripts/alert.sh` (send/test/status): dedup per pemeriksaan, cooldown `IPIT_ALERT_COOLDOWN_MIN`, eskalasi segera, notifikasi PULIH, status pengiriman `last-delivery.json`, gagal kirim dicoba lagi tanpa menghentikan monitor. Format generic (Slack/Discord/Google Chat/n8n) atau Telegram. URL webhook dikirim ke curl lewat stdin, tidak pernah tercatat di log. |
| Pemeriksaan baru | Disk `/` + root Docker diperiksa eksplisit, satu alarm per filesystem (sebelumnya hanya path data/backup/jangkar; di VPS ini jangkar kebetulan berada di filesystem root), salinan luar host (`backup-offsite`), unit `ipit-backup`/`ipit-tls-renew` gagal. `OnFailure=ipit-alert@%n.service` mengirim alarm seketika bila backup atau perpanjangan TLS gagal. |
| Tes otomatis | `DEPLOY-ALERT` (backend, webhook tiruan lokal): terkirim, dedup, eskalasi, PULIH, gagal kirim + coba ulang, format Telegram, token tidak bocor → **PASS (mock)**. |
| Uji sandbox VPS | `monitor.sh` sungguhan + webhook tiruan lokal di VPS: 2 alarm nyata (`disk:/` 86%, `backup-offsite`) terkirim; jalan kedua tidak mengirim ulang; `alert.sh test` terkirim; token tidak ada di output/state → **PASS (mock)**. |
| Produksi | **NOT TESTED / belum aktif.** `IPIT_ALERT_WEBHOOK_URL` di produksi masih kosong, dan skrip baru belum dideploy. |

## P1.3 — Backup luar host & restore

| Item | Hasil |
|---|---|
| Kode | `deploy/scripts/offsite.sh` (push/prune/list/fetch). Dua mode: object storage S3-kompatibel (image `rclone/rclone:1.68.2`, kredensial hanya di berkas 0600) atau rsync ke host lain. Setelah unggah, isi **diverifikasi** (rclone: unduh ulang dan bandingkan per byte; rsync: `--checksum --dry-run`). Status ditulis ke `backup-status.json` dan dipantau monitor. |
| Integrasi | `backup.sh`: `sha256sum -c` lokal → push terverifikasi → baru pemangkasan. Push gagal → exit≠0 → alarm; backup lokal tetap ada; pemangkasan lokal dan luar host **ditunda**. |
| Retensi | Lokal: tetap (≥ 7 hari, 7 terbaru selalu disisakan). Luar host: `IPIT_BACKUP_REMOTE_KEEP_DAYS` (≥ 7), 7 terbaru selalu disisakan, hanya setelah push terverifikasi. |
| Restore | `offsite.sh fetch` → direktori kosong + cek SHA256SUMS; menolak tujuan di dalam data/backup produksi → `restore-to-new-host.sh` (sudah ada, menolak target yang berisi data). Runbook §6 diperbarui. |
| Uji sandbox VPS (backup **sintetis**, remote **tiruan** lokal) | rsync: push + verifikasi, status ok/failed, retensi 10 → 7, checksum rusak ditolak sebelum unggah, prune ditunda setelah gagal, alarm critical saat gagal, fetch + checksum, fetch dari salinan rusak ditolak, fetch ke data produksi ditolak. rclone (image sungguhan, remote type=local): push + verifikasi, isi identik, list, fetch, berkas kredensial bermode longgar ditolak → **23/23 PASS (mock)**. |
| Bug ditemukan saat uji | Verifikasi rsync memakai opsi izin berbeda dari unggahan sehingga selalu "berbeda" → diperbaiki dan diuji ulang. |
| Produksi | **NOT TESTED.** `IPIT_BACKUP_REMOTE` masih kosong; belum ada bucket/host tujuan. |
| Disaster recovery | **NOT TESTED.** Restore lintas host dari salinan luar host belum pernah dilakukan. |

## P1.4 — Tes koneksi AI produksi

| Item | Hasil |
|---|---|
| Kode | "Uji koneksi" kini melaporkan 5 tahap: server terjangkau → API key diterima → model tersedia → permintaan berhasil → jawaban JSON valid. Tahap setelah titik gagal ditandai "belum dapat dipastikan", bukan diklaim. |
| Biaya | Tepat **1 permintaan** (tanpa retry; sebelumnya bisa 3× pada 429/5xx), `max_tokens` ≤ 1024. |
| Log | Event `ai-connection-test`: host, model, tahap gagal, status HTTP, kode galat gateway, `x-request-id`, token terpakai. **Tanpa** API key dan tanpa isi prompt. Audit mencatat hal yang sama. |
| Tiruan vs nyata | Hasil membawa `real`. Bila server memakai penyedia tiruan, UI menampilkan "bukan bukti koneksi ke penyedia sungguhan". |
| Tes | Backend `AI-TEST-DIAG` (transport tiruan: berhasil, jaringan, 401, 402 saldo, 404 model, 503, bukan JSON) → **PASS (mock)**. E2E `zz-pengaturan-ai`: kelima tahap tampil "ok" via penyedia lokal berformat OpenAI → **PASS (mock)**. |
| Permintaan nyata ke Helipod | **NOT TESTED dalam sesi ini.** Kunci Helipod tidak tersedia di lingkungan saya, dan kunci yang pernah ditempel di chat tidak dipakai. Bukti sebelumnya: pemilik menjalankan `npm run ai:helipod` secara lokal dan berhasil. |
| Produksi | **NOT TESTED.** Perlu deploy, lalu Super Admin menekan "Uji koneksi" di kedua kanal. |

## P1.5 — Android nyata

| Item | Hasil |
|---|---|
| Checklist | `docs/REAL-DEVICE-FIELD-TEST-PLAN.md`: D1–D15 + **D16–D22 baru** (izin kamera ditolak, izin lokasi ditolak/GPS mati, akurasi GPS, kamera saat ke latar belakang, survei poligon saat layar mati/muat ulang, simpan lahan + muat ulang, wizard dimuat ulang). Kolom emulasi dan perangkat fisik dipisah. |
| Bug ditemukan (emulasi) | Kamera terputus (track berhenti, mis. Android saat aplikasi ke latar belakang) → tombol Jepret tetap aktif → **bingkai beku terunggah** dengan waktu dan GPS baru. Terbukti: tes gagal di kode lama, 1 unggahan `POST /ipit/farmers/:id/photos` tercatat. |
| Perbaikan | `CameraCapture`: jepret ditolak bila track tidak `live`; event `ended` dan kembali dari latar belakang menutup pratinjau dan meminta buka ulang. |
| Regresi | Unit `camera.test.ts`; E2E `camera-lifecycle.spec.ts` (2 tes × desktop/mobile) → gagal sebelum perbaikan, **PASS** sesudahnya (emulasi Chromium). |
| Perangkat fisik | **NOT TESTED.** Tidak ada perangkat Android di lingkungan ini. |

## Langkah pemilik untuk menyelesaikan P1

1. **Deploy** perubahan ini (`git pull && sudo deploy/scripts/deploy.sh`). Setelah itu pasang unit sekali: `sudo cp deploy/systemd/ipit-alert@.service deploy/systemd/ipit-backup.service deploy/systemd/ipit-tls-renew.service /etc/systemd/system/ && sudo systemctl daemon-reload`.
2. **Webhook**: isi `IPIT_ALERT_WEBHOOK_URL` (dan `IPIT_ALERT_FORMAT=telegram` + `IPIT_ALERT_TELEGRAM_CHAT_ID` bila memakai Telegram) di `/opt/ipit/deploy/env/compose.env`, lalu `sudo deploy/scripts/alert.sh test`.
3. **Offsite**: siapkan bucket atau host tujuan, ikuti runbook §5a, lalu `sudo deploy/scripts/backup.sh --label uji-offsite`.
4. **Restore drill**: `offsite.sh fetch` di host atau VM **terpisah** → `restore-to-new-host.sh` (`docs/CROSS-HOST-BACKUP-RESTORE.md`).
5. **AI**: Pengaturan AI → "Uji koneksi" di kanal Teks dan Gambar; kelima tahap harus "ya".
6. **Android**: jalankan D1–D22 di 2–3 HP Android, catat di Pilot Terkendali.
