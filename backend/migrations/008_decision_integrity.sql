-- Integritas register keputusan di level DB (berlaku juga untuk sisipan SQL langsung yang melewati aplikasi/CLI):
-- (1) APPROVED wajib hash SHA-256 dokumen bukti; (2) keputusan APPROVED hanya dapat diikuti 'superseded';
-- (3) 'superseded' hanya dari APPROVED.
CREATE TRIGGER trg_owner_decision_approved_evidence BEFORE INSERT ON owner_decision_records
WHEN NEW.status = 'approved' AND (NEW.evidence_sha256 IS NULL OR length(NEW.evidence_sha256) <> 64 OR NEW.evidence_sha256 GLOB '*[^0-9a-f]*')
BEGIN SELECT RAISE(ABORT, 'owner_decision: approved wajib evidence_sha256 (SHA-256 dokumen bukti)'); END;
CREATE TRIGGER trg_owner_decision_transition BEFORE INSERT ON owner_decision_records
WHEN ((SELECT status FROM owner_decision_records WHERE decision_id = NEW.decision_id ORDER BY rowid DESC LIMIT 1) = 'approved' AND NEW.status <> 'superseded')
  OR (NEW.status = 'superseded' AND COALESCE((SELECT status FROM owner_decision_records WHERE decision_id = NEW.decision_id ORDER BY rowid DESC LIMIT 1), '') <> 'approved')
BEGIN SELECT RAISE(ABORT, 'owner_decision: transisi tidak sah (approved hanya dapat di-supersede; superseded hanya dari approved)'); END;
