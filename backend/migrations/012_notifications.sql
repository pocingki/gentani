-- Notifikasi nyata per pengguna, dibuat oleh peristiwa operasional (keputusan tinjauan laporan, permintaan koreksi, verifikasi lahan,
-- proposal keputusan pemilik untuk approver). Isi tidak memuat data pribadi sensitif (tanpa NIK); tautan menuju halaman berotorisasi.
CREATE TABLE notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL,
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 160),
  body TEXT NOT NULL CHECK (length(body) <= 600),
  link TEXT CHECK (link IS NULL OR link GLOB '/ipit/dashboard*'),
  entity_type TEXT,
  entity_id TEXT,
  created_at TEXT NOT NULL,
  read_at TEXT
);
CREATE INDEX idx_notifications_user ON notifications(user_id, created_at DESC);
CREATE INDEX idx_notifications_unread ON notifications(user_id) WHERE read_at IS NULL;
-- Hanya penanda baca yang dapat berubah (sekali); isi notifikasi tidak dapat diubah.
CREATE TRIGGER trg_notifications_read_only BEFORE UPDATE ON notifications
WHEN OLD.read_at IS NOT NULL OR NEW.id IS NOT OLD.id OR NEW.user_id IS NOT OLD.user_id OR NEW.kind IS NOT OLD.kind OR NEW.title IS NOT OLD.title OR NEW.body IS NOT OLD.body
  OR NEW.link IS NOT OLD.link OR NEW.created_at IS NOT OLD.created_at OR NEW.entity_type IS NOT OLD.entity_type OR NEW.entity_id IS NOT OLD.entity_id
BEGIN SELECT RAISE(ABORT, 'notifications: hanya read_at yang dapat diisi sekali'); END;
