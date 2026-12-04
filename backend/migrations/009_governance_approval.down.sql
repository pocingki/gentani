-- Membatalkan 009: register kembali ke skema 008 (catatan 'revoked' dan keterikatan proposal TIDAK dapat dipertahankan → dibuang).
DROP TRIGGER IF EXISTS trg_owner_decision_no_update;
DROP TRIGGER IF EXISTS trg_owner_decision_no_delete;
DROP TRIGGER IF EXISTS trg_owner_decision_approved_quorum;
DROP TRIGGER IF EXISTS trg_owner_decision_transition;
CREATE TABLE owner_decision_records_v1 (
  id TEXT PRIMARY KEY, decision_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft','pending-owner','approved','rejected','superseded')),
  value_json TEXT NOT NULL DEFAULT '{}', summary TEXT NOT NULL DEFAULT '', approver_name TEXT, approver_role TEXT, decided_on TEXT, evidence_ref TEXT, evidence_sha256 TEXT,
  recorded_by TEXT NOT NULL, recorded_at TEXT NOT NULL,
  CHECK (status <> 'approved' OR (approver_name IS NOT NULL AND approver_role IS NOT NULL AND decided_on IS NOT NULL AND evidence_ref IS NOT NULL))
);
INSERT INTO owner_decision_records_v1 SELECT id,decision_id,status,value_json,summary,approver_name,approver_role,decided_on,evidence_ref,evidence_sha256,recorded_by,recorded_at FROM owner_decision_records WHERE status <> 'revoked' ORDER BY rowid;
DROP TABLE owner_decision_records;
ALTER TABLE owner_decision_records_v1 RENAME TO owner_decision_records;
CREATE INDEX idx_owner_decision ON owner_decision_records(decision_id);
CREATE TRIGGER trg_owner_decision_no_update BEFORE UPDATE ON owner_decision_records BEGIN SELECT RAISE(ABORT, 'owner_decision_records append-only'); END;
CREATE TRIGGER trg_owner_decision_no_delete BEFORE DELETE ON owner_decision_records BEGIN SELECT RAISE(ABORT, 'owner_decision_records append-only'); END;
CREATE TRIGGER trg_owner_decision_approved_evidence BEFORE INSERT ON owner_decision_records
WHEN NEW.status = 'approved' AND (NEW.evidence_sha256 IS NULL OR length(NEW.evidence_sha256) <> 64 OR NEW.evidence_sha256 GLOB '*[^0-9a-f]*')
BEGIN SELECT RAISE(ABORT, 'owner_decision: approved wajib evidence_sha256 (SHA-256 dokumen bukti)'); END;
CREATE TRIGGER trg_owner_decision_transition BEFORE INSERT ON owner_decision_records
WHEN ((SELECT status FROM owner_decision_records WHERE decision_id = NEW.decision_id ORDER BY rowid DESC LIMIT 1) = 'approved' AND NEW.status <> 'superseded')
  OR (NEW.status = 'superseded' AND COALESCE((SELECT status FROM owner_decision_records WHERE decision_id = NEW.decision_id ORDER BY rowid DESC LIMIT 1), '') <> 'approved')
BEGIN SELECT RAISE(ABORT, 'owner_decision: transisi tidak sah (approved hanya dapat di-supersede; superseded hanya dari approved)'); END;
DROP TABLE decision_approvals;
DROP TABLE decision_proposal_closures;
DROP TABLE decision_proposals;
DROP TABLE governance_approvers;
