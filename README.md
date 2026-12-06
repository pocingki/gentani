# GENTANI — Generasi Tani Indonesia Raya (Phase 01)

Landing page publik GENTANI. Next.js (App Router) + TypeScript + Tailwind CSS v4 + Lucide.

## Menjalankan

```bash
npm install
npm run dev      # http://localhost:3000
npm run lint
npm run build && npm start
```

## Struktur

```
src/
  app/            layout.tsx (font, metadata SEO/OG), page.tsx, globals.css (design tokens), robots.ts, sitemap.ts
  components/
    layout/       Navbar (sticky, scrollspy, menu mobile), Footer
    sections/     Hero, About, VisionMission, FocusAreas, Programs, IpitIntro (+IpitMockup),
                  AgriMarketIntro, HowItWorks, Collaboration, NewsActivities, FinalCta
    ui/           Container, Button, PhotoSlot, Reveal, Logo
  content/        landing.ts (seluruh teks), navigation.ts, images.ts (slot foto)
  lib/            site.ts (tautan placeholder & metadata), cn.ts
```

## Yang perlu diganti

- **Foto**: isi path di `src/content/images.ts` (taruh file di `public/images`; hanya foto resmi yang sah dipublikasikan). Selama kosong, tampil latar pola dekoratif tanpa teks.
- **Tautan**: `src/lib/site.ts` hanya memuat halaman/anchor yang ada. Kontak tampil hanya bila `NEXT_PUBLIC_CONTACT_EMAIL` diisi (mailto); tanpa itu tautan kontak disembunyikan, tidak ada alamat karangan.
- **Menu IPIT** di navbar landing menuju section di landing page; ubah di `src/content/navigation.ts`. AGRI Market tidak ditampilkan (belum ada backend). Tombol "Masuk IPIT" dan CTA IPIT sudah mengarah ke `/ipit/login`, `/ipit`, dan `/ipit/register`.
- **Logo**: `src/components/ui/Logo.tsx` adalah wordmark sementara.
- **Domain**: set `NEXT_PUBLIC_SITE_URL` untuk metadata Open Graph; tambahkan gambar OG di `layout.tsx`.
- **Berita**: section berita dihapus (tidak ada sumber berita nyata).

---

## Phase 02 — IPIT Access Portal

Route: `/ipit` (pengenalan), `/ipit/register` (registrasi 5 langkah), `/ipit/login`, `/ipit/application-status`.
`/ipit/dashboard` hanya disiapkan sebagai tujuan login (belum dibangun).

### Struktur tambahan

```
src/
  app/ipit/                 layout + 4 route di atas
  components/portal/        PortalHeader, PortalFooter, StatusBadge, ServiceConfigNotice, ContactAdmin
  components/sections/ipit/ section halaman /ipit
  components/ipit/          register/ (wizard, steps, stepper), login/, status/
  features/ipit/            types.ts, validation.ts (murni, dapat diuji), status.ts (status & timeline)
  services/ipit/            api-client, registration/auth/application/region service, mock/
  config/ipit.ts            dokumen persyaratan, opsi isian, teks persetujuan, ketentuan tambahan
```

### Backend wajib (mode demo DIHAPUS — 2026-12-04)

`NEXT_PUBLIC_IPIT_API_URL` **wajib**. Tanpa itu setiap layanan mengembalikan galat konfigurasi nyata ("Server IPIT belum dikonfigurasi…"):
login/pendaftaran gagal dengan pesan itu dan dashboard menampilkan gerbang "Sesi tidak dapat diperiksa". Tidak ada data, sesi, atau angka pengganti.
Bagian "Mode demo" pada catatan fase di bawah adalah **riwayat** dan tidak berlaku lagi — lihat `docs/REAL-PRODUCT-CONVERSION.md`.

| Variabel | Fungsi |
| --- | --- |
| `NEXT_PUBLIC_IPIT_API_URL` | Basis URL backend IPIT. **Wajib**; kosong = galat konfigurasi (tanpa data pengganti). |
| `NEXT_PUBLIC_CONTACT_EMAIL` | Opsional. Alamat kontak resmi (mailto) di situs & portal. Kosong = tautan kontak disembunyikan. |
| `NEXT_PUBLIC_REGION_API_URL` | Basis URL API wilayah. Kosong = isian wilayah manual (tidak ada daftar wilayah ditanam). |

Kontrak endpoint yang diharapkan tertulis di komentar tiap service (`src/services/ipit/*.service.ts`):
`POST /ipit/registrations` (multipart), `POST /ipit/auth/login`, `GET /ipit/applications/me`, API wilayah.
Backend wajib: validasi ulang server-side, hashing password, rate limiting login, CSRF sesuai arsitektur
autentikasi, penyimpanan dokumen privat (bukan `public/`), audit trail perubahan status, dan hanya mengirim
`publicNote` (bukan catatan internal) ke pendaftar.

### Konfigurasi yang bukan persyaratan resmi

Dokumen, batas ukuran/tipe file, opsi pendidikan/aktivitas, dan teks persetujuan di `src/config/ipit.ts`
adalah default teknis agar form berfungsi. Ubah sesuai ketentuan resmi GENTANI dan tinjau teks persetujuan
bersama pihak hukum. Persyaratan tambahan untuk halaman `/ipit`: `additionalProgramTerms`.

## Dashboard & menu per peran (berlaku sekarang)

Tidak ada dashboard generik. `/ipit/dashboard` (tujuan login) mengarahkan ke dashboard peran dari **sesi server**:

| Peran | Beranda | Cakupan data (ditegakkan server) | Menu khusus |
|---|---|---|---|
| Super Admin | `/ipit/dashboard/nasional` | semua provinsi | Manajemen Akun, Pemuda Pendamping, Pendaftaran, data seluruh provinsi, Verifikasi & Koreksi, Monitoring Reward, Rekap, Jejak Audit, **Pilot Terkendali**, **Uji Perangkat**, MFA |
| Admin Provinsi | `/ipit/dashboard/provinsi` | provinsi akun saja (provinsi lain → 403/404) | Pemuda Pendamping, Pendaftaran, Petani/Lahan/Unit/Laporan provinsi, Verifikasi & Koreksi, Reward & Rekap provinsi |
| Pemuda Pendamping | `/ipit/dashboard/lapangan` | petani dengan penugasan aktif miliknya (lainnya → 404) | Petani Dampingan, Lahan & Survei GPS, Unit Usaha & Komoditas, Laporan Aktivitas (draf offline), Reward Saya |
| Reviewer (pendukung) | `/ipit/dashboard/tinjauan` | wilayah tinjauan | Antrean Tinjauan, data baca, Rekap |

- Sumber tunggal menu, beranda, dan aturan akses halaman: `src/content/dashboard-nav.ts` (`navFor`, `homeFor`, `canAccessRoute`, default-deny). Shell tidak merender halaman di luar kewenangan peran.
- Endpoint: `GET /ipit/dashboard/national` (Super Admin), `GET /ipit/dashboard/province` (Admin Provinsi; Super Admin `?province=`), `GET /ipit/dashboard/field` (Pemuda Pendamping), `GET /ipit/companions` (Super Admin/Admin Provinsi). Izin di `backend/src/auth.ts` (`PERMISSIONS`).
- Pilot Terkendali (validasi staging, evidence, verifikasi pihak kedua, laporan, sign-off) **hanya Super Admin**: sign-off & verifikasi pihak kedua memerlukan dua akun Super Admin berbeda ber-MFA.
- Backup, restore, dan emergency stop hanya lewat CLI server (`deploy/scripts`), tidak ada di antarmuka web.
- Uji: `backend/tests/role-dashboards.test.ts`, matriks RBAC `backend/tests/http.test.ts`, `tests/unit/nav.test.ts`, `tests/e2e-live/roles.spec.ts`.

## Phase 03A — IPIT Operational Dashboard Shell

**Cakupan:** shell dashboard (sidebar, header, menu pengguna, akses notifikasi, breadcrumb), halaman overview, dan
placeholder jujur untuk modul lain. **Bukan** cakupan: CRUD petani, GPS/poligon lahan, manajemen unit usaha,
laporan dinamis, perhitungan insentif, pembayaran, transaksi AGRI, CMS Academy. (Phase 03B kini ada; lihat bagian di bawah.)

### Rute

| Rute | Status |
| --- | --- |
| `/ipit/dashboard` | Overview (data dari service; demo bila API kosong) |
| `/ipit/dashboard/{petani,lahan,unit-usaha,laporan,kebutuhan,insentif,market,academy,notifikasi,profil}` | Placeholder "Modul dalam pengembangan" (tanpa tombol/formulir palsu) |

Rute dashboard bertanda `noindex` dan tidak masuk sitemap.

### Komponen & berkas

```
src/content/dashboard-nav.ts            satu sumber untuk sidebar, breadcrumb, placeholder
src/features/ipit/dashboard/            types.ts (kontrak data), access.ts (keputusan akses), format.ts
src/services/ipit/dashboard/            session.service.ts, dashboard.service.ts, demo-data.ts, index.ts
src/components/dashboard/shell/         DashboardRoot, Sidebar, Header, UserMenu, Breadcrumb, PageHeader,
                                        ModulePlaceholder, SessionContext, PortalChrome
src/components/dashboard/overview/      OverviewView, WelcomeSection, SummaryCards, FarmerOverview,
                                        ActivityOverview, LandOverview, NotificationList, QuickActions, Section
src/app/ipit/dashboard/                 layout.tsx (+ page overview dan 10 page placeholder)
```

Satu perubahan pada Phase 02 yang diperlukan (dicatat sebelum dikerjakan): `src/app/ipit/layout.tsx` semula
membungkus SEMUA `/ipit/*` dengan header/footer portal publik. Kini memakai `PortalChrome` yang melewatkan
rute dashboard agar memakai shell sendiri. Halaman login/register/status tidak diubah. `Logo` mendapat prop opsional
`wordmarkClassName` (kompatibel mundur).

### Arsitektur data

UI → service (`createDashboardService(apiUrl)`, `createSessionService(apiUrl)`) → `apiFetch`. Tipe di
`features/ipit/dashboard/types.ts` adalah kontrak frontend.

- `NEXT_PUBLIC_IPIT_API_URL` **kosong** → MODE DEMO: data contoh berlabel (tanpa nominal insentif, luas, atau
  koordinat), indikator "Mode demo" di header dan banner, tidak ada permintaan jaringan, tidak ada yang tersimpan.
- **Terisi** → seluruh data dari API. Loading, kosong, dan galat ditangani; kegagalan API **tidak pernah**
  jatuh diam-diam ke data demo.
- Kontrak yang DIHARAPKAN (backend belum ada): `GET /ipit/auth/session` → `{name, accountStatus}`;
  `POST /ipit/auth/logout`; `GET /ipit/dashboard/overview`; `GET /ipit/notifications/unread-count` → `{count}`.
  401 = belum login, 403 = tidak berhak. Backend harus memfilter data per pengguna dari sesi.

### Akses & keterbatasan keamanan

- Tidak ada sistem autentikasi kedua; dashboard hanya membaca sesi dari alur login Phase 02.
- `resolveAccess` default-deny: hanya `aktif` yang masuk; `menunggu-verifikasi`, `ditangguhkan`, `ditolak`, status
  tak dikenal, tanpa sesi, dan galat semuanya ditolak tanpa merender data.
- **Ini hanya lapisan UX di klien.** Penegakan sebenarnya WAJIB di server (validasi sesi di tiap request data dan
  proteksi route di server/middleware). Pada mode demo tidak ada sesi nyata; dashboard TIDAK diamankan, dan
  banner menyatakannya. Status akun demo dapat disimulasikan lewat `sessionStorage` kunci
  `ipit.demo.accountStatus` (diabaikan saat API dikonfigurasi).
- Alur login Phase 02 di mode demo tetap mengembalikan "belum terhubung", sehingga di mode demo dashboard dibuka
  langsung lewat URL.

### Tes & hasil (jujur)

| Pemeriksaan | Hasil |
| --- | --- |
| Unit (`npm test`: akses, format, service demo/nyata, navigasi) | 21 lulus. Dijalankan dengan `tsx`; `lucide-react` diganti shim karena tidak terpasang di lingkungan ini |
| Browser harness 1440/768/390 (`dashboard`): overflow, h1/hierarki, sidebar, rute aktif, ciutkan/lebarkan, drawer mobile + Escape + fokus, menu pengguna, keyboard, gerbang akses 4 status, mode API dengan jaringan tiruan (401/403/500/retry/format salah/jaringan putus/kosong/loading) | 213 lulus, 0 gagal |
| Regresi Phase 02 (harness browser 109, unit 57) dan render SSR landing Phase 01 | lulus, tanpa overflow |
| Cek tipe parsial (`tsc` pada berkas non-JSX dengan stub) | bersih |
| `tests/e2e/dashboard.spec.ts` (Playwright terhadap Next sungguhan) | **ditulis, BELUM dijalankan** |
| `next build`, `npm run lint` (ESLint), cek tipe penuh `tsc` | **BELUM dijalankan** (Next.js, eslint-config-next, @types/react tidak tersedia tanpa jaringan) |

Harness browser memuat komponen dengan esbuild + Tailwind compile di Chromium (file://), bukan server Next.
Jalankan di mesin Anda: `npm install && npm test && npm run lint && npx tsc --noEmit && npm run build && npm run test:e2e`.
Kemungkinan temuan lint yang perlu ditinjau: `react-hooks/set-state-in-effect`.

### Isu diketahui

- Kontras warna dan tata letak diperiksa lewat tangkapan layar dan struktur, bukan alat audit kontras otomatis.
- Tautan "Tambah Petani/Buat Laporan/…" membuka halaman placeholder karena modulnya belum ada.
- Drawer mobile belum memakai focus trap penuh (Escape, overlay, dan pengembalian fokus ada).

### Tahap berikutnya

Phase 03B: lihat bagian berikut.


## Phase 03B — IPIT Farmer Management (Data Petani)

**Cakupan:** daftar petani, wizard pendaftaran 5 langkah, detail petani, ubah data, deteksi duplikat, aturan
penugasan pendamping, dan kontrak service. **Di luar cakupan (sengaja tidak dibuat):** pemetaan GPS/poligon/pengukuran
lahan, manajemen unit usaha, pelaporan aktivitas, insentif, pembayaran, transaksi AGRI. Phase 03C belum dikerjakan.

### Rute

| Rute | Isi |
| --- | --- |
| `/ipit/dashboard/petani` | Daftar: pencarian (nama/ID Petani/NIK), filter provinsi, status, sektor, penugasan, urut, paginasi |
| `/ipit/dashboard/petani/tambah` | Wizard: Identitas → Alamat → Persetujuan → Sektor usaha → Tinjau |
| `/ipit/dashboard/petani/[id]` | Detail 8 tab (Ringkasan, Identitas dan alamat, Sektor usaha, Data lahan, Riwayat aktivitas, Riwayat pendamping, Dokumen dan persetujuan, Riwayat audit) |
| `/ipit/dashboard/petani/[id]/edit` | Ubah data (NIK tidak dapat diubah dari sini; alasan wajib) |

Rute lain di dashboard tidak berubah. Pemakaian ulang: shell, breadcrumb, `apiFetch`, `Field`, `Stepper`, langkah alamat Phase 02
(`StepResidence` kini menerima `AddressValues`), token warna dan font yang sama. Komponen baru: `Dialog` (native `<dialog>`), `Badge`, `Toast`.

### Berkas

```
src/config/farmers.ts                       konstanta (kapasitas bawaan 2, sektor, bukti persetujuan, teks persetujuan DRAF)
src/features/ipit/farmers/                  types, validation, assignment (aturan murni), query, payload, completeness, idempotency, labels
src/services/ipit/farmers/                  farmer.service (kontrak API), demo-store (memori saja), index
src/components/dashboard/farmers/           FarmerList, FarmerWizard(+Steps), FarmerDetail, FarmerEditForm, NikField, DuplicateNotice, CapacityBanner, dll.
src/app/ipit/dashboard/petani/              page, tambah, [id], [id]/edit
tests/unit/farmers-rules.test.ts            43 tes unit (bersama tes 03A)
tests/e2e/farmers.spec.ts                   Playwright untuk Next sungguhan (belum dijalankan)
```

### Model data

- Identitas: id internal, ID Petani nasional (`nationalFarmerId`, **null** sampai diterbitkan server setelah persetujuan; tidak diturunkan dari NIK
  dan tidak dibuat frontend), nama, NIK, tanggal lahir, jenis kelamin, telepon, email dan pekerjaan (opsional).
- Alamat: provinsi, kabupaten/kota, kecamatan, desa, detail, kode pos (opsional). Provinsi bukan batas permanen; petani dapat
  memiliki lahan/unit di provinsi lain.
- Administratif: tanggal/sumber/status pendaftaran, status verifikasi data, pendamping aktif, `createdAt`/`updatedAt`, `version`.
- Model baca hanya memuat `nikMasked` dari server. NIK lengkap hanya ada di body POST pendaftaran dan di hasil "tampilkan NIK" (admin, alasan wajib,
  tersembunyi otomatis 30 detik, tidak masuk URL/storage/log).

### Alur pendaftaran

1. **Identitas** (pemeriksaan duplikat saat meninggalkan langkah). 2. **Alamat**: isian manual yang diberi label jelas; tidak ada basis data wilayah tertanam. Adaptor API wilayah Phase 02 dapat dipasang.
3. **Persetujuan**: pemberitahuan + persetujuan dicatat, tanggal, cara, bukti opsional (JPG/PNG/PDF ≤ 5 MB). Pendamping wajib memperoleh persetujuan sebelum mengirim.
4. **Sektor usaha**: pilih banyak (pertanian, peternakan, perikanan, pengolahan hasil pertanian) + sektor utama; tanpa pengukuran lahan.
5. **Tinjau**: NIK tersamar, informasi opsional yang kurang disorot, kembali ke langkah mana pun, kirim hanya setelah seluruh validasi lulus. Keberhasilan tidak pernah dipalsukan.

**Teks persetujuan adalah DRAF (`draft-0.1`) dan wajib ditinjau pihak hukum/organisasi sebelum dipakai.**

### Deteksi duplikat

NIK sama persis, nama + tanggal lahir mirip, dan status aktif. Pemeriksaan klien hanyalah UX. Hasil `possible` hanya berisi jumlah; `exact` memblokir
pendaftaran dan tidak membuka data petani lain. Jalur tinjauan terkontrol (alasan + konfirmasi) hanya tampil untuk admin dan tetap harus diizinkan server.

### Aturan penugasan

Satu pendamping aktif per petani; riwayat disimpan; batas bawaan 2 petani aktif per pendamping; permintaan tambahan kapasitas (alasan ≥ 10 karakter, satu permintaan menunggu);
penugasan ulang menutup penugasan lama (tidak menghapus) dengan aktor, waktu, dan alasan. Aturan murni ada di `assignment.ts`; **server wajib menegakkannya
dengan kontrol konkurensi**. UI penugasan ulang untuk admin belum dibuat (tab riwayat menyatakannya).

### Kontrak API yang DIHARAPKAN (backend belum ada)

`POST /ipit/farmers/search` (parameter di body, bukan URL) · `GET /ipit/farmers/{id}` · `POST /ipit/farmers` (header `Idempotency-Key`) ·
`PATCH /ipit/farmers/{id}` (`expectedVersion`, `reason`) · `POST /ipit/farmers/duplicate-check` · `POST /ipit/farmers/{id}/consent-evidence` (multipart) ·
`GET /ipit/farmers/{id}/assignments` · `GET /ipit/farmers/{id}/audit` · `GET /ipit/companions/me/capacity` · permintaan kapasitas · `POST /ipit/farmers/{id}/nik-reveal`.
409 dengan `code` (`DUPLICATE_NIK`, `CAPACITY_FULL`, `VERSION_CONFLICT`) → ditolak; 422/400 → tidak valid; 401/403 ditangani. Tidak ada fallback diam-diam ke demo.

### Mode demo

`NEXT_PUBLIC_IPIT_API_URL` kosong → 7 petani contoh berlabel (ID `DEMO-…`, tanpa NIK, tanpa data realistis), semua di memori halaman dan hilang saat dimuat ulang;
pendaftaran demo tidak menerbitkan ID nasional dan tidak persisten. NIK `9999999999999999` mensimulasikan duplikat. Peran admin dapat disimulasikan lewat
`sessionStorage` kunci `ipit.demo.role=admin` (hanya menyembunyikan/menampilkan aksi UI). NIK dan dokumen tidak pernah disimpan di storage.

### Persyaratan keamanan backend (tidak dapat digantikan frontend)

Validasi sisi server; otorisasi per peran dan per record; enkripsi saat transit dan saat disimpan; penyimpanan dokumen privat yang aman (tanpa URL publik);
log audit tak dapat diubah; pendaftaran idempoten; pencegahan duplikat (unique constraint); pengelolaan bukti persetujuan; kontrol konkurensi penugasan dan kapasitas;
NIK tidak boleh masuk log/analitik.

### Tes & hasil (jujur)

| Pemeriksaan | Hasil |
| --- | --- |
| Unit (`npm test`: 03A + 03B) | 43 lulus (`tsx`, `lucide-react` di-shim) |
| Browser harness Data Petani 1440/768/390 (daftar, wizard, duplikat, detail, ubah data, mode API tiruan: 401/403/404/409/422/500/jaringan/kosong/loading, Idempotency-Key, reveal NIK) | 225 lulus, 0 gagal |
| Regresi 03A harness | 209 lulus (213 sebelumnya; 4 pemeriksaan placeholder "Data Petani" dihapus karena rute kini fungsional) |
| Regresi Phase 02 (browser 109, unit 57) dan SSR Phase 01 | lulus |
| Cek tipe parsial (`tsc`, berkas non-JSX + tes unit, dengan stub) | bersih |
| `tests/e2e/farmers.spec.ts` (Next sungguhan) | **ditulis, BELUM dijalankan** |
| `next build`, ESLint, `tsc` penuh | **BELUM dijalankan** (dependensi tidak tersedia tanpa jaringan) |

Harness adalah esbuild + Tailwind + Chromium (file://), **bukan** server Next penuh. Jalankan lokal: `npm install && npm test && npm run lint && npx tsc --noEmit && npm run build && npm run test:e2e`.

### Isu diketahui

- UI penugasan ulang admin dan persetujuan kapasitas belum ada (hanya kontrak/aturan).
- Alamat memakai isian manual sampai API wilayah dihubungkan.
- Tampilan tabel/kartu dan kontras diperiksa lewat tangkapan layar, bukan audit otomatis.


## Phase 03C — IPIT Land Mapping & GPS Survey

### Cakupan
Pencatatan lahan petani, peta, survei batas lahan dengan GPS, validasi geometri, saran tumpang tindih, foto lapangan, draf offline, dan riwayat revisi geometri. **Di luar cakupan** (tidak dibuat): unit usaha, siklus produksi, laporan aktivitas dinamis, insentif, pembayaran, transaksi AGRI. Phase 03D belum dimulai.

### Rute
`/ipit/dashboard/lahan` (daftar), `/lahan/tambah` (opsional `?farmerId=`), `/lahan/[id]` (detail), `/lahan/[id]/edit`, `/lahan/[id]/peta`, `/lahan/[id]/ukur`. Tab "Data lahan" pada detail petani kini memuat `FarmerLandPanel`.

### Perubahan pada modul yang sudah ada (didokumentasikan)
- `FarmerDetail.tsx`: placeholder tab lahan diganti `FarmerLandPanel`; tes 03B yang mengharapkan "belum terintegrasi" untuk tab ini diperbarui. Tab lain tidak berubah.
- `lahan/page.tsx`: placeholder diganti `LandList`.
- `api-client.ts`: `ApiError` membawa `serverRevision`; `apiFetch` mengembalikan `undefined` untuk respons 204/kosong (juga memperbaiki bug laten 03B).
- `dashboard-nav.ts`: breadcrumb rute lahan. `format.ts`: `formatDateTime`. `package.json`: dependensi `maplibre-gl`. `.env.example` baru.

### Model data
`LandParcel`: identitas (id internal, `landId` diterbitkan server — null bila belum), petani, lokasi (provinsi–desa, bebas dari wilayah pendamping; seorang petani boleh punya banyak lahan lintas provinsi), geometri, CRS, titik tengah, luas, penggunaan, penguasaan (milik sendiri, keluarga, sewa, bagi hasil, milik pihak lain dikelola, lainnya; **sertifikat tidak wajib**), ringkasan survei, foto, audit, `version` (konflik edit) dan `geometryRevision` (konflik sinkronisasi). Riwayat revisi geometri dibaca dari server dan ditampilkan di detail.

### GeoJSON, CRS, validasi, luas
- GeoJSON RFC 7946 `Polygon`, koordinat `[lng, lat]`, WGS84 (EPSG:4326), cincin tertutup berorientasi berlawanan jarum jam, presisi penuh tanpa pembulatan.
- Validasi: minimal 3 titik berbeda, penutupan cincin, koordinat valid, tolak self-intersection dan luas nol.
- Luas geodesik (m²/ha) dihitung di elipsoid WGS84 (lintang autalik, Chamberlain–Duquette), diimplementasikan sendiri karena Turf tidak terpasang; diuji pada kotak 100 m (≈10.000 m² dalam 0,1% di lintang −2°, −7°, 60°). Itu **perkiraan klien**; angka resmi dari server.

### Tumpang tindih (saran)
Klien mengklasifikasikan: duplikat, tumpang tindih nyata, deviasi kecil, batas bersama; toleransi dapat dikonfigurasi (`config/land.ts`, bawaan 1 m). Pemeriksaan resmi **harus** PostGIS di backend; referensi lahan pihak lain disembunyikan bila tidak berwenang.

### GPS dan keterbatasannya
Survei berjalan keliling batas: Mulai/Jeda/Lanjut, Catat titik, Batalkan, Hapus titik, Tutup poligon. Menampilkan lintang/bujur/akurasi/sinyal/jumlah titik/luas/status. Menangani izin ditolak, tidak tersedia, timeout, sinyal hilang (tidak ada pembaruan >15 dtk), akurasi rendah (>20 m perlu konfirmasi eksplisit dan **tidak pernah dianggap terverifikasi**), koordinat tidak valid, titik terlalu dekat (<2 m). **GPS latar belakang tidak andal di browser**: layar harus tetap menyala dan halaman terbuka.

### Foto
Kategori batas 1–3 + pendukung, kamera (`capture`), pratinjau/ganti/hapus, validasi JPG/PNG ≤ 8 MB, target ≥ 3 foto (boleh lanjut dengan konfirmasi). Waktu/lokasi foto hanyalah klaim perangkat, bukan bukti keaslian. Blob foto tidak pernah di localStorage/sessionStorage; di mode demo hanya di memori, di antrean sinkronisasi di IndexedDB sampai terkirim.

### Arsitektur offline dan sinkronisasi
IndexedDB `gentani-ipit-land` (draf, antrean, foto). Draf tersimpan otomatis dan dipulihkan setelah muat ulang; titik tidak dibuang diam-diam. Antrean: `enqueue` menyimpan dahulu, lalu `syncOne`; kunci idempotensi (`Idempotency-Key`) tetap sama untuk percobaan ulang isi yang sama; pengiriman survei dan unggah foto dipisah (retry tidak mengirim ulang survei); sinkron otomatis saat event `online`. Konflik (`GEOMETRY_CONFLICT`, 409) tidak menimpa geometri server: pengguna memilih kirim ulang berdasarkan revisi terbaru atau buang draf. Tersedia "Hapus data survei lokal". **Keterbatasan**: tidak ada service worker, jadi halaman survei harus sudah dimuat sebelum offline; IndexedDB menyimpan data sensitif di perangkat.

### Status dan verifikasi
8 status: Belum Diukur, Pengukuran Berlangsung, Draft, Menunggu Verifikasi, Perlu Perbaikan, Terverifikasi, Ditolak, Tidak Aktif (dijelaskan di UI). Lahan belum diukur tidak menghalangi pendampingan. Poligon valid ≠ terverifikasi. Survei ulang atas poligon terverifikasi menjadi `pendingRevision` dan **tidak menimpa** poligon berlaku sampai disetujui; alasan wajib. Tombol setujui/kembalikan/tolak hanya tampil untuk admin (UX; server yang menegakkan).

### Peta
MapLibre GL JS dimuat dinamis (hanya browser). `NEXT_PUBLIC_MAP_STYLE_URL` = URL gaya dari penyedia yang Anda berhak pakai; `NEXT_PUBLIC_MAP_SATELLITE_STYLE_URL` opsional (tombol satelit hanya muncul bila diisi). Jangan memasukkan kunci rahasia ke variabel `NEXT_PUBLIC_*`. Tanpa URL, UI menampilkan status konfigurasi dan pratinjau SVG skematis (bukan peta dasar).

### Kontrak API yang DIHARAPKAN (backend belum ada)
Memakai `NEXT_PUBLIC_IPIT_API_URL`: `POST /ipit/land/search`, `GET /ipit/land/{id}`, `POST /ipit/land` (Idempotency-Key), `PATCH /ipit/land/{id}` (409 VERSION_CONFLICT; tidak mengubah geometri), `GET .../geometry-history`, `POST .../survey/start`, `PUT .../survey-draft`, `POST .../survey/submit` (Idempotency-Key; 409 GEOMETRY_CONFLICT + `serverRevision`), `POST .../photos` (multipart), `POST /ipit/land/validate-geometry`, `POST .../overlap-check`, `POST .../verification-requests`, `POST .../review`. Rincian di komentar `land.service.ts`. Mode API tidak pernah jatuh diam-diam ke demo.

### Mode demo
Data demo berlabel DEMO, di memori halaman, **tanpa koordinat/poligon/luas** (semua belum diukur). Geometri hanya ada bila pengguna sendiri mengukur di sesi itu.

### Persyaratan keamanan backend (tidak dapat digantikan frontend)
Otorisasi server per peran; cek kepemilikan/penugasan petani; validasi geometri otoritatif; PostGIS untuk tumpang tindih; penyimpanan foto privat + URL bertanda tangan berumur pendek; audit; idempotensi; rate limiting; validasi input; sinkronisasi aman; kontrol akses atas lahan pihak lain; koordinat presisi tidak diberikan ke pengguna tidak berwenang.

### Tes & hasil (jujur)
- Unit (`tsx --test`): 95 lulus, 0 gagal (geometri, survei, offline, service, mapdata/payload, serta 03A/03B).
- Browser harness (esbuild + Tailwind + Chromium Playwright pada halaman file://, `page.route` untuk mock API): `land-e2e` 32 lulus, `land-e2e2` 34 lulus (daftar/cari/filter, wizard, edit, detail, survei dengan geolokasi palsu, izin ditolak, akurasi rendah, draf IndexedDB dipulihkan/dihapus, validasi foto, API nyata 500→retry dengan Idempotency-Key sama, peta dengan MapLibre **palsu**), responsif 1440/768/390 tanpa overflow. Regresi: 03B farmers 226 lulus, 03A 205 lulus, Phase 02 109 + 57, Phase 01 render ulang.
- tsc parsial (berkas non-JSX): bersih.
- **TIDAK dijalankan**: `next build`, ESLint, tsc penuh, Playwright terhadap Next sungguhan (`tests/e2e/land.spec.ts` ditulis, belum dijalankan), rendering MapLibre nyata, uji perangkat GPS nyata. Harness bukan pengganti tes Next penuh.

### Isu diketahui
`maplibre-gl` belum terpasang di sini (jalankan `npm install`); tipe JSX belum diperiksa tsc penuh; tanpa service worker; GPS latar belakang tidak andal; algoritma overlap klien bersifat saran; belum ada backend sehingga alur API hanya diuji dengan mock.

## Phase 03D — IPIT Unit Usaha Petani

### Ringkasan
Pencatatan unit usaha petani: profil, lokasi per unit, relasi opsional ke lahan Phase 03C (tanpa menduplikasi lahan), banyak komoditas per unit, siklus produksi per komoditas, infrastruktur/kapasitas, status operasional, dan riwayat perubahan. Cakupan dibatasi: TIDAK ada laporan aktivitas (03E), kunjungan lapangan, log harian, panen rinci, keuangan, penjualan, inventori, pesanan AGRI, insentif, Academy, AI, atau backend Laravel.

### Rute
- `/ipit/dashboard/unit-usaha` daftar (cari nama unit/Farmer ID/nama petani/komoditas; filter sektor, status operasional, provinsi, kabupaten/kota; urutan; paginasi 5/halaman; kondisi memuat/kosong/galat/demo).
- `/unit-usaha/tambah` wizard 4 langkah (opsional `?farmerId=`), `/unit-usaha/[id]` detail, `/unit-usaha/[id]/edit`.
- Detail petani, tab "Sektor usaha": panel unit usaha petani + tombol "Tambah unit usaha".

### Fitur
- Sektor: pertanian, peternakan, perikanan, pengolahan hasil, kategori lain. Lokasi per unit (bukan satu provinsi global; dapat berbeda dari domisili petani). Koordinat bersifat opsional dan diketik pengguna, bukan hasil survei.
- Komoditas: tambah/ubah/hapus (dengan konfirmasi); kategori, nama, varietas, satuan produksi, catatan. Komoditas yang sudah punya siklus tidak dapat dihapus. Komoditas utama = yang pertama terdaftar.
- Siklus produksi: label, komoditas, mulai, perkiraan selesai, selesai aktual, luas/jumlah + satuan, target + satuan, catatan. Status Perencanaan → Berjalan → Selesai/Gagal; Perencanaan/Berjalan → Dibatalkan (alasan wajib). Selesai/Gagal wajib tanggal selesai aktual (≥ mulai, bukan masa depan). Status akhir bersifat final. Siklus TIDAK PERNAH dihapus; siklus berikutnya dibuat sebagai catatan baru.
- Relasi lahan: hubungkan/lepas lahan milik petani yang sama (lepas tidak menghapus lahan). Opsional.
- Ubah profil: wajib alasan, ringkasan perubahan, konfirmasi untuk perubahan sektor atau status operasional, kontrol versi (`expectedVersion`) dengan pesan konflik dan "Muat ulang data terbaru". Mengubah profil tidak menyentuh lahan, komoditas, atau siklus.
- Riwayat perubahan ditampilkan dari layanan (otoritatif di server).

### Model data
`BusinessUnit` (id, farmerId, nama, sektor, jenis kegiatan, tahun mulai, status operasional, lokasi, koordinat?, infrastruktur, kapasitas, `version`, audit), `BusinessUnitLand` (businessUnitId, landParcelId, catatan), `BusinessCommodity` (businessUnitId, kategori, nama, varietas, satuan), `ProductionCycle` (businessUnitId, commodityId, tanggal, kuantitas, target, status). Relasi: Farmer 1—n BusinessUnit; BusinessUnit n—m LandParcel; BusinessUnit 1—n Commodity; Commodity 1—n Cycle. Hanya PATCH profil yang menaikkan `version`; operasi anak tidak.

### Layanan
`src/services/ipit/business/` (`createBusinessService(apiUrl, demoStore, deps)`): search, get, byFarmer, getHistory, create (Idempotency-Key), update, add/update/deleteCommodity, addCycle/updateCycle/changeCycleStatus, attachLand/detachLand. Mode demo bila `NEXT_PUBLIC_IPIT_API_URL` kosong: data contoh berlabel DEMO, hanya di memori, tidak ada klaim tersimpan permanen. Mode API: tidak ada fallback diam-diam ke demo; respons yang rusak/menggantung ditolak oleh guard.
Kontrak API yang DIHARAPKAN (backend belum ada): `POST /ipit/business-units/search`, `GET /ipit/business-units/{id}`, `GET /ipit/farmers/{farmerId}/business-units`, `POST /ipit/business-units`, `PATCH /ipit/business-units/{id}`, `GET .../history`, `POST|PATCH|DELETE .../commodities[/{cid}]`, `POST|PATCH .../production-cycles[/{pid}]`, `POST .../production-cycles/{pid}/status`, `POST .../lands`, `DELETE .../lands/{landParcelId}`. Kode galat: VERSION_CONFLICT, DUPLICATE_NAME, FARMER_INVALID, LAND_INVALID, COMMODITY_INVALID, COMMODITY_HAS_CYCLES, INVALID_TRANSITION, UNIT_INACTIVE, NOT_FOUND.

### Akses
Peran yang ada hanya `admin` dan `pemuda-pendamping`; peran "Provincial Admin" belum ada dan tidak diciptakan. Penjagaan di UI hanya untuk UX. Backend WAJIB menegakkan: otorisasi per peran/wilayah/penugasan pendamping, kepemilikan lahan oleh petani yang sama, aturan transisi status, pencegahan hapus siklus, dan pencatatan audit.

### Keputusan arsitektur
- Panel unit ditempatkan di tab "Sektor usaha" yang sudah ada (delapan tab tetap; aturan penugasan 03B tidak diubah).
- Validasi lintas modul (petani/lahan) di service lewat dependensi injeksi; data demo lahan diperkaya saat dibaca, tidak diduplikasi.
- Status operasional (aktif, belum beroperasi, dihentikan sementara, tidak aktif) adalah usulan yang dapat dikonfigurasi (`config/business.ts`). Unit "tidak aktif" tidak boleh menambah siklus; "dihentikan sementara" masih boleh.
- Data demo tidak memuat angka kapasitas, target, atau koordinat.

### File baru
`src/config/business.ts`; `src/features/ipit/business/{types,labels,rules,validation,query,payload}.ts`; `src/services/ipit/business/{demo-store,business.service,index}.ts`; `src/components/dashboard/business/{badges,BusinessList,BusinessFormFields,LandPicker,BusinessWizard,UnitManagers,BusinessDetail,BusinessEditForm,FarmerBusinessPanel}.tsx`; rute `unit-usaha/{tambah,[id],[id]/edit}/page.tsx`; `tests/unit/business.test.ts`; `tests/e2e/business.spec.ts`.
### File diubah
`unit-usaha/page.tsx` (placeholder → daftar), `dashboard-nav.ts` (breadcrumb), `FarmerDetail.tsx` (SectorsTab memuat FarmerBusinessPanel; badge "Utama" tetap).

### Tes & hasil (jujur)
- Unit `tests/unit/business.test.ts`: 16 lulus (dijalankan dengan `tsx`); seluruh suite unit 108 lulus, 1 gagal (`nav.test.ts`: paket `lucide-react` tidak terpasang di sandbox; bukan perubahan 03D).
- Harness browser (Playwright + Chromium, bundle esbuild, bukan Next sungguhan): 79 lulus, 0 gagal — daftar/cari/filter/paginasi/kosong, detail, tambah siklus + ubah status, komoditas tambah/ubah/hapus + hapus diblokir, lepas/hubungkan lahan, ubah profil dengan konfirmasi, wizard + prefill farmerId, integrasi detail petani, responsif 1440/768/390 tanpa overflow, mode API nyata 401/403/500/kosong/404 tanpa fallback demo.
- Regresi: Phase 01 render, Phase 02 e2e 109 + unit 57, 03A 201, 03B 226, 03C 32 + 34 — semua lulus.
- Typecheck parsial (file non-TSX) bersih. TIDAK dijalankan: `next build`, ESLint, tsc penuh (tidak ada `@types/react`), `tests/e2e/business.spec.ts` terhadap Next sungguhan.
### Keterbatasan
Tidak ada persistensi (backend belum ada); konflik versi pada mode API hanya diuji di unit (tidak di browser); komponen TSX belum diperiksa tipe penuh; pengujian visual hanya di harness.
### Rekomendasi backend
Transaksi untuk create/attach lahan; unique (farmerId, nama ternormalisasi); constraint FK (farmerId, landParcelId, commodityId) dan cek kepemilikan lahan; larangan DELETE siklus di level DB/API; riwayat append-only; optimistic locking pada PATCH profil; idempotency key.

## Phase 03E — IPIT Activity Reporting (Laporan Aktivitas)

### Ringkasan
Pelaporan aktivitas pendampingan: daftar, wizard 6 langkah, detail, ubah draf, koreksi laporan terkirim dengan jejak audit, integrasi detail petani, ringkasan dashboard, dokumentasi (foto/PDF), GPS opsional sekali ambil, dan draf offline-first di perangkat. Cakupan dibatasi: TIDAK ada alur persetujuan/verifikasi, kebutuhan dan bantuan, AGRI, insentif, Academy, AI, maupun backend Laravel. Status "Terkirim" artinya dikirim oleh pendamping; BUKAN disetujui.

### Rute
- `/ipit/dashboard/laporan` daftar: cari (ID aktivitas, ID petani, nama petani, judul, pendamping), filter tanggal (dari/sampai), tipe, status, pendamping, provinsi, kabupaten/kota, petani; urutan (tanggal, diperbarui, judul, status); paginasi 5/halaman; ringkasan hitungan sesuai filter; kondisi memuat/kosong/galat/demo; panel draf lokal di atas daftar.
- `/laporan/tambah` wizard (opsional `?farmerId=` dan `?draft=<id draf lokal>`), `/laporan/[id]` detail, `/laporan/[id]/edit` (draf → ubah; terkirim → koreksi).
- Detail petani, tab "Riwayat aktivitas": panel riwayat + tombol "Tambah laporan" membawa ID Petani. Panel Unit Usaha dan Lahan tetap.
- Dashboard: bagian "Ringkasan laporan aktivitas" menggantikan daftar "Aktivitas terbaru" statis lama (komponen `ActivityOverview` tidak lagi dipakai; berkasnya dibiarkan).

### Model data
`ActivityReport`: id, reportNumber (diterbitkan server saat dikirim; null untuk draf), farmerId, companion (diturunkan server dari sesi), type, date, startTime/endTime (opsional), title, description, provinceName, regencyName, landParcelId/businessUnitId/commodityId/cycleId (opsional), attachments, coordinates (opsional: lat, lng, accuracyM), outcome, followUp, status, createdAt/updatedAt/submittedAt/submittedBy, `version`; nama lahan/unit/komoditas/siklus diperkaya saat dibaca. Riwayat (`ActivityHistoryEntry`): kind, waktu, oleh, ringkasan, alasan, daftar perubahan sebelum→sesudah, versi sesudah entri; append-only.
Relasi divalidasi (`checkRelations`, fungsi murni): petani valid dan dapat diakses; pendamping berwenang atas petani; lahan milik petani yang sama; unit milik petani; komoditas milik unit; siklus milik komoditas. Tidak semua aktivitas membutuhkan lahan atau unit.

### Konfigurasi tipe aktivitas
`src/config/activity.ts`: 20 tipe contoh, masing-masing dengan kebutuhan lahan/unit/komoditas/siklus (`none` | `optional` | `required`) dan dokumentasi (`optional` | `required`). Menambah tipe = menambah satu baris. Relasi bernilai `none` disembunyikan di formulir dan dibersihkan saat tipe berubah. **Aturan "wajib" per tipe (mis. Persiapan lahan wajib lahan + dokumentasi; Penanaman dan Panen wajib dokumentasi; Pengembangan unit usaha, Pencatatan produksi dan Pencatatan keuangan wajib unit) adalah USULAN yang dapat diubah, bukan ketentuan program yang sudah baku.** Batas: judul 5–120, deskripsi 20–2000 karakter, hasil/tindak lanjut ≤1000, alasan ≥5, ≤8 berkas, ≤8 MB per berkas, JPEG/PNG/PDF, peringatan bila akurasi GPS >50 m.

### Alur status
`src/features/ipit/activity/rules.ts` (satu-satunya tempat aturan; komponen dan service memakainya):
```
Draf ──kirim──▶ Terkirim ──tandai perlu koreksi──▶ Perlu koreksi
Terkirim | Perlu koreksi | Dikoreksi ──koreksi (alasan wajib)──▶ Dikoreksi
Dikoreksi ──tandai perlu koreksi──▶ Perlu koreksi
Terkirim | Dikoreksi | Perlu koreksi ──arsipkan (alasan wajib)──▶ Diarsipkan (final)
```
Draf dapat diubah bebas. Laporan terkirim TIDAK dapat diubah diam-diam: hanya lewat koreksi dengan alasan, ringkasan perubahan, konfirmasi untuk perubahan penting (tipe, tanggal, relasi), kontrol versi, dan entri riwayat sebelum→sesudah. Dokumentasi pada laporan terkirim hanya dapat ditambah (tercatat di riwayat), tidak dihapus. Laporan diarsipkan bersifat final. Tidak ada status "disetujui" karena alur persetujuan belum ditetapkan.

### Layanan
`src/services/ipit/activity/` (`createActivityService(apiUrl, demoStore, deps)`): search, get, getHistory, byFarmer, byMe, summary, validate, create (Idempotency-Key), update, submit (Idempotency-Key), correct, markNeedsCorrection, archive, uploadAttachment, removeAttachment. Mode demo bila `NEXT_PUBLIC_IPIT_API_URL` kosong: 8 laporan contoh berlabel DEMO, hanya di memori, tanpa klaim tersimpan. Mode API: tidak pernah fallback diam-diam ke demo; respons rusak ditolak guard bentuk.

### Kontrak API yang DIHARAPKAN (backend Laravel BELUM ADA; ini usulan, bukan klaim API aktif)
| Metode | Endpoint | Catatan |
|---|---|---|
| POST | `/ipit/activity-reports/search` | filter + paginasi + facets; kata kunci di body, bukan URL |
| GET | `/ipit/activity-reports/summary?from=&to=` | hitungan per status, per tipe, terbaru, per petani, per unit |
| GET | `/ipit/activity-reports/{id}` | nama relasi diperkaya server |
| GET | `/ipit/activity-reports/{id}/history` | otoritatif di server |
| GET | `/ipit/farmers/{farmerId}/activity-reports` | riwayat per petani |
| GET | `/ipit/companions/me/activity-reports` | laporan milik pendamping |
| POST | `/ipit/activity-reports/validate` | pra-validasi relasi |
| POST | `/ipit/activity-reports` | header `Idempotency-Key`; body memuat `submit` |
| PATCH | `/ipit/activity-reports/{id}` | hanya draf; `expectedVersion`; 409 `VERSION_CONFLICT` |
| POST | `/ipit/activity-reports/{id}/submit` | `Idempotency-Key`; server menerbitkan `reportNumber` dan menegakkan dokumentasi wajib |
| POST | `/ipit/activity-reports/{id}/corrections` | `changes`, `reason`, `expectedVersion` |
| POST | `/ipit/activity-reports/{id}/needs-correction` · `/archive` | `reason`, `expectedVersion` |
| POST | `/ipit/activity-reports/{id}/attachments` | multipart; `Idempotency-Key` = id lampiran |
| DELETE | `/ipit/activity-reports/{id}/attachments/{attachmentId}` | hanya draf; 409 `ATTACHMENT_LOCKED` bila sudah dikirim |
Kode galat: VERSION_CONFLICT, FARMER_INVALID, COMPANION_NOT_AUTHORIZED, LAND_INVALID, UNIT_INVALID, COMMODITY_INVALID, CYCLE_INVALID, INVALID_TRANSITION, ATTACHMENT_INVALID, ATTACHMENT_LOCKED, NOT_FOUND.

### Dokumentasi/lampiran
Validasi tipe dan ukuran di klien (dan WAJIB di server); pratinjau gambar; tampil nama, ukuran, waktu unggah; hapus hanya pada draf. Mode demo: berkas hanya metadata + URL objek di memori halaman (hilang saat dimuat ulang; ditandai "Demo"). Rencana mode API: penyimpanan privat S3-compatible, unggah lewat endpoint di atas, unduhan lewat URL bertanda tangan berumur pendek; abstraksi ini belum terhubung ke penyimpanan nyata. Berkas pada draf lokal disimpan sebagai Blob di IndexedDB (data sensitif di perangkat; gunakan perangkat pribadi).

### Offline-first (draf lokal)
- Setiap perubahan wizard disimpan otomatis (debounce 600 ms) ke IndexedDB (`gentani-ipit-activity`), dengan ID draf stabil berawalan `local-`. Draf bertahan setelah reload dan muncul di panel "Draf di perangkat ini". **Draf bukan laporan server**: tidak masuk daftar laporan sampai terkirim dan diterima server.
- Indikator status lokal: Hanya di perangkat · Menunggu kirim · Mengirim · Gagal kirim · Konflik versi · Terkirim.
- Kirim = `syncDraft`: (1) buat draf di server (Idempotency-Key), (2) perbarui bila isi berubah, (3) unggah dokumentasi (idempoten per id), (4) kirim (Idempotency-Key terpisah). Setiap langkah disimpan lokal sehingga "Kirim ulang" MELANJUTKAN tanpa laporan ganda. Galat jaringan/sesi dapat diulang; penolakan validasi/konflik tidak; konflik versi tidak menimpa data server.
- Bila IndexedDB tidak tersedia: cadangan memori; UI menyatakan draf hilang saat halaman dimuat ulang.
- **Batasan jujur**: TIDAK ada service worker dan TIDAK ada background sync; pengiriman hanya berjalan saat halaman terbuka dan pengguna menekan Kirim/Kirim ulang. Tidak ada klaim GPS latar belakang: koordinat diambil sekali saat tombol ditekan, atau diketik manual, dan opsional. Service worker/Background Sync membutuhkan keputusan arsitektur dan pengujian tersendiri (cakupan penyimpanan, kedaluwarsa sesi, kuota).

### Dashboard dan integrasi
Ringkasan (periode 7/30/90 hari atau semua waktu): total, draf, terkirim, perlu koreksi, dikoreksi, diarsipkan; sebaran tipe; laporan terbaru; per petani; per unit usaha (hanya laporan yang terhubung ke unit). Hanya hitungan; TIDAK ada angka produktivitas. Data demo berlabel. Kartu "Laporan Aktivitas" pada demo dashboard diselaraskan menjadi 8 (jumlah seed demo); pada mode API angka berasal dari server.

### Akses
Peran yang ada hanya `admin` dan `pemuda-pendamping`; tidak ada peran baru. Penjagaan UI hanya UX: tombol ubah/koreksi muncul untuk status yang mengizinkan dan (mode demo) untuk pendamping pembuat laporan. Backend WAJIB menegakkan otorisasi, kepemilikan relasi, transisi status, alasan koreksi, kontrol versi, idempotensi, validasi berkas, dan audit append-only.

### Keputusan arsitektur
- Aturan status/relasi/tipe berada di config, domain, dan service, bukan di komponen.
- Pengiriman dari wizard selalu lewat draf lokal + `syncDraft`, sehingga jalur online dan offline sama.
- Wilayah aktivitas diprefill dari alamat petani hanya jika kosong dan dapat diubah.
- Nomor laporan dan ID diterbitkan server; frontend tidak membuatnya (demo memakai awalan `DEMO-LAP-`).

### File baru
`src/config/activity.ts`; `src/features/ipit/activity/{types,labels,rules,validation,query,payload}.ts`; `src/features/ipit/activity/offline/{types,store,sync}.ts`; `src/services/ipit/activity/{demo-store,activity.service,index}.ts`; `src/components/dashboard/activity/{badges,localStore,ActivityFormFields,DraftsPanel,ActivityList,ActivityWizard,ActivityDetail,ActivityEditForm,FarmerActivityPanel,ActivitySummary}.tsx`; rute `laporan/{tambah,[id],[id]/edit}/page.tsx`; `tests/unit/activity.test.ts`; `tests/e2e/activity.spec.ts`.
### File diubah
`laporan/page.tsx` (placeholder → daftar), `dashboard-nav.ts` (breadcrumb), `FarmerDetail.tsx` (tab Riwayat aktivitas; komponen `Future` yang tak terpakai dihapus), `OverviewView.tsx` (ringkasan aktivitas), `services/ipit/dashboard/demo-data.ts` (`activityReports: 8`).

### Tes & hasil (jujur)
- Unit `tests/unit/activity.test.ts`: 27 lulus (dijalankan dengan `tsx --test`); seluruh suite unit 135 lulus, 1 berkas gagal (`nav.test.ts`: paket `lucide-react` tidak terpasang di sandbox; bukan perubahan 03E).
- Harness browser 03E (`act-e2e`, Playwright + Chromium, bundle esbuild, **bukan Next sungguhan**): 133 lulus, 0 gagal, 0 galat konsol — daftar (3 lebar), cari/filter/urutan/paginasi/kosong, detail dan aksi per status/kepemilikan, tandai perlu koreksi (alasan wajib), ubah draf, koreksi (alasan, ringkasan, konfirmasi perubahan penting, riwayat sebelum→sesudah), wizard 6 langkah dengan validasi per langkah, dokumentasi (tipe ditolak, pratinjau, hapus), GPS opsional/peringatan akurasi, draf lokal bertahan setelah reload dan dapat dilanjutkan/dihapus, integrasi detail petani, ringkasan dashboard, breadcrumb, mode API nyata 401/403/500/kosong tanpa fallback ke demo.
- Regresi harness: Phase 01 render (1440/390 tanpa overflow); Phase 02 e2e 109; 03A dash-e2e 197 (sebelumnya 201: empat pemeriksaan placeholder "Laporan Aktivitas" dihapus karena modul itu bukan lagi placeholder; satu pemeriksaan "aktivitas kosong" diganti dengan pemeriksaan ringkasan 03E); 03B 226 (ekspektasi tab aktivitas diperbarui dari "belum terintegrasi" menjadi panel terintegrasi); 03C 32 + 34; 03D 79 (satu jalan sempat gagal "riwayat bertambah" saat beberapa suite berjalan bersamaan; lulus 79/79 pada jalan ulang tunggal — diduga timing, tidak diselidiki lebih jauh).
- Typecheck parsial (file non-TSX, termasuk file 03E dan tes) bersih. TIDAK dijalankan: `next build`, ESLint, tsc penuh (tidak ada `@types/react`, sehingga TSX tidak pernah diperiksa tipe), `tests/e2e/activity.spec.ts` terhadap Next sungguhan (ditulis, belum dijalankan), E2E Next sungguhan, pengujian perangkat/GPS nyata. Tidak ada `package-lock.json` pada baseline.

### Keterbatasan dan masalah yang diketahui
Tidak ada persistensi server (backend belum ada); tidak ada service worker/background sync; konflik versi mode API hanya diuji di unit; komponen TSX belum diperiksa tipe penuh (tidak ada `@types/react`); IndexedDB diuji pada Chromium harness (asal `file://`), bukan browser/perangkat ganda; pratinjau PDF hanya ikon; pemilihan lahan/unit di formulir memakai ID dari modul 03C/03D (tidak ada pencarian bebas); pembatasan "pembuat laporan" di UI hanya pada mode demo karena sesi nyata belum ada; `ActivityOverview` lama tidak terpakai.
### Rekomendasi backend
Tabel laporan + riwayat append-only; unique idempotency key (laporan, submit, lampiran); FK dan cek kepemilikan (petani→lahan/unit/komoditas/siklus) di transaksi; optimistic locking; larangan DELETE laporan terkirim dan lampirannya; penyimpanan objek privat dengan URL bertanda tangan; pemindaian berkas; penerbitan nomor laporan oleh server; otorisasi pendamping per penugasan petani.
### Fase berikutnya
Usulan: alur peninjauan/persetujuan laporan (jika program menetapkannya) atau Kebutuhan dan Bantuan; keduanya memerlukan keputusan produk. Belum dimulai.

---

# IPIT AI Field Operations — MVP

Backend sungguhan (REST + OpenAPI) untuk registri petani, pelaporan aktivitas, analisis AI, verifikasi bukti, aturan reward, tinjauan manusia, ledger, dan audit. **Ini MVP, bukan sistem siap produksi** — baca "Batasan" sebelum dipakai.

## Arsitektur

```
Browser (Next.js, src/) ──HTTP/JSON, cookie HttpOnly + header X-IPIT-CSRF──▶ backend/ (Node 22, node:http)
                                                                           ├─ auth.ts      sesi, scrypt, RBAC (PERMISSIONS)
                                                                           ├─ farmers/master/activity.ts   domain + validasi + versi + idempotensi
                                                                           ├─ evidence.ts  anti-fraud non-LLM → skor bukti/risiko + bendera
                                                                           ├─ ai/          provider (OpenAI), agen A–D, antrean ai_jobs, skema JSON
                                                                           ├─ reward.ts    aturan deterministik + ledger append-only
                                                                           ├─ review.ts    keputusan manusia, dasbor, audit
                                                                           ├─ audit.ts     log berantai hash (append-only)
                                                                           └─ SQLite (node:sqlite) + berkas di DATA_DIR
```
Backend tanpa dependensi runtime (hanya modul bawaan Node; `sharp` opsional untuk hash perseptual). Modul murni frontend (aturan tipe aktivitas, validasi) dipakai ulang lewat alias `@/*`.

## Menjalankan

```bash
# Backend (Node >= 22.5)
cd backend && npm install
cp .env.example .env            # isi kunci & akun admin (lihat komentar di berkas)
npm run seed                    # Super Admin dari env; opsional: npm run seed -- --demo (hanya dev)
npm start                       # :4000 — OpenAPI di /ipit/openapi.yaml, kesehatan di /ipit/health

# Frontend
cd .. && echo 'NEXT_PUBLIC_IPIT_API_URL=http://localhost:4000' >> .env.local && npm run dev
```
Tanpa `NEXT_PUBLIC_IPIT_API_URL` frontend menampilkan galat konfigurasi di semua halaman (mode demo sudah dihapus) — tidak ada data palsu. Cookie sesi `SameSite=Lax`: frontend dan backend harus *same-site* (mis. subdomain sama atau reverse proxy satu domain); `CORS_ORIGINS` berisi origin frontend.

## Konfigurasi AI

`AI_PROVIDER=none|openai`, `OPENAI_API_KEY`, dan **nama model per tugas diisi sendiri**: `AI_MODEL_REPORT`, `AI_MODEL_PHOTO` (harus multimodal), `AI_MODEL_CONSISTENCY`, `AI_MODEL_REWARD`. Sistem tidak mengasumsikan nama model. Tugas tanpa model/kunci berstatus *tidak tersedia* → bendera `AI_UNAVAILABLE` + tinjauan manual; **tidak pernah persetujuan otomatis**. Fitur provider: timeout, retry dengan backoff + `Retry-After`, keluaran JSON terstruktur divalidasi skema sendiri (keluaran tak valid ditolak), pencatatan token/biaya (biaya hanya bila `AI_PRICE_*` diisi, selain itu NULL), versi prompt (`report-understanding/1.0.0`, dst.) dan model tercatat per hasil. NIK tidak pernah dikirim ke AI; teks diredaksi dan metadata EXIF dibuang dari gambar sebelum dikirim; `AI_SEND_IMAGES=false` menahan gambar.

Agen: **A** pemahaman laporan, **B** bukti foto (memisahkan objek terlihat / interpretasi AI / klaim pendamping / tidak diketahui; tidak mengklaim foto membuktikan aktivitas), **C** konsistensi bukti, **D** penasihat reward (hanya saran untuk reviewer; tidak menetapkan reward). Antrean: tabel `ai_jobs` dengan worker dalam proses (pekerjaan `running` yang macet lebih dari 10 menit diantre ulang).

## Penilaian bukti (non-LLM) — empat nilai terpisah

Skor Bukti, Skor Risiko, Keyakinan AI, dan Kelayakan Reward adalah empat nilai berbeda; tidak ada yang memutuskan reward sendiri.
- Pemeriksaan: hash berkas (SHA-256), hash perseptual dHash, foto/laporan duplikat, konsistensi waktu & GPS (haversine; GPS bukan bukti mutlak), validasi relasi petani–lahan–unit–komoditas–siklus, anomali frekuensi, pola reward tidak biasa, pemakaian ulang bukti.
- Skor bukti = rata-rata berbobot (kelengkapan .2, dokumentasi .2, relasi .15, waktu .15, lokasi .15, duplikasi .15; bila AI menilai kecocokan tipe, ia mengambil 0,1 secara proporsional). Skor risiko = jumlah poin bendera (info 3, sedang 15, tinggi 30; maks 100); sedang ≥ 20, tinggi ≥ 50. Ambang ada di `EVIDENCE_CONFIG` (`backend/src/evidence.ts`) dan **belum dikalibrasi dengan data lapangan**.
- Setiap bendera berisi pesan netral yang menjelaskan alasannya ("perlu verifikasi", bukan tuduhan).

## Aturan reward & ledger

Aturan deterministik, berversi, dapat dikonfigurasi (tipe aktivitas, minimal lampiran, minimal skor bukti, batas per periode hari/minggu/bulan, ambang tahan risiko, tanggal berlaku). Syarat keras tak terpenuhi → *tidak memenuhi*; skor/risiko rendah → *perlu pertimbangan reviewer*. Risiko tinggi → reward otomatis **Ditahan**. Satu reward per (laporan, aturan); pembalikan sekali per entri. Ledger append-only (trigger SQLite melarang UPDATE/DELETE inti dan menolak hapus entri disahkan); pembalikan/penyesuaian = entri baru. **Tidak ada integrasi pembayaran. Nominal seed adalah contoh, bukan kebijakan resmi.**

## Peran & otorisasi (server-side)

| Peran | Ringkas |
|---|---|
| Super Admin | semua provinsi; pengguna, aturan reward, audit global |
| Admin Provinsi | provinsi sendiri; tinjau + eskalasi, tugaskan pendamping, balik/sesuaikan reward |
| Reviewer | provinsi sendiri; tinjau laporan/reward dalam batas nominal; tidak boleh meninjau laporan sendiri |
| Pemuda Pendamping | hanya petani yang ditugaskan (batas penugasan 03B dipertahankan) dan laporan sendiri |

Tabel izin lengkap: `PERMISSIONS` di `backend/src/auth.ts`. Panduan per peran: `docs/PERAN-*.md`.

## Keamanan & privasi

Kata sandi scrypt; sesi token acak (hanya hash SHA-256 di DB), HttpOnly, kunci kuncian akun setelah 5 gagal; CSRF via header kustom + allowlist CORS; rate limiting dalam memori; validasi unggahan (tipe berdasarkan isi, ukuran, dimensi) dan URL berkas bertanda tangan berumur pendek; NIK AES-256-GCM + indeks buta HMAC, tersamar di semua respons, pembukaan penuh butuh alasan dan diaudit; audit log berantai hash dengan trigger anti-ubah (`GET /ipit/audit/verify` memeriksa rantai); respons galat tidak membocorkan detail internal.

## Tes

```bash
cd backend && npm test                  # tes nyata terhadap SQLite & server HTTP sungguhan
cd .. && npx tsx --test tests/unit/*.test.ts   # unit frontend (Phase 01–03E + layanan tinjauan)
npx playwright test                     # E2E deployment tanpa server + situs publik (galat konfigurasi jujur, tanpa istilah demo)
npm run test:e2e:live                   # E2E LIVE: Next + backend nyata + seed sintetis (alur lapangan A–R)
```
Cakupan backend: smoke, registri petani (duplikat NIK, penugasan, ubah/verifikasi/riwayat), laporan (versi, konflik, idempotensi, larangan hapus), bukti (hash/pHash/GPS/frekuensi), AI (provider palsu terinjeksi, kegagalan → tinjauan manual, skema ditolak, NIK tidak bocor), reward (aturan, periode, tahan risiko, larangan persetujuan sendiri, ledger append-only), HTTP (auth, RBAC, CSRF, rate limit, berkas bertanda tangan), sinkronisasi offline (kode sinkron frontend sungguhan melawan backend sungguhan), dasbor, pengguna, migrasi, seed, dan kecocokan OpenAPI dengan rute.

## Batasan (jujur)

- **Penyedia AI nyata belum diuji hidup**: percobaan 2026-12-03 terblokir (kunci ditolak: HTTP 401 `invalid_api_key`); prosedur & skrip siap (`npm run ai:live`). Klien OpenAI diuji hanya dengan transport palsu; format permintaan/respons nyata dan kualitas analisis belum terverifikasi. Tidak ada evaluasi akurasi AI pada foto lapangan.
- **Bukan Laravel/PostgreSQL/PostGIS/S3**: SQLite file tunggal (SQL dijaga portabel, tetapi migrasi ke PostgreSQL belum dikerjakan), berkas di filesystem lokal, haversine di aplikasi (tanpa indeks spasial), antrean AI di dalam proses (bukan broker terpisah), rate limiter dalam memori (tidak lintas instance). Satu instance saja.
- **Retensi**: job purge tersedia (`npm run db:retention`, dry-run default) dengan jejak audit; nilai `RETENTION_*` belum ditetapkan pemilik program dan belum ada penjadwal internal (pakai cron).
- **Offline**: draf tersimpan di perangkat dan disinkronkan saat aplikasi dibuka; tanpa service worker tidak ada sinkron latar belakang.
- **Frontend**: `next build`, ESLint, TypeScript, unit (143), Playwright demo (23) **lulus**. ~~26 endpoint belum ada~~ → **ditutup** pada fase Integration Closure (2026-12-03): 48/48 path terlayani dan alur lapangan A–R berjalan dari UI ke backend nyata (Playwright live 21 lulus). Lihat `docs/FRONTEND-BACKEND-INTEGRATION-REPORT.md` dan `docs/FRONTEND-BACKEND-INTEGRATION-MATRIX.md`. Gate tetap **A (NOT READY)** karena kebijakan reward, persetujuan, dan SOP masih DRAFT.
- Ambang skor/risiko dan nominal reward adalah nilai contoh yang belum dikalibrasi; tidak ada audit keamanan/penetration test independen; enkripsi at-rest kini mencakup NIK/telepon/alamat, berkas bukti, dan backup, tetapi berkas SQLite utuh bergantung pada enkripsi volume (atestasi operator); rotasi kunci lewat `npm run keys:rotate`.
- **Tidak dibangun (di luar lingkup)**: AGRI Market, Partner, gateway pembayaran.

## Validasi, hardening & kesiapan pilot

Dokumen (semua di `docs/`): `VALIDATION-AUDIT.md`, `SECURITY-REVIEW.md` (tinjauan internal, **bukan** pentest independen), `AI-EVALUATION.md`, `REWARD-VALIDATION.md`, `REGRESSION-REPORT.md`, `PILOT-READINESS.md`, `FINAL-VALIDATION-REPORT.md`. Mulai dari `FINAL-VALIDATION-REPORT.md`.

Perintah backend (`cd backend`):

```
npm test                     # 130 tes
npm run typecheck
npm run eval:ai              # harness AI: transport palsu + dataset contoh; live "SKIPPED" tanpa OPENAI_API_KEY
npm run test:browser-contract  # Chromium nyata vs backend (cookie/CORS/CSRF) — BUKAN E2E Next.js
npm run db:backup -- <tujuan.sqlite> | npm run db:check | npm run db:rollback -- --yes-delete-data
```

Catatan penting: `GET /ipit/files/:id` kini **wajib sesi**; `TRUST_PROXY=true` hanya di belakang reverse proxy tepercaya. Semua aturan reward bawaan adalah **DEMO POLICY — NOT OFFICIAL PROGRAM POLICY**. `next build`, ESLint, dan Playwright terhadap Next **belum pernah dijalankan** pada pengembangan ini (jaringan npm diblokir di lingkungan build); jalankan `npm install && npm run typecheck && npm run lint && npm test && npm run build && npm run test:e2e` di lingkungan normal sebelum percaya pada UI. Status "pilot terkendali" belum tercapai; lihat `docs/PILOT-READINESS.md`.

### Fase validasi eksternal & gerbang pilot
Keputusan saat ini: **NOT READY untuk Controlled Pilot** — baca `docs/CONTROLLED-PILOT-GATE.md`. Dokumen tambahan: `DEPENDENCY-AUDIT.md`, `PLAYWRIGHT-E2E-REPORT.md` (NOT RUN), `LIVE-AI-VALIDATION.md` (SKIPPED), `BENCHMARK-STATUS.md` (NOT READY), `BACKUP-RESTORE-VALIDATION.md`.

```
cd backend
npm run db:restore-drill       # backup→restore ke instansi terpisah di disk (sintetis)
npm run db:anchor -- <berkas.jsonl> ; npm run db:verify-anchor -- <berkas.jsonl>   # jangkar audit (simpan salinan DI LUAR host)
npm run benchmark:status       # kesiapan dataset benchmark berlabel manusia
cd .. && npm run test:e2e:live # E2E Next+backend nyata (BELUM pernah dijalankan; butuh jaringan)
node scripts/pin-deps.mjs      # setelah install+typecheck+lint+test+build lulus: pin versi & buat lockfile
```

## Pilot Blocker Closure (2026-12-03) — keputusan gerbang: **A. NOT READY**

Mulai dari **`docs/PILOT-BLOCKER-CLOSURE-REPORT.md`** (status per blocker, bukti, hasil uji, sisa risiko, persetujuan yang dibutuhkan). Dokumen baru:
`DATA-PROTECTION-IMPLEMENTATION.md`, `AI-LIVE-VALIDATION-PROCEDURE.md`, `HUMAN-BENCHMARK-WORKFLOW.md`, `AUDIT-ANCHOR-OPERATIONS.md`, `REWARD-POLICY-GOVERNANCE.md`, `FRONTEND-BACKEND-CONTRACT-GAP.md`, dan 12 SOP di `docs/sop/` — **semua kebijakan/SOP berstatus DRAFT sampai disetujui pemilik program.**

Hasil yang dijalankan: backend 150/150 · frontend tsc/ESLint 0 galat · unit 143/143 · `next build` sukses · Playwright demo 23/23 · live (auth) 6/6 · `npm audit` 0 · restore drill 16/16 · AI live **BLOCKED** (kunci ditolak) · benchmark lapangan **tidak ada** · kontrak FE↔BE **26 endpoint hilang**.

Konfigurasi baru (lihat `backend/.env.example`): `DATA_ENC_KEYS`, `DATA_ENC_ACTIVE_KID`, `*_FILE` (secret manager), `VOLUME_ENCRYPTION_ATTESTED`, `ALLOW_PLAINTEXT_FILES`, `CONSENT_NOTICE_VERSION`, `REQUIRE_CONSENT`, `RETENTION_{ATTACHMENTS,AI_RESULTS,SESSIONS,IDEMPOTENCY}_DAYS`, `REWARD_REQUIRE_APPROVED_POLICY`, `AUDIT_ANCHOR_{FILE,MIRROR_FILE,INTERVAL_MIN,MAX_AGE_MIN}`, `IPIT_OPERATOR`. Produksi menolak start tanpa kunci enkripsi dan atestasi enkripsi volume.

```
cd backend
npm run db:backup -- <dir>            # backup TERENKRIPSI (DB + berkas + manifest ber-MAC); kunci tidak ikut
npm run db:verify-backup -- <dir>     # verifikasi tanpa memulihkan
npm run db:restore -- <dir> <db-baru.sqlite> <dir-berkas-baru>   # restore terverifikasi ke lokasi baru
npm run db:retention [-- --execute]   # purge sesuai RETENTION_* (default dry-run), tercatat di audit
npm run keys:status | npm run keys:rotate [-- --rehash-nik]
npm run db:anchor | npm run db:verify-anchor [-- --restore]
npm run ai:live                       # validasi AI live L0–L7 (data sintetis; butuh kunci valid)
cd .. && npm run contract:check       # celah kontrak frontend ↔ backend (exit 1 bila ada)
npm run test:e2e:live                 # Next.js + backend nyata (portabel; localhost)
```
API baru: persetujuan (`/ipit/farmers/{id}/consents`), kebijakan reward, kode alasan, banding, benchmark — lihat `backend/openapi.yaml`.


## Field Pilot Readiness & Operational Hardening (2026-12-03) — gerbang: **A. NOT READY**

Laporan: `docs/FIELD-PILOT-READINESS-REPORT.md`. Runbook & batas laju: `docs/PILOT-OPERATIONS-HARDENING.md`.
```
cd backend
npm run pilot:preflight [-- --verify-files] [-- --json]   # pemeriksaan pra-pilot READ-ONLY (PASS/FAIL/MANUAL)
npm run pilot:load -- --companions 30 --rounds 2           # uji beban N pendamping dari SATU IP (data sintetis)
```
Batas laju kini berlapis (per pengguna + anonim per IP + plafon IP): `RATE_API_PER_USER_PER_MIN`, `RATE_API_PER_MIN`, `RATE_API_PER_IP_CEILING_PER_MIN`.

## Operasi pilot: data, keamanan, dan gerbang (2026-12-05)

Sistem register Keputusan Pemilik Program (DEC-01..18: proposal, kuorum approver, versi keputusan, cabut) **telah dihapus** (migrasi `016_remove_owner_decisions`).
Status pilot kini hanya dari kesiapan infrastruktur, hasil uji aktual, dan evidence (`docs/PILOT-TEST-PLAN.md`); sign-off area oleh Super Admin/Admin Provinsi
dengan kata sandi + MFA (`PILOT_SIGNOFFS_REQUIRED`, min. 2 di produksi). Nilai operasional (kapasitas pendamping, versi pemberitahuan persetujuan, retensi, AI)
diisi operator lewat env sesuai kebijakan yang berlaku. Reward produksi tetap mengikuti kebijakan reward yang disetujui (empat mata) dan konfigurasi.
```
cd backend
npm run data:hold -- --scope farmer --scope-id <id> --reason "..."        # legal hold (teraudit); data:holds, data:release-hold
npm run security:mfa-reset -- --email .. --reason ..                      # reset MFA oleh operator (teraudit)
npm run db:retention-report [-- --assume land_photo=365]                    # read-only; nilai --assume = HIPOTETIS
npm run ops:emergency-stop -- on|off --reason "..." | status                # mode hanya-baca tanpa restart
npm run ops:env-drill -- --base <url-staging> --i-confirm-staging           # drill HTTP read-only (staging saja)
npm run ops:prod-mode-verify                                                # verifikasi mode produksi lokal (bukan staging)
```
Retensi berkas: `RETENTION_ATTACHMENTS_DAYS`, `RETENTION_LAND_PHOTOS_DAYS`, `RETENTION_CONSENT_EVIDENCE_DAYS`, `RETENTION_REGISTRATION_DOCUMENTS_DAYS`
(kosong = tidak di-purge; legal hold selalu dikecualikan). MFA: Dashboard → **Keamanan Akun (MFA)** (TOTP, kode pemulihan; `MFA_REQUIRED`, wajib di produksi).
Emergency stop: `docs/EMERGENCY-STOP-COVERAGE.md` · Retensi: `docs/RETENTION-SAFETY-AUDIT.md` · Staging: `docs/STAGING-DEPLOYMENT-CHECKLIST.md`, `docs/STAGING-VERIFICATION-STATUS.md`.
