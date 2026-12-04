-- Rollback 003: menghapus catatan persetujuan dan riwayat purge. Backup dahulu.
DROP TABLE IF EXISTS retention_runs;
DROP TABLE IF EXISTS consent_records;
ALTER TABLE activity_attachments DROP COLUMN purge_run_id;
ALTER TABLE activity_attachments DROP COLUMN purged_at;
