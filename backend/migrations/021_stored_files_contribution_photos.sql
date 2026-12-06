-- Perbaikan cakupan berkas: foto kontribusi (petani/unit usaha, tabel contribution_photos dari migrasi 020) tidak tercantum di view
-- stored_files sehingga TIDAK ikut backup, pemeriksaan integritas, rotasi kunci, percobaan ulang penghapusan retensi, maupun migrasi
-- penyimpanan. Hanya view yang berubah: tabel, relasi, dan metadata tidak disentuh.
DROP VIEW stored_files;
CREATE VIEW stored_files AS
  SELECT 'activity_attachment' AS source, id, storage_key, sha256, purged_at FROM activity_attachments
  UNION ALL SELECT 'land_photo', id, storage_key, sha256, purged_at FROM land_photos
  UNION ALL SELECT 'consent_evidence', id, storage_key, sha256, purged_at FROM farmer_consent_evidence
  UNION ALL SELECT 'registration_document', id, storage_key, sha256, purged_at FROM youth_registration_documents
  UNION ALL SELECT 'pilot_evidence', id, storage_key, sha256, NULL FROM pilot_attachments
  UNION ALL SELECT 'contribution_photo', id, storage_key, sha256, purged_at FROM contribution_photos;
