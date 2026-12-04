# Matriks Integrasi Frontend ↔ Backend (IPIT)

Tanggal: 2026-12-03 · Status: **hasil audit + keputusan kontrak + implementasi fase Integration Closure**.
Menggantikan daftar celah di `docs/FRONTEND-BACKEND-CONTRACT-GAP.md` (fase sebelumnya: 26 dari 49 path frontend terlayani).
Laporan lengkap, hasil uji, dan gate: `docs/FRONTEND-BACKEND-INTEGRATION-REPORT.md`.

## 1. Cara membaca

Kelas temuan (sesuai brief):

| Kode | Arti |
|---|---|
| **A** | Backend belum ada → dibuat |
| **B** | Kontrak frontend usang / bentuk data tidak cocok → disesuaikan (sisi yang salah yang diubah) |
| **C** | Duplikat/dapat digantikan → **dipertahankan sebagai legacy** (dipakai tes & seed), tidak dipakai UI baru |
| **D** | Hanya demo |
| **E** | Alur kerja keliru / kebijakan belum diputuskan → tidak dibuat; ditolak jujur, didokumentasikan |
| **F** | Sensitif keamanan/privasi → kontrol tambahan |

Kolom "Otorisasi" menyebut izin dari `backend/src/auth.ts` (PERMISSIONS) dan aturan cakupan (`scope.ts`):
super_admin = semua; provincial_admin/reviewer = provinsi sendiri; youth_companion = petani dengan penugasan aktif.
Di luar cakupan selalu **404** (tidak membocorkan keberadaan data).

## 2. Hasil ringkas

| Ukuran | Sebelum | Sesudah |
|---|---|---|
| Path unik dipanggil frontend (pemeriksa literal `scripts/contract-gap.mjs`) | 49 (26 terlayani) | 48 (48 terlayani, 0 hilang)¹ |
| Ketidakcocokan **bentuk** yang tidak terlihat pemeriksa literal | tidak diukur | 9 ditemukan → 8 diperbaiki, 1 ditolak jujur (E) |
| Path berbasis templat yang tidak terdeteksi pemeriksa | tidak diukur | 6 ditemukan → semua dilayani |
| Rute backend (semua terdokumentasi OpenAPI; diperiksa `misc.test.ts`, kini termasuk DELETE) | — | 107 (36 rute baru fase ini) |

¹ 49 → 48 karena `/ipit/farmers/{id}/nik-reveal` dan `/ipit/farmers/{id}/audit` dihapus dari frontend (beralih ke endpoint backend yang sudah ada), sementara `GET /ipit/farmers/{id}/history` kini dipanggil.

**Penting:** pemeriksa literal hanya mencocokkan string path. Bukti integrasi sesungguhnya adalah tes HTTP (`backend/tests/integration.test.ts`) dan **Playwright live** (`tests/e2e-live/field-flow.spec.ts`) terhadap Next.js + backend nyata.

## 3. Matriks endpoint

### 3.1 Pendaftaran pemuda pendamping (prioritas 1)

| Metode & path | Kelas | Keputusan & implementasi | Otorisasi / privasi |
|---|---|---|---|
| `POST /ipit/registrations` | A, F | Dibuat (`registrations.ts`). Multipart; validasi memakai **modul frontend yang sama** (`src/features/ipit/validation.ts`); dokumen diperiksa dari isi (sniff), ukuran per `documentRequirements`; NIK → `nik_enc` + `nik_hash` (HMAC) + `nik_masked`; profil → `profile_enc`; email → `email_hash`; dokumen terenkripsi di penyimpanan privat; nomor `REG-<tahun>-<8 acak>` (tak dapat ditebak). 409 `DUPLICATE_REGISTRATION`. Audit tanpa PII. | **Publik** (tanpa sesi) + batas laju **5 / 10 menit / IP**. Tidak ada URL berkas dikembalikan. |
| `GET /ipit/applications/me` | A | Dibuat. Dicocokkan dengan email akun yang login (HMAC). 404 bila tidak ada. Karena akun hanya ada bila Super Admin membuatnya, status dilaporkan `aktif`. | Sesi wajib (401). Hanya data milik akun sendiri. |
| `GET /ipit/registrations` | A (pendukung) | Dibuat: daftar untuk Super Admin (nomor, nama, NIK tersamar, wilayah, status, jenis dokumen). | `users:manage` (Super Admin). Tanpa kontak/NIK lengkap. |
| *Alur peninjauan pendaftaran (setujui/tolak → buat akun)* | E | **Tidak dibuat**: kebijakan seleksi belum diputuskan pemilik program. Akun tetap dibuat Super Admin via `POST /ipit/admin/users`. | — |

### 3.2 Petani: daftar, cari, detail, duplikat, NIK (prioritas 2–4)

| Metode & path | Kelas | Keputusan & implementasi | Otorisasi / privasi |
|---|---|---|---|
| `POST /ipit/farmers/search` | A, F | Dibuat (`searchFarmersV2`): filter, urut, halaman, faset, `completeness` memakai modul frontend `applyFarmerSearch`. Kueri 16 digit = NIK → dicocokkan via `nik_hash`; diaudit `farmer.search_nik` **tanpa** NIK. POST agar NIK tidak masuk URL/log akses. | `farmer:read` + cakupan. NIK tidak pernah ada di respons. |
| `GET /ipit/farmers` | C | Dipertahankan (legacy, tes/seed). Tidak pernah menerima NIK. | `farmer:read` + cakupan. |
| `GET /ipit/farmers/{id}` | B | Bentuk `Farmer` dilengkapi (`farmerView`): `sectors`, `mainSector`, `gender`, `email`, `occupation`, alamat lengkap (kecamatan/desa/kode pos), persetujuan + bukti + pencatat, `registrationSource`, `registeredAt`. Sebelumnya guard `isFarmer` gagal → halaman detail rusak di mode live. | Cakupan; NIK tersamar saja. |
| `POST /ipit/farmers` | B | Menerima payload wizard (alamat bersarang, sektor, persetujuan) **dan** payload datar lama. `duplicateReview {acknowledged, reason≥5}` sebagai konfirmasi duplikat-mungkin; alasan diaudit. Idempotency-Key. | `farmer:create`; pendamping hanya di provinsinya. email & detail alamat **terenkripsi** (AAD per kolom). |
| `PATCH /ipit/farmers/{id}` | B | Alamat sebagai objek; sektor; pindah provinsi hanya Super Admin; versi (409 `VERSION_CONFLICT`); email/detail alamat disamarkan di audit. | `farmer:update` + cakupan. |
| `POST /ipit/farmers/duplicate-check` | A, F | Dibuat. Mengembalikan **status saja** (`none`/`possible`/`exact`) tanpa data petani lain. Diaudit `farmer.duplicate_check`. | `farmer:create` (reviewer 403); **30/menit/pengguna**. |
| `POST /ipit/farmers/{id}/nik-reveal` | B, F | **Frontend diubah** ke endpoint yang sudah ada `POST /ipit/farmers/{id}/reveal-nik` (tidak membuat duplikat). | Hanya Super Admin, alasan ≥ 10 karakter, selalu diaudit. |
| `GET /ipit/farmers/{id}/audit` | B | **Frontend diubah** ke `GET /ipit/farmers/{id}/history` + adaptor `toAuditEntries` (create→dibuat, update→diubah, assign→penugasan, verify→verifikasi). Entri riwayat kini ber-`id`. | `farmer:read` + cakupan; riwayat tanpa NIK. |
| `GET /ipit/farmers/{id}/assignments` | A | Dibuat (`listAssignments` → `AssignmentRecord[]`). Terlewat pemeriksa literal (path templat). | Cakupan. |
| `POST /ipit/farmers/{id}/assignments` | B | Frontend mengirim `{companionId, reason}` (bukan `toCompanionId`) lalu memuat ulang daftar via GET. | `farmer:assign` (admin). |
| `POST /ipit/farmers/{id}/consent-evidence` | A, F | Dibuat. JPG/PNG/PDF ≤ 5 MB (diperiksa dari isi), terenkripsi, kunci `consent/<petani>/<id>`; tidak ada URL dikembalikan. | `farmer:update`; pendamping hanya bila pendamping aktif. |
| `GET /ipit/companions/me/capacity` | E → A | Batas "maks 2 petani" berasal dari brief (DRAFT), bukan kebijakan resmi → dijadikan konfigurasi `COMPANION_MAX_ACTIVE_FARMERS`. **Tidak diset = tidak ditegakkan** → 404 `POLICY_NOT_SET`; UI menyembunyikan banner. Bila diset: 409 `CAPACITY_FULL` saat membuat/menugaskan. | Hanya pendamping. |
| `POST /ipit/companions/me/capacity-requests` | E | **Tidak dibuat** (alur persetujuan & UI admin belum ada). Frontend mengembalikan penolakan jujur `NOT_IMPLEMENTED`, tidak memalsukan keberhasilan. | — |

### 3.3 Lahan, poligon & GPS (prioritas 5–6) — seluruhnya baru (`lands.ts`)

| Metode & path | Kelas | Implementasi |
|---|---|---|
| `POST /ipit/land/search` | A | Filter/urut/halaman memakai `applyLandSearch` frontend; cakupan = cakupan petani pemilik. |
| `POST /ipit/land/validate-geometry` | A | `checkPolygon` (modul frontend) di server; luas geodesik dihitung server. |
| `POST /ipit/land` | A | Idempotency-Key; wajib persetujuan `data_collection`; status `belum-diukur`; ID Lahan **belum** terbit. |
| `GET` / `PATCH /ipit/land/{id}` | A | Detail `LandParcel`; ubah info (bukan geometri) dengan versi; status hanya ke `tidak-aktif`/`belum-diukur` dengan alasan. |
| `GET /ipit/land/{id}/geometry-history` | A | Tabel `land_geometry_revisions` **append-only** (trigger menolak UPDATE/DELETE selain status verifikasi). |
| `POST /ipit/land/{id}/survey/start` | A | Status `berlangsung`. |
| `PUT /ipit/land/{id}/survey-draft` | A | Draf per (lahan, pengguna). Router & CORS kini mendukung **PUT**. |
| `POST /ipit/land/{id}/survey/submit` | A | Idempotency-Key. Validasi ulang geometri (422 `INVALID_GEOMETRY`), luas dihitung server (nilai klien diabaikan), 409 `GEOMETRY_CONFLICT {serverRevision}` bila revisi dasar beda; survei ulang atas poligon terverifikasi → **revisi tertunda** (poligon berlaku tidak ditimpa); alasan wajib. |
| `POST /ipit/land/{id}/photos` | A, F | Multipart `file`+`metadata`; jenis dari isi; terenkripsi; idempoten per `metadata.id`. **Bug frontend diperbaiki (B)**: unggahan XHR tidak mengirim header CSRF → ditolak server; ditemukan oleh E2E live. |
| `POST /ipit/land/{id}/overlap-check` | A, F | Terhadap semua lahan bergeometri; referensi lahan di luar cakupan **disamarkan** (`parcel: null`). |
| `POST /ipit/land/{id}/verification-requests` | A | Ajukan ulang verifikasi. |
| `POST /ipit/land/{id}/review` | A, F | `farmer:verify`; **empat mata**: pengukur tidak dapat memverifikasi survei sendiri (403 `SELF_REVIEW`); ID Lahan `LHN-<tahun>-<urut>` terbit saat verifikasi pertama; diaudit `land.review`. |
| `POST /ipit/farmers/{id}/lands` | C | Legacy data induk minimal (tes/seed). UI memakai `POST /ipit/land`. |

### 3.4 Unit usaha, komoditas, siklus (prioritas 7) — baru (`units.ts`)

| Metode & path | Kelas | Implementasi |
|---|---|---|
| `POST /ipit/business-units/search` | A | `applyBusinessSearch` frontend; cakupan. |
| `POST /ipit/business-units` | A | Idempotency-Key; 409 `FARMER_INVALID` / `DUPLICATE_NAME` / `LAND_INVALID` (lahan harus milik petani yang sama); wajib persetujuan. |
| `GET` / `PATCH /ipit/business-units/{id}` | A | Bentuk `BusinessUnit` lengkap; ubah dengan alasan ≥ 5 dan versi. |
| `GET /ipit/business-units/{id}/history` | A | Dari jejak audit (`entity_type='business_unit'`). |
| `POST /ipit/business-units/{id}/commodities` | B | Rute lama mengembalikan komoditas; kontrak 03D mengharapkan **unit lengkap** → handler diganti `addCommodityV2`. |
| `PATCH` / `DELETE …/commodities/{cid}` | A | Hapus = lunak (`removed_at`); 409 `COMMODITY_HAS_CYCLES`. Laporan aktivitas & data induk mengabaikan komoditas terhapus. |
| `POST …/production-cycles`, `PATCH …/{cid}`, `POST …/{cid}/status` | A | Siklus tidak dapat dihapus (trigger); transisi divalidasi (409 `INVALID_TRANSITION`). |
| `POST …/lands`, `DELETE …/lands/{landId}` | A | Hubungkan/lepas lahan (data lahan tidak berubah). |
| `GET /ipit/farmers/{id}/business-units` | A | Dipakai formulir aktivitas; terlewat pemeriksa literal (path templat). |
| `POST /ipit/farmers/{id}/business-units`, `POST /ipit/commodities/{id}/cycles` | C | Legacy (tes/seed). |

Tulis (mutasi) lahan & unit: `master:write` **dan** — untuk pendamping — harus pendamping aktif petani tersebut.

### 3.5 Dashboard (prioritas 8)

| Metode & path | Kelas | Implementasi |
|---|---|---|
| `GET /ipit/dashboard/overview` | A | Dibuat (`overview.ts`): jumlah petani/unit/lahan/luas, laporan terkirim, insentif tertunda, petani & aktivitas terbaru — **semua dari database dalam cakupan sesi**. `landMap.configured=false` (peta dasar belum dikonfigurasi). |
| `GET /ipit/notifications/unread-count` | A / D | Backend **tidak memiliki modul notifikasi** → `{count: 0}` dan `notifications: []`. Benar secara faktual, bukan data contoh. Didokumentasikan sebagai celah. |

### 3.6 Sudah terlayani sebelum fase ini (tidak diubah kontraknya)

Auth (`login`, `token`, `session`, `logout`), admin pengguna, persetujuan petani (`consents`), verifikasi petani, riwayat petani, laporan aktivitas (cari, ringkasan, validasi, buat, ubah, kirim, koreksi, arsip, lampiran, berkas bertanda tangan), tinjauan (antrean, detail, keputusan, coba ulang AI), ledger reward (keputusan, pembalikan, penyesuaian), aturan & kebijakan reward, banding, benchmark, dashboard operasi, audit (+ verifikasi rantai).

## 4. Catatan kontrak lintas-endpoint

- **Galat:** `{message, code, fieldErrors?, serverRevision?}`; `fieldErrors` dipetakan ke isian form.
- **Idempotensi:** `Idempotency-Key` + hash isi pada pembuatan petani, lahan, unit, kirim survei, kirim laporan.
- **Versi:** `expectedVersion` → 409 `VERSION_CONFLICT` (petani, lahan, unit, laporan).
- **CSRF:** mutasi berbasis cookie wajib `X-IPIT-CSRF: 1` (`apiFetch` dan kini juga unggahan XHR).
- **Halaman:** `{items, total, page, pageSize}`; `pageSize` dibatasi server.
- **Data bersama frontend/backend:** validator, aturan, pencarian, dan geometri lahan/unit/pendaftaran dipakai **modul yang sama** (`@/features/ipit/*`) agar aturan tidak menyimpang.
