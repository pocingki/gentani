# Governance Closure & Real Field Validation — Laporan (2026-12-04)

Dikerjakan langsung di repository aktif, tanpa ZIP atau salinan, dengan data **sintetis** saja.

**Gerbang: tetap A — NOT READY.** Alasannya ada di `docs/GATE-B-REVIEW.md`.

## 1. Perubahan teknis

| Area | Berkas | Isi |
|---|---|---|
| Register keputusan pemilik | `backend/migrations/007_owner_governance.sql` (+down), `backend/src/decisions.ts` | Tabel `owner_decision_records` append-only (trigger tolak UPDATE/DELETE) dengan CHECK approved ⇒ approver, jabatan, tanggal, bukti. 18 keputusan terkatalog (DEC-01..18). `recordDecision` memvalidasi, menyimpan hash berkas bukti, dan menulis audit. |
| Legal hold | idem | Tabel `legal_holds` (tidak dapat dihapus; dilepas dengan alasan), cakupan farmer/land/report/registration/file, teraudit. Retensi mengecualikan semua berkas di bawah hold. |
| Retensi semua sumber | `backend/src/retention.ts` | Foto lahan, bukti consent, dokumen pendaftaran memakai masa **hanya** dari keputusan APPROVED (DEC-06/08/09). Tanpa keputusan tidak ada purge. Di produksi lampiran aktivitas hanya di-purge bila env = DEC-07. `retentionReport` read-only: inventaris per umur, hold, dan jumlah terdampak; nilai `--assume` berlabel **HIPOTETIS**. |
| Preflight | `backend/src/preflight.ts` | Kategori `technical/owner/manual`. Env dicocokkan dengan keputusan APPROVED; env tanpa keputusan = FAIL (consent version, kapasitas, AI, retensi). `GOV-AUDIT` mendeteksi register yang disisipkan tanpa audit. `ready` mensyaratkan semua keputusan wajib Gate B. |
| Emergency stop | `backend/src/app.ts`, `config.ts`, CLI | `EMERGENCY_STOP_FILE`: bila ada, penulisan ditolak 503 `EMERGENCY_STOP`; baca, login, dan pencarian tetap; aktif/nonaktif tanpa restart; teraudit; health memuat `emergencyStop`. |
| Frontend | `src/services/ipit/activity/activity.service.ts` | 503 mode darurat dapat dicoba ulang, dan pesan server ditampilkan (draf tetap di perangkat). |
| **Bug zona waktu (ditemukan E2E live)** | `src/lib/field-date.ts` (baru), validator activity/business/farmers/registrasi, `backend/src/consent.ts`, `farmers.ts`, `governance.ts`, `decisions.ts`, wizard petani & pendaftaran | "Hari ini" sebelumnya = tanggal UTC. Pukul 00:00–07:00 WIB, laporan aktivitas dan **persetujuan petani** bertanggal hari ini ditolak "masa depan", di browser maupun server. **Koreksi 2026-12-04:** perbaikan awal memakai UTC+9 (menerima tanggal esok pukul 22–24 WIB); aturan final = **kalender WIB (UTC+7)**, deterministik di browser dan server — lihat `docs/TIMEZONE-REGRESSION-REPORT.md`. |
| CLI | `backend/src/maintenance-cli.ts`, `package.json` | `governance:decisions/record/history`, `governance:hold/release-hold/holds`, `db:retention-report`, `ops:emergency-stop`, `ops:env-drill` |
| Drill staging | `backend/scripts/env-drill.ts` | Pemeriksaan HTTP read-only: TLS, health, HSTS/header, CORS, auth, batas laju (`--burst`), redaksi log. Menolak jalan tanpa `--i-confirm-staging`. |
| Konfigurasi & dokumen API | `backend/.env.example`, `backend/openapi.yaml` | `EMERGENCY_STOP_FILE`; catatan bahwa env kebijakan harus sama dengan register; 503 darurat |

## 2. Keamanan konfigurasi (Phase 2) — temuan & status

| Butir | Status |
|---|---|
| Reward demo tidak tampak resmi | Sudah ada: `is_demo` → label "DEMO", `--demo` ditolak di produksi. Preflight FAIL bila ada aturan DEMO aktif. |
| Reward nyata tanpa persetujuan | Sudah ada: produksi memaksa `requireApprovedPolicy`. **Baru:** kebijakan approved tanpa DEC-01 → FAIL. Tidak ada modul pembayaran di sistem; DEC-17 wajib sebelum transaksi nyata. |
| Kapasitas diasumsikan | **Baru:** `COMPANION_MAX_ACTIVE_FARMERS` tanpa DEC-10 yang sama → FAIL. |
| Retensi angka rekaan | **Baru:** sumber baru tidak membaca env; lampiran di produksi wajib sama dengan DEC-07. |
| AI aktif default | Default `AI_PROVIDER=none` (sudah ada). **Baru:** provider lain tanpa DEC-14 → FAIL. |
| Bypass preflight via env | **Ditutup** untuk consent/kapasitas/AI/retensi. Atestasi enkripsi disk tetap berbasis pernyataan operator dan karena itu berkategori **manual**. |
| Audit trail persetujuan | Register dan legal hold teraudit; persetujuan kebijakan reward sudah teraudit (empat mata). |

## 3. Hasil validasi (dijalankan di repository aktif, 2026-12-04)

| Suite | Hasil |
|---|---|
| Backend `tsc` | bersih |
| Backend tes | **167/167** (11 tes baru: GOV-DEC1/2, GOV-RET1/2, GOV-STOP, PREFLIGHT-B, TZ-01, 2 PREFLIGHT diperbarui; sebelumnya 160) |
| Restore drill | LULUS (simulasi satu mesin) |
| Uji beban 30 pendamping × 2, satu IP | 1.467 permintaan, 0 × 429, 0 × 5xx |
| Frontend `tsc` / ESLint | bersih |
| Frontend unit | **145/145** (2 baru: emergency stop, tanggal WIB) |
| `next build` | sukses |
| `contract:check` | 48/48 |
| Playwright demo | 23 lulus |
| Playwright live (backend nyata) | **21 lulus**, 15 dilewati sesuai desain. Run pertama: 1 gagal (J+K) karena bug zona waktu; diperbaiki lalu lulus. |
| `pilot:preflight` (DB E2E sintetis) | 7 PASS, 7 FAIL, 20 DECISION, 3 MANUAL → BELUM SIAP (sesuai harapan: lingkungan demo, 18 keputusan terbuka) |
| `ops:env-drill` vs backend lokal HTTP | Alat berfungsi; TLS/HSTS/env FAIL karena lokal tanpa HTTPS. **Bukan** hasil staging. |
| CLI governance (smoke) | `decision-record` approved tanpa bukti ditolak; emergency-stop on/off teraudit; retention-report berlabel HIPOTETIS |

**Tidak dijalankan:**
- uji perangkat Android;
- drill staging/produksi (tidak ada server staging);
- `ai:live` (butuh kunci API);
- restore di host terpisah;
- preflight dengan env produksi nyata.

## 4. Dokumen

`docs/PILOT-OWNER-DECISION-REGISTER.md`, `docs/REAL-DEVICE-FIELD-TEST-PLAN.md`, `docs/PRODUCTION-ENVIRONMENT-DRILL.md`, `docs/CONTROLLED-PILOT-PLAN.md`, `docs/REAL-FIELD-VALIDATION-STATUS.md`, `docs/GATE-B-REVIEW.md`. `docs/PILOT-OPERATIONS-HARDENING.md` juga diperbarui.
