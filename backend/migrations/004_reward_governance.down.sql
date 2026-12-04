DROP TABLE IF EXISTS appeals;
ALTER TABLE review_decisions DROP COLUMN reason_code;
DROP TABLE IF EXISTS review_reason_codes;
ALTER TABLE reward_rules DROP COLUMN policy_id;
DROP TABLE IF EXISTS reward_policies;
