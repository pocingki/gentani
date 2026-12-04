-- 005: benchmark berlabel manusia. Label = penilaian reviewer manusia (primer + sekunder independen; adjudikasi bila berbeda).
-- Dataset sintetis hanya untuk uji teknis; dataset lapangan untuk validasi. Dataset yang dibekukan tidak dapat diubah (versi baru = salinan).
CREATE TABLE benchmark_datasets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  version INTEGER NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('synthetic','field')),
  status TEXT NOT NULL CHECK (status IN ('draft','frozen')),
  parent_id TEXT REFERENCES benchmark_datasets(id),
  notes TEXT,
  content_hash TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  frozen_by TEXT REFERENCES users(id),
  frozen_at TEXT,
  UNIQUE (name, version)
);
CREATE TRIGGER trg_bds_frozen BEFORE UPDATE ON benchmark_datasets WHEN OLD.status = 'frozen' BEGIN SELECT RAISE(ABORT, 'benchmark_datasets: dataset beku tidak dapat diubah'); END;
CREATE TRIGGER trg_bds_no_delete BEFORE DELETE ON benchmark_datasets BEGIN SELECT RAISE(ABORT, 'benchmark_datasets: tidak dapat dihapus'); END;
CREATE TABLE benchmark_items (
  id TEXT PRIMARY KEY,
  dataset_id TEXT NOT NULL REFERENCES benchmark_datasets(id),
  report_id TEXT NOT NULL REFERENCES activity_reports(id),
  report_version INTEGER NOT NULL,
  system_json TEXT NOT NULL,     -- keluaran sistem saat impor (risiko/skor/bendera/rekomendasi AI) — TIDAK diperlihatkan ke pelabel
  created_at TEXT NOT NULL,
  UNIQUE (dataset_id, report_id)
);
CREATE TRIGGER trg_bitem_frozen BEFORE INSERT ON benchmark_items WHEN (SELECT status FROM benchmark_datasets WHERE id = NEW.dataset_id) = 'frozen' BEGIN SELECT RAISE(ABORT, 'benchmark_items: dataset beku'); END;
CREATE TRIGGER trg_bitem_no_update BEFORE UPDATE ON benchmark_items BEGIN SELECT RAISE(ABORT, 'benchmark_items: append-only'); END;
CREATE TRIGGER trg_bitem_no_delete BEFORE DELETE ON benchmark_items BEGIN SELECT RAISE(ABORT, 'benchmark_items: append-only'); END;
CREATE TABLE benchmark_labels (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES benchmark_items(id),
  round TEXT NOT NULL CHECK (round IN ('primary','secondary','adjudication')),
  reviewer_id TEXT NOT NULL REFERENCES users(id),
  risk_level TEXT NOT NULL CHECK (risk_level IN ('low','medium','high')),
  evidence_sufficient INTEGER NOT NULL CHECK (evidence_sufficient IN (0,1)),
  notes TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (item_id, round)
);
CREATE TRIGGER trg_blabel_frozen BEFORE INSERT ON benchmark_labels
WHEN (SELECT d.status FROM benchmark_items i JOIN benchmark_datasets d ON d.id = i.dataset_id WHERE i.id = NEW.item_id) = 'frozen'
BEGIN SELECT RAISE(ABORT, 'benchmark_labels: dataset beku'); END;
CREATE TRIGGER trg_blabel_no_update BEFORE UPDATE ON benchmark_labels BEGIN SELECT RAISE(ABORT, 'benchmark_labels: append-only'); END;
CREATE TRIGGER trg_blabel_no_delete BEFORE DELETE ON benchmark_labels BEGIN SELECT RAISE(ABORT, 'benchmark_labels: append-only'); END;
CREATE TABLE benchmark_runs (
  id TEXT PRIMARY KEY,
  dataset_id TEXT NOT NULL REFERENCES benchmark_datasets(id),
  dataset_hash TEXT NOT NULL,
  system TEXT NOT NULL,
  metrics_json TEXT NOT NULL,
  validity TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE TRIGGER trg_brun_no_update BEFORE UPDATE ON benchmark_runs BEGIN SELECT RAISE(ABORT, 'benchmark_runs: append-only'); END;
CREATE TRIGGER trg_brun_no_delete BEFORE DELETE ON benchmark_runs BEGIN SELECT RAISE(ABORT, 'benchmark_runs: append-only'); END;
