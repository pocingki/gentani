DROP TRIGGER IF EXISTS trg_contrib_rewards_final;
DROP TRIGGER IF EXISTS trg_contrib_rewards_no_delete;
DROP TABLE IF EXISTS contribution_rewards;
DROP TRIGGER IF EXISTS trg_contrib_amounts_immutable;
DROP TABLE IF EXISTS contribution_reward_amounts;
ALTER TABLE land_photos DROP COLUMN capture_source;
DROP TABLE IF EXISTS contribution_photos;
