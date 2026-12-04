-- IPIT AI Field Operations — skema awal.
-- Ditulis untuk SQLite (node:sqlite) dan dijaga portabel ke PostgreSQL: tipe TEXT/INTEGER/REAL, tanpa fitur khusus SQLite
-- kecuali TRIGGER (di PostgreSQL ganti dengan fungsi trigger) dan AUTOINCREMENT (ganti IDENTITY).
-- PostGIS TIDAK dipakai: koordinat disimpan sebagai lat/lng dan jarak dihitung dengan haversine di aplikasi.

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('super_admin','provincial_admin','youth_companion','reviewer')),
  province TEXT,                       -- cakupan wilayah (provincial_admin/reviewer/pendamping); NULL = nasional untuk super_admin
  review_limit_idr INTEGER,            -- batas persetujuan reward per keputusan (konfigurasi DEMO; NULL = tanpa batas peran)
  active INTEGER NOT NULL DEFAULT 1,
  failed_logins INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

CREATE TABLE farmers (
  id TEXT PRIMARY KEY,
  farmer_code TEXT UNIQUE,
  full_name TEXT NOT NULL,
  nik_enc TEXT NOT NULL,               -- AES-256-GCM (kunci dari environment); tidak pernah dikirim ke klien atau AI
  nik_hash TEXT NOT NULL UNIQUE,       -- HMAC-SHA256 (blind index) untuk deteksi duplikat
  nik_masked TEXT NOT NULL,
  birth_date TEXT,
  phone TEXT,
  province TEXT NOT NULL,
  regency TEXT NOT NULL,
  address TEXT,
  verification_status TEXT NOT NULL DEFAULT 'belum-diverifikasi',
  created_by TEXT NOT NULL REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_farmers_province ON farmers(province, regency);
CREATE TABLE farmer_assignments (
  id TEXT PRIMARY KEY,
  farmer_id TEXT NOT NULL REFERENCES farmers(id),
  companion_id TEXT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL CHECK (status IN ('active','ended')),
  started_at TEXT NOT NULL,
  ended_at TEXT,
  reason TEXT
);
CREATE UNIQUE INDEX uq_assignment_active ON farmer_assignments(farmer_id) WHERE status = 'active';

CREATE TABLE lands (
  id TEXT PRIMARY KEY,
  farmer_id TEXT NOT NULL REFERENCES farmers(id),
  name TEXT NOT NULL,
  lat REAL, lng REAL, area_m2 REAL,
  province TEXT, regency TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_lands_farmer ON lands(farmer_id);
CREATE TABLE business_units (
  id TEXT PRIMARY KEY,
  farmer_id TEXT NOT NULL REFERENCES farmers(id),
  name TEXT NOT NULL,
  sector TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_units_farmer ON business_units(farmer_id);
CREATE TABLE commodities (
  id TEXT PRIMARY KEY,
  business_unit_id TEXT NOT NULL REFERENCES business_units(id),
  name TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE production_cycles (
  id TEXT PRIMARY KEY,
  commodity_id TEXT NOT NULL REFERENCES commodities(id),
  label TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'berjalan',
  created_at TEXT NOT NULL
);

CREATE TABLE activity_reports (
  id TEXT PRIMARY KEY,
  report_number TEXT UNIQUE,           -- diterbitkan server saat submit
  farmer_id TEXT NOT NULL REFERENCES farmers(id),
  companion_id TEXT NOT NULL REFERENCES users(id),
  type TEXT NOT NULL,
  date TEXT NOT NULL,
  start_time TEXT NOT NULL DEFAULT '',
  end_time TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  province TEXT NOT NULL DEFAULT '',
  regency TEXT NOT NULL DEFAULT '',
  land_id TEXT REFERENCES lands(id),
  business_unit_id TEXT REFERENCES business_units(id),
  commodity_id TEXT REFERENCES commodities(id),
  cycle_id TEXT REFERENCES production_cycles(id),
  lat REAL, lng REAL, accuracy_m REAL,
  outcome TEXT NOT NULL DEFAULT '',
  follow_up TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('draft','submitted','needs-correction','corrected','archived')),
  review_status TEXT NOT NULL DEFAULT 'none' CHECK (review_status IN ('none','pending','correction-requested','approved','rejected','escalated')),
  version INTEGER NOT NULL DEFAULT 1,
  content_hash TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  submitted_at TEXT,
  submitted_by TEXT
);
CREATE INDEX idx_reports_farmer ON activity_reports(farmer_id, date);
CREATE INDEX idx_reports_companion ON activity_reports(companion_id, status);
CREATE INDEX idx_reports_status ON activity_reports(status, review_status);
CREATE TABLE activity_report_versions (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL REFERENCES activity_reports(id),
  version INTEGER NOT NULL,
  kind TEXT NOT NULL,
  at TEXT NOT NULL,
  by_user TEXT NOT NULL,
  summary TEXT NOT NULL,
  reason TEXT,
  changes_json TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  UNIQUE (report_id, version, kind)
);
CREATE TABLE activity_attachments (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL REFERENCES activity_reports(id),
  file_name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  phash TEXT,
  width INTEGER, height INTEGER,
  storage_key TEXT NOT NULL,
  uploaded_at TEXT NOT NULL,
  uploaded_by TEXT NOT NULL REFERENCES users(id)
);
CREATE INDEX idx_att_sha ON activity_attachments(sha256);
CREATE INDEX idx_att_report ON activity_attachments(report_id);

CREATE TABLE idempotency_keys (
  scope TEXT NOT NULL,
  user_id TEXT NOT NULL,
  key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  status_code INTEGER NOT NULL,
  response_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (scope, user_id, key)
);

CREATE TABLE ai_jobs (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL REFERENCES activity_reports(id),
  report_version INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('report','photo','consistency','reward')),
  attachment_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('queued','running','succeeded','failed','unavailable')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT
);
CREATE UNIQUE INDEX uq_ai_job ON ai_jobs(report_id, report_version, kind, COALESCE(attachment_id, ''));
CREATE TABLE ai_results (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES ai_jobs(id),
  report_id TEXT NOT NULL REFERENCES activity_reports(id),
  attachment_id TEXT,
  kind TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  output_json TEXT NOT NULL,
  confidence REAL,
  tokens_in INTEGER, tokens_out INTEGER,
  cost_usd REAL,                         -- NULL bila tarif tidak dikonfigurasi (tidak dikarang)
  latency_ms INTEGER,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_ai_results_report ON ai_results(report_id, kind);

CREATE TABLE evidence_assessments (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL REFERENCES activity_reports(id),
  report_version INTEGER NOT NULL,
  evidence_score INTEGER NOT NULL,
  risk_score INTEGER NOT NULL,
  risk_level TEXT NOT NULL CHECK (risk_level IN ('low','medium','high')),
  ai_confidence REAL,                    -- terpisah: BUKAN probabilitas laporan benar
  factors_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_assess_report ON evidence_assessments(report_id, report_version);
CREATE TABLE evidence_flags (
  id TEXT PRIMARY KEY,
  assessment_id TEXT NOT NULL REFERENCES evidence_assessments(id),
  report_id TEXT NOT NULL REFERENCES activity_reports(id),
  code TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('info','medium','high')),
  message TEXT NOT NULL,
  detail_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_flags_report ON evidence_flags(report_id);

CREATE TABLE reward_rules (
  id TEXT PRIMARY KEY,
  rule_key TEXT NOT NULL,
  version INTEGER NOT NULL,
  activity_type TEXT NOT NULL,
  min_attachments INTEGER NOT NULL DEFAULT 1,
  min_evidence_score INTEGER NOT NULL DEFAULT 60,
  amount_idr INTEGER NOT NULL,
  period_unit TEXT NOT NULL CHECK (period_unit IN ('day','week','month')),
  period_limit INTEGER NOT NULL,         -- maksimum reward per pendamping per periode untuk rule ini
  risk_hold_threshold INTEGER NOT NULL DEFAULT 40,
  required_reviewer_role TEXT NOT NULL DEFAULT 'reviewer',
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  is_demo INTEGER NOT NULL DEFAULT 1,    -- nilai contoh konfigurasi; BUKAN kebijakan program
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (rule_key, version)
);
CREATE TABLE reward_eligibility (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL REFERENCES activity_reports(id),
  report_version INTEGER NOT NULL,
  rule_id TEXT REFERENCES reward_rules(id),
  status TEXT NOT NULL CHECK (status IN ('eligible','ineligible','needs-review')),
  amount_idr INTEGER NOT NULL DEFAULT 0,
  reasons_json TEXT NOT NULL,
  missing_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_elig_report ON reward_eligibility(report_id, report_version);
CREATE TABLE reward_ledger (
  id TEXT PRIMARY KEY,
  companion_id TEXT NOT NULL REFERENCES users(id),
  farmer_id TEXT NOT NULL REFERENCES farmers(id),
  report_id TEXT NOT NULL REFERENCES activity_reports(id),
  rule_id TEXT NOT NULL REFERENCES reward_rules(id),
  entry_type TEXT NOT NULL CHECK (entry_type IN ('reward','reversal','adjustment')),
  amount_idr INTEGER NOT NULL,           -- reversal bernilai negatif
  eligibility_status TEXT NOT NULL,
  review_status TEXT NOT NULL,
  approval_status TEXT NOT NULL CHECK (approval_status IN ('pending','approved','rejected','on-hold')),
  period TEXT NOT NULL,
  reason TEXT NOT NULL,
  reverses_id TEXT REFERENCES reward_ledger(id),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  approved_at TEXT,
  approved_by TEXT
);
-- Satu reward per (laporan, rule): pencegahan penghitungan ganda.
CREATE UNIQUE INDEX uq_ledger_reward ON reward_ledger(report_id, rule_id) WHERE entry_type = 'reward';
CREATE UNIQUE INDEX uq_ledger_reversal ON reward_ledger(reverses_id) WHERE entry_type = 'reversal';
CREATE INDEX idx_ledger_companion ON reward_ledger(companion_id, period);

CREATE TABLE review_decisions (
  id TEXT PRIMARY KEY,
  target_type TEXT NOT NULL CHECK (target_type IN ('report','reward')),
  target_id TEXT NOT NULL,
  report_id TEXT NOT NULL REFERENCES activity_reports(id),
  action TEXT NOT NULL,
  by_user TEXT NOT NULL REFERENCES users(id),
  at TEXT NOT NULL,
  reason TEXT NOT NULL,
  prev_status TEXT NOT NULL,
  new_status TEXT NOT NULL
);
CREATE INDEX idx_decisions_report ON review_decisions(report_id);

CREATE TABLE audit_logs (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  at TEXT NOT NULL,
  actor_id TEXT,
  actor_role TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  detail_json TEXT NOT NULL,
  prev_hash TEXT NOT NULL,
  hash TEXT NOT NULL
);
CREATE INDEX idx_audit_entity ON audit_logs(entity_type, entity_id);

-- Append-only: audit, riwayat versi, keputusan review, dan ledger tidak boleh diubah/dihapus diam-diam.
CREATE TRIGGER trg_audit_no_update BEFORE UPDATE ON audit_logs BEGIN SELECT RAISE(ABORT, 'audit_logs append-only'); END;
CREATE TRIGGER trg_audit_no_delete BEFORE DELETE ON audit_logs BEGIN SELECT RAISE(ABORT, 'audit_logs append-only'); END;
CREATE TRIGGER trg_ver_no_update BEFORE UPDATE ON activity_report_versions BEGIN SELECT RAISE(ABORT, 'riwayat versi append-only'); END;
CREATE TRIGGER trg_ver_no_delete BEFORE DELETE ON activity_report_versions BEGIN SELECT RAISE(ABORT, 'riwayat versi append-only'); END;
CREATE TRIGGER trg_dec_no_update BEFORE UPDATE ON review_decisions BEGIN SELECT RAISE(ABORT, 'keputusan review append-only'); END;
CREATE TRIGGER trg_dec_no_delete BEFORE DELETE ON review_decisions BEGIN SELECT RAISE(ABORT, 'keputusan review append-only'); END;
CREATE TRIGGER trg_ledger_no_delete BEFORE DELETE ON reward_ledger BEGIN SELECT RAISE(ABORT, 'ledger tidak boleh dihapus'); END;
CREATE TRIGGER trg_ledger_approved_immutable BEFORE UPDATE ON reward_ledger WHEN OLD.approval_status = 'approved' BEGIN SELECT RAISE(ABORT, 'record ledger yang disahkan tidak boleh diubah; gunakan reversal'); END;
CREATE TRIGGER trg_ledger_core_immutable BEFORE UPDATE OF amount_idr, companion_id, report_id, rule_id, entry_type, reverses_id ON reward_ledger BEGIN SELECT RAISE(ABORT, 'field inti ledger tidak boleh diubah'); END;
CREATE TRIGGER trg_report_submitted_no_delete BEFORE DELETE ON activity_reports WHEN OLD.status <> 'draft' BEGIN SELECT RAISE(ABORT, 'laporan yang sudah dikirim tidak boleh dihapus'); END;
CREATE TRIGGER trg_att_submitted_no_delete BEFORE DELETE ON activity_attachments
  WHEN (SELECT status FROM activity_reports WHERE id = OLD.report_id) <> 'draft' BEGIN SELECT RAISE(ABORT, 'dokumentasi laporan terkirim tidak boleh dihapus'); END;
