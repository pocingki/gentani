-- Pemeriksaan otomatis pendaftaran (keputusan pemilik 2026-12-04/05), TANPA AI: aturan NIK & isian, email bentrok, kualitas foto KTP/profil,
-- dan OCR lokal foto KTP (benar KTP? NIK sama?).
-- Satu baris per putaran pemeriksaan (pengiriman, perbaikan, atau pemeriksaan ulang oleh admin).
-- findings_json berisi temuan & nilai kualitas foto; tidak memuat NIK/nama (aman disimpan tanpa enkripsi).
CREATE TABLE registration_checks (
  id TEXT PRIMARY KEY,
  registration_id TEXT NOT NULL REFERENCES youth_registrations(id),
  revision INTEGER NOT NULL,
  trigger TEXT NOT NULL CHECK (trigger IN ('submit', 'resubmit', 'recheck')),
  outcome TEXT NOT NULL CHECK (outcome IN ('pass', 'revise', 'reject', 'manual')),
  applied INTEGER NOT NULL DEFAULT 0,
  findings_json TEXT NOT NULL,
  skip_note TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_registration_checks_reg ON registration_checks(registration_id, created_at);

-- Keputusan yang diambil sistem (pemeriksaan otomatis), bukan admin atau pendaftar.
ALTER TABLE youth_registration_decisions ADD COLUMN by_system INTEGER NOT NULL DEFAULT 0;
-- Sidik gambar (dHash 256 bit) foto KTP untuk menandai foto yang dipakai ulang di pendaftaran lain.
ALTER TABLE youth_registration_documents ADD COLUMN phash TEXT;
