# Field Pilot Readiness & Operational Hardening — Laporan (2026-12-03)

Dikerjakan langsung di repository aktif, dengan data sintetis. Tidak ada ZIP atau salinan repository.

## Keputusan gerbang: **A — NOT READY**

**Alasan**
- Kebijakan reward, teks persetujuan, dan SOP-01..12 masih DRAFT.
- Retensi tiga sumber berkas belum diputuskan.
- Belum ada uji perangkat dan jaringan lapangan nyata.
- AI live belum divalidasi.

Secara teknis, semua suite lulus dan risiko NAT (S7 di laporan integrasi) sudah ditutup.

## Perubahan

| Berkas | Perubahan |
|---|---|
| `backend/src/http.ts` | `RateLimiter` jendela geser O(1), penyapuan kunci, batas jumlah kunci (memperbaiki kebocoran memori) |
| `backend/src/app.ts` | batas laju berlapis: plafon IP → per pengguna / anonim per IP |
| `backend/src/config.ts`, `backend/.env.example` | `RATE_API_PER_USER_PER_MIN`, `RATE_API_PER_IP_CEILING_PER_MIN` |
| `backend/src/preflight.ts` (baru), `backend/src/maintenance-cli.ts`, `backend/package.json` | `pilot:preflight` (read-only), `pilot:load` |
| `backend/scripts/pilot-load.ts` (baru) | uji beban N pendamping dari satu IP terhadap server nyata |
| `backend/tests/security.test.ts`, `backend/tests/preflight.test.ts` (baru) | SEC-RL1, SEC-RL2, 2 tes PREFLIGHT |
| `src/components/dashboard/activity/ActivityWizard.tsx` | ringkasan menampilkan nama lahan/unit/komoditas/siklus, bukan ID mentah (ID tetap tampil bila nama gagal dimuat) |
| `playwright.live.config.ts` | override `RATE_API_PER_MIN=5000` dihapus |
| `tests/e2e-live/field-flow.spec.ts` | asersi ringkasan menampilkan nama lahan |
| `docs/PILOT-OPERATIONS-HARDENING.md` (baru), laporan ini, `README.md` | dokumentasi |

## Hasil validasi (dijalankan di repository aktif)

| Suite | Hasil |
|---|---|
| Backend `tsc` | bersih |
| Backend tes | **160/160** lulus (sebelumnya 156; +4 tes baru) |
| Restore drill | **16/16** PASS (simulasi satu mesin) |
| Frontend `tsc` / ESLint | bersih |
| Frontend unit | **143/143** |
| `next build` | sukses |
| Playwright demo | **23** lulus |
| Playwright live (backend nyata, batas laju bawaan) | **21** lulus, 15 dilewati (alur lapangan serial hanya di proyek desktop, sesuai desain) |
| `contract:check` | 48/48 path dilayani, 0 celah |
| Uji beban 30 pendamping × 2 putaran, satu IP | 1.467 permintaan, 0 × 429, 0 × 5xx, 0 alur gagal |
| `pilot:preflight` pada DB E2E sintetis | BELUM SIAP seperti yang diharapkan (akun/aturan demo, non-produksi) |

**Tidak dijalankan**
- `ai:live`: butuh kunci API, dan validasi AI bukan cakupan tahap ini.
- Uji perangkat lapangan (GPS, kamera, jaringan seluler).
- Restore di server sasaran.
- `pilot:preflight` dengan env produksi nyata.

## Risiko & blocker tersisa

1. Kebijakan inti DRAFT: reward, persetujuan, SOP. Ini blocker gate B.
2. Retensi foto lahan, bukti persetujuan, dan dokumen pendaftaran belum ada. Berkas disimpan tanpa batas waktu.
3. Uji beban dilakukan lewat loopback satu mesin. Latensi seluler, koneksi putus, dan sinkronisasi offline di perangkat nyata belum terbukti.
4. Penugasan ulang pendamping belum punya UI pemilih (API sudah berfungsi). Modul notifikasi dan peta dasar belum ada.
5. Kapasitas pendamping tidak ditegakkan sampai `COMPANION_MAX_ACTIVE_FARMERS` diputuskan.
6. Ketepatan `TRUST_PROXY` bergantung pada topologi deploy. Ini diperiksa MANUAL di preflight.

## Keputusan pemilik program yang dibutuhkan

- Persetujuan kebijakan reward (rekam sebagai `approved` lewat API kebijakan, lalu nonaktifkan aturan DEMO).
- Teks pemberitahuan persetujuan final, termasuk versinya (`CONSENT_NOTICE_VERSION` non-draft).
- Persetujuan SOP-01..12.
- Masa retensi untuk foto lahan, bukti persetujuan, dan dokumen pendaftaran.
- Batas kapasitas pendamping; alur peninjauan pendaftaran pemuda dan alur permintaan tambahan kapasitas.
- Apakah AI dipakai di pilot. Rekomendasi teknis: `AI_PROVIDER=none` sampai validasi live lulus.
