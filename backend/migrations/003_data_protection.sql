-- 003: perlindungan data — persetujuan (consent), retensi/purge, penanda purge berkas bukti.
-- Isi BERKAS dihapus saat purge; baris metadata lampiran tetap (sha256 = bukti bahwa berkas pernah ada) dengan penanda purged_at.
ALTER TABLE activity_attachments ADD COLUMN purged_at TEXT;
ALTER TABLE activity_attachments ADD COLUMN purge_run_id TEXT;

-- Catatan persetujuan append-only. Status terkini = baris terbaru per (farmer_id, purpose). Pencabutan = baris baru berstatus 'withdrawn'.
-- Teks pemberitahuan persetujuan TIDAK disimpan di sini; notice_version merujuk ke dokumen yang disetujui pemilik program (DRAFT sampai disetujui).
CREATE TABLE consent_records (
  id TEXT PRIMARY KEY,
  farmer_id TEXT NOT NULL REFERENCES farmers(id),
  purpose TEXT NOT NULL CHECK (purpose IN ('data_collection','ai_processing')),
  status TEXT NOT NULL CHECK (status IN ('granted','withdrawn','refused')),
  notice_version TEXT NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('tertulis','lisan-direkam','digital','lainnya')),  -- kosakata sama dengan formulir frontend
  method_note TEXT,
  given_on TEXT,                       -- tanggal persetujuan diberikan (YYYY-MM-DD) menurut pencatat; recorded_at = waktu dicatat sistem
  evidence_ref TEXT,                   -- rujukan dokumen fisik/nomor formulir (mis. nomor formulir bersaksi); BUKAN unggahan berkas, BUKAN nama saksi
  reason TEXT,
  recorded_by TEXT NOT NULL REFERENCES users(id),
  recorded_at TEXT NOT NULL
);
CREATE INDEX idx_consent_farmer ON consent_records(farmer_id, purpose, recorded_at);
CREATE TRIGGER trg_consent_no_update BEFORE UPDATE ON consent_records BEGIN SELECT RAISE(ABORT, 'consent_records append-only'); END;
CREATE TRIGGER trg_consent_no_delete BEFORE DELETE ON consent_records BEGIN SELECT RAISE(ABORT, 'consent_records append-only'); END;

CREATE TABLE retention_runs (
  id TEXT PRIMARY KEY,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  mode TEXT NOT NULL CHECK (mode IN ('dry-run','execute')),
  policy_json TEXT NOT NULL,
  result_json TEXT,
  actor TEXT NOT NULL
);
