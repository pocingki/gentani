# DEPENDENCY & BUILD CONFIGURATION AUDIT

> **Diperbarui 2026-12-03:** isi dokumen ini dapat sudah usang. Status terkini ada di [`PILOT-BLOCKER-CLOSURE-REPORT.md`](PILOT-BLOCKER-CLOSURE-REPORT.md).

Hasil audit **statis** (membaca `package.json`, `tsconfig.json`, `eslint.config.mjs`, impor di `src/`). Tidak ada instalasi, kompilasi, atau `npm audit` yang berhasil dijalankan: `npm ping` dan `npm install` gagal dengan galat jaringan (proxy). Tidak ada yang di sini yang membuktikan build lolos.

## Temuan
| ID | Temuan | Status |
|---|---|---|
| D-1 | Frontend: 13 dependensi memakai `"latest"`, tidak ada `package-lock.json` → build tidak reproduksibel; peer-dependency (Next ↔ React ↔ eslint-config-next ↔ ESLint `^9`) tidak dapat diverifikasi | **BELUM TERTUTUP** (butuh jaringan). Disediakan `scripts/pin-deps.mjs`: setelah `npm install` + semua pemeriksaan lulus, menyematkan versi terpasang yang sebenarnya dan membuat lockfile. Skrip tidak menebak versi |
| D-2 | `lucide-react` tidak terpasang di sini; tes unit frontend memakai **stub** ikon | Dicatat; tes harus diulang tanpa stub saat jaringan ada |
| D-3 | `tsconfig.json` frontend memuat `**/*.ts` dan hanya mengecualikan `node_modules` (tingkat atas) → `tsc`/`next build` akan ikut memeriksa folder `backend/` (termasuk `backend/node_modules`) dengan pengaturan frontend | **DIPERBAIKI**: `exclude` ditambah `**/node_modules` dan `backend`. Tidak dapat diverifikasi dengan `next build` |
| D-4 | ESLint frontend akan melinting `backend/**` dengan aturan Next | **DIPERBAIKI**: `backend/**` ditambahkan ke `globalIgnores`. Tidak diverifikasi (ESLint tidak terpasang) |
| D-5 | `backend/tsconfig.json` memuat `typeRoots` ke path absolut khusus lingkungan pengembangan (`/opt/npm-tools/...`) → konfigurasi tidak portabel | **DIPERBAIKI**: hanya `./node_modules/@types`. Pemeriksaan tipe di sandbox ini memakai konfigurasi lokal sementara (tidak dikirim) |
| D-6 | `backend/tsconfig.json` tidak menyertakan `scripts/` → skrip (evaluasi AI, restore drill, kontrak browser) tidak ter-typecheck | **DIPERBAIKI**; bersih pada pemeriksaan lokal |
| D-7 | `maplibre-gl` diimpor dinamis di `LandMapCanvas.tsx` (+ CSS) dan dideklarasikan — konsisten | OK (statis) |
| D-8 | Semua impor paket pihak ketiga di `src/` dan `tests/` (next, react, lucide-react, @playwright/test, `node:*`) tercakup di `package.json` | OK (statis). Tipe `@types/react*` ada di devDependencies |
| D-9 | `tests/e2e/*` (demo) dan `tests/e2e-live/*` memakai `@playwright/test` yang dideklarasikan `latest` | bergantung D-1 |
| D-10 | Backend: dependensi dipin ke versi yang benar-benar dijalankan (tsx 4.23.12, typescript 6.0.3, @types/node 26.6.3, sharp 0.35.4, playwright 1.63.0); tanpa lockfile backend | lockfile belum ada; `sharp` bersifat opsional — tanpa `sharp`, pemrosesan gambar/dHash tidak tersedia (perilaku degradasi tidak dinilai ulang di sini) |
| D-11 | `npm audit` / pemindaian CVE | **NOT RUN** (jaringan) |

## Prosedur di lingkungan berjaringan
```
npm install
npm run typecheck && npm run lint && npm test && npm run build     # tanpa stub lucide-react
node scripts/pin-deps.mjs                                           # setelah semuanya lulus
(cd backend && npm install && npm test && npm install --package-lock-only)
npm audit; (cd backend && npm audit)
```
Jika ada galat peer-dependency, **jangan** menurunkan/menggeser versi hanya agar lulus tanpa mencatat alasannya di dokumen ini.
