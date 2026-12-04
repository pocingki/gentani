-- Integritas persetujuan keputusan pemilik program (docs/GOVERNANCE-APPROVAL-INTEGRITY.md).
-- APPROVED kini HANYA dapat terjadi lewat: proposal immutable (hash isi) → persetujuan oleh akun aplikasi yang DITUNJUK sebagai approver
-- (bukan otomatis super admin / operator server), berjumlah >= required_approvals, approver ≠ pengusul, tiap persetujuan ber-MAC.
-- Semua tabel append-only; aturan ditegakkan trigger sehingga sisipan SQL langsung juga ditolak.

-- (1) Penunjukan approver (berdasarkan surat penunjukan pemilik program). Tidak dapat dihapus; hanya dapat dicabut sekali.
CREATE TABLE governance_approvers (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  decision_scope TEXT NOT NULL CHECK (decision_scope = '*' OR (decision_scope GLOB ',*,' AND length(decision_scope) >= 8)),
  title TEXT NOT NULL CHECK (length(trim(title)) >= 3),
  appointment_ref TEXT NOT NULL CHECK (length(trim(appointment_ref)) >= 3),
  appointment_sha256 TEXT NOT NULL CHECK (length(appointment_sha256) = 64 AND appointment_sha256 NOT GLOB '*[^0-9a-f]*'),
  granted_by TEXT NOT NULL,
  granted_at TEXT NOT NULL,
  revoked_by TEXT,
  revoked_at TEXT,
  revoke_reason TEXT
);
CREATE INDEX idx_gov_approvers_user ON governance_approvers(user_id);
CREATE TRIGGER trg_gov_approvers_no_delete BEFORE DELETE ON governance_approvers BEGIN SELECT RAISE(ABORT, 'governance_approvers: tidak dapat dihapus; gunakan pencabutan'); END;
CREATE TRIGGER trg_gov_approvers_revoke_only BEFORE UPDATE ON governance_approvers
WHEN OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL OR NEW.revoked_by IS NULL OR length(trim(COALESCE(NEW.revoke_reason, ''))) < 5
  OR NEW.id IS NOT OLD.id OR NEW.user_id IS NOT OLD.user_id OR NEW.decision_scope IS NOT OLD.decision_scope OR NEW.title IS NOT OLD.title
  OR NEW.appointment_ref IS NOT OLD.appointment_ref OR NEW.appointment_sha256 IS NOT OLD.appointment_sha256 OR NEW.granted_by IS NOT OLD.granted_by OR NEW.granted_at IS NOT OLD.granted_at
BEGIN SELECT RAISE(ABORT, 'governance_approvers: hanya pencabutan satu kali (dengan alasan) yang diizinkan'); END;

-- (2) Proposal keputusan: isi + hash isi tidak dapat diubah. Versi berurutan per keputusan.
CREATE TABLE decision_proposals (
  id TEXT PRIMARY KEY,
  decision_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 1),
  value_json TEXT NOT NULL,
  summary TEXT NOT NULL,
  decided_on TEXT NOT NULL,
  evidence_ref TEXT NOT NULL,
  evidence_sha256 TEXT NOT NULL CHECK (length(evidence_sha256) = 64 AND evidence_sha256 NOT GLOB '*[^0-9a-f]*'),
  content_sha256 TEXT NOT NULL CHECK (length(content_sha256) = 64),
  required_approvals INTEGER NOT NULL CHECK (required_approvals >= 1),
  proposed_by TEXT NOT NULL REFERENCES users(id),
  proposed_at TEXT NOT NULL,
  UNIQUE (decision_id, version)
);
CREATE INDEX idx_decision_proposals_evidence ON decision_proposals(evidence_sha256);
CREATE TRIGGER trg_decision_proposals_no_update BEFORE UPDATE ON decision_proposals BEGIN SELECT RAISE(ABORT, 'decision_proposals append-only (isi proposal tidak dapat diubah)'); END;
CREATE TRIGGER trg_decision_proposals_no_delete BEFORE DELETE ON decision_proposals BEGIN SELECT RAISE(ABORT, 'decision_proposals append-only'); END;

-- (3) Penutupan proposal: satu kali per proposal (PK) → mencegah finalisasi ganda saat persetujuan bersamaan.
CREATE TABLE decision_proposal_closures (
  proposal_id TEXT PRIMARY KEY REFERENCES decision_proposals(id),
  outcome TEXT NOT NULL CHECK (outcome IN ('approved','rejected','withdrawn')),
  closed_by TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  closed_at TEXT NOT NULL
);
CREATE TRIGGER trg_decision_closures_no_update BEFORE UPDATE ON decision_proposal_closures BEGIN SELECT RAISE(ABORT, 'decision_proposal_closures append-only'); END;
CREATE TRIGGER trg_decision_closures_no_delete BEFORE DELETE ON decision_proposal_closures BEGIN SELECT RAISE(ABORT, 'decision_proposal_closures append-only'); END;

-- (4) Persetujuan individual. Identitas = akun aplikasi; kewenangan = penunjukan aktif yang mencakup keputusan.
CREATE TABLE decision_approvals (
  id TEXT PRIMARY KEY,
  proposal_id TEXT NOT NULL REFERENCES decision_proposals(id),
  decision_id TEXT NOT NULL,
  content_sha256 TEXT NOT NULL,
  approver_user_id TEXT NOT NULL REFERENCES users(id),
  approver_designation_id TEXT NOT NULL REFERENCES governance_approvers(id),
  approver_title TEXT NOT NULL,
  approver_app_role TEXT NOT NULL,
  approved_at TEXT NOT NULL,
  mac_kid TEXT NOT NULL,
  mac TEXT NOT NULL,
  UNIQUE (proposal_id, approver_user_id)
);
CREATE TRIGGER trg_decision_approvals_no_update BEFORE UPDATE ON decision_approvals BEGIN SELECT RAISE(ABORT, 'decision_approvals append-only'); END;
CREATE TRIGGER trg_decision_approvals_no_delete BEFORE DELETE ON decision_approvals BEGIN SELECT RAISE(ABORT, 'decision_approvals append-only'); END;
CREATE TRIGGER trg_decision_approvals_valid BEFORE INSERT ON decision_approvals
WHEN NOT EXISTS (SELECT 1 FROM decision_proposals p WHERE p.id = NEW.proposal_id AND p.decision_id = NEW.decision_id AND p.content_sha256 = NEW.content_sha256)
  OR (SELECT proposed_by FROM decision_proposals WHERE id = NEW.proposal_id) = NEW.approver_user_id
  OR EXISTS (SELECT 1 FROM decision_proposal_closures c WHERE c.proposal_id = NEW.proposal_id)
  OR NOT EXISTS (SELECT 1 FROM users u WHERE u.id = NEW.approver_user_id AND u.active = 1)
  OR NOT EXISTS (SELECT 1 FROM governance_approvers g WHERE g.id = NEW.approver_designation_id AND g.user_id = NEW.approver_user_id AND g.revoked_at IS NULL
                 AND (g.decision_scope = '*' OR instr(g.decision_scope, ',' || NEW.decision_id || ',') > 0))
BEGIN SELECT RAISE(ABORT, 'decision_approvals: persetujuan tidak sah (isi/hash tidak cocok, pengusul, proposal sudah ditutup, akun nonaktif, atau bukan approver yang ditunjuk)'); END;
CREATE TRIGGER trg_decision_closures_quorum BEFORE INSERT ON decision_proposal_closures
WHEN NEW.outcome = 'approved' AND (SELECT COUNT(*) FROM decision_approvals a WHERE a.proposal_id = NEW.proposal_id)
  < (SELECT required_approvals FROM decision_proposals WHERE id = NEW.proposal_id)
BEGIN SELECT RAISE(ABORT, 'decision_proposal_closures: jumlah persetujuan belum memenuhi syarat'); END;
-- Bukti tidak dapat dipakai ulang: tidak untuk keputusan lain, dan tidak untuk versi baru keputusan yang sama setelah pernah disetujui.
CREATE TRIGGER trg_decision_proposals_evidence_reuse BEFORE INSERT ON decision_proposals
WHEN EXISTS (SELECT 1 FROM decision_proposals p WHERE p.evidence_sha256 = NEW.evidence_sha256 AND (p.decision_id <> NEW.decision_id
  OR EXISTS (SELECT 1 FROM decision_proposal_closures c WHERE c.proposal_id = p.id AND c.outcome = 'approved')))
BEGIN SELECT RAISE(ABORT, 'decision_proposals: dokumen bukti sudah dipakai untuk keputusan/versi lain'); END;

-- (5) Register status: dibangun ulang untuk status 'revoked' + keterikatan ke proposal & hash isi.
DROP TRIGGER IF EXISTS trg_owner_decision_no_update;
DROP TRIGGER IF EXISTS trg_owner_decision_no_delete;
DROP TRIGGER IF EXISTS trg_owner_decision_approved_evidence;
DROP TRIGGER IF EXISTS trg_owner_decision_transition;
CREATE TABLE owner_decision_records_v2 (
  id TEXT PRIMARY KEY,
  decision_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft','pending-owner','approved','rejected','superseded','revoked')),
  value_json TEXT NOT NULL DEFAULT '{}',
  summary TEXT NOT NULL DEFAULT '',
  approver_name TEXT,
  approver_role TEXT,
  decided_on TEXT,
  evidence_ref TEXT,
  evidence_sha256 TEXT,
  recorded_by TEXT NOT NULL,
  recorded_at TEXT NOT NULL,
  proposal_id TEXT REFERENCES decision_proposals(id),
  content_sha256 TEXT,
  CHECK (status <> 'approved' OR (approver_name IS NOT NULL AND approver_role IS NOT NULL AND decided_on IS NOT NULL AND evidence_ref IS NOT NULL))
);
INSERT INTO owner_decision_records_v2(id,decision_id,status,value_json,summary,approver_name,approver_role,decided_on,evidence_ref,evidence_sha256,recorded_by,recorded_at)
  SELECT id,decision_id,status,value_json,summary,approver_name,approver_role,decided_on,evidence_ref,evidence_sha256,recorded_by,recorded_at FROM owner_decision_records ORDER BY rowid;
DROP TABLE owner_decision_records;
ALTER TABLE owner_decision_records_v2 RENAME TO owner_decision_records;
CREATE INDEX idx_owner_decision ON owner_decision_records(decision_id);
CREATE TRIGGER trg_owner_decision_no_update BEFORE UPDATE ON owner_decision_records BEGIN SELECT RAISE(ABORT, 'owner_decision_records append-only'); END;
CREATE TRIGGER trg_owner_decision_no_delete BEFORE DELETE ON owner_decision_records BEGIN SELECT RAISE(ABORT, 'owner_decision_records append-only'); END;
-- APPROVED wajib: hash bukti, proposal yang DITUTUP 'approved' (kuorum terpenuhi), dan hash isi yang sama dengan proposal.
CREATE TRIGGER trg_owner_decision_approved_quorum BEFORE INSERT ON owner_decision_records
WHEN NEW.status = 'approved' AND (NEW.evidence_sha256 IS NULL OR length(NEW.evidence_sha256) <> 64 OR NEW.evidence_sha256 GLOB '*[^0-9a-f]*'
  OR NEW.proposal_id IS NULL
  OR NOT EXISTS (SELECT 1 FROM decision_proposals p JOIN decision_proposal_closures c ON c.proposal_id = p.id
                 WHERE p.id = NEW.proposal_id AND p.decision_id = NEW.decision_id AND c.outcome = 'approved' AND p.content_sha256 = NEW.content_sha256 AND p.evidence_sha256 = NEW.evidence_sha256)
  OR EXISTS (SELECT 1 FROM owner_decision_records r WHERE r.proposal_id = NEW.proposal_id AND r.status = 'approved'))
BEGIN SELECT RAISE(ABORT, 'owner_decision: approved hanya dari proposal yang disetujui kuorum approver (hash isi & bukti cocok)'); END;
CREATE TRIGGER trg_owner_decision_transition BEFORE INSERT ON owner_decision_records
WHEN ((SELECT status FROM owner_decision_records WHERE decision_id = NEW.decision_id ORDER BY rowid DESC LIMIT 1) = 'approved' AND NEW.status NOT IN ('superseded','revoked'))
  OR (NEW.status IN ('superseded','revoked') AND COALESCE((SELECT status FROM owner_decision_records WHERE decision_id = NEW.decision_id ORDER BY rowid DESC LIMIT 1), '') <> 'approved')
BEGIN SELECT RAISE(ABORT, 'owner_decision: transisi tidak sah (approved hanya dapat di-supersede/di-revoke; superseded/revoked hanya dari approved)'); END;
