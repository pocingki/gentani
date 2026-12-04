# PLAYWRIGHT E2E REPORT

> **Diperbarui 2026-12-03:** isi dokumen ini dapat sudah usang. Status terkini ada di [`PILOT-BLOCKER-CLOSURE-REPORT.md`](PILOT-BLOCKER-CLOSURE-REPORT.md).

## Status: **NOT RUN** — E2E terhadap Next.js nyata belum terlaksana
Alasan: `npm install` gagal (galat jaringan/proxy), sehingga Next.js, `@playwright/test`, dan `eslint` tidak terpasang. Next tidak dapat dijalankan, dan oleh karena itu **tidak ada satu pun skenario UI yang dieksekusi di fase ini**. Tidak ada angka lulus/gagal untuk E2E UI.

```
$ npm ping
npm error network 'proxy' config is set properly.  See: 'npm help config'
$ ls node_modules
ls: cannot access 'node_modules': No such file or directory
```

## Yang disediakan (ditulis, belum dijalankan)
- `playwright.live.config.ts`: menyalakan **backend nyata** (seed sintetis `--demo`, port 4010, `AI_PROVIDER=none`) dan **Next nyata** (port 3100, `NEXT_PUBLIC_IPIT_API_URL` → backend), proyek desktop dan mobile. Tanpa mock API.
  - **Bagian backend dari `webServer` diverifikasi manual di sini**: seed `--demo` berhasil, server naik, `/ipit/health` 200, login akun seed 200, SIGTERM berhenti rapi. Bagian Next **tidak** diverifikasi.
- `tests/e2e-live/auth.spec.ts`: 3 skenario (login valid, login salah, akses dashboard tanpa sesi). Label diambil dari `LoginForm.tsx`; tujuan redirect dan teks galat belum diverifikasi terhadap UI berjalan sehingga asersi longgar. **Belum pernah dieksekusi; bisa gagal pada run pertama.**
- `tests/e2e/*.spec.ts` (5 spec lama, mode demo): tidak diubah dan tidak dijalankan.

## Cakupan terhadap daftar minimal
| Skenario | Spec UI live | Cakupan pengganti (non-UI) |
|---|---|---|
| Login | ditulis, belum jalan | `http.test.ts`; kontrak browser Chromium vs backend (cookie HttpOnly/SameSite, CORS) — lulus |
| Logout | **belum ditulis** | `http.test.ts` (sesi dicabut di server) |
| RBAC | **belum ditulis** | `http.test.ts` matriks peran × endpoint; SEC-10 |
| Farmer creation / detail | **belum ditulis** (spec demo lama ada, tidak dijalankan) | `farmers.test.ts` |
| Land / Unit usaha | **belum ditulis** (spec demo lama ada) | unit frontend `land-*`, `business`; backend `misc/activity` |
| Activity report, evidence upload | **belum ditulis** | `activity.test.ts`, `http.test.ts` (unggah multipart nyata), SEC-07 |
| AI job state | **belum ditulis** | `ai.test.ts`, harness |
| Review workflow, reward ledger, audit trail | **belum ditulis** | `reward.test.ts`, `validation.test.ts`, SEC-14/15, restore drill |
| Unauthorized access | ditulis (longgar), belum jalan | SEC-10/11, `http.test.ts` |
| Error state | **belum ditulis** | — |
| Responsive navigation | proyek `mobile` dikonfigurasi, **tidak ada spec** | `nav.test.ts` (logika saja) |

Alasan tidak menulis seluruh spec secara buta: tanpa dapat menjalankan UI, selector dan alur tidak dapat diverifikasi; spec yang tidak pernah dieksekusi berisiko memberi kesan terverifikasi.

## Menjalankan di lingkungan berjaringan
```
npm install && (cd backend && npm install)
npx playwright install chromium
npm run test:e2e:live          # live: Next + backend + seed sintetis
npm run test:e2e               # lama: mode demo
```
Perbaiki spec berdasarkan run pertama, lalu perbarui laporan ini dengan hasil sebenarnya (sertakan trace gagal).
