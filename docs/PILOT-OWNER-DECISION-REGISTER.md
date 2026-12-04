# Register Keputusan Pemilik Program — Pilot IPIT

> Status dokumen: **DRAFT**, dibuat 2026-12-04.
> Tidak ada keputusan yang dikarang di sini. Semua butir berstatus **PENDING OWNER** sampai pemilik program memberi keputusan beserta buktinya.

## Sumber kebenaran

Register sah ada di **database**, dan sejak 2026-12-04 (migrasi 009) persetujuan hanya sah lewat alur resmi. Detailnya ada di `docs/GOVERNANCE-APPROVAL-INTEGRITY.md`.

| Tabel | Isi |
|---|---|
| `owner_decision_records` | Riwayat status per keputusan |
| `decision_proposals` | Isi keputusan yang diajukan; tidak dapat diubah |
| `decision_approvals` | Persetujuan individual ber-MAC |
| `decision_proposal_closures` | Penutupan proposal: approved, rejected, atau withdrawn |
| `governance_approvers` | Penunjukan approver |

Semua tabel di atas **append-only** (trigger DB) dan **teraudit**. Preflight memeriksanya lewat dua butir:
- `GOV-AUDIT`: trigger dan audit lengkap.
- `GOV-APPROVAL-INTEGRITY`: setiap APPROVED terverifikasi.

Dokumen ini adalah salinan baca-manusia. Bila berbeda dengan database, database yang berlaku. Cetak status efektif dengan `cd backend && npm run governance:decisions` dan verifikasi dengan `npm run governance:verify`.

## Cara mencatat keputusan

Mencatat keputusan bukan mengambil keputusan. **Operator server dan Super Admin tidak dapat menyetujui keputusan pemilik program.** CLI `decision-record` sudah ditutup.

1. **Penunjukan approver** (sekali, berdasarkan surat penunjukan pemilik program). Operator menjalankan:
   ```
   cd backend
   npm run governance:approver-grant -- --email <akun-aplikasi-approver> --decisions ALL|DEC-01,DEC-05      --title "<jabatan sesuai surat>" --appointment-ref "<nomor SK>" --appointment-file <pindaian-SK.pdf>
   npm run governance:approvers            # pemilik program WAJIB memverifikasi daftar ini terhadap SK aslinya
   ```
   Approver adalah akun aplikasi pribadi yang aktif. Peran aplikasi tidak memberi wewenang; hanya penunjukan yang memberi wewenang. Penunjukan tidak dapat diubah atau dihapus, hanya dicabut (`governance:approver-revoke`).
   Setiap approver **wajib mengaktifkan MFA** (aplikasi autentikator) di **Dashboard → Keamanan Akun (MFA)** sebelum dapat menyetujui. Approver tidak dapat menonaktifkan MFA-nya.
2. **Proposal:** Super Admin membuka **Dashboard → Keputusan Pemilik → DEC-xx → Ajukan proposal** (atau API `POST /ipit/governance/decisions/DEC-xx/proposals`, multipart):
   - nilai, ringkasan, tanggal keputusan (WIB), nomor surat/notulen;
   - dokumen keputusan. Server menghitung SHA-256-nya dan menyimpan dokumen (terenkripsi) agar dapat dibaca approver.
3. **Persetujuan:** setiap approver yang ditunjuk membuka DEC-xx, memuat dokumen (browser memverifikasi SHA-256-nya), lalu **Setujui** dengan:
   - pernyataan telah membaca;
   - kata sandi (re-autentikasi);
   - kode MFA 6 digit.

   UI mengirim hash isi yang ditampilkan (`contentSha256`). Bila isi berubah sejak dibaca, server menolak. Lewat API: `POST /ipit/governance/proposals/<id>/approve` dengan `contentSha256`, `password`, `otp`, `confirmOwnerApproved: true`.

   Setelah `GOVERNANCE_REQUIRED_APPROVALS` approver **berbeda** menyetujui (default 2; produksi minimal 2), status menjadi APPROVED. Pengusul tidak dapat menyetujui proposalnya sendiri.
4. **Perubahan & pencabutan:**
   - Versi baru = proposal baru yang disetujui kuorum. Versi lama otomatis menjadi `superseded`.
   - Pencabutan: tombol **Cabut keputusan** (atau `POST /ipit/governance/decisions/DEC-xx/revoke`) oleh satu approver yang ditunjuk, dengan alasan, kata sandi, dan kode MFA.
   - Penolakan: `.../reject`. Penarikan oleh pengusul: `.../withdraw`.

**Validasi sistem**
- Proposal wajib berisi ringkasan, tanggal keputusan (WIB, tidak di masa depan), rujukan dokumen, dan berkas dokumen. Satu proposal terbuka per keputusan.
- Dokumen bukti **tidak dapat dipakai ulang** untuk keputusan lain, maupun untuk versi baru setelah pernah mengesahkan versi lama (trigger DB).
- Isi proposal dan persetujuan tidak dapat diubah (trigger). Setiap persetujuan ber-MAC dengan kunci di keyring. Status APPROVED yang gagal verifikasi tidak berlaku sama sekali; contohnya isi diubah lewat akses berkas DB atau rantai persetujuan palsu.
- Transisi: `approved` hanya dapat diikuti `superseded` atau `revoked`. Keduanya hanya dari `approved`. Ditegakkan di aplikasi **dan** trigger DB.
- Selama emergency stop aktif, semua mutasi governance ditolak 503 (CLI `approver-grant` exit 3). Pencabutan penunjukan tetap diizinkan.
- Catatan `approved` lama dari CLI (sebelum migrasi 009) tidak terikat proposal, sehingga dinilai **INVALID** dan wajib diajukan ulang. Pada data saat ini tidak ada catatan semacam itu.
- Nilai terstruktur divalidasi:
  - retensi: `days` 1..36500
  - kapasitas: `maxActiveFarmers` ≥ 1
  - AI: `provider` none|openai
  - consent: `noticeVersion` bukan versi draft
- Perubahan keputusan dicatat sebagai baris baru, misalnya `superseded` lalu `approved` versi baru. Baris lama tidak pernah diubah.

**Kaitan ke sistem** (dicek `npm run pilot:preflight`)

| Keputusan | Kaitan |
|---|---|
| DEC-03 | `noticeVersion` harus = `CONSENT_NOTICE_VERSION` (CFG-CONSENT-VERSION) |
| DEC-10 | `maxActiveFarmers` harus = `COMPANION_MAX_ACTIVE_FARMERS` (CFG-CAPACITY) |
| DEC-14 | `provider` harus = `AI_PROVIDER` bila bukan `none` (CFG-AI) |
| DEC-06 / 08 / 09 | Satu-satunya sumber masa retensi untuk foto lahan, bukti consent, dokumen pendaftaran. Tanpa APPROVED tidak ada purge. |
| DEC-07 | Di produksi `RETENTION_ATTACHMENTS_DAYS` harus = nilai disetujui; bila tidak, purge lampiran dilewati. |
| DEC-01 / 02 / 17 | Kebijakan reward berstatus approved tanpa ketiganya → FAIL (DATA-REWARD-POLICY). Di produksi, `approvePolicy` ditolak 409 `OWNER_DECISION_REQUIRED` sebelum ketiganya APPROVED. |

## Register

Kolom approver, tanggal, dan bukti sengaja kosong. Diisi hanya dari dokumen keputusan nyata.

| ID | Keputusan | Pertanyaan | Risiko bila belum diputuskan | Rekomendasi teknis | Status | Approver (nama/jabatan) | Tanggal | Bukti |
|---|---|---|---|---|---|---|---|---|
| DEC-01 | Kebijakan reward | Nominal, batas periode, peran peninjau, masa berlaku? | Produksi tidak membentuk reward; insentif tidak berjalan | Rekam lewat API kebijakan (empat mata) **dan** register; nonaktifkan aturan DEMO | PENDING OWNER | — | — | — |
| DEC-02 | Kriteria laporan yang memenuhi syarat | Bukti minimum, ambang skor bukti, kondisi hold? | Penilaian peninjau tidak konsisten; sengketa | Selaraskan dengan `evidenceRequirements` kebijakan | PENDING OWNER | — | — | — |
| DEC-03 | Persetujuan petani | Teks pemberitahuan/persetujuan versi berapa? | Pemrosesan data pribadi tanpa dasar sah | Versi = `CONSENT_NOTICE_VERSION` | PENDING OWNER | — | — | — |
| DEC-04 | Persetujuan pemuda | Teks persetujuan pendaftaran pemuda? | NIK/dokumen dikumpulkan tanpa persetujuan sah | — | PENDING OWNER | — | — | — |
| DEC-05 | SOP-01..SOP-12 | Apakah 12 SOP (`docs/sop`) disetujui untuk pilot? | Insiden ditangani ad hoc | Satu rujukan untuk paket SOP | PENDING OWNER | — | — | — |
| DEC-06 | Retensi foto lahan | Berapa lama sejak unggah? | Disimpan tanpa batas | Tidak ada purge sampai APPROVED | PENDING OWNER | — | — | — |
| DEC-07 | Retensi bukti aktivitas | Berapa lama setelah laporan final? | Bukti reward terhapus terlalu cepat/lambat | Env harus = nilai disetujui | PENDING OWNER | — | — | — |
| DEC-08 | Retensi bukti consent | Berapa lama (mis. setelah pencabutan/relasi berakhir)? | Bukti dasar pemrosesan hilang | — | PENDING OWNER | — | — | — |
| DEC-09 | Retensi dokumen pendaftaran | Berapa lama, termasuk pendaftar ditolak? | Dokumen identitas tersimpan tanpa batas | — | PENDING OWNER | — | — | — |
| DEC-10 | Batas kapasitas pendamping | Maksimum petani aktif per pendamping? | Beban berlebih, kualitas data turun | Nilai = `COMPANION_MAX_ACTIVE_FARMERS` | PENDING OWNER | — | — | — |
| DEC-11 | Penugasan ulang pendamping | Siapa boleh memindahkan petani, dengan alasan apa? | Pemindahan tanpa kendali; konflik reward | API teraudit tersedia; UI pemilih belum ada | PENDING OWNER | — | — | — |
| DEC-12 | Review pendaftaran pemuda | Siapa meninjau dan apa kriterianya? | Pendaftar menunggu tanpa proses | Alur peninjauan di aplikasi belum ada | PENDING OWNER | — | — | — |
| DEC-13 | Permintaan tambahan kapasitas | Prosedur dan approver? | Fitur `NOT_IMPLEMENTED`; manual | Boleh manual pada pilot terbatas | PENDING OWNER (tidak wajib Gate B) | — | — | — |
| DEC-14 | Penggunaan AI selama pilot | `none` atau `openai`? | AI belum tervalidasi live | `none` sampai validasi live L0–L7 lulus | PENDING OWNER | — | — | — |
| DEC-15 | Kustodian jangkar audit & kunci backup | Siapa pemegang kunci dan lokasi jangkar terpisah? | Kunci hilang = backup tak terbaca; pemalsuan jejak | ≥ 2 kustodian; jangkar di lokasi lain | PENDING OWNER | — | — | — |
| DEC-16 | Koreksi data, penolakan, banding, sengketa | Prosedur dan tenggat? | Keputusan tidak dapat dipertanggungjawabkan | Kode alasan & banding sudah ada di sistem | PENDING OWNER | — | — | — |
| DEC-17 | Mekanisme pembayaran reward | Mekanisme apa dan sudah diverifikasi? | Ledger approved tanpa pembayaran nyata | Tidak ada transaksi reward nyata sebelum DEC-01 & DEC-17 APPROVED | PENDING OWNER | — | — | — |
| DEC-18 | Kebijakan legal hold | Kapan dan oleh siapa hold dipasang/dilepas? | Data sengketa terhapus retensi | Mekanisme CLI tersedia; dasar hukum dari pemilik | PENDING OWNER (tidak wajib Gate B) | — | — | — |

Wajib Gate B: semua butir kecuali DEC-13 dan DEC-18. Daftar yang sama dipakai preflight (`gateBDecisionsOpen`).
