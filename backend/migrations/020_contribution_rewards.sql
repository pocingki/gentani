-- 020: REWARD KONTRIBUSI pemuda pendamping (keputusan pemilik 2026-12-06): selain laporan aktivitas, pendamping mendapat reward
-- untuk pendaftaran petani (setelah diverifikasi), pengukuran poligon lahan (setelah diverifikasi), dan pendaftaran unit usaha.
-- Syarat seragam: minimal satu foto yang diambil langsung dengan kamera aplikasi. Nominal per jenis ditetapkan Super Admin.
-- Ledger terpisah dari reward_ledger (yang terikat ke laporan aktivitas); append-only untuk entri yang disahkan.

-- Foto kamera aplikasi untuk petani & unit usaha (lahan memakai land_photos).
CREATE TABLE contribution_photos (
  id TEXT PRIMARY KEY,
  source_type TEXT NOT NULL CHECK (source_type IN ('farmer','unit')),
  source_id TEXT NOT NULL,
  client_photo_id TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  phash TEXT,
  storage_key TEXT NOT NULL UNIQUE,
  captured_at TEXT NOT NULL,
  capture_lat REAL NOT NULL,
  capture_lng REAL NOT NULL,
  capture_accuracy_m REAL,
  uploaded_by TEXT NOT NULL REFERENCES users(id),
  uploaded_at TEXT NOT NULL,
  purged_at TEXT,                       -- retensi: berkas dihapus, metadata + SHA-256 tetap
  UNIQUE (source_type, source_id, client_photo_id)
);
CREATE INDEX idx_contrib_photos_source ON contribution_photos(source_type, source_id);

-- Foto lahan dari kamera aplikasi ditandai (NULL = unggahan lama sebelum aturan kamera).
ALTER TABLE land_photos ADD COLUMN capture_source TEXT;

-- Nominal per jenis kontribusi (append-only; baris terbaru per jenis = yang berlaku; amount_idr NULL = dihentikan).
CREATE TABLE contribution_reward_amounts (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('farmer','land','unit')),
  amount_idr INTEGER,
  reference TEXT,
  reason TEXT NOT NULL,
  set_by TEXT NOT NULL REFERENCES users(id),
  set_at TEXT NOT NULL
);
CREATE INDEX idx_contrib_amounts_kind ON contribution_reward_amounts(kind, set_at);
CREATE TRIGGER trg_contrib_amounts_immutable BEFORE UPDATE ON contribution_reward_amounts BEGIN SELECT RAISE(ABORT, 'contribution_reward_amounts: append-only'); END;

-- Ledger reward kontribusi. entry_type reward: satu per (jenis, sumber). reversal: nominal negatif atas reward yang disahkan.
CREATE TABLE contribution_rewards (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('farmer','land','unit')),
  source_id TEXT NOT NULL,
  companion_id TEXT NOT NULL REFERENCES users(id),
  farmer_id TEXT NOT NULL REFERENCES farmers(id),
  entry_type TEXT NOT NULL CHECK (entry_type IN ('reward','reversal')),
  amount_idr INTEGER NOT NULL,
  amount_setting_id TEXT REFERENCES contribution_reward_amounts(id),
  status TEXT NOT NULL CHECK (status IN ('pending','approved','rejected')),
  reason TEXT NOT NULL,
  reverses_id TEXT REFERENCES contribution_rewards(id),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  decided_at TEXT,
  decided_by TEXT REFERENCES users(id)
);
CREATE UNIQUE INDEX uq_contrib_reward ON contribution_rewards(kind, source_id) WHERE entry_type = 'reward';
CREATE UNIQUE INDEX uq_contrib_reversal ON contribution_rewards(reverses_id) WHERE entry_type = 'reversal';
CREATE INDEX idx_contrib_rewards_companion ON contribution_rewards(companion_id, created_at);
CREATE TRIGGER trg_contrib_rewards_no_delete BEFORE DELETE ON contribution_rewards BEGIN SELECT RAISE(ABORT, 'contribution_rewards: tidak dapat dihapus'); END;
CREATE TRIGGER trg_contrib_rewards_final BEFORE UPDATE ON contribution_rewards WHEN OLD.status IN ('approved','rejected') AND OLD.entry_type = 'reward' AND NEW.status <> OLD.status
BEGIN SELECT RAISE(ABORT, 'contribution_rewards: keputusan final; koreksi lewat reversal'); END;
