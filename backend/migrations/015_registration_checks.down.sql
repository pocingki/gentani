ALTER TABLE youth_registration_documents DROP COLUMN phash;
ALTER TABLE youth_registration_decisions DROP COLUMN by_system;
DROP INDEX IF EXISTS idx_registration_checks_reg;
DROP TABLE IF EXISTS registration_checks;
