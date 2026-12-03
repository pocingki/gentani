# GENTANI — Generasi Tani Indonesia (Phase 01)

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

- **Foto**: isi path di `src/content/images.ts` (taruh file di `public/images`). Selama kosong, tampil placeholder bermerek.
- **Tautan placeholder**: `src/lib/site.ts` (`/agri-market`, `/kontak`, `/kebijakan-privasi`, `/syarat-dan-ketentuan`, `/ipit/dashboard`). Halaman ini belum ada dan akan 404 sampai dibangun. Rute `/ipit/*` sudah tersedia sejak Phase 02.
- **Menu IPIT / AGRI Market** di navbar landing menuju section di landing page; ubah di `src/content/navigation.ts`. Tombol "Masuk IPIT" dan CTA IPIT sudah mengarah ke `/ipit/login`, `/ipit`, dan `/ipit/register`.
- **Logo**: `src/components/ui/Logo.tsx` adalah wordmark sementara.
- **Domain**: set `NEXT_PUBLIC_SITE_URL` untuk metadata Open Graph; tambahkan gambar OG di `layout.tsx`.
- **Berita**: seluruh artikel di `landing.ts` adalah contoh dan berlabel "Contoh".

---

## Phase 02 — IPIT Access Portal

Route: `/ipit` (pengenalan), `/ipit/register` (registrasi 5 langkah), `/ipit/login`, `/ipit/application-status`.
`/ipit/dashboard` hanya disiapkan sebagai tujuan login (belum dibangun).

### Struktur tambahan

```
src/
  app/ipit/                 layout + 4 route di atas
  components/portal/        PortalHeader, PortalFooter, StatusBadge, DemoBanner
  components/sections/ipit/ section halaman /ipit
  components/ipit/          register/ (wizard, steps, stepper), login/, status/
  features/ipit/            types.ts, validation.ts (murni, dapat diuji), status.ts (status & timeline)
  services/ipit/            api-client, registration/auth/application/region service, mock/
  config/ipit.ts            dokumen persyaratan, opsi isian, teks persetujuan, ketentuan tambahan
```

### Mode demo vs backend

Tanpa `NEXT_PUBLIC_IPIT_API_URL`, seluruh layanan berjalan dalam **mode demo**: banner kuning tampil, pendaftaran
TIDAK dikirim/disimpan, login tidak dapat memverifikasi akun. Hanya ringkasan non-sensitif (nomor demo + nama)
disimpan di `sessionStorage` agar halaman status dapat didemonstrasikan; NIK, kontak, dan dokumen tidak disimpan.

| Variabel | Fungsi |
| --- | --- |
| `NEXT_PUBLIC_IPIT_API_URL` | Basis URL backend IPIT. Kosong = mode demo. |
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
