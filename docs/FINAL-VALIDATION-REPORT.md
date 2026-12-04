# ADDENDUM — Fase "External Validation & Pilot Gate" (2026-12-03)

> **Diperbarui 2026-12-03:** isi dokumen ini dapat sudah usang. Status terkini ada di [`PILOT-BLOCKER-CLOSURE-REPORT.md`](PILOT-BLOCKER-CLOSURE-REPORT.md).

**Keputusan gerbang: A. NOT READY** (lihat `CONTROLLED-PILOT-GATE.md`). Nama ZIP "EXTERNAL-VALIDATED" mengikuti permintaan; **validasi eksternal tidak terjadi** (build/lint/E2E/AI live tidak dapat dijalankan di lingkungan ini).

| Butir fase ini | Status | Dokumen |
|---|---|---|
| `npm install` / lockfile / pin | **GAGAL (jaringan)**; `scripts/pin-deps.mjs` disiapkan | DEPENDENCY-AUDIT |
| `tsc` frontend, ESLint, `next build` | **NOT RUN** | DEPENDENCY-AUDIT |
| Tes unit frontend tanpa stub | **NOT RUN** (143/143 hanya dengan stub ikon) | — |
| Playwright E2E nyata | **NOT RUN**; config + 3 spec ditulis, belum jalan | PLAYWRIGHT-E2E-REPORT |
| Live AI | **SKIPPED** | LIVE-AI-VALIDATION |
| Benchmark manusia | **NOT READY** (0 label) | BENCHMARK-STATUS |
| Backup→restore terpisah | **LULUS 12/12 (sandbox, sintetis)** | BACKUP-RESTORE-VALIDATION |
| Jangkar audit | **Diimplementasi + diuji** (belum otomatis/eksternal) | BACKUP-RESTORE-VALIDATION |
| Backend regresi | **134/134**, `tsc` bersih (konfigurasi lokal sandbox) | — |

Perubahan kode fase ini: `src/anchor.ts` + CLI `db:anchor`/`db:verify-anchor`, `scripts/restore-drill.ts`, `scripts/benchmark-status.ts`, `eval/benchmark.template.json`, `playwright.live.config.ts`, `tests/e2e-live/auth.spec.ts`, `scripts/pin-deps.mjs`; perbaikan konfigurasi (tsconfig frontend exclude backend, ESLint ignore backend, tsconfig backend tanpa path absolut + `scripts/` ikut typecheck); `tests/helpers.ts` makeWorld menerima `db`/`store` opsional (aditif). Bug ditemukan dan diperbaiki saat uji: `writeAnchor` tidak membuat direktori induk.

---

# FINAL VALIDATION REPORT

Tanggal: 2026-12-03. Tidak ada kegagalan tes yang disembunyikan; kegagalan tak tereproduksi dan item NOT RUN dicantumkan.

## 1. Executive summary
Backend IPIT melewati seluruh tesnya (130/130) dan typecheck. Tinjauan keamanan internal menemukan dan memperbaiki 10 masalah nyata (satu berkategori High: berkas bukti dapat diunduh tanpa sesi). Harness evaluasi AI tersedia; **AI live tidak diuji** (tanpa kunci) dan **tidak ada metrik akurasi**. **Frontend tidak dapat dibuild/di-lint/di-E2E di lingkungan ini** (npm diblokir). Verdict: **Prototype ya; Controlled Pilot belum; Production tidak.**

## 2. Gerbang kualitas 17 butir
| # | Butir | Status | Catatan |
|---|---|---|---|
| 1 | Backend test | **PASS** 130/130 | |
| 2 | Frontend unit | **PASS** 143/143 | dengan stub `lucide-react` |
| 3 | Browser test | **PASS** 11/11 | kontrak browser backend; bukan UI Next |
| 4 | Full typecheck | **PARTIAL** | backend bersih; frontend hanya modul non-React; TSX tidak dicek |
| 5 | Lint | **NOT RUN** | eslint tidak terpasang |
| 6 | Next production build | **NOT RUN** | `npm install` gagal (jaringan) |
| 7 | Playwright E2E | **NOT RUN** | butuh Next; tidak ada spec untuk login/RBAC/reward UI |
| 8 | AI fake transport | **PASS** 13/13 | tidak = AI live |
| 9 | AI live smoke | **SKIPPED** | tanpa `OPENAI_API_KEY` |
| 10 | Security regression | **PASS** 19/19 (SEC-01…19) | |
| 11 | Regresi semua fase | **PARTIAL** | backend + unit frontend lulus; UI tidak diverifikasi |
| 12 | Integritas DB | **PASS** | `db:check` pada DB hasil seed (hanya akun admin; tanpa entri audit/lampiran) + deteksi korupsi di `maintenance.test.ts`; **belum** pada data pilot nyata |
| 13 | Cakupan OpenAPI | **PASS** | tes cakupan di `misc.test.ts` (46 path / 51 operasi) |
| 14 | Rute terdokumentasi | **PASS** | sama dengan #13; tidak ada rute baru pada fase ini |
| 15 | Rahasia & berkas terbangkit | **PASS** | pemindaian pola kunci/PEM; tak ada `.env`, `*.sqlite`, `node_modules`, `.next` |
| 16 | Start/stop bersih | **PASS** | proses nyata + SIGTERM → exit 0 |
| 17 | Konsistensi repo | **PASS (terbatas)** | skrip `package.json` merujuk berkas yang ada; README & docs diperbarui |

## 3. Rekap hasil
Lulus: backend 130, frontend unit 143, kontrak browser 11, suite transport AI 13. Gagal: 0 yang dapat direproduksi (1 kegagalan awal tak tereproduksi pada `http.test.ts`, penyebab tidak didiagnosis). Dilewati/tidak dijalankan: lint, `next build`, Playwright, AI live.

## 4. Build results
`npm install` → galat jaringan; `next build` → NOT RUN. Detail: VALIDATION-AUDIT §2.

## 5. Frontend validation
Hanya logika (service, tipe, util) divalidasi lewat tes unit. Komponen React, rute, aksesibilitas, tampilan tidak diverifikasi. Perubahan UI pada fase ini: label `policyLabel` di Ledger (tidak dikompilasi).

## 6. Backend validation
Lihat VALIDATION-AUDIT §4 dan REGRESSION-REPORT.

## 7. Security findings
10 diperbaiki (F-01…F-10), 10 risiko tersisa (R-1…R-10). Bukan pentest independen. Lihat SECURITY-REVIEW.md.

## 8. AI evaluation status
Transport palsu: lulus. Live: SKIPPED. Metrik: tidak ada. Skema strict (`maxLength`): perbaikan dibuat, belum diverifikasi live. AI-EVALUATION.md.

## 9. Reward validation status
Lima nilai terpisah, bahasa netral, aturan demo berlabel "DEMO POLICY — NOT OFFICIAL PROGRAM POLICY"; 13 tes validasi lulus; ambang tidak dikalibrasi. REWARD-VALIDATION.md.

## 10. Regression results
REGRESSION-REPORT.md. Satu tes lama diubah (unduhan berkas kini wajib sesi), dengan alasan.

## 11. Remaining limitations
SQLite tunggal; penyimpanan lokal; pembatas & antrean dalam proses; tanpa enkripsi at-rest selain NIK; tanpa job purge retensi; lockout DoS; ekor audit; dependensi frontend tak dipin & tak diaudit; tanpa MFA; tanpa pemindaian malware; dHash lemah terhadap rotasi/crop; EXIF tanpa zona waktu; tidak ada klaim sinkronisasi offline/GPS latar belakang.

## 12. Verdict
- **Pilot terkendali: BELUM** (blocker B-1…B-8, PILOT-READINESS.md).
- **Produksi: TIDAK.**

## 13. Fase berikutnya (rekomendasi)
(1) Lingkungan dengan jaringan: install, lockfile, lint, build, tulis & jalankan E2E; (2) uji AI live + dataset berlabel manusia; (3) kebijakan reward resmi + tinjauan privasi; (4) uji restore dan jangkar audit; (5) bila pilot melebar: PostgreSQL + object storage.
