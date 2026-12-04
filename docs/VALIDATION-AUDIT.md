# VALIDATION AUDIT — IPIT AI Field Operations MVP

Tanggal: 2026-12-03. Cakupan: backend `backend/` (Node 22 + `node:sqlite`) dan frontend Next.js di akar repo.
Dokumen ini hanya memuat apa yang **benar-benar dijalankan atau diperiksa** dalam sesi ini. Yang tidak bisa dijalankan ditandai **NOT RUN** beserta alasannya.

## 1. Ringkasan status

| Area | Status | Bukti |
|---|---|---|
| Backend: tes otomatis | **LULUS 130/130** (13 berkas; dijalankan berulang) | `npm test` di `backend/` |
| Backend: typecheck | **BERSIH** (`tsc --noEmit`) | — |
| Frontend: tes unit | **LULUS 143/143** — dengan stub `lucide-react` (lihat §3) | `tests/unit/*.test.ts` |
| Frontend: `npm install` | **GAGAL (jaringan)** | §2 |
| Frontend: `next build` | **NOT RUN** | tidak ada `node_modules` |
| Frontend: `tsc` penuh / ESLint | **NOT RUN** (hanya modul non-React yang di-typecheck, §3) | — |
| Playwright E2E terhadap Next | **NOT RUN** | tidak ada Next/Playwright terpasang dalam repo; suite lama (demo-mode) tidak dijalankan |
| Kontrak browser nyata (Chromium) vs backend | **LULUS 11/11** — *bukan E2E aplikasi* | `backend/scripts/browser-contract.ts` |
| AI live (OpenAI) | **SKIPPED** — tanpa `OPENAI_API_KEY` | `AI-EVALUATION.md` |

## 2. Perintah dan galat Phase 2 (apa adanya)

```
$ npm ping
npm error network If you are behind a proxy, please make sure that the
npm error network 'proxy' config is set properly.  See: 'npm help config'
$ npm install --no-audit --no-fund
npm error network In most cases you are behind a proxy or have bad network settings.
$ ls node_modules package-lock.json
ls: cannot access 'node_modules' / 'package-lock.json': No such file or directory
```

Akibat: `next build`, `eslint`, dan `playwright test` (yang memerlukan `npm run dev`) **tidak dapat dijalankan di lingkungan ini**. Ini keterbatasan lingkungan, **bukan bukti bahwa semuanya lolos**. Untuk menjalankannya di lingkungan normal:

```
npm install
npm run typecheck && npm run lint && npm test && npm run build
npx playwright install chromium && npm run test:e2e
```

## 3. Apa yang sebenarnya diperiksa di frontend

- Tes unit frontend dijalankan dengan `NODE_PATH` yang menunjuk **stub** `lucide-react` (modul `dashboard-nav.ts` mengimpor ikon). Stub hanya menggantikan ikon; logika yang diuji tidak berubah. 143 tes lulus dengan stub itu.
- `tsc` dijalankan hanya terhadap modul non-React (service, tipe, util) memakai konfigurasi sementara. Satu galat yang tersisa: `Cannot find module 'lucide-react'` (paket tidak terpasang). Komponen `.tsx` (termasuk seluruh UI tinjauan/reward/audit/operasi) **tidak pernah dikompilasi atau di-lint** di sesi ini. **Risiko: galat tipe/JSX/lint di komponen tersebut belum diketahui.**
- Playwright: `tests/e2e/` berisi 5 spec lama (activity, business, dashboard, farmers, land) dalam mode demo. **Tidak ada spec E2E untuk login/RBAC terhadap backend, antrean tinjauan, atau persetujuan reward di UI.** Spec tersebut belum ditulis; menulisnya tanpa bisa menjalankannya dinilai lebih berbahaya (memberi kesan terverifikasi). Alur setara diuji di tingkat API: `backend/tests/http.test.ts` (alur lengkap lewat HTTP nyata), `security.test.ts`, `validation.test.ts`.

## 4. Apa yang divalidasi di backend (rincian per berkas)

| Berkas | Tes | Fokus |
|---|---|---|
| activity | 14 | laporan, lampiran, versi, submit |
| ai | 18 | provider, antrean, skema, retry, 429/5xx, `maxLength` strict |
| eval-harness | 1 | harness AI berjalan, live SKIPPED, tanpa akurasi karangan |
| evidence | 12 | bendera & skor bukti |
| farmers | 6 | petani, NIK |
| http | 9 | autentikasi, sesi cookie, CSRF, RBAC matrix, unggah, alur lengkap |
| maintenance | 5 | integrity check, backup, rollback, migrasi atomik, start/SIGTERM nyata |
| misc | 7 | dashboard, pengguna, migrasi, seed, cakupan OpenAPI |
| reward | 17 | aturan, kelayakan, ledger, reversal, keputusan manusia |
| security | 19 | SEC-01…SEC-19 |
| smoke | 1 | dasar |
| sync | 8 | idempotensi/offline-sync tingkat API |
| validation | 13 | validasi bukti & reward (lihat REWARD-VALIDATION.md) |

Satu kegagalan **tidak dapat direproduksi**: pada satu run penuh awal, tes `http.test.ts` "unggah multipart + tautan berkas bertanda" gagal sekali (bersamaan dengan penambahan tes harness yang memicu proses anak). Setelah itu 2 run penuh + 5 run `--test-concurrency=4` + run berikutnya: 0 gagal. **Penyebab tidak didiagnosis**; dicatat sebagai potensi flaky (kemungkinan beban CPU/timing), bukan dinyatakan beres.

## 5. Temuan validasi (kekurangan nyata yang ditemukan)

1. Tidak ada `package-lock.json`; frontend memakai `"latest"` untuk semua dependensi → build tidak reproduksibel. Backend sudah dipin ke versi yang terverifikasi dijalankan di sini (tsx 4.23.12, typescript 6.0.3, @types/node 26.6.3, sharp 0.35.4, playwright 1.63.0). **Frontend belum dipin** karena versi tidak bisa diverifikasi tanpa jaringan.
2. Skema strict OpenAI tidak mendukung `maxLength` per dokumentasi yang dibaca → ditambah `strictSchema()`; validasi lokal tetap menegakkan batas. Perilaku live **belum diverifikasi**.
3. Ambang bukti (`EVIDENCE_CONFIG`) tidak dikalibrasi terhadap data lapangan; di dataset sintetis ada ketidaksesuaian dengan label pembuat fixture (S-002 diharapkan *high*, hasil *medium*; S-003/S-004 diharapkan *medium*, hasil *low*). Label itu bukan ground-truth; tetap dicatat sebagai sinyal bahwa ambang perlu kalibrasi manusia.
4. Retensi data hanya konfigurasi, tanpa job purge.
5. Rotasi/crop foto lolos deteksi duplikat dHash (didokumentasikan lewat tes).
