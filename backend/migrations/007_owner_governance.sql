-- Register keputusan pemilik program (APPEND-ONLY) + legal hold. Sistem hanya MENCATAT keputusan beserta approver & bukti; tidak pernah memutuskan.
CREATE TABLE owner_decision_records (
  id TEXT PRIMARY KEY,
  decision_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft','pending-owner','approved','rejected','superseded')),
  value_json TEXT NOT NULL DEFAULT '{}',
  summary TEXT NOT NULL DEFAULT '',
  approver_name TEXT,
  approver_role TEXT,
  decided_on TEXT,
  evidence_ref TEXT,
  evidence_sha256 TEXT,
  recorded_by TEXT NOT NULL,
  recorded_at TEXT NOT NULL,
  CHECK (status <> 'approved' OR (approver_name IS NOT NULL AND approver_role IS NOT NULL AND decided_on IS NOT NULL AND evidence_ref IS NOT NULL))
);
CREATE INDEX idx_owner_decision ON owner_decision_records(decision_id);
CREATE TRIGGER trg_owner_decision_no_update BEFORE UPDATE ON owner_decision_records BEGIN SELECT RAISE(ABORT, 'owner_decision_records append-only'); END;
CREATE TRIGGER trg_owner_decision_no_delete BEFORE DELETE ON owner_decision_records BEGIN SELECT RAISE(ABORT, 'owner_decision_records append-only'); END;

CREATE TABLE legal_holds (
  id TEXT PRIMARY KEY,
  scope_type TEXT NOT NULL CHECK (scope_type IN ('farmer','land','report','registration','file')),
  scope_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  reference TEXT,
  placed_by TEXT NOT NULL,
  placed_at TEXT NOT NULL,
  released_by TEXT,
  released_at TEXT,
  release_reason TEXT
);
CREATE INDEX idx_legal_holds_scope ON legal_holds(scope_type, scope_id);
CREATE TRIGGER trg_legal_hold_no_delete BEFORE DELETE ON legal_holds BEGIN SELECT RAISE(ABORT, 'legal_holds tidak dapat dihapus; gunakan release'); END;
