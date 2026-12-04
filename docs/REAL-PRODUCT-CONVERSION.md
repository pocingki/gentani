# Konversi ke Produk Operasional Nyata — GENTANI / IPIT (2026-12-04)

> Mode demo, store data contoh di browser, sesi/peran tiruan, dan fallback mock **dihapus dari kode**, bukan sekadar disembunyikan.
> Semua halaman membaca dan menulis lewat backend IPIT. Tanpa `NEXT_PUBLIC_IPIT_API_URL` setiap layanan mengembalikan galat konfigurasi nyata, tanpa data pengganti.
> DEC-01..18 tetap PENDING. Reward produksi tetap DISABLED. Tidak ada data nyata yang diubah atau dihapus. Tidak ada deployment.

## 1. Yang dihapus atau diganti

| Sumber demo/mock | Tindakan |
|---|---|
| Store demo per modul di browser: petani, lahan, unit usaha, laporan aktivitas | Dihapus. Service hanya memanggil API; dependensi silang (validasi relasi di klien) dihapus karena server yang menegakkan |
| `dashboard/demo-data.ts`, sesi demo (`sessionStorage ipit.demo.*`), peran simulasi | Dihapus. Sesi, peran, email, dan provinsi berasal dari `GET /ipit/auth/session` |
| Mock pendaftaran/login/status pendaftaran (`services/ipit/mock`), nomor pendaftaran demo, contoh status | Dihapus. Tanpa server: galat `UNCONFIGURED`; login memetakan ke "belum terhubung" |
| Flag `demo`/`persisted`, `isMock`, `actorId` di hasil service dan tipe | Dihapus dari tipe dan UI (DemoTag, toast "tidak tersimpan", catatan mode demo) |
| Banner demo portal & dashboard, badge header, tombol "masuk pratinjau" di login | Dihapus. Diganti `ServiceConfigNotice`, yang hanya tampil bila server tidak dikonfigurasi |
| Menu & halaman tanpa backend: AGRI Market, Academy, Kebutuhan & Bantuan, Insentif & Penarikan | Dihapus dari navigasi **dan** rutenya (404), bukan "dalam pengembangan" |
| Permintaan kenaikan kapasitas (dialog tanpa endpoint) | Dihapus. Banner kapasitas kini informatif (baca server) |
| Lupa kata sandi mandiri (tanpa backend) | Diganti: teks jujur + reset oleh Super Admin (endpoint nyata) |
| Situs publik: section berita contoh, AGRI Market, mockup fitur, tautan Privasi/Syarat/Kontak ke halaman yang tidak ada | Dihapus. Kartu fitur hanya menyebut fungsi yang benar-benar ada; kontak hanya bila `NEXT_PUBLIC_CONTACT_EMAIL` diisi |
| Fasilitas IPIT publik (Kebutuhan, Insentif, AGRI Market, Academy, "Monitoring Produksi") | Diganti dengan fungsi nyata: Tinjauan & Verifikasi, Siklus Produksi; deskripsi lahan/laporan disesuaikan |
| Placeholder foto ("Foto: …"), alt "Foto kegiatan (contoh)" | Diganti latar pola dekoratif tanpa teks (`aria-hidden`); entri berita dihapus |
| Kartu peta overview "Pemetaan lahan belum dibangun" | Diganti angka nyata `mappedPlots` dari server + tautan ke modul lahan |
| Notice ledger "aturan bertanda DEMO adalah contoh" (selalu tampil) | Diganti pernyataan faktual (hanya pencatatan; reward produksi nonaktif). Label aturan uji hanya muncul bila `isDemoRule` dari server |
| Peringatan "Basis data berisi data DEMO" | Dipertahankan **bersyarat** (`containsDemoData` dari server) sebagai peringatan integritas, dengan teks baru |
| Notifikasi overview (backend selalu `count: 0`) | Diganti modul notifikasi nyata (lihat §2) |
| Petunjuk isian "Contoh: …" | Diganti "Misalnya: …" (petunjuk format, bukan data contoh) |

## 2. Fitur baru yang terhubung ke backend

| Fitur | Backend | Frontend |
|---|---|---|
| Notifikasi | Migrasi `012_notifications` (pemilik saja; hanya `read_at` dapat diubah, sekali, trigger DB). Dibuat **dalam transaksi peristiwa sumber**: keputusan tinjauan laporan, permintaan koreksi, tinjauan lahan, usulan keputusan governance (ke approver yang cakupannya cocok). Aktor & akun nonaktif tidak menerima. `GET /ipit/notifications`, `GET …/unread-count`, `POST …/{id}/read`, `POST …/read-all` | Halaman Notifikasi (berhalaman, filter belum dibaca, tandai dibaca), lencana jumlah, daftar di overview dengan tautan |
| Ganti kata sandi | `POST /ipit/auth/password`: wajib sandi saat ini (salah → dihitung ke penguncian), 10–200, berbeda; sesi lain dicabut; diaudit; rate-limit | Halaman Profil dan Pengaturan |
| Atur ulang kata sandi oleh Super Admin | `POST /ipit/admin/users/{id}/password-reset`: alasan wajib; bukan akun sendiri; semua sesi target dicabut; diaudit | Halaman Pengguna |
| Administrasi pengguna | Endpoint `/ipit/admin/users` yang sudah ada | Halaman Pengguna: daftar, cari, buat, ubah peran/provinsi/batas tinjau, aktif/nonaktif |
| Verifikasi pendaftaran pemuda (Super Admin + Admin Provinsi, provinsinya sendiri) | `GET /ipit/registrations`, `GET /ipit/registrations/:id`, dokumen, `POST /ipit/registrations/:id/decision`; publik `POST /ipit/registrations/status`, `/resubmit`, `/activate` (migrasi 013, 014) | Setujui → akun pendamping otomatis yang TERKUNCI; pendaftar mengaktifkannya sendiri di Cek Status (nomor + tanggal lahir) dengan membuat kata sandinya, sekali saja. Admin tidak pernah melihat/mengirim kata sandi. Atur ulang kata sandi oleh Super Admin menutup aktivasi (untuk pendaftar yang lupa nomor). Minta perbaikan (isian ditandai, catatan wajib) → pendaftar memperbaiki lewat Cek Status (nomor + tanggal lahir) → kembali ke antrean. Tolak (catatan wajib) final kecuali dibuka kembali. Riwayat keputusan append-only, audit untuk baca detail/dokumen/keputusan |
| Pemeriksaan otomatis pendaftaran (keputusan pemilik 2026-12-04) | `backend/src/registration-checks.ts`, `src/features/ipit/registration-checks.ts`, `src/features/ipit/image-quality.ts`, `src/features/ipit/image-client.ts`, `POST /ipit/registrations/:id/recheck` (migrasi 015) | **Tanpa AI; tidak ada data yang keluar dari server.** Aturan: struktur NIK, NIK ↔ tanggal lahir/jenis kelamin, isian asal-asalan, email bentrok; kualitas foto KTP (resolusi, gelap/terang, silau, kontras, buram = varians Laplacian) & foto profil (resolusi, gelap) dihitung dengan sharp di server dan rumus yang sama di browser (umpan balik langsung). Hasil: NIK mustahil → tolak otomatis; data/foto bermasalah → minta perbaikan otomatis (keputusan sistem, `by_system`); ragu/foto tak terbaca → antrean admin; lolos → tetap menunggu admin (tidak ada persetujuan otomatis). Maks. 3 putaran: aturan pasti masih dilanggar → tolak; foto masih bermasalah → admin. OCR lokal (Tesseract via tesseract.js + data bahasa Indonesia yang dibundel; `backend/src/ocr.ts`, `src/features/ipit/ktp-text.ts`) membaca foto KTP yang kualitasnya baik: tidak ada kata khas KTP → minta unggah foto KTP; NIK terbaca berbeda > 3 digit dari isian → minta unggah KTP milik sendiri; beda ≤ 3 digit / NIK tak terbaca / OCR gagal → admin; NIK sama → lolos (tetap menunggu admin). Foto dicoba tegak, hitam-putih, lalu diputar 90/270/180; maks. 2 OCR bersamaan. NIK hasil OCR tidak disimpan (hanya ringkasan: jumlah kata khas, NIK terbaca/sama). Foto KTP yang sama/sangat mirip dengan pendaftaran lain (dHash 256 bit, kolom `phash`) ditandai ke admin. Akurasi OCR pada KTP asli (latar bermotif) belum diuji: uji dengan beberapa KTP asli sebelum produksi. Foto dikompres sebelum disimpan (sisi terpanjang 1600 px, JPEG q82, EXIF/GPS dibuang) di browser & server; KTP wajib foto (tanpa PDF); batas unggah 2 MB per berkas. Ambang kualitas awal konservatif: sesuaikan dengan contoh nyata (nilai tampil di halaman admin). |

## 3. Yang masih menunggu (tampil jujur, tanpa tombol palsu)

- **Keputusan pendaftaran pemuda** sudah tersedia di sistem (keputusan pemilik 2026-12-04; lihat baris Verifikasi pendaftaran di atas). Pendaftar mengaktifkan akun sendiri (keputusan pemilik 2026-12-04, "cara 1"). Belum ada pemberitahuan email/WhatsApp otomatis: pendaftar perlu membuka Cek Status sendiri atau diberi tahu admin bahwa pendaftarannya disetujui.
- **AGRI Market, Academy, Kebutuhan & Bantuan, Insentif & Penarikan**: tidak ada backend, sehingga tidak ditampilkan.
- **Reward produksi**: DISABLED sampai keputusan governance (DEC terkait) disetujui.
- **Peta dasar**: membutuhkan `NEXT_PUBLIC_MAP_STYLE_URL` berlisensi. Tanpa itu, status konfigurasi ditampilkan.
- **API wilayah**: membutuhkan `NEXT_PUBLIC_REGION_API_URL`. Tanpa itu, isian wilayah manual.
- **Kontak**: membutuhkan `NEXT_PUBLIC_CONTACT_EMAIL` resmi. Tanpa itu, tautan kontak disembunyikan.
- **AI**: `AI_PROVIDER=none` → "AI tidak tersedia" (tanpa skor palsu).
- **Staging, perangkat Android nyata, autentikator nyata, host kedua**: lihat `docs/CONTROLLED-PILOT-EXECUTION.md`. Belum dijalankan.

## 4. Pengujian (dijalankan 2026-12-04, lokal)

| Pemeriksaan | Hasil |
|---|---|
| Frontend `tsc --noEmit` / `eslint src` | 0 galat / 0 galat |
| `next build` | sukses (30 rute; rute modul yang dihapus tidak ada) |
| Unit frontend `npm test` | 143/143. Uji store demo diganti fikstur di berkas tes + uji kontrak API (fetch tiruan) + uji "tanpa server → galat, tanpa jaringan" |
| Backend `npm test` | 240/240, ditambah `account.test.ts` (4) dan `frontend-services.test.ts` (5: service frontend ↔ server HTTP nyata); asersi notifikasi ditambahkan ke `http`, `integration`, dan `governance-approval` |
| Backend `tsc --noEmit` | 0 galat |
| `contract:check` | 76/76 path yang dipanggil frontend dilayani backend |
| OpenAPI coverage (`misc.test.ts`) | lulus (rute baru terdokumentasi) |
| `ops:prod-mode-verify` | 28 PASS, 0 FAIL (lokal, **bukan** staging) |
| Playwright tanpa server (`tests/e2e`, ditulis ulang dari suite demo) | 8/8 |
| Playwright live (`tests/e2e-live`, Next + backend nyata, seed sintetis) | 32 lulus, 0 gagal, 20 dilewati by design (alur mutasi hanya di proyek desktop). Termasuk `account.spec.ts` baru: menu, buat pengguna → muat ulang → reset → login → ganti sandi; notifikasi nyata → tandai dibaca → muat ulang |

Bug yang ditemukan dan diperbaiki saat pengujian:
- Daftar pengguna crash karena server mengembalikan `{ items }`, bukan array. Diperbaiki dengan unwrap dan guard bentuk; uji unit ditambahkan.
- Pola efek di `NotificationsView` melanggar aturan lint React. Ditulis ulang.
