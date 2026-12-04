-- Pemeriksaan otomatis pendaftaran (keputusan pemilik 2026-12-04): aturan NIK + pembacaan foto KTP oleh AI (hanya dengan persetujuan).
-- Temuan disimpan TERENKRIPSI (findings_enc, AAD registration_checks.findings_enc:<id>) karena memuat hasil bacaan KTP.
-- Satu baris per putaran pemeriksaan (pengiriman, perbaikan, atau pemeriksaan ulang oleh admin).
CREATE TABLE registration_checks (
  id TEXT PRIMARY KEY,
  registration_id TEXT NOT NULL REFERENCES youth_registrations(id),
  revision INTEGER NOT NULL,
  trigger TEXT NOT NULL CHECK (trigger IN ('submit', 'resubmit', 'recheck')),
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'done', 'failed', 'unavailable')),
  outcome TEXT CHECK (outcome IS NULL OR outcome IN ('pass', 'revise', 'reject', 'manual')),
  applied INTEGER NOT NULL DEFAULT 0,
  ai_used INTEGER NOT NULL DEFAULT 0,
  findings_enc TEXT,
  provider TEXT, model TEXT, prompt_version TEXT,
  tokens_in INTEGER, tokens_out INTEGER, cost_usd REAL, latency_ms INTEGER,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TEXT NOT NULL, started_at TEXT, finished_at TEXT
);
CREATE INDEX idx_registration_checks_reg ON registration_checks(registration_id, created_at);
CREATE INDEX idx_registration_checks_status ON registration_checks(status, created_at);

-- Persetujuan OPSIONAL pendaftar agar foto KTP & foto profil diperiksa layanan AI (di luar Indonesia). 0 = diperiksa manual.
ALTER TABLE youth_registrations ADD COLUMN ai_check_consent INTEGER NOT NULL DEFAULT 0;
-- Keputusan yang diambil sistem (pemeriksaan otomatis), bukan admin atau pendaftar.
ALTER TABLE youth_registration_decisions ADD COLUMN by_system INTEGER NOT NULL DEFAULT 0;
