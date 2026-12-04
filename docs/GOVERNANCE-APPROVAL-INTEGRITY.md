# Integritas Persetujuan Keputusan Pemilik Program (DEC-01..18) — 2026-12-04

> Implementasi: `backend/src/governance-approval.ts`, `backend/migrations/009_governance_approval.sql`, rute `/ipit/governance/*`.
> Tes: `backend/tests/governance-approval.test.ts` (12 tes), plus penyesuaian di `governance-closure`, `retention-safety`, dan `preflight`.
> Semua bukti berasal dari tes **sintetis**. Tidak ada keputusan pemilik yang dicatat, dan semua DEC-01..18 tetap **PENDING OWNER**.

## 1. Sebelum vs sesudah

| Aspek | Sebelum (migrasi 007/008) | Sesudah (migrasi 009) |
|---|---|---|
| Jalur persetujuan | CLI `decision-record --status approved` oleh siapa pun yang punya akses shell server | Hanya API `/ipit/governance` oleh akun aplikasi yang **ditunjuk**. CLI `decision-record` ditutup. |
| Identitas approver | Teks bebas (`--approver "Nama"`); pencatat = `IPIT_OPERATOR`/user OS, dinyatakan sendiri | Akun aplikasi terautentikasi (sesi) **plus re-autentikasi kata sandi** per tindakan. Identitas di isi permintaan diabaikan. |
| Kewenangan | Tidak diperiksa | Penunjukan aktif `governance_approvers` yang mencakup ID keputusan. Peran apa pun, termasuk Super Admin, tidak otomatis berwenang. |
| Jumlah orang | 1 | Kuorum `GOVERNANCE_REQUIRED_APPROVALS` approver **berbeda** (default 2; produksi minimal 2; 1..5). Pengusul tidak dapat menyetujui. |
| Bukti | Hash berkas dari CLI | SHA-256 dihitung **server** dari dokumen yang diunggah. Terikat ke ID keputusan dan versi. Tidak dapat dipakai ulang (trigger). |
| Isi yang disetujui | Nilai di baris register | Proposal **immutable**. `contentSha256` = hash kanonik (ID, versi, nilai, ringkasan, tanggal, rujukan & hash bukti). Approver wajib mengirim hash isi yang ia lihat (`CONTENT_MISMATCH` bila beda). |
| Bukti persetujuan | — | Tiap persetujuan disimpan dengan stempel UTC dan **HMAC** (subkunci HKDF dari keyring, `mac_kid` dicatat) atas: persetujuan, proposal, keputusan, hash isi, approver, penunjukan, waktu. |
| Status berlaku | Catatan terakhir = approved | **Terverifikasi tiap kali dibaca**: proposal + hash isi, penutupan approved, kuorum persetujuan sah (MAC valid, approver ≠ pengusul, penunjukan berlaku saat itu). Bila gagal, status `invalid` dan nilai **tidak dipakai** (retensi, kapasitas, preflight, reward). |
| Revisi / pencabutan | `superseded` manual lewat CLI | Versi baru = proposal baru berkuorum; yang lama otomatis `superseded`. `revoked` oleh satu approver yang ditunjuk (fail-safe), dengan alasan dan re-autentikasi. |
| SQL langsung | Trigger: bukti wajib, transisi | Trigger tambahan: approved hanya dari proposal yang ditutup kuorum dengan hash cocok; persetujuan hanya dari penunjukan aktif, bukan pengusul, proposal terbuka; penutupan sekali (PK) dan kuorum; semua tabel append-only. |
| Emergency stop | CLI ditolak | Semua mutasi `/ipit/governance` → 503; CLI `approver-grant` exit 3; `approver-revoke` tetap (protektif). |
| Reward produksi | Preflight FAIL bila DEC-01/02/17 belum ada | Tetap, **ditambah** `approvePolicy` di produksi ditolak 409 `OWNER_DECISION_REQUIRED` sebelum DEC-01/02/17 APPROVED. |

## 2. Alur

```
SK penunjukan (pemilik) ──► operator: governance:approver-grant (hash SK, cakupan DEC, jabatan) ──► audit
Super Admin ──► POST /decisions/DEC-xx/proposals (payload + dokumen) ──► proposal vN (immutable, contentSha256)
Approver #1 ──► POST /proposals/:id/approve {contentSha256, password, confirmOwnerApproved} ──► persetujuan ber-MAC
Approver #2 ──► (sama) ──► kuorum: penutupan 'approved' → [superseded versi lama] → owner_decision_records 'approved'
```

Setiap langkah tercatat di rantai audit. Entri `governance.approve` memuat:
- `decisionId`, `version`, `contentSha256`, `evidenceSha256`;
- `approverUserId`, `approverTitle`, `approverAppRole`, `designationId`;
- `approvedAt` (UTC);
- `approvals`/`requiredApprovals`, `statusBefore`/`statusAfter`;
- `via` dan `ipHash` (HMAC terpotong, bukan IP mentah).

Percobaan re-autentikasi gagal tercatat sebagai `governance.reauth_failed`. Penghitungnya sama dengan penguncian login: 5 kali gagal → terkunci 15 menit.

## 3. Uji negatif (semua lulus)

| Skenario | Tes | Hasil |
|---|---|---|
| Pengguna tanpa izin mencoba menyetujui (pendamping, admin provinsi, reviewer) | GA-AUTHZ | 403 `NOT_DESIGNATED_APPROVER` |
| Admin aplikasi (Super Admin) tanpa penunjukan | GA-AUTHZ | 403 `NOT_DESIGNATED_APPROVER` |
| Operator server lewat CLI | GA-CLI | `decision-record` exit 1 "tidak lagi tersedia" |
| Approver sah menyetujui | GA-FLOW | 1/2 belum berlaku; 2/2 → APPROVED, nilai aktif |
| Approver di luar cakupan (ditunjuk untuk DEC-06, menyetujui DEC-10) | GA-AUTHZ | 403 |
| Pengusul menyetujui proposalnya sendiri | GA-AUTHZ | 403 `SELF_APPROVAL` |
| Identitas palsu di isi permintaan (`approverUserId`, `approverTitle`) | GA-AUTHZ | Diabaikan; tercatat atas akun sesi |
| Hash bukti valid tetapi approver tidak sah (penunjukan dicabut) | GA-DB-DIRECT | API 403; SQL langsung ditolak trigger |
| Bukti dipakai ulang untuk keputusan lain / versi baru | GA-EVIDENCE | 409 `EVIDENCE_REUSED` |
| Hash bukti dari klien | GA-FLOW | Diabaikan; server menghitung dari dokumen |
| Isi keputusan diubah setelah approved | GA-TAMPER | UPDATE ditolak; dengan trigger dimatikan → status `invalid`, nilai tidak dipakai, preflight FAIL |
| Status approved dimanipulasi langsung di DB | GA-DB-DIRECT, GA-TAMPER, GOV-DEC2 | Trigger menolak. Rantai palsu lengkap tanpa kunci → `invalid` ("MAC tidak valid") |
| Revoke / supersede | REG-TRANSITION, GA-REVOKE-API | Riwayat `approved → superseded → approved → revoked`; non-approver 403; kata sandi salah 403 |
| Persetujuan serentak (2 approver + 1 duplikat) | GA-CONCURRENT | 200, 200, 409; tepat 1 penutupan & 1 catatan approved |
| Proposal serentak untuk keputusan sama | GA-CONCURRENT | 201 + 409 `PROPOSAL_OPEN` |
| Persetujuan saat emergency stop | GA-CSRF & EMERGENCY | 503; baca tetap 200 |
| CSRF (cookie tanpa header) | GA-CSRF & EMERGENCY | 403 `CSRF` |
| Kata sandi salah / tanpa konfirmasi / hash isi beda | GA-FLOW | 403 / 422 / 409 |
| Penunjukan dicabut setelah persetujuan sah | GA-APPROVER-REVOKE | Persetujuan lama tetap sah (kewenangan dinilai saat persetujuan) |
| Restore dengan kunci sama vs berbeda | RS-BACKUP | Sama → approved; kunci lain → `invalid` |
| Reward produksi tanpa DEC-01/02/17 | GA-CONFIG & REWARD | Ditolak |

## 4. Jalur yang MASIH berpotensi bypass (risiko sisa, dinyatakan jujur)

1. **Akar kepercayaan penunjukan.** Operator dengan akses shell dapat menunjuk akun apa pun sebagai approver (wajib SK ber-hash dan tercatat di audit). Operator yang juga Super Admin dapat membuat dua akun lalu menunjuk keduanya.
   - *Mitigasi:* preflight `GOV-APPROVERS` = MANUAL (pemilik program wajib memverifikasi `governance:approvers` terhadap SK asli); audit `governance.approver_designate`; jangkar audit eksternal.
   - *Keputusan pemilik:* siapa yang berwenang menunjuk (terkait DEC-15).
2. **Penyerang dengan akses berkas DB *dan* kunci keyring** (mis. root di server) dapat mematikan trigger, membuat MAC sah, dan menghitung ulang rantai audit (rantai audit memakai SHA-256 tanpa kunci).
   - *Mitigasi:* jangkar audit di lokasi terpisah (`db:verify-anchor` mendeteksi tulis ulang/potong ekor); kustodi kunci dua orang (DEC-15).
   - Tidak dapat dicegah sepenuhnya oleh aplikasi yang berjalan di server yang sama.
3. **Hash ≠ keaslian dokumen.** SHA-256 membuktikan dokumen tidak berubah, **bukan** bahwa dokumen ditandatangani pemilik program. Keaslian diverifikasi manusia; tanda tangan digital pemilik program belum diimplementasikan (butuh keputusan dan infrastruktur PKI).
4. **Berbagi akun / kata sandi** antar approver melanggar asumsi dua orang. *Sejak 2026-12-04:* MFA (TOTP) wajib untuk approve/reject/revoke (lihat `docs/GOVERNANCE-APPROVAL-UI-MFA.md`), sehingga kata sandi saja tidak cukup. Sisa: TOTP tidak tahan phishing; berbagi perangkat autentikator tetap melanggar SOP.
5. ~~Tidak ada UI persetujuan.~~ *Sejak 2026-12-04:* UI **Dashboard → Keputusan Pemilik** dan **Keamanan Akun (MFA)** tersedia (lihat dokumen UI & MFA).
6. **Pencabutan keputusan cukup satu approver** (fail-safe). Pemilik program dapat menetapkan lain.

## 5. Konfigurasi

| Env | Default | Aturan |
|---|---|---|
| `GOVERNANCE_REQUIRED_APPROVALS` | 2 | Bilangan bulat 1..5; **produksi < 2 ditolak saat start**. Jumlah final = keputusan pemilik program; sistem tidak menaikkan/menurunkan otomatis. Nilai dicatat per proposal (`required_approvals`). |

**Kunci:** MAC persetujuan memakai keyring `DATA_ENC_KEYS`.
- `keys:status` melaporkan `retainKidsForApprovals`. Kunci itu **jangan dibuang**, karena persetujuan menjadi `invalid` (gagal-aman, tetapi keputusan harus disetujui ulang).
- Rotasi kunci **tidak** me-MAC ulang persetujuan, karena itu sama dengan memalsukan persetujuan.

## 6. Status keputusan

DEC-01..18 **semuanya PENDING OWNER**. Belum ada approver yang ditunjuk; preflight `GOV-APPROVERS` = DECISION.
