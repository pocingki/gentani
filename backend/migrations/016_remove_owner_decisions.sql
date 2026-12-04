-- Menghapus sistem Keputusan Pemilik Program (DEC-01..18): register keputusan, proposal, persetujuan kuorum, penunjukan approver.
-- Keputusan operasional (tinjauan laporan/lahan/pendaftaran, kebijakan reward empat mata, legal hold, MFA, evidence pilot) TIDAK disentuh.
-- PENGAMAN: migrasi DIBATALKAN (seluruh transaksi di-rollback) bila salah satu tabel DEC masih berisi data — tidak ada data yang hilang diam-diam.
-- Jejak audit lama (audit_logs entity_type owner_decision / governance.*) tetap utuh (append-only, berantai hash).
CREATE TEMP TABLE _guard_dec_empty (n INTEGER NOT NULL CHECK (n = 0));
INSERT INTO _guard_dec_empty(n) SELECT
  (SELECT COUNT(*) FROM owner_decision_records) + (SELECT COUNT(*) FROM decision_proposals) + (SELECT COUNT(*) FROM decision_proposal_closures)
  + (SELECT COUNT(*) FROM decision_approvals) + (SELECT COUNT(*) FROM governance_approvers);
DROP TABLE _guard_dec_empty;

-- View berkas tersimpan tanpa sumber 'governance_evidence' (dokumen bukti proposal DEC).
DROP VIEW stored_files;
CREATE VIEW stored_files AS
  SELECT 'activity_attachment' AS source, id, storage_key, sha256, purged_at FROM activity_attachments
  UNION ALL SELECT 'land_photo', id, storage_key, sha256, purged_at FROM land_photos
  UNION ALL SELECT 'consent_evidence', id, storage_key, sha256, purged_at FROM farmer_consent_evidence
  UNION ALL SELECT 'registration_document', id, storage_key, sha256, purged_at FROM youth_registration_documents
  UNION ALL SELECT 'pilot_evidence', id, storage_key, sha256, NULL FROM pilot_attachments;

-- Urutan mengikuti foreign key (anak dulu). Trigger & indeks ikut terhapus bersama tabelnya.
DROP TABLE owner_decision_records;
DROP TABLE decision_approvals;
DROP TABLE decision_proposal_closures;
DROP TABLE decision_proposals;
DROP TABLE governance_approvers;
