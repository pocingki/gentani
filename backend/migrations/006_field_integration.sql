-- 006 — Penutupan integrasi frontend↔backend: melengkapi kontrak 03B (petani), 03C (lahan), 03D (unit usaha), Phase 02 (pendaftaran pemuda).
-- Tidak ada aturan bisnis baru: kolom mengikuti tipe kontrak frontend yang sudah ditetapkan (src/features/ipit/*/types.ts).

-- Petani (03B): field formulir yang sebelumnya tidak tersimpan. email & address_extra TERENKRIPSI di lapisan aplikasi (pii.ts).
ALTER TABLE farmers ADD COLUMN gender TEXT;
ALTER TABLE farmers ADD COLUMN email TEXT;
ALTER TABLE farmers ADD COLUMN occupation TEXT;
ALTER TABLE farmers ADD COLUMN address_extra TEXT;
ALTER TABLE farmers ADD COLUMN sectors_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE farmers ADD COLUMN main_sector TEXT;
ALTER TABLE farmers ADD COLUMN registration_source TEXT NOT NULL DEFAULT 'admin';

CREATE TABLE farmer_consent_evidence (
  id TEXT PRIMARY KEY,
  farmer_id TEXT NOT NULL REFERENCES farmers(id),
  storage_key TEXT NOT NULL UNIQUE,
  sha256 TEXT NOT NULL,
  mime TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  file_name TEXT NOT NULL,
  uploaded_by TEXT NOT NULL REFERENCES users(id),
  uploaded_at TEXT NOT NULL,
  purged_at TEXT
);
CREATE INDEX idx_consent_evidence_farmer ON farmer_consent_evidence(farmer_id);

-- Lahan (03C). lat/lng/area_m2 lama = centroid & luas geometri berlaku (dihitung server).
ALTER TABLE lands ADD COLUMN land_code TEXT;
ALTER TABLE lands ADD COLUMN district TEXT NOT NULL DEFAULT '';
ALTER TABLE lands ADD COLUMN village TEXT NOT NULL DEFAULT '';
ALTER TABLE lands ADD COLUMN location_detail TEXT NOT NULL DEFAULT '';
ALTER TABLE lands ADD COLUMN geometry_json TEXT;
ALTER TABLE lands ADD COLUMN geometry_revision INTEGER NOT NULL DEFAULT 0;
ALTER TABLE lands ADD COLUMN pending_json TEXT;
ALTER TABLE lands ADD COLUMN usages_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE lands ADD COLUMN main_usage TEXT;
ALTER TABLE lands ADD COLUMN commodity TEXT NOT NULL DEFAULT '';
ALTER TABLE lands ADD COLUMN tenure TEXT NOT NULL DEFAULT 'lainnya';
ALTER TABLE lands ADD COLUMN tenure_note TEXT NOT NULL DEFAULT '';
ALTER TABLE lands ADD COLUMN has_formal_title INTEGER;
ALTER TABLE lands ADD COLUMN access_conditions TEXT NOT NULL DEFAULT '';
ALTER TABLE lands ADD COLUMN notes TEXT NOT NULL DEFAULT '';
ALTER TABLE lands ADD COLUMN status TEXT NOT NULL DEFAULT 'belum-diukur';
ALTER TABLE lands ADD COLUMN verification_status TEXT NOT NULL DEFAULT 'belum-diajukan';
ALTER TABLE lands ADD COLUMN verification_by TEXT;
ALTER TABLE lands ADD COLUMN verification_at TEXT;
ALTER TABLE lands ADD COLUMN verification_note TEXT NOT NULL DEFAULT '';
ALTER TABLE lands ADD COLUMN survey_json TEXT;
ALTER TABLE lands ADD COLUMN created_by TEXT;
ALTER TABLE lands ADD COLUMN updated_by TEXT;
ALTER TABLE lands ADD COLUMN updated_at TEXT;
ALTER TABLE lands ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
CREATE UNIQUE INDEX uq_lands_code ON lands(land_code) WHERE land_code IS NOT NULL;

-- Riwayat geometri otoritatif: append-only; hanya kolom verification yang boleh berubah (hasil tinjauan).
CREATE TABLE land_geometry_revisions (
  id TEXT PRIMARY KEY,
  land_id TEXT NOT NULL REFERENCES lands(id),
  revision INTEGER NOT NULL,
  previous_geometry_json TEXT,
  new_geometry_json TEXT NOT NULL,
  previous_area_m2 REAL,
  new_area_m2 REAL NOT NULL,
  centroid_json TEXT NOT NULL,
  vertices_json TEXT NOT NULL,
  survey_json TEXT NOT NULL,
  changed_by TEXT NOT NULL REFERENCES users(id),
  changed_at TEXT NOT NULL,
  reason TEXT NOT NULL,
  source TEXT NOT NULL,
  verification TEXT NOT NULL,
  UNIQUE (land_id, revision)
);
CREATE TRIGGER trg_landrev_no_delete BEFORE DELETE ON land_geometry_revisions BEGIN SELECT RAISE(ABORT, 'land_geometry_revisions append-only'); END;
CREATE TRIGGER trg_landrev_immutable BEFORE UPDATE ON land_geometry_revisions
WHEN NEW.new_geometry_json IS NOT OLD.new_geometry_json OR NEW.previous_geometry_json IS NOT OLD.previous_geometry_json OR NEW.revision IS NOT OLD.revision
  OR NEW.land_id IS NOT OLD.land_id OR NEW.new_area_m2 IS NOT OLD.new_area_m2 OR NEW.changed_by IS NOT OLD.changed_by OR NEW.changed_at IS NOT OLD.changed_at
  OR NEW.reason IS NOT OLD.reason OR NEW.vertices_json IS NOT OLD.vertices_json
BEGIN SELECT RAISE(ABORT, 'land_geometry_revisions append-only'); END;

CREATE TABLE land_survey_drafts (
  land_id TEXT NOT NULL REFERENCES lands(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  draft_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (land_id, user_id)
);

CREATE TABLE land_photos (
  id TEXT PRIMARY KEY,
  land_id TEXT NOT NULL REFERENCES lands(id),
  client_photo_id TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  file_name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  captured_at TEXT,
  lat REAL, lng REAL, accuracy_m REAL,
  storage_key TEXT NOT NULL UNIQUE,
  sha256 TEXT NOT NULL,
  uploaded_by TEXT NOT NULL REFERENCES users(id),
  uploaded_at TEXT NOT NULL,
  purged_at TEXT,
  UNIQUE (land_id, client_photo_id)
);

-- Unit usaha (03D)
ALTER TABLE business_units ADD COLUMN description TEXT NOT NULL DEFAULT '';
ALTER TABLE business_units ADD COLUMN business_type TEXT NOT NULL DEFAULT '';
ALTER TABLE business_units ADD COLUMN start_year INTEGER;
ALTER TABLE business_units ADD COLUMN operational_status TEXT NOT NULL DEFAULT 'aktif';
ALTER TABLE business_units ADD COLUMN province TEXT NOT NULL DEFAULT '';
ALTER TABLE business_units ADD COLUMN regency TEXT NOT NULL DEFAULT '';
ALTER TABLE business_units ADD COLUMN district TEXT NOT NULL DEFAULT '';
ALTER TABLE business_units ADD COLUMN village TEXT NOT NULL DEFAULT '';
ALTER TABLE business_units ADD COLUMN address TEXT NOT NULL DEFAULT '';
ALTER TABLE business_units ADD COLUMN lat REAL;
ALTER TABLE business_units ADD COLUMN lng REAL;
ALTER TABLE business_units ADD COLUMN infra_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE business_units ADD COLUMN production_capacity REAL;
ALTER TABLE business_units ADD COLUMN production_capacity_unit TEXT NOT NULL DEFAULT '';
ALTER TABLE business_units ADD COLUMN notes TEXT NOT NULL DEFAULT '';
ALTER TABLE business_units ADD COLUMN created_by TEXT;
ALTER TABLE business_units ADD COLUMN updated_by TEXT;
ALTER TABLE business_units ADD COLUMN updated_at TEXT;
ALTER TABLE business_units ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE commodities ADD COLUMN category TEXT NOT NULL DEFAULT '';
ALTER TABLE commodities ADD COLUMN variety TEXT NOT NULL DEFAULT '';
ALTER TABLE commodities ADD COLUMN production_unit TEXT NOT NULL DEFAULT '';
ALTER TABLE commodities ADD COLUMN notes TEXT NOT NULL DEFAULT '';
ALTER TABLE commodities ADD COLUMN updated_at TEXT;
ALTER TABLE commodities ADD COLUMN removed_at TEXT;   -- hapus lunak: laporan lama tetap merujuk (FK)
ALTER TABLE production_cycles ADD COLUMN start_date TEXT;
ALTER TABLE production_cycles ADD COLUMN estimated_end_date TEXT;
ALTER TABLE production_cycles ADD COLUMN actual_end_date TEXT;
ALTER TABLE production_cycles ADD COLUMN quantity REAL;
ALTER TABLE production_cycles ADD COLUMN unit TEXT NOT NULL DEFAULT '';
ALTER TABLE production_cycles ADD COLUMN target_production REAL;
ALTER TABLE production_cycles ADD COLUMN target_unit TEXT NOT NULL DEFAULT '';
ALTER TABLE production_cycles ADD COLUMN notes TEXT NOT NULL DEFAULT '';
ALTER TABLE production_cycles ADD COLUMN updated_at TEXT;
CREATE TRIGGER trg_cycle_no_delete BEFORE DELETE ON production_cycles BEGIN SELECT RAISE(ABORT, 'production_cycles adalah riwayat (tidak dihapus)'); END;

CREATE TABLE business_unit_lands (
  id TEXT PRIMARY KEY,
  business_unit_id TEXT NOT NULL REFERENCES business_units(id),
  land_id TEXT NOT NULL REFERENCES lands(id),
  relationship_notes TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  removed_by TEXT,
  removed_at TEXT
);
CREATE UNIQUE INDEX uq_unit_land_active ON business_unit_lands(business_unit_id, land_id) WHERE removed_at IS NULL;

-- Pendaftaran pemuda (Phase 02). Data pribadi disimpan TERENKRIPSI (profile_enc, nik_enc); email_hash = HMAC untuk pencocokan akun.
CREATE TABLE youth_registrations (
  id TEXT PRIMARY KEY,
  registration_number TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  nik_enc TEXT NOT NULL,
  nik_hash TEXT NOT NULL UNIQUE,
  nik_masked TEXT NOT NULL,
  email_hash TEXT NOT NULL,
  profile_enc TEXT NOT NULL,
  province TEXT NOT NULL,
  regency TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'menunggu-verifikasi',
  public_note TEXT,
  consent_notice_version TEXT,
  consent_recorded_at TEXT NOT NULL,
  submitted_at TEXT NOT NULL
);
CREATE INDEX idx_youth_reg_email ON youth_registrations(email_hash);
CREATE TABLE youth_registration_documents (
  id TEXT PRIMARY KEY,
  registration_id TEXT NOT NULL REFERENCES youth_registrations(id),
  doc_type TEXT NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,
  sha256 TEXT NOT NULL,
  mime TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  file_name TEXT NOT NULL,
  uploaded_at TEXT NOT NULL,
  purged_at TEXT
);

-- Semua objek berkas di penyimpanan (dipakai backup, cek integritas, rotasi kunci, status kunci).
CREATE VIEW stored_files AS
  SELECT 'activity_attachment' AS source, id, storage_key, sha256, purged_at FROM activity_attachments
  UNION ALL SELECT 'land_photo', id, storage_key, sha256, purged_at FROM land_photos
  UNION ALL SELECT 'consent_evidence', id, storage_key, sha256, purged_at FROM farmer_consent_evidence
  UNION ALL SELECT 'registration_document', id, storage_key, sha256, purged_at FROM youth_registration_documents;
