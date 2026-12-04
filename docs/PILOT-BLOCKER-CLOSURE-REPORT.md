# Laporan Penutupan Blocker Pilot — IPIT AI Field Operations

Tanggal: 2026-12-03 · Lingkungan eksekusi: Windows 11 Pro, Node 24.19.0, Chromium headless (Playwright 1.65.2) · Semua data uji **sintetis**.

## KEPUTUSAN GERBANG: **A. NOT READY**

Status **B (Technically Ready for Controlled Pilot)** belum dapat dinyatakan karena masih ada blocker pada **validasi frontend / operasional inti** (26 endpoint yang dipanggil UI tidak ada di backend), **AI live belum tervalidasi** (kunci API ditolak penyedia), **tidak ada benchmark lapangan berlabel manusia**, dan **seluruh kebijakan/SOP masih DRAFT** tanpa persetujuan pemilik program. Kontrol keamanan & privasi inti di backend telah diimplementasikan dan diuji (lihat tabel), tetapi itu tidak cukup untuk pilot berbasis UI.

---

## 1. Ringkasan hasil uji (dijalankan, bukan diasumsikan)

| Area | Perintah | Hasil |
|---|---|---|
| Backend — tes | `cd backend && npm test` | **150/150 lulus** (sebelumnya 134; +11 perlindungan data, +5 tata kelola/benchmark) |
| Backend — tipe | `npm run typecheck` | 0 galat |
| Frontend — tipe | `npx tsc --noEmit` | 0 galat |
| Frontend — lint | `npx eslint .` | 0 galat, 0 peringatan (253 berkas) |
| Frontend — unit | `npm test` | **143/143 lulus** |
| Frontend — build | `npm run build` (Next 16.5.0, Turbopack) | **Sukses** |
| E2E mode demo | `npm run test:e2e` | **23/23 lulus** (2 spec usang diperbaiki: lihat §4) |
| E2E live (Next + backend nyata) | `npm run test:e2e:live` | **6/6 lulus** — **hanya** login, login salah, akses tanpa sesi (desktop+mobile) |
| Kontrak FE↔BE | `npm run contract:check` | **GAGAL: 26 dari 49 path tidak dilayani backend** |
| Audit dependensi | `npm audit` (root & backend) | 0 kerentanan; tidak ada `latest`/rentang versi; lockfile ada di kedua paket |
| Restore drill | `npm run db:restore-drill` | **16/16 PASS** (backup terenkripsi) |
| AI live | `npm run ai:live` | **BLOCKED — HTTP 401 `invalid_api_key`** |
| AI transport (simulasi) | `npm run eval:ai` | 13/13 PASS (bukan bukti API nyata) |
| Benchmark manusia | — | **Tidak ada dataset lapangan**; workflow diuji sintetis |
| Smoke CLI pemeliharaan | backup/verify/restore/retention/keys/anchor | Semua sesuai harapan (§3) |

---

## 2. Status per blocker

Legenda status: **CLOSED** (diimplementasikan + diuji, tanpa ketergantungan tersisa) · **CLOSED-TECH** (teknis selesai; butuh keputusan/aksi pemilik) · **OPEN** · **BLOCKED** (tidak dapat dijalankan di sini).

### Phase 1 — Lingkungan frontend
| Blocker | Status | Bukti | Hasil uji | Sisa risiko | Persetujuan pemilik |
|---|---|---|---|---|---|
| npm install + lockfile | CLOSED | `package-lock.json` (root, backend) | install sukses | — | — |
| Versi `latest` diganti versi pasti | CLOSED | `package.json` (semua exact; dipilih dari versi yang terpasang & lulus build/tes, `scripts/pin-deps.mjs`) | build/tes lulus | `eslint 9.39.5` bertanda deprecated oleh npm (masih didukung eslint-config-next 16.5) | — |
| Audit dependensi | CLOSED | `npm audit` 0/0; `sharp` dinaikkan ke 0.35.6 (GHSA-wq5f-xc86-pv6w) | 0 kerentanan | Audit hanya basis data advisori npm | — |
| next build / ESLint / TypeScript | CLOSED | Perbaikan: impor `maplibre-gl` v6, 19 galat aturan react-hooks (lihat §4) | lulus | — | — |
| Playwright | CLOSED-TECH | demo 23/23; live 6/6 | lulus | Live hanya cakupan autentikasi | — |
| **Kontrak UI ↔ API** | **OPEN** | `docs/FRONTEND-BACKEND-CONTRACT-GAP.md` | 26 path tidak ada: lahan (12), petani (7: pencarian, cek duplikat, reveal NIK, audit, bukti persetujuan, kapasitas), unit usaha (3), dashboard (2), pendaftaran (2) | UI live tidak dapat menjalankan alur lapangan inti | Keputusan arsitektur: adaptor FE atau endpoint BE |

### Phase 2 — Perlindungan data (`docs/DATA-PROTECTION-IMPLEMENTATION.md`)
| Blocker | Status | Bukti | Hasil uji | Sisa risiko | Persetujuan pemilik |
|---|---|---|---|---|---|
| Enkripsi at-rest DB | CLOSED-TECH | Field NIK/telepon/alamat AES-256-GCM+AAD; produksi wajib `VOLUME_ENCRYPTION_ATTESTED` | `DP-AT-REST`, `DP-KEY` | Berkas SQLite utuh tidak dienkripsi aplikasi; atestasi volume tidak diverifikasi perangkat lunak | Operator wajib menyediakan bukti enkripsi volume |
| Enkripsi foto bukti | CLOSED | `EncryptedFileStore` | `DP-STORE`, drill | — | — |
| Enkripsi backup | CLOSED | `backupEncrypted` + manifest ber-MAC | `DP-BACKUP`, drill 16/16, smoke | Backup lama butuh kunci lama | Kebijakan arsip kunci |
| Manajemen kunci (env / secret manager) | CLOSED-TECH | keyring + `*_FILE` | `DP-KEY` | Tanpa HSM/KMS | Penunjukan pemegang kunci |
| Rotasi kunci | CLOSED | `keys:status`, `keys:rotate` | `DP-ROTATE`, smoke (k1→k2) | — | Jadwal rotasi |
| Retensi terkonfigurasi | CLOSED-TECH | `RETENTION_*_DAYS` | `DP-RETENTION` | Nilai belum ditetapkan → tidak ada yang dihapus | **Masa retensi** |
| Purge job + audit | CLOSED-TECH | `db:retention` + `retention_runs` + audit | `DP-RETENTION`, `GOV-APPEAL` | Belum terjadwal otomatis; hak hapus subjek data belum ada | Frekuensi & prosedur hapus |
| Consent pengumpulan data | CLOSED-TECH | `consent_records` append-only; ditegakkan | `DP-CONSENT` | Teks pemberitahuan belum ada | **Teks & versi pemberitahuan, dasar hukum** |
| Consent penyedia AI | CLOSED-TECH | tujuan `ai_processing`; 0 permintaan tanpa itu | `DP-CONSENT-AI` | UI frontend belum punya isian persetujuan AI | Persetujuan pengiriman data ke penyedia |
| Minimisasi data | CLOSED | redaksi payload AI, EXIF dihapus, audit diff disamarkan | `DP-LEAK` | Teks bebas laporan dapat memuat data pribadi | — |
| Dokumentasi batas penghapusan aman | CLOSED | DATA-PROTECTION §8 | — | Penghapusan tidak dijamin tak-terpulihkan | — |

### Phase 3 — AI live (`docs/AI-LIVE-VALIDATION-PROCEDURE.md`)
| Blocker | Status | Bukti | Hasil uji | Sisa risiko | Persetujuan pemilik |
|---|---|---|---|---|---|
| Smoke / structured output / schema rejection / timeout / retry / invarian / privasi payload — live | **BLOCKED** | `backend/eval/results/ai-live-BLOCKED-invalid-key-2026-12-03.json`; skrip `scripts/ai-live-validation.ts` siap (L0–L7) | L0: HTTP 401 `invalid_api_key`; L1–L7 tidak berjalan | Perilaku model nyata, format respons, latensi, biaya belum diketahui | Kunci valid + pilihan model + izin kirim data ke penyedia |
| Pengamanan yang sama — simulasi | CLOSED (simulasi) | `npm run eval:ai` 13/13; `DP-LEAK`, `DP-CONSENT-AI` | lulus | Simulasi ≠ API nyata | — |

### Phase 4 — Benchmark manusia (`docs/HUMAN-BENCHMARK-WORKFLOW.md`)
| Blocker | Status | Bukti | Hasil uji | Sisa risiko | Persetujuan pemilik |
|---|---|---|---|---|---|
| Workflow: impor, label, verifikasi sekunder, adjudikasi, versi, evaluasi, metrik | CLOSED-TECH | `src/benchmark.ts`, migrasi 005, API | `BENCH-WORKFLOW`, `BENCH-METRICS` (nilai tangan) | Tanpa UI pelabelan | Definisi label, sampel minimum, ambang |
| **Data lapangan berlabel manusia & angka akurasi** | **OPEN** | — | — | Tidak ada klaim akurasi apa pun | Rencana pengumpulan data |

### Phase 5 — Kebijakan reward & SOP (`docs/REWARD-POLICY-GOVERNANCE.md`, `docs/sop/`)
| Blocker | Status | Bukti | Hasil uji | Sisa risiko | Persetujuan pemilik |
|---|---|---|---|---|---|
| Versi, tanggal berlaku, kelayakan, bukti, persetujuan manusia, alasan penolakan, banding/koreksi, penyesuaian ledger, audit | CLOSED-TECH | migrasi 004, `governance.ts`, gerbang kebijakan di produksi | `GOV-POLICY`, `GOV-REASON`, `GOV-APPEAL` + tes reward lama | Tanpa UI; kode alasan opsional | **Kebijakan & nominal resmi** (tanpa itu produksi tidak menghasilkan reward) |
| 12 SOP | CLOSED-TECH (DRAFT) | `docs/sop/` (semua berlabel DRAFT) | — | Isian `[DITETAPKAN PEMILIK]` | **Persetujuan semua SOP** |

### Phase 6 — Jangkar audit (`docs/AUDIT-ANCHOR-OPERATIONS.md`)
| Blocker | Status | Bukti | Hasil uji | Sisa risiko | Persetujuan pemilik |
|---|---|---|---|---|---|
| Jangkar terjadwal | CLOSED-TECH | penjadwal dalam proses + cron `db:anchor` | `DP-ANCHOR` | Berhenti bila server mati (dideteksi `ANCHOR_STALE`) | — |
| Lokasi terpisah | CLOSED-TECH | penolakan lokasi di direktori DB/berkas; cermin | `DP-ANCHOR`, smoke | Lokasi WORM/eksternal belum disediakan | **Lokasi penyimpanan & penanggung jawab** |
| Verifikasi, jangkar hilang, perusakan | CLOSED | kode `ANCHOR_*`, `AUDIT_*`, `MIRROR_MISMATCH` | anchor tests, drill, smoke | Bukan tamper-proof (lihat dokumen) | — |
| Verifikasi restore | CLOSED | mode `--restore`, otomatis di `db:restore` | `DP-ANCHOR`, smoke (jendela seq 9–10) | — | — |

---

## 3. Bukti operasional tambahan
Smoke CLI (DB sintetis; seed admin + `--demo`): `anchor` ✓ → `check` ok → `backup` ✓ → `verify-backup` ok → `keys-status` (1 field k1) → `retention` dry-run ✓ → `keys-rotate` (1 field ke k2) → `keys-status` `notOnActiveKey: 0` → `check` dengan hanya k2 ok → `verify-anchor` ok → cermin dipotong → `MIRROR_MISMATCH` (exit 1) → `verify-backup` backup lama tanpa k1 → **gagal** (temuan: arsip kunci wajib) → `restore` dengan k1+k2 → integritas ok, kepala audit cocok manifest, jendela restore terdeteksi.

## 4. Perubahan pada fase sebelumnya (beralasan)
- **Kompatibilitas Windows:** tes yang memakai path `tsx` absolut Linux diganti `node --import tsx`; shutdown via IPC (Windows tidak mengirim SIGTERM yang dapat ditangkap); `pin-deps.mjs` memakai shell di Windows; server E2E live portabel (`backend/scripts/e2e-server.ts`).
- **Frontend (tanpa perubahan perilaku):** impor `maplibre-gl` v6 (tanpa default export); 19 galat ESLint react-hooks diperbaiki dengan state berkunci/derivasi; `Sec` dipindah ke level modul.
- **Spec E2E usang:** "Data Petani" kini modul nyata (placeholder diuji pada "Academy"); `getByLabel("Cari")` ambigu → `searchbox "Cari petani"`; `aria-current` dibatasi ke tautan sidebar; spec live: `#password` (label memuat "*") dan `localhost` (Next 16 dev memblokir aset dari origin lain → tidak ter-hydrate).
- **Backend:** pendaftaran petani **wajib** persetujuan (fixture tes & seed demo diberi persetujuan sintetis bertanda `DEMO-SINTETIS`); konfigurasi produksi lebih ketat (kunci enkripsi, atestasi volume, persetujuan, gerbang kebijakan reward); `findRule` menyaring kebijakan disetujui hanya bila gerbang aktif (selalu di produksi).

## 5. Langkah menuju status B (urutan disarankan)
1. **Tutup celah kontrak** (26 endpoint) atau batasi pilot pada alur yang dilayani + buat adaptor; tambah E2E live untuk pendaftaran petani → laporan → unggah → tinjauan → ledger.
2. **AI live**: kunci valid → `npm run ai:live` L0–L7 PASS; atau jalankan pilot dengan `AI_PROVIDER=none` (tinjauan manual penuh) dan nyatakan demikian.
3. **Persetujuan pemilik**: teks persetujuan + versi, masa retensi, kebijakan reward + rujukan, 12 SOP, lokasi jangkar WORM, pemegang & arsip kunci, bukti enkripsi volume.
4. **Benchmark lapangan**: rencana sampel; dua pelabel independen; bekukan; evaluasi (tanpa klaim sebelum itu).
5. Pentest/tinjauan keamanan independen (belum pernah dilakukan).

## 6. Artefak
`GENTANI-IPIT-AI-FIELD-OPERATIONS-MVP-PILOT-CANDIDATE.zip` — tanpa `node_modules`, `.next`, data runtime, hasil uji Playwright, dan `.env`. Ukuran, jumlah berkas, dan SHA-256 dicatat di berkas pendamping `GENTANI-IPIT-AI-FIELD-OPERATIONS-MVP-PILOT-CANDIDATE.zip.sha256` **di luar** ZIP (sebuah ZIP tidak dapat memuat hash dirinya sendiri), setelah verifikasi integritas dan ekstraksi bersih.
