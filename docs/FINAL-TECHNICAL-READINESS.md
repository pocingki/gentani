# Kesiapan Teknis Akhir — 2026-12-04 (setelah UI Persetujuan Governance & MFA Approver)

> **Catatan 2026-12-05 (dokumen historis):** sistem register Keputusan Pemilik Program (DEC-01..18, proposal/kuorum approver, rute `/ipit/governance/*`) telah dihapus — migrasi `016_remove_owner_decisions`. Rujukan DEC, approver governance, dan dokumen governance yang dihapus di bawah ini hanya mencatat keadaan saat dokumen ditulis. Keadaan terkini: `README.md` bagian "Operasi pilot" dan `docs/CONTROLLED-PILOT-EXECUTION.md`.

> Fase terbaru: UI persetujuan DEC-01..18 + MFA (TOTP) wajib untuk approver. Rincian: `docs/GOVERNANCE-APPROVAL-UI-MFA.md`.
> Bagian "Temuan" dan "Perubahan" di bawah blok fase terbaru berasal dari fase Independent Security Review dan tetap berlaku.

## Status

| Gerbang | Status | Alasan |
|---|---|---|
| **Gate A** | **NOT READY** | Tidak dinaikkan. Tes otomatis lulus, tetapi itu bukan syarat cukup. |
| **Gate B** | **NOT RECOMMENDED** | 0/16 keputusan wajib APPROVED; belum ada approver nyata yang ditunjuk; staging & lapangan belum diuji |
| **Staging** | **NOT VERIFIED** | Tidak ada server staging. Hanya verifikasi mode produksi **lokal** (22/22 PASS). |
| **Production** | **NOT READY** | Lihat blocker di bawah |
| **MFA** | **Diimplementasikan & teruji otomatis; BELUM production-ready** | Belum diuji dengan aplikasi autentikator nyata di ponsel, belum ada drill pemulihan oleh approver nyata, kustodi kunci belum diverifikasi di staging |

## Hasil tes fase UI & MFA (repository aktif, run 2026-12-04, data sintetis)

| Suite | PASS | FAIL | SKIP | Lingkungan |
|---|---|---|---|---|
| Backend TypeScript | bersih | — | — | — |
| Backend tes (seluruh) | **207** | 0 | 0 | SQLite asli + HTTP in-process; CLI proses terpisah; AI = provider tiruan |
| ↳ Keamanan + governance + MFA (11 berkas, termasuk `governance-mfa` 11 tes baru) | **93** | 0 | 0 | idem |
| Restore drill | LULUS | — | — | disk, satu mesin |
| Uji beban (30 pendamping × 1 ronde, satu IP) | 738 req, 0 × 429, 0 × 5xx | — | — | server proses terpisah, loopback |
| Verifikasi mode produksi lokal (`ops:prod-mode-verify`) | **22** | 0 | — | proses server nyata `NODE_ENV=production`, localhost — **bukan staging** |
| Frontend TypeScript / ESLint | bersih | — | — | — |
| Frontend unit | **161** | 0 | 0 | termasuk `governance.test.ts` (10 tes baru) |
| `next build` produksi | sukses | — | — | — |
| Kontrak API frontend ↔ backend | 61/61 | 0 | — | statis |
| Playwright demo | **25** | 0 | 0 | Next.js mode demo |
| Playwright live | **26** | 0 | 16 (sesuai desain) | Next.js + backend nyata, localhost; termasuk alur UI governance + MFA lengkap (desktop) dan cek akses/responsif (desktop & mobile) |

**Tidak dijalankan:**
- MFA dengan aplikasi autentikator nyata;
- staging S-01..S-15;
- Android D1–D15;
- `ai:live`;
- restore di host lain.

**Perubahan tes yang ada** (perilaku keamanan sengaja diubah; maksud tes dipertahankan, tidak ada tes yang dihapus):
- Helper `approveDecision` dan tes GA/GOV/RS kini mendaftarkan MFA dan mengirim OTP.
- GOV-DEC1: `assert.throws` → `assert.rejects`, karena `proposeDecision` kini async.
- GA-TAMPER: sisipan SQL penyerang kini menyebut nama kolom (tabel bertambah kolom).
- GA-CONCURRENT: duplikat serentak kini boleh ditolak sebagai replay OTP (403) **atau** 409; keduanya penolakan. Duplikat berurutan dengan OTP baru diuji terpisah (409).

**Perubahan fase ini:**
- **Backend:**
  - Baru: `src/mfa.ts`; migrasi `010_mfa_governance_ui` (+ down; up/down/up diuji).
  - Diubah: `governance-approval.ts` (MFA step-up, penyimpanan dokumen bukti, `me`, `valueKind`), `app.ts` (rute MFA, dokumen bukti, `me`, pembatas laju MFA, flag sesi `governanceApprover`), `config.ts`, `keyops.ts` (rahasia TOTP ikut rotasi), `preflight.ts` (`GOV-APPROVER-MFA`), `maintenance-cli.ts` (`mfa-reset`), `http.ts` (CORS expose header hash), `openapi.yaml`, `package.json`, `scripts/prod-mode-verify.ts`, `scripts/e2e-server.ts`.
- **Frontend:**
  - Halaman `ipit/dashboard/keputusan`, `keputusan/[id]`, `keamanan`.
  - Komponen `components/dashboard/governance/*`, service `services/ipit/governance`, tipe/helper `features/ipit/governance`.
  - Menu "Tata Kelola"; flag sesi.
- **Tes:**
  - Baru: `backend/tests/governance-mfa.test.ts`, `tests/unit/governance.test.ts`, `tests/e2e-live/governance.spec.ts`.
  - Asersi CLI `mfa-reset` ditambahkan di GA-CLI.
- **Dokumen:**
  - Baru: `GOVERNANCE-APPROVAL-UI-MFA.md`.
  - Diperbarui: `GOVERNANCE-APPROVAL-INTEGRITY.md`, `PILOT-OWNER-DECISION-REGISTER.md`, `STAGING-DEPLOYMENT-CHECKLIST.md` (S-15 + MFA), `staging/staging.env.example`, `STAGING-VERIFICATION-STATUS.md`, `EMERGENCY-STOP-COVERAGE.md` (78 rute: 70 → 503, 8 allowlist), `INDEPENDENT-SECURITY-REVIEW.md`, `SECURITY-REVIEW.md`, `CONTROLLED-PILOT-GATE.md`, README.

---

## Riwayat — fase Independent Security Review (sebelum UI & MFA)
### Hasil tes fase review (run sebelumnya)

| Suite | PASS | FAIL | SKIP | Lingkungan |
|---|---|---|---|---|
| Backend TypeScript | bersih | — | — | — |
| Backend tes (seluruh) | **196** | 0 | 0 | SQLite asli (memori & disk) + HTTP in-process; CLI proses terpisah; AI = provider tiruan |
| ↳ Keamanan + governance (security, http, emergency, upload-race, retention-safety, governance-closure, **governance-approval**, anchor, dataprotection, preflight) | **82** | 0 | 0 | idem |
| Restore drill | LULUS | — | — | disk, satu mesin |
| Uji beban (30 pendamping × 2, satu IP) | 1.467 req, 0 × 429, 0 × 5xx | — | — | server proses terpisah, loopback |
| Frontend TypeScript / ESLint | bersih | — | — | — |
| Frontend unit | **151** | 0 | 0 | — |
| `next build` produksi | sukses | — | — | — |
| Kontrak API frontend ↔ backend | 48/48 | 0 | — | statis |
| Playwright demo | **25** | 0 | 0 | Next.js mode demo (store tiruan di browser) |
| Playwright live | **21** | 0 | 15 (sesuai desain) | Next.js + backend nyata, localhost |
| Verifikasi mode produksi lokal (`ops:prod-mode-verify`) | **20** | 0 | — | proses server nyata `NODE_ENV=production`, localhost — **bukan staging** |
| Preflight DB E2E sintetis | 8 PASS, 7 FAIL, 21 DECISION, 3 MANUAL → BELUM SIAP (sesuai harapan) | — | — | FAIL = env dev/demo; integritas, GOV-AUDIT, GOV-APPROVAL-INTEGRITY = PASS |
| `npm audit --omit=dev` | 0 kerentanan (frontend & backend) | — | — | registry npm |

**Tidak dijalankan:**
- `ai:live` (transport AI tetap tiruan; DEC-14);
- staging S-01..S-15;
- Android D1–D15;
- restore di host lain.

**Perubahan tes yang ada** (alasan: perilaku keamanan sengaja diubah; maksud tes dipertahankan, tidak ada tes yang dihapus agar lulus):
- `governance-closure` dan `retention-safety`: memakai alur persetujuan resmi, bukan CLI.
- `preflight`: hitungan butir `owner` kini 18 DEC + `GOV-APPROVERS`, dan butir baru itu ikut diperiksa.

## Temuan

- **Review independen** (`docs/INDEPENDENT-SECURITY-REVIEW.md`): ISR-01 tinggi; ISR-02..04 sedang; ISR-05 rendah; ISR-06 info. **Semua diperbaiki dan diuji.**
- **Audit sebelumnya** (G-01..G-15): tetap lulus di regresi.

## Perubahan

**Kode:**
- Ditambah: `backend/src/governance-approval.ts`, `backend/scripts/prod-mode-verify.ts`.
- Diubah: `backend/src/decisions.ts`, `preflight.ts`, `retention.ts`, `governance.ts`, `maintenance-cli.ts`, `app.ts`, `config.ts`, `keyops.ts`, `farmers.ts`, `users.ts`.

**Migrasi:** `backend/migrations/009_governance_approval.sql` (+ `.down.sql`). Isinya:
- tabel `governance_approvers`, `decision_proposals`, `decision_proposal_closures`, `decision_approvals`;
- `owner_decision_records` dibangun ulang (status `revoked`, `proposal_id`, `content_sha256`);
- 16 trigger integritas.

Up → down → up sudah diuji.

**API (baru):**
- `GET /ipit/governance/decisions[/:id]`
- `POST /ipit/governance/decisions/:id/proposals`
- `POST /ipit/governance/proposals/:id/approve`, `/reject`, `/withdraw`
- `POST /ipit/governance/decisions/:id/revoke`

Didokumentasikan di `openapi.yaml`.

**CLI:**
- Ditutup: `decision-record`.
- Baru: `decision-verify`, `approver-grant`, `approver-revoke`, `approver-list`.
- npm script: `governance:record` diganti dengan `governance:verify`, `governance:approver-grant`, `governance:approver-revoke`, `governance:approvers`, `ops:prod-mode-verify`.

**Env baru:** `GOVERNANCE_REQUIRED_APPROVALS` (default 2; produksi minimal 2).

**Kontrol keamanan baru:**
- approver yang ditunjuk (bukan peran);
- re-autentikasi;
- kuorum;
- proposal immutable + hash isi;
- MAC persetujuan;
- verifikasi saat baca;
- bukti tidak dapat dipakai ulang;
- guard reward produksi;
- provinsi NULL = tanpa akses;
- sesi dicabut saat cakupan berubah.

**Tes baru:**
- `backend/tests/governance-approval.test.ts` (12 tes);
- penguatan RS-BACKUP (verifikasi MAC setelah restore, kunci salah → invalid).

**Dokumen:**
- Baru: `INDEPENDENT-SECURITY-REVIEW.md`, `GOVERNANCE-APPROVAL-INTEGRITY.md`, `STAGING-VERIFICATION-STATUS.md`.
- Diperbarui:
  - `PILOT-OWNER-DECISION-REGISTER.md` (prosedur baru);
  - `STAGING-DEPLOYMENT-CHECKLIST.md` (S-15, langkah prod-mode-verify);
  - `staging/staging.env.example`;
  - `EMERGENCY-STOP-COVERAGE.md` (74 rute: 66 → 503, 8 allowlist);
  - `GOVERNANCE-IMPLEMENTATION-AUDIT.md` (O-1 ditangani);
  - `GATE-B-REVIEW.md`, `README.md`.

## Blocker konkret & tindakan berikutnya

1. **Pemilik program:**
   - (a) menetapkan siapa approver dan berapa kuorumnya, lalu menerbitkan SK penunjukan;
   - (b) memutuskan DEC-01..18 dengan dokumen;
   - (c) menetapkan kustodian kunci dan jangkar (DEC-15).
2. **Operator:**
   - `governance:approver-grant` berdasarkan SK;
   - pemilik program memverifikasi `governance:approvers`.
3. **Infrastruktur:** sediakan staging, lalu jalankan S-01..S-15 + `ops:env-drill`. Lampirkan bukti di `STAGING-DEPLOYMENT-CHECKLIST.md`.
4. **Lapangan:** uji Android D1–D15.
5. **Pengembangan berikutnya** (bukan blocker keamanan langsung):
   - ~~UI persetujuan governance~~ dan ~~MFA approver~~: selesai 2026-12-04; uji dengan autentikator nyata + drill pemulihan di staging (S-15);
   - MFA untuk Super Admin/peran lain, QR code pendaftaran, WebAuthn (tahan phishing) — keputusan pemilik;
   - pertimbangkan rantai audit ber-HMAC atau penyimpanan WORM untuk jangkar.
6. **AI:** tetap `none` sampai DEC-14 dan validasi live.
