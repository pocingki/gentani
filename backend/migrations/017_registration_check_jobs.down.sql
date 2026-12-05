-- Rollback: job pemeriksaan dihapus; pendaftaran & hasil pemeriksaan (registration_checks) tetap. Job yang belum selesai harus
-- diperiksa admin lewat "Periksa ulang" setelah rollback (lihat docs/REGISTRATION-CHECK-JOBS.md).
DROP INDEX IF EXISTS idx_registration_check_jobs_key;
DROP INDEX IF EXISTS idx_registration_check_jobs_due;
DROP TABLE IF EXISTS registration_check_jobs;
