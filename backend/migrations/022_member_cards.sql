-- KARTU TANDA ANGGOTA (keputusan pemilik 2026-12-27): setiap akun IPIT adalah anggota GENTANI dan punya KTA di Profil.
-- Nomor anggota GTN-PP-YY-NNNNNN (kode provinsi Kemendagri saat bergabung, 2 digit tahun bergabung WIB, urut nasional) PERMANEN:
-- tidak berubah walau provinsi/peran akun berubah. verify_token = token acak untuk QR verifikasi publik (bukan nomor anggota,
-- agar nomor yang tercetak tidak cukup untuk menebak tautan verifikasi). Baris dibuat oleh aplikasi (membership.ts) saat akun dibuat,
-- dan diisi susulan untuk akun lama saat server menyala (urut tanggal akun dibuat).
CREATE TABLE member_cards (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  seq INTEGER NOT NULL UNIQUE CHECK (seq > 0),
  member_number TEXT NOT NULL UNIQUE,
  province_code TEXT NOT NULL,
  joined_at TEXT NOT NULL,
  verify_token TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);
CREATE TRIGGER trg_member_cards_immutable BEFORE UPDATE OF user_id, seq, member_number, province_code, joined_at ON member_cards
BEGIN SELECT RAISE(ABORT, 'member_cards: nomor anggota tidak dapat diubah'); END;
CREATE TRIGGER trg_member_cards_no_delete BEFORE DELETE ON member_cards
BEGIN SELECT RAISE(ABORT, 'member_cards: tidak dapat dihapus'); END;

-- Foto KTA: diunggah anggota sendiri (galeri atau kamera), disimpan terenkripsi seperti berkas lain. Satu foto aktif per anggota;
-- foto lama dihapus (baris + berkas) saat diganti atau dihapus anggota.
CREATE TABLE member_photos (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id),
  storage_key TEXT NOT NULL UNIQUE,
  sha256 TEXT NOT NULL,
  mime TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  uploaded_at TEXT NOT NULL
);

DROP VIEW stored_files;
CREATE VIEW stored_files AS
  SELECT 'activity_attachment' AS source, id, storage_key, sha256, purged_at FROM activity_attachments
  UNION ALL SELECT 'land_photo', id, storage_key, sha256, purged_at FROM land_photos
  UNION ALL SELECT 'consent_evidence', id, storage_key, sha256, purged_at FROM farmer_consent_evidence
  UNION ALL SELECT 'registration_document', id, storage_key, sha256, purged_at FROM youth_registration_documents
  UNION ALL SELECT 'pilot_evidence', id, storage_key, sha256, NULL FROM pilot_attachments
  UNION ALL SELECT 'contribution_photo', id, storage_key, sha256, purged_at FROM contribution_photos
  UNION ALL SELECT 'member_photo', id, storage_key, sha256, NULL FROM member_photos;
