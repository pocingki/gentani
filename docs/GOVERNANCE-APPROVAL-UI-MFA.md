# UI Persetujuan Keputusan Pemilik & MFA Approver — 2026-12-04

Dokumen ini melanjutkan `docs/GOVERNANCE-APPROVAL-INTEGRITY.md`. Backend persetujuan (proposal immutable, approver yang ditunjuk, kuorum, MAC, verifikasi saat baca) **tidak diubah**. Fase ini menambahkan:
- UI operasional untuk persetujuan;
- MFA (TOTP) wajib untuk tindakan approver;
- penyimpanan dokumen bukti agar dapat dibaca approver.

Semua uji memakai data **sintetis**. DEC-01..18 tetap **PENDING OWNER**. Belum ada approver nyata yang ditunjuk.

## 1. Alur

```
Proposal (Super Admin, UI "Ajukan proposal": nilai + ringkasan + tanggal WIB + nomor surat + dokumen)
  → server: SHA-256 dokumen, hash isi kanonik, versi N (immutable), dokumen disimpan terenkripsi
Review (approver, UI detail DEC-xx: isi, versi, nilai, hash isi, "Muat & verifikasi dokumen" → browser menghitung ulang SHA-256)
  → MFA Verification (dialog Setujui: centang pernyataan + kata sandi + kode TOTP 6 digit)
  → Approval (server: penunjukan aktif, bukan pengusul, hash isi = yang dibaca, kata sandi, TOTP sah & belum dipakai, tidak dalam masa tahan)
  → Threshold Check (GOVERNANCE_REQUIRED_APPROVALS approver berbeda; default 2, produksi ≥ 2, tidak pernah diturunkan otomatis)
  → Decision Verification (effectiveDecision: proposal + hash + penutupan + kuorum + MAC, setiap kali dibaca)
  → Effective Decision (status "Disetujui & terverifikasi"; nilai dipakai sistem)
```

Perubahan isi = proposal versi baru. Versi lama digantikan (`superseded`) hanya setelah versi baru mencapai kuorum.

Pencabutan memerlukan:
- approver yang ditunjuk;
- alasan minimal 10 karakter;
- kata sandi dan TOTP.

Setiap langkah tercatat di rantai audit: `governance.*`, `mfa.*`, `owner_decision.record`, `governance.evidence_read`.

## 2. UI (Next.js, `/ipit/dashboard`)

| Halaman | Isi | Akses tampilan (UX) |
|---|---|---|
| `keputusan` | 18 keputusan; status **efektif** dari server (Menunggu keputusan pemilik / Diajukan / Disetujui & terverifikasi / Ditolak / Digantikan / Dicabut / TIDAK SAH); kuorum per proposal terbuka ("1 dari 2 — belum berlaku"); ringkasan keputusan berlaku & keputusan Gate B yang belum berlaku; peringatan MFA belum aktif / masa tahan | Menu: Super Admin **atau** akun dengan penunjukan aktif (`governanceApprover` dari sesi). Server: 403 bagi selainnya. |
| `keputusan/[id]` | Keputusan berlaku; proposal terbuka (nilai, ringkasan, tanggal, rujukan, pengusul, hash isi, hash dokumen, dokumen + verifikasi hash di browser, daftar approver: nama, jabatan, waktu); tombol Setujui/Tolak/Tarik/Cabut; formulir proposal / versi baru (Super Admin); riwayat status & versi (approved → superseded → revoked) | Tombol hanya untuk yang berpeluang berhak (`proposalActions`); server memeriksa ulang setiap aksi. |
| `keamanan` | Pendaftaran TOTP (kata sandi → kunci → kode pertama → 10 kode pemulihan sekali tampil); status; pemulihan; nonaktif (bukan untuk approver) | Semua peran IPIT. |

**Prinsip UI:**
- Tidak ada mode demo/mock untuk governance. Tanpa backend, UI menampilkan "Backend belum dikonfigurasi".
- UI tidak mengirim identitas atau peran. Approver ditentukan dari sesi.
- UI tidak menyimpulkan status approved sendiri. Proposal yang belum memenuhi kuorum selalu ditandai "belum berlaku".
- Rahasia TOTP:
  - hanya ditampilkan sekali saat pendaftaran;
  - disembunyikan secara bawaan;
  - hanya disimpan di state komponen;
  - dibuang setelah aktivasi.
- Kata sandi/OTP tidak disimpan ke storage dan tidak dicatat ke log. Tes `GOV-FE MFA` memeriksa sumber dari `localStorage`/`console.log`.
- Kode galat diterjemahkan ke pesan pengguna. Detail server 500 tidak ditampilkan.
- Responsif: daftar kartu. Tes live memastikan tidak ada geser horizontal di 390 px.

## 3. MFA (backend `src/mfa.ts`, migrasi 010)

| Aspek | Implementasi |
|---|---|
| Algoritma | TOTP RFC 6238: HMAC-SHA1, 6 digit, 30 dtk, toleransi ±1 langkah. Implementasi `node:crypto`, tanpa dependensi baru. |
| Rahasia | 160 bit acak. Disimpan `user_mfa.secret_enc` = AES-256-GCM keyring, AAD `user_mfa:<userId>` (tidak dapat dipindah ke akun lain). Ikut `keys:status`/`keys:rotate`. Kunci hilang → verifikasi gagal **tertutup** (500, bukan lolos). |
| Pendaftaran | `POST /ipit/auth/mfa/enroll` (kata sandi) → rahasia + `otpauth://` sekali. `POST /ipit/auth/mfa/activate` (kode pertama, ≤ 15 menit) → aktif + 10 kode pemulihan sekali tampil; hanya SHA-256 kode yang disimpan. Faktor aktif tidak dapat ditimpa (409). |
| Verifikasi | Di server untuk approve/reject/revoke. Langkah waktu yang sudah dipakai ditolak (anti-replay, `last_step`). |
| Batas percobaan | 5 kode salah → MFA terkunci 15 menit (kode sah pun ditolak). Pembatas laju per akun 10/menit pada semua endpoint MFA dan persetujuan. Kata sandi salah tetap memakai penguncian login (5 → 15 menit). |
| Pemulihan | Kata sandi **dan** kode pemulihan sekali pakai. Efeknya: faktor + semua kode dihapus, sesi lain dicabut, wajib daftar ulang, dan **masa tahan governance** `MFA_RECOVERY_HOLD_HOURS` (default 24; produksi ≥ 1). Selama masa tahan, persetujuan ditolak `MFA_RECOVERY_HOLD` walaupun faktor baru sudah aktif. Jadi pemulihan bukan jalan pintas. |
| Reset operator | `npm run governance:mfa-reset -- --email .. --reason ..` (perangkat & kode hilang). Alasan wajib, semua sesi dicabut, masa tahan berlaku, audit `mfa.reset` dengan nama operator. Ditolak saat emergency stop. |
| Nonaktif | Kata sandi + TOTP. **Approver aktif tidak dapat menonaktifkan** (409 `MFA_REQUIRED_FOR_APPROVER`). |
| Wajib | `GOVERNANCE_MFA_REQUIRED` (default `true`). Produksi menolak start bila `false`. Tidak ada fallback approval tanpa MFA di produksi. Role lain **tidak** dipaksa MFA, sehingga tidak ada akun yang terkunci karena MFA. |
| Audit | `mfa.enroll_start`, `mfa.enroll`, `mfa.verify` (+tujuan), `mfa.verify_failed` (+`possibleReplay`/`locked`), `mfa.recovery`, `mfa.recovery_failed`, `mfa.disable`, `mfa.reset`, `mfa.reauth_failed`. Rahasia dan kode tidak pernah masuk audit (diuji). |
| Preflight | `GOV-APPROVER-MFA` (teknis): FAIL bila MFA tidak wajib atau ada approver aktif tanpa MFA. |

## 4. Dokumen bukti

- Proposal baru menyimpan dokumen di penyimpanan berkas: terenkripsi bila enkripsi-at-rest aktif, kunci `governance/<proposalId>`. Dokumen masuk view `stored_files`, sehingga ikut backup, cek integritas, dan rotasi kunci. Dokumen tidak pernah dipurge retensi.
- `GET /ipit/governance/proposals/:id/evidence` hanya untuk Super Admin atau approver aktif.
  - Server memverifikasi SHA-256 terhadap hash tercatat **sebelum** mengirim. Tidak cocok → 500 `FILE_INTEGRITY` + audit.
  - Jenis ditentukan dari isi: PDF/PNG/JPEG inline dengan `CSP: sandbox`, lainnya `attachment` `application/octet-stream`.
  - Header `X-Content-SHA256`. Setiap pembacaan tercatat.
- Proposal lama (sebelum migrasi 010) hanya punya hash. UI menyatakannya terus terang.
- Hash membuktikan dokumen tidak berubah, **bukan** keaslian tanda tangan. UI menyatakan ini di samping dokumen.

## 5. Tes

**Backend** (`backend/tests/governance-mfa.test.ts`, HTTP nyata, SQLite asli). Semua tes memanggil **API langsung tanpa UI**, membuktikan kontrol ada di server.

| Skenario permintaan | Tes | Hasil |
|---|---|---|
| Approver valid login & enrollment MFA | MFA-ENROLL | kata sandi wajib; kode salah ditolak; 10 kode pemulihan; rahasia terenkripsi & tidak di audit |
| OTP valid & invalid | MFA-OTP | kosong/format salah/salah/di luar jendela → `MFA_INVALID`; sah → 200; replay ditolak; tanpa MFA → `MFA_ENROLLMENT_REQUIRED` |
| MFA recovery | MFA-RECOVERY | kode salah / kata sandi salah ditolak; faktor dihapus, sesi lain 401, kode sekali pakai, masa tahan berlaku walau daftar ulang; lepas setelah 24 jam |
| Non-approver mencoba approval | GA-AUTHZ | 403 `NOT_DESIGNATED_APPROVER` |
| Super Admin tanpa designation | GA-AUTHZ, GOV-UI-FLOW (`me.isApprover=false`) | 403 |
| Proposal berubah setelah dibaca | GOV-UI-CHANGED | hash lama ke v2 → 409 `CONTENT_MISMATCH`; v1 → 409 `PROPOSAL_CLOSED` |
| Threshold belum terpenuhi | GOV-UI-FLOW | 1/2 → status bukan approved, `approvedValue` null |
| Dua approver menyetujui | GOV-UI-FLOW | 2/2 → approved & terverifikasi (tanpa masalah) |
| Approval duplikat | GOV-UI-FLOW, GA-CONCURRENT | berurutan dengan OTP baru → 409 `ALREADY_APPROVED`; serentak → 403 replay/409 |
| MFA brute-force | MFA-BRUTE | 5 salah → `MFA_LOCKED` (kode sah pun ditolak); pembatas laju → 429; pulih setelah 15 menit |
| API dipanggil langsung tanpa UI | semua tes di atas | kontrol sama |
| Session expired | GOV-UI-SESSION | 401 |
| CSRF | GOV-UI-SESSION, GA-CSRF | 403 `CSRF` (approve & enroll) |
| Emergency stop | GOV-UI-SESSION, ES-matrix | approve & enroll 503; baca 200; CLI `mfa-reset` exit 3 |
| Revoke & supersede | GOV-UI-SUPERSEDE & REVOKE | riwayat memuat superseded; revoke tanpa OTP → `MFA_INVALID`; dengan OTP → revoked, nilai tidak dipakai |
| Disable & reset | MFA-DISABLE & RESET | approver tidak dapat menonaktifkan; reset operator → sesi dicabut + masa tahan |
| Konfigurasi & kunci | MFA-CONFIG & KEYS | produksi menolak MFA off / masa tahan 0; rotasi mengenkripsi ulang rahasia; kunci hilang → gagal tertutup |
| Preflight | MFA-PREFLIGHT | approver tanpa MFA → FAIL |
| Dokumen | GOV-UI-FLOW | hash cocok; non-approver 403; dokumen diubah → 500 `FILE_INTEGRITY`; HTML → attachment |

**Lainnya:**
- Frontend unit (`tests/unit/governance.test.ts`): kontrak service, pemetaan galat, status/kuorum, visibilitas aksi & menu, validasi nilai.
- E2E live (`tests/e2e-live/governance.spec.ts`): alur UI lengkap di browser terhadap backend nyata.
- `ops:prod-mode-verify`: `CFG-FAILFAST-MFA`, `GOV-MFA-ENROLL`, OTP salah ditolak pada server mode produksi lokal.

## 6. Batasan & status (jujur)

- **MFA belum production-ready.** Belum dilakukan:
  - uji dengan aplikasi autentikator nyata di ponsel (tes menghitung TOTP dengan algoritma yang sama);
  - drill pemulihan oleh approver nyata;
  - verifikasi kustodi kunci keyring di staging.
- **QR code (2026-12-04).** Backend membuat QR SVG dari URI `otpauth://` (encoder ISO 18004 sendiri, `backend/src/qr.ts`, tanpa dependensi baru). QR hanya ada di respons `POST /ipit/auth/mfa/enroll` yang sah (`no-store`, kedaluwarsa 15 menit), tidak masuk log/audit, dan tidak dapat diambil kembali setelah aktif. Lolos dekoder independen OpenCV 18/18. Tes: `backend/tests/mfa-qr.test.ts`. Pemindaian dengan aplikasi autentikator **nyata** belum dilakukan (`docs/REAL-AUTHENTICATOR-VALIDATION.md`). Kunci manual & tautan `otpauth://` tetap tersedia.
- TOTP tahan tebakan, tetapi **tidak tahan phishing** (kode dapat diteruskan ke situs palsu dalam 30–60 detik). WebAuthn/passkey lebih kuat, tetapi butuh keputusan dan infrastruktur.
- Akar kepercayaan penunjukan tetap operator + SK (lihat dokumen integritas §4). MFA tidak mengubah itu.
- Reset MFA oleh operator adalah jalur pemulihan terakhir. Karena itu ada masa tahan, audit, dan pencabutan sesi. Pemilik program sebaiknya menetapkan SOP siapa yang boleh meminta reset (bagian DEC-15).

## 7. Konfigurasi baru

| Env | Default | Aturan |
|---|---|---|
| `GOVERNANCE_MFA_REQUIRED` | `true` | `false` hanya di luar produksi. Produksi menolak start. |
| `MFA_RECOVERY_HOLD_HOURS` | `24` | 0..720. Produksi ≥ 1. |
