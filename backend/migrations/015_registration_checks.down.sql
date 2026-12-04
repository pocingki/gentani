ALTER TABLE youth_registration_decisions DROP COLUMN by_system;
ALTER TABLE youth_registrations DROP COLUMN ai_check_consent;
DROP INDEX IF EXISTS idx_registration_checks_status;
DROP INDEX IF EXISTS idx_registration_checks_reg;
DROP TABLE IF EXISTS registration_checks;
