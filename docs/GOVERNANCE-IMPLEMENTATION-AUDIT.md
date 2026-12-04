# Audit Implementasi Governance — 2026-12-04

**Gaya tinjauan:** independen. Sumber kode diperiksa langsung (bukan dokumentasi). Setiap temuan yang diperbaiki punya tes regresi. Tes untuk temuan utama dibuktikan **gagal pada kode lama**: kode lama dipulihkan sementara, tes dijalankan, lalu perbaikan dikembalikan.

**Gerbang: tetap A — NOT READY.**

## 1. Cakupan

| # | Area | Berkas utama |
|---|---|---|
| 1–4 | Register keputusan, append-only, validasi bukti, audit trail | `backend/src/decisions.ts`, `migrations/007_*`, `008_*` |
| 5 | Preflight | `backend/src/preflight.ts` |
| 6–7 | Retensi & legal hold | `backend/src/retention.ts`, `maintenance.ts` |
| 8 | Emergency stop | `backend/src/emergency.ts`, `app.ts`, `ai/queue.ts`, `maintenance-cli.ts` |
| 9 | Tanggal Indonesia | `src/lib/field-date.ts` + validator + backend |
| 10 | Unggahan berkas | `activity.ts` (lampiran), `lands.ts` (foto), `farmers.ts` (bukti consent), `registrations.ts` |
| 11 | Job latar & 69 rute mutasi | `ai/queue.ts`, `anchor.ts`, router |
| 12 | Backup/restore & jangkar | `maintenance.ts`, `anchor.ts` |

## 2. Temuan

| ID | Severity | Area | Temuan | Perbaikan (kode) | Tes regresi |
|---|---|---|---|---|---|
| G-01 | **Tinggi** | Retensi | Syarat (legal hold, banding, reward pending) tidak diperiksa ulang saat eksekusi; hold yang muncul setelah rencana diabaikan (race) | Re-check per baris di dalam `BEGIN IMMEDIATE` (`retention.ts`) | RS-RACE ✔ (gagal di kode lama) |
| G-02 | **Tinggi** | Retensi | Objek berkas dihapus untuk semua ID rencana walau metadata tidak berubah → berkas hilang dengan metadata hidup | Hapus objek hanya untuk baris `changes=1` | RS-RACE ✔ |
| G-03 | **Tinggi** | Unggahan | `addAttachment`: batas lampiran, status arsip, kunci reward, dan consent dicek **sebelum** `await` lalu tidak dicek ulang → unggahan paralel melampaui batas; lampiran masuk ke laporan yang dikunci reward selama unggah | Re-check di dalam transaksi (`activity.ts`) | UP-ATT-LIMIT ✔, UP-ATT-LOCK ✔ (keduanya gagal di kode lama) |
| G-04 | Sedang | Unggahan | Foto lahan: INSERT dan audit di luar satu transaksi (audit gagal → foto tanpa jejak); unggahan sinkron paralel `metadata.id` sama → 500 | INSERT+audit dalam `tx`, pemenang balapan idempoten, objek pihak kalah dibuang (`lands.ts`) | UP-LAND-RACE ✔ (gagal di kode lama), UP-ATOMIC ✔ |
| G-05 | Sedang | Unggahan | Bukti consent: INSERT+audit non-atomik; status pendamping aktif tidak dicek ulang setelah `await` | `tx` + re-check pendamping aktif (`farmers.ts`) | UP-ATOMIC ✔ |
| G-06 | Rendah | Unggahan | Pendaftaran publik paralel NIK sama → 500 (UNIQUE) | Dipetakan ke 409 `DUPLICATE_REGISTRATION` (`registrations.ts`) | UP-REG-RACE ✔ |
| G-07 | Sedang | Emergency stop | Allowlist berbasis regex `.*/search`: rute mutasi baru berakhiran `/search` akan lolos | Allowlist eksplisit per rute (`emergency.ts`); tes menelusuri **semua** rute router | ES-ROUTES ✔ (69 rute) |
| G-08 | Sedang | Emergency stop | Worker AI tetap memproses antrean (menulis DB, memanggil provider) selama darurat | Worker melewati tick saat darurat | ES-WORKER ✔ |
| G-09 | Sedang | Emergency stop | CLI `decision-record`, `retention --execute`, `rollback` tetap berjalan saat darurat | Ditolak exit 3 (`maintenance-cli.ts`) + guard di `runRetention` | ES-CLI ✔, ES-RETENTION ✔ |
| G-10 | Sedang | Register | `approved` cukup dengan rujukan teks; hash dokumen bukti opsional | Wajib `evidenceSha256` (dari `--evidence-file`) di aplikasi **dan** trigger DB (migrasi 008) | REG-TRANSITION ✔ |
| G-11 | Sedang | Register | Keputusan `approved` dapat langsung ditimpa `draft`/`pending-owner` (penurunan status diam-diam) | Hanya `superseded` (wajib alasan) dari `approved`; `superseded` hanya dari `approved`; aplikasi + trigger DB | REG-TRANSITION ✔ |
| G-12 | Rendah | Preflight | Kebijakan reward approved hanya mensyaratkan DEC-01; legal hold aktif tanpa DEC-18 tidak ditandai | Mensyaratkan DEC-01, DEC-02, DEC-17; `DATA-LEGAL-HOLD` = DECISION | (tes preflight yang ada) |
| G-13 | Sedang | Retensi | Kegagalan hapus berkas tidak terdeteksi/dicoba ulang (orphan permanen) | `purgedButPresent` di `db:check` + coba ulang otomatis | RS-ORPHAN ✔ |
| G-14 | Sedang | Tanggal | Aturan UTC+9 menerima tanggal **esok** pukul 22:00–23:59 WIB | Aturan WIB (UTC+7) + 6 titik waktu di FE/BE/API/DB/UI | TZ-WIB ✔, unit ✔, E2E UI ✔ |
| G-15 | Info | Konsistensi | DEC-01..18 dapat menyimpang antara dokumen dan kode | Tes membandingkan tabel dokumen dengan `DECISIONS` (CLI & preflight memakai sumber yang sama) | REG-CONSISTENCY ✔ |

## 3. Diperiksa tanpa temuan

- **Append-only:** trigger menolak UPDATE/DELETE pada `owner_decision_records` dan DELETE pada `legal_holds`. Tidak ada endpoint HTTP atau perintah CLI yang mengubah atau menghapus catatan lama. Setiap perubahan = baris baru (REG-TRANSITION menghitung 3 baris).
- **Audit trail register:** `recordDecision`, `placeHold`, `releaseHold` menulis audit dalam transaksi yang sama. Preflight `GOV-AUDIT` mendeteksi sisipan langsung tanpa audit.
- **Backup/restore:** register, legal hold, dan trigger ikut terpulihkan (RS-BACKUP). Restore drill 16/16.
- **Jangkar audit:** menolak menjangkarkan rantai rusak. Penjadwal hanya membaca DB, jadi sengaja tetap berjalan saat darurat.
- **Transaksi:** `tx` memakai `BEGIN IMMEDIATE` (penulis tunggal SQLite); fungsi di dalam `tx` sinkron, tidak ada `await` di dalam transaksi.

## 4. Observasi yang TIDAK diubah — memerlukan keputusan pemilik

| ID | Observasi | Risiko | Keputusan yang dibutuhkan |
|---|---|---|---|
| O-1 | ~~Register hanya dapat diubah lewat CLI di server; identitas pencatat dinyatakan sendiri; tanpa empat-mata.~~ **Ditangani 2026-12-04** (`docs/GOVERNANCE-APPROVAL-INTEGRITY.md`): approver yang ditunjuk + re-auth + kuorum ≥ 2; CLI approve ditutup. | Sisa: akar kepercayaan penunjukan. | Siapa berwenang menunjuk approver (DEC-15). |
| O-2 | Emergency stop gagal-terbuka bila berkas penanda tidak dapat dibaca. | Stop tidak efektif bila izin salah. | Diverifikasi di staging S-12. |
| O-3 | Aturan tanggal WIB untuk semua wilayah. | WITA/WIT dini hari belum dapat input tanggal lokal. | Lihat TIMEZONE-REGRESSION-REPORT. |
| O-4 | Retensi dihitung sejak unggah. | Bisa tidak sesuai kebijakan (mis. sejak pencabutan). | Bagian dari DEC-06..09. |

## 5. Tes yang memvalidasi mock vs perilaku nyata

| Jenis | Tes | Catatan |
|---|---|---|
| Perilaku nyata, SQLite in-memory + server HTTP in-process | security, emergency, timezone, upload-race, governance-closure, integration, sebagian besar backend | Mesin SQLite & router asli; hanya penyimpanan berkas in-memory (`MemoryFileStore`) |
| Perilaku nyata, SQLite di disk + penyimpanan terenkripsi di disk | retention-safety, dataprotection (backup/restore, retensi), restore drill | — |
| Proses terpisah (CLI / server) | ES-CLI (spawn CLI), pilot-load (spawn server) | — |
| **Berbasis mock** | Semua tes AI memakai `ScriptedProvider`/fake provider | **Bukan** validasi AI live. AI tetap `none`. |
| Injeksi kegagalan | RS-AUDITFAIL, UP-ATOMIC (trigger DB menolak audit), RS-ORPHAN (store.delete dilempar galat), UP-ATT-LOCK (hook store.put) | Hook hanya menyuntikkan kondisi; logika yang diuji tetap kode produksi |
| E2E live | Next.js + backend nyata di localhost | Bukan staging/perangkat |

## 6. Belum divalidasi

- Setiap rute mutasi menulis entri audit yang sesuai. Ini hanya diperiksa sampel per modul, tidak ada tes menyeluruh per rute.
- Konkurensi multi-proses (lebih dari satu instance backend pada DB yang sama). Arsitektur saat ini = satu proses.
- Staging, Android, produksi, AI live.

## 7. Berkas yang diubah pada audit ini

**Kode:**
- `backend/src/emergency.ts` (baru), `app.ts`, `http.ts`, `ai/queue.ts`, `maintenance-cli.ts`
- `backend/src/retention.ts`, `maintenance.ts`, `decisions.ts`, `preflight.ts`
- `backend/src/activity.ts`, `lands.ts`, `farmers.ts`, `registrations.ts`
- `backend/migrations/008_decision_integrity.sql` (+ `.down.sql`)
- `src/lib/field-date.ts`

**Tes:**
- `backend/tests/emergency.test.ts`, `retention-safety.test.ts`, `upload-race.test.ts`, `timezone.test.ts`
- `backend/tests/governance-closure.test.ts` (disesuaikan dengan bukti hash wajib)
- `tests/unit/activity.test.ts`, `tests/e2e/activity.spec.ts`

**Dokumen:** register keputusan, laporan governance closure, Gate B (koreksi UTC+9), dan 6 laporan baru.
