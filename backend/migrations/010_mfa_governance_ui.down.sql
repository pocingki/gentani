DROP TABLE user_mfa_recovery_codes;
DROP TABLE user_mfa;
DROP VIEW stored_files;
CREATE VIEW stored_files AS
  SELECT 'activity_attachment' AS source, id, storage_key, sha256, purged_at FROM activity_attachments
  UNION ALL SELECT 'land_photo', id, storage_key, sha256, purged_at FROM land_photos
  UNION ALL SELECT 'consent_evidence', id, storage_key, sha256, purged_at FROM farmer_consent_evidence
  UNION ALL SELECT 'registration_document', id, storage_key, sha256, purged_at FROM youth_registration_documents;
ALTER TABLE decision_proposals DROP COLUMN evidence_size;
ALTER TABLE decision_proposals DROP COLUMN evidence_file_name;
ALTER TABLE decision_proposals DROP COLUMN evidence_mime;
ALTER TABLE decision_proposals DROP COLUMN evidence_storage_key;
