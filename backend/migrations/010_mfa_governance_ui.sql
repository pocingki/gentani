-- MFA (TOTP) untuk approver governance + penyimpanan dokumen bukti keputusan (terenkripsi; untuk dibaca approver di UI).
-- (1) Dokumen bukti proposal: metadata ditambahkan sebagai kolom (ALTER bukan UPDATE → trigger append-only tetap berlaku untuk isi).
ALTER TABLE decision_proposals ADD COLUMN evidence_storage_key TEXT;
ALTER TABLE decision_proposals ADD COLUMN evidence_mime TEXT;
ALTER TABLE decision_proposals ADD COLUMN evidence_file_name TEXT;
ALTER TABLE decision_proposals ADD COLUMN evidence_size INTEGER;
-- Dokumen bukti ikut backup, cek integritas, dan rotasi kunci; TIDAK pernah dipurge retensi (bukan sumber retensi).
DROP VIEW stored_files;
CREATE VIEW stored_files AS
  SELECT 'activity_attachment' AS source, id, storage_key, sha256, purged_at FROM activity_attachments
  UNION ALL SELECT 'land_photo', id, storage_key, sha256, purged_at FROM land_photos
  UNION ALL SELECT 'consent_evidence', id, storage_key, sha256, purged_at FROM farmer_consent_evidence
  UNION ALL SELECT 'registration_document', id, storage_key, sha256, purged_at FROM youth_registration_documents
  UNION ALL SELECT 'governance_evidence', id, evidence_storage_key, evidence_sha256, NULL FROM decision_proposals WHERE evidence_storage_key IS NOT NULL;

-- (2) Faktor TOTP: rahasia terenkripsi (keyring, AAD terikat user), anti-replay (last_step), penguncian percobaan.
CREATE TABLE user_mfa (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  secret_enc TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','active')),
  created_at TEXT NOT NULL,
  activated_at TEXT,
  last_step INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT
);
-- (3) Kode pemulihan sekali pakai (hanya SHA-256 disimpan). Pemulihan MENGHAPUS faktor (wajib daftar ulang), bukan pengganti OTP untuk persetujuan.
CREATE TABLE user_mfa_recovery_codes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  code_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  used_at TEXT
);
CREATE INDEX idx_mfa_recovery_user ON user_mfa_recovery_codes(user_id);
