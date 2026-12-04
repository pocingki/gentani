-- Controlled Pilot: evidence uji, verifikasi pihak kedua, sign-off (docs/CONTROLLED-PILOT-EXECUTION.md).
-- Satu catatan append-only berantai hash (seperti audit_logs). Status pilot DIHITUNG dari catatan ini; tidak ada kolom status yang dapat diubah.
CREATE TABLE pilot_records (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('evidence','review','signoff')),
  test_id TEXT,
  ref_id TEXT,
  actor_id TEXT NOT NULL REFERENCES users(id),
  actor_role TEXT NOT NULL,
  at TEXT NOT NULL,
  body_json TEXT NOT NULL,
  prev_hash TEXT NOT NULL,
  hash TEXT NOT NULL CHECK (length(hash) = 64),
  CHECK ((kind = 'evidence' AND test_id IS NOT NULL AND ref_id IS NULL) OR (kind = 'review' AND test_id IS NOT NULL AND ref_id IS NOT NULL) OR (kind = 'signoff' AND test_id IS NULL AND ref_id IS NOT NULL))
);
CREATE INDEX idx_pilot_records_test ON pilot_records(test_id, seq);
CREATE INDEX idx_pilot_records_ref ON pilot_records(ref_id, seq);
CREATE TRIGGER trg_pilot_records_no_update BEFORE UPDATE ON pilot_records BEGIN SELECT RAISE(ABORT, 'pilot_records append-only'); END;
CREATE TRIGGER trg_pilot_records_no_delete BEFORE DELETE ON pilot_records BEGIN SELECT RAISE(ABORT, 'pilot_records append-only'); END;
-- Review hanya untuk evidence yang ada, pada uji yang sama, dan BUKAN oleh pencatat evidence itu sendiri.
CREATE TRIGGER trg_pilot_review_valid BEFORE INSERT ON pilot_records
WHEN NEW.kind = 'review' AND (NOT EXISTS (SELECT 1 FROM pilot_records e WHERE e.id = NEW.ref_id AND e.kind = 'evidence' AND e.test_id = NEW.test_id)
  OR (SELECT actor_id FROM pilot_records WHERE id = NEW.ref_id) = NEW.actor_id)
BEGIN SELECT RAISE(ABORT, 'pilot_records: review tidak sah'); END;

-- Lampiran evidence (disimpan di FileStore; terenkripsi bila enkripsi-at-rest aktif). Ikut backup, cek integritas & rotasi kunci (stored_files).
CREATE TABLE pilot_attachments (
  id TEXT PRIMARY KEY,
  storage_key TEXT NOT NULL UNIQUE,
  sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
  mime TEXT NOT NULL,
  file_name TEXT NOT NULL,
  size INTEGER NOT NULL,
  diagnostic_json TEXT,
  uploaded_by TEXT NOT NULL REFERENCES users(id),
  uploaded_at TEXT NOT NULL
);
CREATE TRIGGER trg_pilot_attachments_no_update BEFORE UPDATE ON pilot_attachments BEGIN SELECT RAISE(ABORT, 'pilot_attachments append-only'); END;
CREATE TRIGGER trg_pilot_attachments_no_delete BEFORE DELETE ON pilot_attachments BEGIN SELECT RAISE(ABORT, 'pilot_attachments append-only'); END;

DROP VIEW stored_files;
CREATE VIEW stored_files AS
  SELECT 'activity_attachment' AS source, id, storage_key, sha256, purged_at FROM activity_attachments
  UNION ALL SELECT 'land_photo', id, storage_key, sha256, purged_at FROM land_photos
  UNION ALL SELECT 'consent_evidence', id, storage_key, sha256, purged_at FROM farmer_consent_evidence
  UNION ALL SELECT 'registration_document', id, storage_key, sha256, purged_at FROM youth_registration_documents
  UNION ALL SELECT 'governance_evidence', id, evidence_storage_key, evidence_sha256, NULL FROM decision_proposals WHERE evidence_storage_key IS NOT NULL
  UNION ALL SELECT 'pilot_evidence', id, storage_key, sha256, NULL FROM pilot_attachments;
