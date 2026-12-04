-- Waktu pemotretan dari metadata EXIF (opsional; NULL bila tidak ada/tidak terbaca). Hanya sinyal pendukung, bukan dasar penolakan.
ALTER TABLE activity_attachments ADD COLUMN captured_at TEXT;
