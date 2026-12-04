# Tata Kelola Kebijakan Reward (Tanpa Nominal Resmi)

> **DRAFT.** Sistem **tidak** menetapkan nominal, kuota, atau syarat kelayakan resmi. Semua aturan bawaan berlabel **DEMO POLICY — NOT OFFICIAL PROGRAM POLICY**. Kebijakan hanya menjadi "disetujui" setelah **rujukan dokumen persetujuan pemilik program** dicatat oleh petugas yang berbeda dari pembuat draf. Sistem mencatat persetujuan; sistem tidak menghasilkannya.

Implementasi: `backend/src/governance.ts`, `backend/src/reward.ts`, migrasi `004_reward_governance.sql`. Bukti uji: `tests/governance.test.ts` → `GOV-POLICY`, `GOV-REASON`, `GOV-APPEAL`; tes reward lama tetap lulus (150/150).

| Persyaratan | Implementasi |
|---|---|
| Versi kebijakan | `reward_policies(policy_key, version)`; versi baru = baris baru; aturan (`reward_rules`) juga berversi dan dapat ditautkan ke kebijakan (`policy_id`) |
| Tanggal berlaku | `effective_from/effective_to` pada kebijakan **dan** aturan; gerbang memeriksa keduanya terhadap tanggal laporan |
| Aturan kelayakan | Mesin deterministik yang sudah ada (tipe aktivitas, min. lampiran, min. skor bukti, batas per periode, ambang tahan risiko, peran pengesah) + uraian kelayakan pada kebijakan |
| Persyaratan bukti | `evidence_requirements_json` (daftar butir) pada kebijakan; `min_attachments`/`min_evidence_score` pada aturan |
| Persetujuan manusia | Laporan: reviewer; reward: pengesah sesuai `required_reviewer_role`, batas nominal akun, tanpa persetujuan diri sendiri; risiko tinggi → Admin Provinsi (tidak berubah) |
| Persetujuan kebijakan | `draft → approved` dengan `ownerApprovalRef`, `ownerApprovedOn` (tidak di masa depan), konfirmasi eksplisit, **empat mata**; aturan di bawahnya menjadi non-demo dan **terkunci** (trigger DB); `approved → retired` menonaktifkan aturannya |
| Gerbang produksi | `REWARD_REQUIRE_APPROVED_POLICY` selalu aktif di produksi: reward hanya dari aturan di bawah kebijakan yang disetujui & berlaku. Tanpa kebijakan disetujui → **tidak ada reward** (laporan tetap dapat ditinjau) |
| Alasan penolakan | `review_reason_codes` (7 kode DRAFT); `reasonCode` opsional pada keputusan laporan/reward, divalidasi per target, tercatat di `review_decisions.reason_code` + audit. Alasan teks tetap wajib |
| Banding / koreksi | `appeals`: `report-decision`, `reward-decision`, `reward-amount`; satu banding terbuka per laporan & jenis; ditangani peninjau **independen** (bukan pengaju, bukan pengambil keputusan awal); diputus Admin Provinsi/Super Admin |
| Penyesuaian ledger | Banding nominal yang dikabulkan → entri **adjustment** baru (`adjustReward`); entri lama tidak pernah diubah. Banding keputusan yang dikabulkan → dikembalikan ke antrean manusia (bukan disetujui otomatis) |
| Riwayat audit | `policy.create/approve_recorded/retire`, `rule.create`, `reward.*` (dengan `reasonCode`), `appeal.file/start/upheld/overturned/withdraw` di rantai audit |
| Retensi | Bukti laporan dengan banding terbuka tidak di-purge |

**API:** `GET/POST /ipit/reward-policies`, `POST /ipit/reward-policies/{id}/approve|retire`, `GET /ipit/review-reason-codes`, `GET/POST /ipit/appeals`, `POST /ipit/appeals/{id}/start|resolve|withdraw` (didokumentasikan di `backend/openapi.yaml`).

**Belum ada:** UI frontend untuk kebijakan, kode alasan, dan banding (hanya API). Kode alasan belum diwajibkan (opsional) agar UI yang ada tetap berfungsi; disarankan diwajibkan untuk penolakan setelah UI tersedia.
