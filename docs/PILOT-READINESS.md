# PILOT READINESS

> **Diperbarui 2026-12-03:** isi dokumen ini dapat sudah usang. Status terkini ada di [`PILOT-BLOCKER-CLOSURE-REPORT.md`](PILOT-BLOCKER-CLOSURE-REPORT.md).

## Verdict
| Tingkat | Verdict |
|---|---|
| **Prototype** | **YA** — alur backend lengkap teruji otomatis |
| **Controlled Pilot** | **BELUM — bersyarat.** Boleh dipertimbangkan hanya setelah blocker B-1…B-8 di bawah ditutup dan dengan pengawasan manusia penuh |
| **Production Ready** | **TIDAK.** Tidak ada bukti untuk klaim ini |

Penilaian ini berdasarkan apa yang terbukti di dokumen validasi, bukan penilaian independen.

## Blocker sebelum pilot terkendali
| ID | Blocker | Alasan |
|---|---|---|
| B-1 | `npm install`, `next build`, ESLint, tipe penuh frontend belum pernah dijalankan | UI tinjauan/reward/audit tidak terbukti terkompilasi |
| B-2 | Tidak ada E2E nyata (login/RBAC/tinjauan/reward di UI) | hanya uji API & kontrak browser |
| B-3 | Lockfile & pin dependensi frontend; `npm audit` | supply-chain & reproduksibilitas |
| B-4 | AI live belum diuji; skema strict belum diverifikasi; tanpa data berlabel manusia | AI-EVALUATION |
| B-5 | Ambang bukti tidak dikalibrasi | REWARD-VALIDATION |
| B-6 | **Kebijakan reward resmi** belum ada (semua aturan adalah DEMO POLICY) | tidak boleh ada keputusan reward nyata |
| B-7 | Persetujuan privasi/DPIA untuk NIK, foto, dan pengiriman ke penyedia AI | tinjauan hukum, bukan teknis |
| B-8 | Uji backup→restore pada lingkungan sasaran + jangkar eksternal `headHash` audit | §4 |

Tidak dianggap blocker tetapi wajib diterima secara sadar: R-1…R-10 di SECURITY-REVIEW.

## 1. Arsitektur penerapan (untuk pilot kecil)
```
Peramban/PWA ──HTTPS──> reverse proxy (TLS, HSTS, TRUST_PROXY=true)
                         ├──> Next.js (frontend)
                         └──> backend Node ≥22.5 (SATU instance)
                                ├─ SQLite (file; volume persisten)
                                ├─ penyimpanan berkas (disk lokal pada volume sama)
                                └─ (opsional) egress → penyedia AI, hanya bila disetujui
```
Variabel penting: lihat `backend/.env.example` (`NIK_ENC_KEY`, `HMAC_KEY`, `CORS_ORIGINS`, `TRUST_PROXY`, `AI_PROVIDER`, `AI_SEND_IMAGES`). Produksi: `NODE_ENV=production`; jangan pernah membiarkan kunci di repo.

## 2. Batas SQLite satu-instance dan jalur migrasi
- Satu penulis; **jangan** menjalankan dua proses backend pada DB yang sama.
- Pembatas laju dan antrean AI ada **dalam proses/memori** → tidak berskala horizontal.
- Berkas di disk lokal → tidak dibagi antar instance.
- Jalur migrasi (belum dikerjakan): PostgreSQL (ganti lapisan `q.*`/`tx()`; `migrations/*.sql` perlu diterjemahkan), object storage S3-kompatibel di balik antarmuka `FileStore` (sudah ada abstraksinya: `LocalFileStore`/`MemoryFileStore`), pembatas laju & antrean di Redis/queue terkelola.
- **Tidak ada klaim** soal keandalan sinkronisasi offline atau pelacakan GPS latar belakang; tidak diuji pada perangkat lapangan.

## 3. Backup & restore
```
cd backend
npm run db:backup -- /aman/ipit-AAAA-MM-DD.sqlite     # VACUUM INTO; menolak menimpa berkas yang ada
npm run db:check                                      # integrity_check, foreign_key_check, rantai audit, hash berkas lampiran, rujukan reversal
```
Prosedur: (1) backup terjadwal (mis. harian) + salin direktori berkas; (2) salin ke penyimpanan terpisah terenkripsi, **termasuk `NIK_ENC_KEY` dan `HMAC_KEY` di tempat terpisah — tanpa kunci, NIK terenkripsi tidak dapat dipulihkan**; (3) **uji restore** secara berkala: salin backup ke lingkungan bersih → `db:check`; (4) catat `headHash` rantai audit setiap backup di tempat terpisah (jangkar eksternal). `db:rollback --yes-delete-data` bersifat **destruktif**; hanya untuk lingkungan yang direncanakan. **Uji restore penuh pada lingkungan sasaran belum dilakukan.**

## 4. Respons insiden (ringkas)
1. **Deteksi:** `db:check` gagal, audit `file.integrity_failed`, lonjakan 401/429, laporan pengguna.
2. **Tahan:** cabut sesi (nonaktifkan pengguna terkait), hentikan provider AI (`AI_PROVIDER=none`), blokir di proxy bila perlu.
3. **Bukti:** salin DB + berkas (read-only); catat `auditChainStatus`.
4. **Pulihkan:** dari backup terakhir yang lolos `db:check`; verifikasi rantai audit.
5. **Komunikasi:** pemilik program; bila data pribadi terdampak, ikuti kewajiban pemberitahuan yang berlaku (**tinjauan hukum diperlukan** — bukan saran hukum di sini).
6. **Pasca-insiden:** tulis ringkasan, tambah tes regresi.

## 5. SOP
**Tinjauan manusia:** reviewer membuka antrean → memeriksa bukti, bendera, dan catatan AI (sebagai masukan, bukan keputusan) → memutuskan approve / request-correction / reject dengan alasan tertulis. Item berisiko tinggi ditahan sampai peran yang disyaratkan aturan memutuskan. Dilarang menyetujui hanya berdasarkan AI Confidence atau skor.

**Koreksi data:** pengguna meminta koreksi lewat alur request-correction sebelum keputusan final; koreksi pascaputusan dilakukan admin lewat catatan penyesuaian/reversal (ledger tidak diedit; append-only), dengan alasan dan jejak audit.

**Sengketa reward:** pendamping mengajukan dengan rujukan laporan → reviewer lain (bukan pemutus awal) meninjau → keputusan dicatat; bila perlu reversal/penyesuaian ledger. Tenggat dan pihak berwenang ditentukan **kebijakan program resmi** (belum ada).

**Kegagalan AI:** AI tidak tersedia/ditolak/skema salah → job `failed`, bendera `AI_UNAVAILABLE` muncul, laporan tetap masuk antrean tinjauan manual. Jangan menunda tinjauan karena AI. Bila galat berulang: periksa kunci/kuota, set `AI_PROVIDER=none` sementara, catat kejadian.

## 6. Prasyarat pilot (checklist)
- [ ] B-1…B-8 selesai dan terdokumentasi
- [ ] kebijakan reward resmi menggantikan aturan DEMO
- [ ] reviewer terlatih; SOP di atas disepakati
- [ ] uji restore berhasil; jangkar `headHash` berjalan
- [ ] cakupan pilot kecil (satu provinsi, sedikit pendamping), tanpa pembayaran otomatis
