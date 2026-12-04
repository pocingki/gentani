# Rencana Uji Controlled Pilot (pilot-plan/1 (2026-12-04))

> Dibangkitkan dari `backend/src/pilot-plan.ts` (`npm run pilot:plan-doc`). Jangan diedit manual; tes memeriksa sinkronisasi.
> Status tidak ada di dokumen ini: status dihitung dari evidence di **Dashboard → Uji Lapangan → Pilot Terkendali** / `npm run pilot:status`.

Aturan PASS (semua uji): evidence terakhir = PASS, lingkungan nyata (staging/field; local/ci tidak pernah dihitung), syarat bukti di kolom *Syarat* terpenuhi, dan diterima verifikator pihak kedua (super admin / admin provinsi, bukan pencatat).

## Tahap 1 — Kesiapan infrastruktur

Server, enkripsi disk, kunci, host kedua, DNS, perangkat uji.

Prasyarat: —

| ID | Uji | Langkah / pemeriksaan | Hasil yang diharapkan | Syarat bukti | Rujukan |
|---|---|---|---|---|---|
| S-01 | Kebutuhan server | Server Linux x86_64 staging dengan Docker Engine ≥ 24, Compose v2, NTP, port 80/443 saja.<br>docker version<br>docker compose version<br>timedatectl (NTP synchronized)<br>port terbuka hanya 80/443 | Semua alat ada; `deploy/scripts/preflight.sh --host-only` tanpa FAIL alat/NTP. | lingkungan: staging; bukti ≥ 1 (lampiran/rujukan SHA-256); pencatat: super_admin, provincial_admin | docs/STAGING-DEPLOYMENT-CHECKLIST.md S-01 |
| S-04 | Enkripsi disk (atestasi) | Volume data & backup terenkripsi (LUKS/penyedia).<br>lsblk -f / cryptsetup status / konsol penyedia<br>VOLUME_ENCRYPTION_ATTESTED=true hanya setelah bukti | Bukti enkripsi untuk IPIT_DATA_ROOT & IPIT_BACKUP_ROOT; baru setelahnya VOLUME_ENCRYPTION_ATTESTED=true. | lingkungan: staging; bukti ≥ 1 (lampiran/rujukan SHA-256); pencatat: super_admin, provincial_admin | docs/STAGING-DEPLOYMENT-CHECKLIST.md S-04 |
| S-05 | Rahasia & kustodi kunci | Kunci staging dibuat di host, disimpan ≥ 2 kustodian, tidak di repo/env/image/backup.<br>deploy/scripts/generate-secrets.sh<br>deploy/scripts/keys-fingerprint.sh<br>berita acara kustodi (tanpa nilai kunci) | generate-secrets.sh sukses; izin 0440; sidik jari kunci dicatat (bukan kunci). | lingkungan: staging; bukti ≥ 1 (lampiran/rujukan SHA-256); pencatat: super_admin, provincial_admin | docs/STAGING-DEPLOYMENT-CHECKLIST.md S-05 |
| INF-01 | Host kedua untuk backup & restore | Host terpisah (bukan VM/disk yang sama) untuk salinan backup & drill restore lintas host.<br>IPIT_BACKUP_REMOTE terisi<br>rsync uji berhasil | Host target dapat dijangkau dari host sumber (rsync) dan kosong untuk restore. | lingkungan: staging; bukti ≥ 1 (lampiran/rujukan SHA-256); pencatat: super_admin, provincial_admin | docs/CROSS-HOST-BACKUP-RESTORE.md |
| INF-02 | DNS & domain staging | Dua host (app & API) satu site, mengarah ke server staging.<br>dig <app><br>dig <api> | dig A/AAAA kedua domain = IP server; tidak ada placeholder .invalid di env. | lingkungan: staging; bukti ≥ 1 (lampiran/rujukan SHA-256); pencatat: super_admin, provincial_admin | docs/STAGING-DEPLOYMENT-RUNBOOK.md §0 |
| INF-03 | Perangkat uji tersedia | ≥ 2 ponsel Android (HP-01 kelas bawah, HP-02 menengah) + aplikasi autentikator.<br>Laporan Diagnostik Perangkat per ponsel | Model/OS/browser tercatat; jam otomatis aktif. | lingkungan: field/staging; bukti ≥ 1 (lampiran/rujukan SHA-256); perangkat wajib; diagnostik Android nyata: android; pencatat: super_admin, provincial_admin | docs/ANDROID-FIELD-VALIDATION.md §0 |

## Tahap 2 — Deployment staging

Docker, Nginx/TLS, migrasi, login/sesi/RBAC/CSRF, preflight, pemantauan, emergency stop, rollback.

Prasyarat: tahap 1.

| ID | Uji | Langkah / pemeriksaan | Hasil yang diharapkan | Syarat bukti | Rujukan |
|---|---|---|---|---|---|
| S-02 | Build & instalasi (Docker) | Image backend/frontend dibangun dari commit bersih dan dijalankan Compose.<br>deploy/scripts/build.sh<br>docker compose ps (healthy) | build.sh sukses dengan tag commit; kontainer healthy. | lingkungan: staging; bukti ≥ 1 (lampiran/rujukan SHA-256); pencatat: super_admin, provincial_admin | docs/STAGING-DEPLOYMENT-CHECKLIST.md S-02 |
| S-03 | Reverse proxy, TLS, CORS (Nginx) | Nginx + sertifikat valid; HTTP→HTTPS; CORS hanya origin app.<br>deploy/scripts/tls.sh status<br>curl -I https://<api>/ipit/ready (HSTS)<br>curl -H 'Origin: https://asing' (ditolak) | HTTPS valid; HSTS; origin asing ditolak; host asing ditolak handshake. | lingkungan: staging; bukti ≥ 1 (lampiran/rujukan SHA-256); pencatat: super_admin, provincial_admin | docs/STAGING-DEPLOYMENT-CHECKLIST.md S-03 |
| S-06 | Migrasi, akun, login/sesi, RBAC, CSRF | Migrasi eksplisit tercatat; akun uji; smoke login/sesi/RBAC/CSRF di staging.<br>ipit_cli migrate --status<br>login/logout di browser<br>RBAC: pendamping → /ipit/dashboard/jejak-audit ditolak<br>CSRF: curl mutasi tanpa header → 403 | migrate --status 0 tertunda; login berhasil, logout mencabut sesi; pendamping 403 ke admin; mutasi ber-cookie tanpa header CSRF 403. | lingkungan: staging; bukti ≥ 1 (lampiran/rujukan SHA-256); pencatat: super_admin, provincial_admin | docs/STAGING-DEPLOYMENT-CHECKLIST.md S-06 |
| S-07 | Preflight mode produksi | Preflight di image terpasang.<br>deploy/scripts/preflight.sh | deploy/scripts/preflight.sh tanpa FAIL teknis (ready=false karena keputusan pemilik terbuka = benar). | lingkungan: staging; bukti ≥ 1 (lampiran/rujukan SHA-256); pencatat: super_admin, provincial_admin | docs/STAGING-DEPLOYMENT-RUNBOOK.md §10 |
| S-11 | Pemantauan dasar | monitor.sh via timer; alarm ke webhook.<br>systemctl list-timers ipit-*<br>deploy/scripts/monitor.sh<br>monitor.sh --deep | Baris JSON monitor di journald; alarm uji diterima. | lingkungan: staging; bukti ≥ 1 (lampiran/rujukan SHA-256); pencatat: super_admin, provincial_admin | docs/STAGING-DEPLOYMENT-RUNBOOK.md §9 |
| S-12 | Emergency stop | Aktifkan/nonaktifkan lewat CLI; diverifikasi lewat HTTPS.<br>deploy/scripts/emergency-stop.sh on --reason …<br>emergency-stop.sh off --reason … | on → /ipit/ready emergencyStop=true ≤ 10 dtk, mutasi 503; off → pulih; tercatat di audit. | lingkungan: staging; bukti ≥ 1 (lampiran/rujukan SHA-256); pencatat: super_admin, provincial_admin | docs/STAGING-DEPLOYMENT-RUNBOOK.md §8 |
| S-13 | Rollback | Deploy N → rollback N-1 → deploy N.<br>deploy/scripts/rollback.sh --reason …<br>/var/lib/ipit-deploy/releases.log | Rollback memulihkan rilis sebelumnya, readiness OK, tercatat di releases.log. | lingkungan: staging; bukti ≥ 1 (lampiran/rujukan SHA-256); pencatat: super_admin, provincial_admin | docs/STAGING-DEPLOYMENT-RUNBOOK.md §7 |
| S-14 | Respons insiden (tabletop) | Latihan skenario insiden (kebocoran kredensial, host hilang).<br>notulen tabletop | Notulen tabletop: peran, langkah, waktu, tindak lanjut. | lingkungan: staging; bukti ≥ 1 (lampiran/rujukan SHA-256); pencatat: super_admin, provincial_admin | docs/STAGING-DEPLOYMENT-CHECKLIST.md S-14 |

## Tahap 3 — Kesiapan keputusan governance

DEC-01..18 dihitung dari register governance resmi (proposal + kuorum approver + MFA). Tidak dapat ditandai manual.

Prasyarat: —

Pemeriksaan terhitung: `governance-decisions` (dibaca dari sistem, tidak dapat ditandai manual).

## Tahap 4 — Kesiapan approver & MFA

Approver ditunjuk dengan MFA aktif ≥ kuorum (terhitung) + uji S-15.

Prasyarat: tahap 2.

Pemeriksaan terhitung: `approver-mfa` (dibaca dari sistem, tidak dapat ditandai manual).

| ID | Uji | Langkah / pemeriksaan | Hasil yang diharapkan | Syarat bukti | Rujukan |
|---|---|---|---|---|---|
| S-15 | Persetujuan governance + MFA (data sintetis) | Dua approver uji ditunjuk, MFA aktif, menyetujui keputusan UJI lewat UI.<br>governance:approver-grant (uji)<br>UI Keputusan Pemilik<br>governance:verify ok<br>pencabutan uji | APPROVED & terverifikasi dengan 2 OTP; non-approver 403; penunjukan & keputusan uji dicabut setelahnya. | lingkungan: staging; bukti ≥ 1 (lampiran/rujukan SHA-256); pencatat: super_admin, provincial_admin | docs/STAGING-DEPLOYMENT-CHECKLIST.md S-15 |

## Tahap 5 — Validasi backup & restore

Backup otomatis, restore ke host berbeda, jangkar audit.

Prasyarat: tahap 2.

| ID | Uji | Langkah / pemeriksaan | Hasil yang diharapkan | Syarat bukti | Rujukan |
|---|---|---|---|---|---|
| S-08 | Backup otomatis | backup.sh harian + pra-deploy; salinan ke host lain.<br>deploy/scripts/backup.sh<br>systemctl status ipit-backup.timer | verify-backup ok; SHA256SUMS; backup.meta.json; salinan remote ada; umur ≤ 26 jam. | lingkungan: staging; bukti ≥ 1 (lampiran/rujukan SHA-256); pencatat: super_admin, provincial_admin | docs/STAGING-DEPLOYMENT-RUNBOOK.md §5 |
| S-09 | Restore ke host BERBEDA | restore-to-new-host.sh di host target terpisah dengan kunci dari kustodian.<br>deploy/scripts/restore-to-new-host.sh<br>restore-reports/*.json | Laporan restore ok: integritas, potret tabel, legal hold, sidik jari kunci cocok; rtoSec & dataAgeAtRestoreSec tercatat; pencarian NIK sintetis berfungsi. | lingkungan: staging; bukti ≥ 1 (lampiran/rujukan SHA-256); pencatat: super_admin, provincial_admin | docs/CROSS-HOST-BACKUP-RESTORE.md |
| S-10 | Jangkar audit | Jangkar + cermin di disk/host lain; verify-anchor.<br>ipit_cli verify-anchor<br>monitor.sh --deep | verify-anchor lulus; cermin di lokasi terpisah. | lingkungan: staging; bukti ≥ 1 (lampiran/rujukan SHA-256); pencatat: super_admin, provincial_admin | docs/STAGING-DEPLOYMENT-CHECKLIST.md S-10 |

## Tahap 6 — Validasi autentikator nyata

RA-01..RA-13 dengan aplikasi autentikator di ponsel.

Prasyarat: tahap 2.

| ID | Uji | Langkah / pemeriksaan | Hasil yang diharapkan | Syarat bukti | Rujukan |
|---|---|---|---|---|---|
| RA-01 | Enrollment dengan QR | Mulai pendaftaran MFA di UI staging. | QR + kunci tersembunyi tampil; respons enroll Cache-Control: no-store. | lingkungan: staging; bukti ≥ 1 (lampiran/rujukan SHA-256); perangkat wajib; autentikator + versi wajib; pencatat: super_admin, provincial_admin | docs/REAL-AUTHENTICATOR-VALIDATION.md RA-01 |
| RA-02 | Scan QR oleh aplikasi autentikator | Pindai QR dengan aplikasi #1; kunci manual di aplikasi #2 (ponsel lain). | Akun 'GENTANI IPIT', 6 digit/30 dtk; kedua aplikasi menampilkan kode sama. | lingkungan: staging; bukti ≥ 1 (lampiran/rujukan SHA-256); perangkat wajib; autentikator + versi wajib; pencatat: super_admin, provincial_admin | docs/REAL-AUTHENTICATOR-VALIDATION.md RA-02 |
| RA-03 | OTP valid → aktif | Masukkan kode dari aplikasi. | MFA aktif; 10 kode pemulihan sekali; QR/kunci tidak dapat diambil lagi (enroll → 409). | lingkungan: staging; bukti ≥ 1 (lampiran/rujukan SHA-256); perangkat wajib; autentikator + versi wajib; pencatat: super_admin, provincial_admin | docs/REAL-AUTHENTICATOR-VALIDATION.md RA-03 |
| RA-04 | Approval dengan MFA | Dua approver menyetujui keputusan uji dengan OTP masing-masing. | 1 dari 2 → Disetujui & terverifikasi. | lingkungan: staging; bukti ≥ 1 (lampiran/rujukan SHA-256); perangkat wajib; autentikator + versi wajib; pencatat: super_admin, provincial_admin | docs/REAL-AUTHENTICATOR-VALIDATION.md RA-04 |
| RA-05 | OTP salah & penguncian | OTP salah 1×, lalu 5× berturut-turut. | Ditolak; 5× → MFA_LOCKED 15 menit (kode benar pun ditolak). | lingkungan: staging; bukti ≥ 1 (lampiran/rujukan SHA-256); perangkat wajib; autentikator + versi wajib; pencatat: super_admin, provincial_admin | docs/REAL-AUTHENTICATOR-VALIDATION.md RA-05 |
| RA-06 | OTP replay | Kode yang sama dipakai dua kali dalam jendela yang sama. | Pemakaian kedua ditolak; audit possibleReplay. | lingkungan: staging; bukti ≥ 1 (lampiran/rujukan SHA-256); perangkat wajib; autentikator + versi wajib; pencatat: super_admin, provincial_admin | docs/REAL-AUTHENTICATOR-VALIDATION.md RA-06 |
| RA-07 | Jam perangkat bergeser | Geser jam ponsel +3 menit. | Ditolak; jam otomatis → diterima. | lingkungan: staging; bukti ≥ 1 (lampiran/rujukan SHA-256); perangkat wajib; autentikator + versi wajib; pencatat: super_admin, provincial_admin | docs/REAL-AUTHENTICATOR-VALIDATION.md RA-07 |
| RA-08 | Recovery code | Pulihkan dengan satu kode pemulihan. | Faktor dihapus, sesi lain dicabut, kode sama tidak dapat dipakai ulang. | lingkungan: staging; bukti ≥ 1 (lampiran/rujukan SHA-256); perangkat wajib; autentikator + versi wajib; pencatat: super_admin, provincial_admin | docs/REAL-AUTHENTICATOR-VALIDATION.md RA-08 |
| RA-09 | Recovery hold | Daftar ulang (QR baru) lalu coba setujui. | MFA_RECOVERY_HOLD sampai holdUntil; QR lama tidak berlaku. | lingkungan: staging; bukti ≥ 1 (lampiran/rujukan SHA-256); perangkat wajib; autentikator + versi wajib; pencatat: super_admin, provincial_admin | docs/REAL-AUTHENTICATOR-VALIDATION.md RA-09 |
| RA-10 | Reset MFA resmi | ipit_cli mfa-reset dengan alasan. | Sesi dicabut; audit mfa.reset; masa tahan berlaku; ditolak saat emergency stop. | lingkungan: staging; bukti ≥ 1 (lampiran/rujukan SHA-256); perangkat wajib; autentikator + versi wajib; pencatat: super_admin, provincial_admin | docs/REAL-AUTHENTICATOR-VALIDATION.md RA-10 |
| RA-11 | Session revocation | Login di 2 perangkat, pemulihan di perangkat A. | Perangkat B 401 pada aksi berikutnya. | lingkungan: staging; bukti ≥ 1 (lampiran/rujukan SHA-256); perangkat wajib; autentikator + versi wajib; pencatat: super_admin, provincial_admin | docs/REAL-AUTHENTICATOR-VALIDATION.md RA-11 |
| RA-12 | Non-approver ditolak | Super Admin tak ditunjuk memanggil approve. | 403 NOT_DESIGNATED_APPROVER. | lingkungan: staging; bukti ≥ 1 (lampiran/rujukan SHA-256); perangkat wajib; autentikator + versi wajib; pencatat: super_admin, provincial_admin | docs/REAL-AUTHENTICATOR-VALIDATION.md RA-12 |
| RA-13 | Tanpa kebocoran rahasia | Periksa log backend/nginx & audit selama uji. | Tidak ada kunci TOTP, otpauth://, data:image, kata sandi, OTP, kode pemulihan; rantai audit utuh. | lingkungan: staging; bukti ≥ 1 (lampiran/rujukan SHA-256); perangkat wajib; autentikator + versi wajib; pencatat: super_admin, provincial_admin | docs/REAL-AUTHENTICATOR-VALIDATION.md RA-13 |

## Tahap 7 — Validasi perangkat Android

D1–D15 di ponsel Android fisik.

Prasyarat: tahap 2.

| ID | Uji | Langkah / pemeriksaan | Hasil yang diharapkan | Syarat bukti | Rujukan |
|---|---|---|---|---|---|
| D1 | Browser & OS | Tata letak di ponsel nyata (potret & lanskap).<br>Diagnostik: env.viewport | Tanpa gulir horizontal; target sentuh ≥ 44 px; terbaca tanpa zoom. | lingkungan: field/staging; bukti ≥ 1 (lampiran/rujukan SHA-256); perangkat wajib; diagnostik Android nyata: android; pencatat: super_admin, provincial_admin, reviewer, youth_companion | docs/ANDROID-FIELD-VALIDATION.md D1 |
| D2 | Login & sesi | Login, tutup browser, buka lagi; logout; TTL. | Sesi sesuai TTL; logout mencabut; draf tetap. | lingkungan: field/staging; bukti ≥ 1 (lampiran/rujukan SHA-256); perangkat wajib; pencatat: super_admin, provincial_admin, reviewer, youth_companion | docs/ANDROID-FIELD-VALIDATION.md D2 |
| D3 | Kamera & unggah | Foto langsung dari kamera belakang; > 5 MB; dari galeri.<br>Diagnostik: camera.freshFromCamera=true | Kamera langsung; > 5 MB dikompres/ditolak jelas; progres unggah; hash cocok. | lingkungan: field/staging; bukti ≥ 1 (lampiran/rujukan SHA-256); perangkat wajib; diagnostik Android nyata: android, camera; pencatat: super_admin, provincial_admin, reviewer, youth_companion | docs/ANDROID-FIELD-VALIDATION.md D3 |
| D4 | GPS & izin lokasi | Izin ditolak / luar ruangan / di bawah atap.<br>Diagnostik: geo (sampel GPS NYATA) | Pesan & jalur manual saat ditolak; akurasi median tercatat; peringatan akurasi rendah. | lingkungan: field/staging; bukti ≥ 1 (lampiran/rujukan SHA-256); perangkat wajib; diagnostik Android nyata: android, geo; pencatat: super_admin, provincial_admin, reviewer, youth_companion | docs/ANDROID-FIELD-VALIDATION.md D4 |
| D5 | Poligon & luas | Survei keliling lahan referensi 0,1–1 ha.<br>Diagnostik: geo<br>luas referensi | Selisih luas aplikasi vs referensi dicatat (%); titik menyilang ditolak. | lingkungan: field/staging; bukti ≥ 1 (lampiran/rujukan SHA-256); perangkat wajib; diagnostik Android nyata: android, geo; pencatat: super_admin, provincial_admin, reviewer, youth_companion | docs/ANDROID-FIELD-VALIDATION.md D5 |
| D6 | Draf & autosave (IndexedDB) | Wizard setengah → kunci layar → tutup tab → restart ponsel.<br>Diagnostik: idb.ok, localDrafts sebelum/sesudah | Draf pulih utuh; IndexedDB bertahan. | lingkungan: field/staging; bukti ≥ 1 (lampiran/rujukan SHA-256); perangkat wajib; diagnostik Android nyata: android, idb; pencatat: super_admin, provincial_admin, reviewer, youth_companion | docs/ANDROID-FIELD-VALIDATION.md D6 |
| D7 | Seluler lambat | Sinyal lemah nyata: muat dashboard & kirim laporan.<br>Diagnostik: timing, connection | Waktu muat & kirim dicatat; tanpa kiriman ganda. | lingkungan: field/staging; bukti ≥ 1 (lampiran/rujukan SHA-256); perangkat wajib; diagnostik Android nyata: android; pencatat: super_admin, provincial_admin, reviewer, youth_companion | docs/ANDROID-FIELD-VALIDATION.md D7 |
| D8 | Koneksi putus & pulih (sync) | Mode pesawat saat kirim → pulih.<br>localDrafts sebelum/sesudah<br>ID laporan server | Status menunggu sinkron; terkirim sekali. | lingkungan: field/staging; bukti ≥ 1 (lampiran/rujukan SHA-256); perangkat wajib; pencatat: super_admin, provincial_admin, reviewer, youth_companion | docs/ANDROID-FIELD-VALIDATION.md D8 |
| D9 | Duplicate submission (idempotensi) | Ketuk Kirim 5×; kirim ulang setelah timeout.<br>log backend reqId<br>jumlah baris | Satu laporan di server (Idempotency-Key). | lingkungan: field/staging; bukti ≥ 1 (lampiran/rujukan SHA-256); perangkat wajib; pencatat: super_admin, provincial_admin, reviewer, youth_companion | docs/ANDROID-FIELD-VALIDATION.md D9 |
| D10 | Sinkronisasi & konflik | Dua ponsel mengubah data yang sama. | Konflik 409 jelas; tanpa tulis-timpa diam-diam. | lingkungan: field/staging; bukti ≥ 1 (lampiran/rujukan SHA-256); perangkat wajib; pencatat: super_admin, provincial_admin, reviewer, youth_companion | docs/ANDROID-FIELD-VALIDATION.md D10 |
| D11 | Review laporan | Reviewer di ponsel: antrean → foto → keputusan dengan kode alasan. | Foto termuat; aksi tercatat di audit. | lingkungan: field/staging; bukti ≥ 1 (lampiran/rujukan SHA-256); perangkat wajib; pencatat: super_admin, provincial_admin, reviewer, youth_companion | docs/ANDROID-FIELD-VALIDATION.md D11 |
| D12 | Koreksi & audit | Dikembalikan → diperbaiki → kirim ulang. | Riwayat versi & audit lengkap. | lingkungan: field/staging; bukti ≥ 1 (lampiran/rujukan SHA-256); perangkat wajib; pencatat: super_admin, provincial_admin, reviewer, youth_companion | docs/ANDROID-FIELD-VALIDATION.md D12 |
| D13 | Backup & restore data sesi uji | Data sesi uji tersedia setelah restore lintas host.<br>restore-reports/*.json | Laporan & foto sesi uji ada; hash cocok. | lingkungan: field/staging; bukti ≥ 1 (lampiran/rujukan SHA-256); perangkat wajib; pencatat: super_admin, provincial_admin, reviewer, youth_companion | docs/ANDROID-FIELD-VALIDATION.md D13 |
| D14 | Emergency stop saat kirim | Operator mengaktifkan emergency stop saat pendamping mengirim.<br>Diagnostik: localDrafts | Pesan mode darurat; draf tetap; setelah off terkirim sekali. | lingkungan: field/staging; bukti ≥ 1 (lampiran/rujukan SHA-256); perangkat wajib; diagnostik Android nyata: android, idb; pencatat: super_admin, provincial_admin, reviewer, youth_companion | docs/ANDROID-FIELD-VALIDATION.md D14 |
| D15 | Baterai & data | 1 jam kerja lapangan berkelanjutan.<br>Diagnostik awal & akhir: battery | Baterai awal/akhir & data seluler tercatat. | lingkungan: field/staging; bukti ≥ 1 (lampiran/rujukan SHA-256); perangkat wajib; diagnostik Android nyata: android, battery; pencatat: super_admin, provincial_admin, reviewer, youth_companion | docs/ANDROID-FIELD-VALIDATION.md D15 |

## Tahap 8 — Validasi alur lapangan

Registri petani, unit usaha, lahan, laporan, sinkron, review — data sintetis di staging.

Prasyarat: tahap 7.

| ID | Uji | Langkah / pemeriksaan | Hasil yang diharapkan | Syarat bukti | Rujukan |
|---|---|---|---|---|---|
| F-01 | Registri petani | Daftarkan petani sintetis + persetujuan (consent) dari ponsel. | Petani tersimpan; NIK sintetis terenkripsi; pencarian berfungsi; audit tercatat. | lingkungan: field/staging; bukti ≥ 1 (lampiran/rujukan SHA-256); perangkat wajib; pencatat: super_admin, provincial_admin, reviewer, youth_companion | docs/REAL-DEVICE-FIELD-TEST-PLAN.md |
| F-02 | Unit usaha | Tambah unit usaha untuk petani sintetis. | Unit tersimpan & terhubung ke petani. | lingkungan: field/staging; bukti ≥ 1 (lampiran/rujukan SHA-256); perangkat wajib; pencatat: super_admin, provincial_admin, reviewer, youth_companion | docs/REAL-DEVICE-FIELD-TEST-PLAN.md |
| F-03 | Pemetaan poligon lahan + foto survei | Survei GPS lahan + foto survei dari kamera.<br>Diagnostik: geo, camera | Poligon valid tersimpan; foto survei terunggah dengan hash. | lingkungan: field/staging; bukti ≥ 1 (lampiran/rujukan SHA-256); perangkat wajib; diagnostik Android nyata: android, geo, camera; pencatat: super_admin, provincial_admin, reviewer, youth_companion | docs/REAL-DEVICE-FIELD-TEST-PLAN.md |
| F-04 | Laporan aktivitas + unggah bukti | Laporan aktivitas dengan foto bukti. | Laporan masuk antrean review; lampiran utuh. | lingkungan: field/staging; bukti ≥ 1 (lampiran/rujukan SHA-256); perangkat wajib; pencatat: super_admin, provincial_admin, reviewer, youth_companion | docs/REAL-DEVICE-FIELD-TEST-PLAN.md |
| F-05 | Draf offline → sinkron | Isi laporan offline, sinkron saat online.<br>Diagnostik: idb | Draf bertahan (IndexedDB) dan terkirim sekali. | lingkungan: field/staging; bukti ≥ 1 (lampiran/rujukan SHA-256); perangkat wajib; diagnostik Android nyata: android, idb; pencatat: super_admin, provincial_admin, reviewer, youth_companion | docs/REAL-DEVICE-FIELD-TEST-PLAN.md |
| F-06 | Review & koreksi end-to-end | Reviewer menyetujui/mengembalikan laporan lapangan. | Status & audit konsisten. | lingkungan: field/staging; bukti ≥ 1 (lampiran/rujukan SHA-256); perangkat wajib; pencatat: super_admin, provincial_admin, reviewer, youth_companion | docs/REAL-DEVICE-FIELD-TEST-PLAN.md |
| F-07 | Reward tetap nonaktif (produksi) | Periksa ledger reward selama pilot.<br>preflight DATA-REWARD-* | Tidak ada pembayaran produksi; hanya simulasi/estimasi; DEC-01/02/17 belum disetujui → preflight menolak. | lingkungan: staging; bukti ≥ 1 (lampiran/rujukan SHA-256); pencatat: super_admin, provincial_admin | docs/CONTROLLED-PILOT-PLAN.md |

## Tahap 9 — Pengumpulan evidence

Rantai evidence utuh, lampiran utuh, semua uji tahap 1–8 PASS terverifikasi.

Prasyarat: —

Pemeriksaan terhitung: `evidence-integrity` (dibaca dari sistem, tidak dapat ditandai manual).

## Tahap 10 — Penyelesaian pilot & sign-off

SOP & operator siap, lalu sign-off per area oleh penanda tangan berwenang (kata sandi + MFA), berbasis hasil aktual.

Prasyarat: tahap 9.

Pemeriksaan terhitung: `signoff` (dibaca dari sistem, tidak dapat ditandai manual).

| ID | Uji | Langkah / pemeriksaan | Hasil yang diharapkan | Syarat bukti | Rujukan |
|---|---|---|---|---|---|
| OPS-01 | SOP operasional ditinjau | SOP insiden, emergency stop, backup/restore, reset MFA, rotasi kunci ditinjau penanggung jawab. | Daftar SOP + versi + peninjau + tanggal. | lingkungan: staging; bukti ≥ 1 (lampiran/rujukan SHA-256); pencatat: super_admin, provincial_admin | docs/PILOT-OPERATIONS-HARDENING.md |
| OPS-02 | Eskalasi & dukungan | Kontak eskalasi, jam layanan, kanal laporan galat. | Matriks eskalasi disetujui. | lingkungan: staging; bukti ≥ 1 (lampiran/rujukan SHA-256); pencatat: super_admin, provincial_admin | docs/CONTROLLED-PILOT-PLAN.md |
| OPR-01 | Pelatihan operator & pendamping | Operator & pendamping pilot dilatih (alur lapangan, privasi, emergency). | Daftar hadir + materi + hasil uji pemahaman. | lingkungan: field/staging; bukti ≥ 1 (lampiran/rujukan SHA-256); pencatat: super_admin, provincial_admin | docs/CONTROLLED-PILOT-PLAN.md |
| OPR-02 | Akun operator hak minimum | Akun pilot dibuat sesuai peran & wilayah; tanpa akun bersama. | Ekspor daftar akun (tanpa kata sandi) ditinjau. | lingkungan: staging; bukti ≥ 1 (lampiran/rujukan SHA-256); pencatat: super_admin, provincial_admin | docs/CONTROLLED-PILOT-PLAN.md |

## Area sign-off

| Area | Uji | Tahap terhitung |
|---|---|---|
| Kesiapan keputusan pemilik (DEC-01..18) | — | 3 |
| Validasi staging (S-01..S-15) | S-01, S-04, S-05, S-02, S-03, S-06, S-07, S-11, S-12, S-13, S-14, S-15, S-08, S-09, S-10 | — |
| Validasi MFA (RA-01..RA-13 + approver) | RA-01, RA-02, RA-03, RA-04, RA-05, RA-06, RA-07, RA-08, RA-09, RA-10, RA-11, RA-12, RA-13 | 4 |
| Validasi Android & alur lapangan (D1–D15, F-xx) | D1, D2, D3, D4, D5, D6, D7, D8, D9, D10, D11, D12, D13, D14, D15, F-01, F-02, F-03, F-04, F-05, F-06, F-07 | — |
| Validasi backup & restore | S-08, S-09, S-10, D13, INF-01 | — |
| Kesiapan SOP operasional | OPS-01, OPS-02 | — |
| Kesiapan operator pilot | OPR-01, OPR-02 | — |
