# Operasional Pilot — Hardening & Runbook (DRAFT)

> Status: **DRAFT teknis** (2026-12-03). Dokumen ini menjelaskan perilaku sistem dan langkah operator.
> Dokumen ini **tidak** menetapkan kebijakan reward, persetujuan, SOP, retensi, atau kapasitas. Semua itu tetap keputusan pemilik program.

## 1. Batas laju berlapis (NAT/Wi-Fi bersama)

**Masalah sebelumnya**
- Batas laju hanya dihitung per IP, 300 permintaan/menit. Pendamping yang berbagi satu Wi-Fi/NAT (kantor desa, tethering) saling menghabiskan kuota. Satu alur UI lengkap memakai ratusan permintaan.
- Pembatas menyimpan setiap stempel waktu dan tidak pernah membuang kunci. Akibatnya memori tumbuh tanpa batas selama server hidup, dan biaya per permintaan O(n).

**Perilaku sekarang** (`backend/src/http.ts` `RateLimiter`, `backend/src/app.ts`)

| Lapisan | Kunci | Variabel | Bawaan |
|---|---|---|---|
| Plafon per IP (semua trafik, sebelum akses DB) | `ip:<ip>` | `RATE_API_PER_IP_CEILING_PER_MIN` | 3000 (selalu ≥ `RATE_API_PER_MIN`) |
| Pengguna bersesi | `user:<id>` | `RATE_API_PER_USER_PER_MIN` | 300 |
| Anonim (login, health, pendaftaran publik) | `anon:<ip>` | `RATE_API_PER_MIN` | 300 |
| Login per IP + identitas | `login:<ip>:<id>` | `RATE_LOGIN_PER_MIN` | 10 (tidak berubah) |

- Algoritme: jendela geser dua ember (O(1) per permintaan, memori tetap per kunci).
- Kunci yang tidak aktif ≥ 2 jendela disapu berkala. Jumlah kunci dibatasi 200.000; bila penuh, entri tertua dibuang.
- Di balik reverse proxy, set `TRUST_PROXY=true`. Tanpa itu, semua klien terlihat sebagai IP proxy dan hanya plafon IP yang efektif membatasi semuanya. Tes SEC-02 memastikan XFF tidak dapat dipalsukan bila `TRUST_PROXY=false`.

**Bukti**
- Tes `SEC-RL1` (jendela geser, memori terbatas, penyapuan) dan `SEC-RL2` (10 pengguna dari satu IP melewati batas anonim tanpa 429; kuota per pengguna, anonim, dan plafon tetap berlaku).
- Uji beban `npm run pilot:load -- --companions 30 --rounds 2`: 30 pendamping dan 3 reviewer dari **satu IP** dengan batas bawaan. Hasil: 1.467 permintaan dalam 1,7 detik, 0 × 429, 0 × 5xx, 0 alur gagal.
- E2E live (21 tes) kini berjalan **tanpa** override `RATE_API_PER_MIN=5000`, dengan semua peran dari satu browser/IP.

**Keterbatasan:** uji beban dijalankan di satu mesin lewat loopback. Klien dan server berbagi CPU, tidak ada latensi seluler atau paket hilang, dan ini bukan uji perangkat lapangan.

## 2. Pemeriksaan pra-pilot — `npm run pilot:preflight`

Dijalankan di server sasaran dengan env produksi (`cd backend && npm run pilot:preflight [-- --verify-files] [-- --json]`).
- **Read-only:** tidak menjalankan migrasi dan tidak menulis audit. Exit 0 hanya bila tidak ada FAIL/DECISION.
- Status:
  - **PASS**
  - **FAIL**: operator harus memperbaiki.
  - **DECISION**: butuh keputusan/persetujuan pemilik program; sistem tidak memutuskan.
  - **MANUAL**: bukti operasional di luar sistem.

> **Diperbarui 2026-12-04 (governance closure):** setiap pemeriksaan kini punya kategori `technical | owner | manual`. Keputusan pemilik dibaca dari register DB (`docs/PILOT-OWNER-DECISION-REGISTER.md`), bukan dari env.

| Kategori | ID | Isi |
|---|---|---|
| technical | CFG-ENV, CFG-KEYS, CFG-CORS, CFG-RATE, CFG-ANCHOR, CFG-EMERGENCY | Konfigurasi produksi; FAIL bila salah |
| technical | CFG-AI, CFG-CONSENT-VERSION, CFG-CAPACITY, CFG-RETENTION | Env dicocokkan dengan keputusan APPROVED; env tanpa keputusan = **FAIL** (tidak dapat dilewati lewat env) |
| technical | DB-MIGRATIONS, DB-INTEGRITY, GOV-AUDIT, DATA-DEMO-USERS, DATA-REWARD-RULES, DATA-REWARD-POLICY | Migrasi, integritas, register append-only + teraudit, data demo, aturan reward |
| owner | DEC-01 … DEC-18 | PASS hanya bila APPROVED dengan approver & bukti; selain itu DECISION |
| manual | MAN-VOLUME, MAN-PROXY, MAN-BACKUP, MAN-DEVICE | Bukti di luar sistem |

`ready=true` hanya bila tidak ada FAIL **dan** semua keputusan wajib Gate B APPROVED. Butir MANUAL tetap harus dibuktikan. Preflight tidak menaikkan gate.

Tes: `backend/tests/preflight.test.ts`. Uji coba pada DB E2E sintetis: 5 PASS, 6 FAIL, 5 DECISION, 2 MANUAL → BELUM SIAP, seperti yang diharapkan untuk lingkungan demo.

## 3. Runbook operator (usulan teknis — jadwal final mengikuti SOP yang disetujui)

| Tugas | Perintah (`cd backend`) | Usulan frekuensi |
|---|---|---|
| Pra-pilot & setiap rilis | `npm run pilot:preflight -- --verify-files` | sebelum go-live dan setiap deploy |
| Backup terenkripsi | `npm run db:backup -- <dir>` lalu `npm run db:verify-backup -- <dir>` | harian; simpan di lokasi terpisah |
| Jangkar audit | otomatis (`AUDIT_ANCHOR_INTERVAL_MIN`); `npm run db:verify-anchor` | verifikasi harian |
| Integritas | `npm run db:check` | mingguan; selalu setelah insiden |
| Retensi | `npm run db:retention` (dry-run) → `-- --execute` | sesuai kebijakan retensi yang disetujui |
| Uji pemulihan | `npm run db:restore -- <dir> <db-baru> <dir-baru>` | sebelum pilot, lalu berkala |
| Kesehatan | `GET /ipit/health` (db, ai, storage) | pemantau eksternal tiap 1–5 menit |

**Insiden (ringkas)**
1. Banyak 429 dari satu lokasi: periksa `TRUST_PROXY` dan IP yang tercatat. Naikkan `RATE_API_PER_IP_CEILING_PER_MIN` hanya bila terbukti NAT sah.
2. `db:check` gagal atau rantai audit rusak: hentikan penulisan, lalu pulihkan dari backup terverifikasi terakhir ke lokasi baru (`db:restore`) dan bandingkan dengan jangkar.
3. Dugaan kebocoran kunci: `keys:rotate` (lihat `.env.example`), lalu laporkan sesuai SOP insiden data (DRAFT).

## 4. Hal yang sengaja TIDAK diubah (butuh keputusan pemilik program)

- Retensi foto lahan, bukti persetujuan, dan dokumen pendaftaran. Retensi otomatis saat ini hanya untuk lampiran aktivitas; tidak ada purge baru yang ditambahkan.
- Kebijakan reward, teks persetujuan, SOP-01..12, dan batas kapasitas pendamping (`COMPANION_MAX_ACTIVE_FARMERS`).
