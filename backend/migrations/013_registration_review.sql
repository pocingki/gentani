-- Keputusan pendaftaran pemuda di dalam sistem (keputusan pemilik program 2026-12-04):
-- verifikator = Super Admin (semua provinsi) & Admin Provinsi (provinsinya sendiri); setujui → akun pendamping dibuat otomatis dengan
-- kata sandi sementara yang WAJIB diganti; perbaiki/tolak wajib beralasan; tolak final kecuali dibuka kembali oleh admin;
-- pendaftar memeriksa status & mengirim perbaikan dengan nomor pendaftaran + tanggal lahir.
ALTER TABLE youth_registrations ADD COLUMN revision_fields_json TEXT;
ALTER TABLE youth_registrations ADD COLUMN revision_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE youth_registrations ADD COLUMN decided_by TEXT;
ALTER TABLE youth_registrations ADD COLUMN decided_at TEXT;
ALTER TABLE youth_registrations ADD COLUMN account_user_id TEXT;
ALTER TABLE youth_registrations ADD COLUMN updated_at TEXT;
CREATE INDEX idx_youth_reg_status ON youth_registrations(status, submitted_at DESC);
CREATE INDEX idx_youth_reg_province ON youth_registrations(province, status);

CREATE TRIGGER trg_youth_reg_status_valid BEFORE UPDATE OF status ON youth_registrations
WHEN NEW.status NOT IN ('menunggu-verifikasi', 'perlu-perbaikan', 'disetujui', 'ditolak')
BEGIN SELECT RAISE(ABORT, 'youth_registrations: status tidak dikenal'); END;
-- Pendaftaran yang sudah disetujui (akun dibuat) tidak dapat berubah status lagi.
CREATE TRIGGER trg_youth_reg_approved_final BEFORE UPDATE OF status ON youth_registrations
WHEN OLD.status = 'disetujui' AND NEW.status IS NOT OLD.status
BEGIN SELECT RAISE(ABORT, 'youth_registrations: pendaftaran yang disetujui bersifat final'); END;

-- Riwayat keputusan & perbaikan (append-only). actor_id NULL = tindakan pendaftar (kirim perbaikan).
CREATE TABLE youth_registration_decisions (
  id TEXT PRIMARY KEY,
  registration_id TEXT NOT NULL REFERENCES youth_registrations(id),
  action TEXT NOT NULL CHECK (action IN ('approve', 'revise', 'reject', 'reopen', 'resubmit')),
  from_status TEXT NOT NULL,
  to_status TEXT NOT NULL,
  note TEXT CHECK (note IS NULL OR length(note) <= 1000),
  fields_json TEXT,
  actor_id TEXT REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE INDEX idx_youth_reg_decisions ON youth_registration_decisions(registration_id, created_at);
CREATE TRIGGER trg_youth_reg_decisions_no_update BEFORE UPDATE ON youth_registration_decisions
BEGIN SELECT RAISE(ABORT, 'youth_registration_decisions: append-only'); END;
CREATE TRIGGER trg_youth_reg_decisions_no_delete BEFORE DELETE ON youth_registration_decisions
BEGIN SELECT RAISE(ABORT, 'youth_registration_decisions: append-only'); END;

-- Dokumen yang diganti saat perbaikan tetap disimpan (riwayat), ditandai replaced_at.
ALTER TABLE youth_registration_documents ADD COLUMN replaced_at TEXT;

-- Akun dengan kata sandi sementara (dibuat dari pendaftaran yang disetujui) wajib mengganti kata sandi sebelum memakai IPIT.
ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0;
