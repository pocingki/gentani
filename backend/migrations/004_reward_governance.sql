-- 004: tata kelola kebijakan reward (TANPA nominal resmi), kode alasan keputusan, banding/koreksi.
-- Sistem hanya MENCATAT persetujuan pemilik program (owner_approval_ref = rujukan dokumen bertanda tangan); sistem tidak menghasilkan persetujuan.
CREATE TABLE reward_policies (
  id TEXT PRIMARY KEY,
  policy_key TEXT NOT NULL,
  version INTEGER NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft','approved','retired')),
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  evidence_requirements_json TEXT NOT NULL,   -- persyaratan bukti (teks/struktur) — diisi pemilik program
  eligibility_text TEXT NOT NULL,             -- uraian kelayakan yang disetujui; aturan mesin ada di reward_rules
  owner_approval_ref TEXT,                    -- nomor/rujukan dokumen persetujuan pemilik program
  owner_approved_on TEXT,
  approval_recorded_by TEXT REFERENCES users(id),
  approval_recorded_at TEXT,
  retired_at TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  UNIQUE (policy_key, version)
);
-- Kebijakan yang sudah disetujui tidak dapat diubah isinya; satu-satunya perubahan sah: approved → retired.
CREATE TRIGGER trg_policy_locked BEFORE UPDATE ON reward_policies
WHEN OLD.status <> 'draft' AND NOT (OLD.status = 'approved' AND NEW.status = 'retired'
  AND NEW.title IS OLD.title AND NEW.effective_from IS OLD.effective_from AND NEW.effective_to IS OLD.effective_to
  AND NEW.evidence_requirements_json IS OLD.evidence_requirements_json AND NEW.eligibility_text IS OLD.eligibility_text
  AND NEW.owner_approval_ref IS OLD.owner_approval_ref AND NEW.owner_approved_on IS OLD.owner_approved_on)
BEGIN SELECT RAISE(ABORT, 'reward_policies: kebijakan yang disetujui/dipensiunkan tidak dapat diubah'); END;
CREATE TRIGGER trg_policy_no_delete BEFORE DELETE ON reward_policies WHEN OLD.status <> 'draft' BEGIN SELECT RAISE(ABORT, 'reward_policies: tidak dapat dihapus'); END;

ALTER TABLE reward_rules ADD COLUMN policy_id TEXT REFERENCES reward_policies(id);

-- Kode alasan keputusan (DRAFT: daftar awal, disesuaikan pemilik program).
CREATE TABLE review_reason_codes (
  code TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  applies_to TEXT NOT NULL CHECK (applies_to IN ('report','reward','both')),
  active INTEGER NOT NULL DEFAULT 1,
  is_draft INTEGER NOT NULL DEFAULT 1
);
INSERT INTO review_reason_codes(code,label,applies_to) VALUES
 ('BUKTI_TIDAK_CUKUP','Bukti tidak cukup / tidak lengkap','both'),
 ('FOTO_TIDAK_RELEVAN','Foto tidak relevan dengan aktivitas yang dilaporkan','report'),
 ('DATA_TIDAK_KONSISTEN','Data laporan tidak konsisten (waktu, lokasi, uraian)','report'),
 ('DUPLIKAT','Laporan/bukti duplikat','both'),
 ('DI_LUAR_PERIODE','Di luar periode/batas aturan','reward'),
 ('TIDAK_MEMENUHI_ATURAN','Tidak memenuhi aturan kelayakan yang berlaku','reward'),
 ('LAINNYA','Lainnya (jelaskan pada alasan)','both');
ALTER TABLE review_decisions ADD COLUMN reason_code TEXT REFERENCES review_reason_codes(code);

-- Banding / permintaan koreksi atas keputusan laporan atau reward.
CREATE TABLE appeals (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL REFERENCES activity_reports(id),
  ledger_id TEXT REFERENCES reward_ledger(id),
  kind TEXT NOT NULL CHECK (kind IN ('report-decision','reward-decision','reward-amount')),
  filed_by TEXT NOT NULL REFERENCES users(id),
  reason TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('open','in-review','upheld','overturned','withdrawn')),
  handled_by TEXT REFERENCES users(id),
  resolution TEXT,
  resolved_by TEXT REFERENCES users(id),
  resolved_at TEXT,
  outcome_ledger_id TEXT REFERENCES reward_ledger(id),
  created_at TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX idx_appeals_report ON appeals(report_id, status);
CREATE UNIQUE INDEX uq_appeal_open ON appeals(report_id, kind) WHERE status IN ('open','in-review');
CREATE TRIGGER trg_appeal_no_delete BEFORE DELETE ON appeals BEGIN SELECT RAISE(ABORT, 'appeals: tidak dapat dihapus'); END;
