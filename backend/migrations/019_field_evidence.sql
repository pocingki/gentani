-- 019: Bukti lapangan laporan — foto diambil langsung dengan kamera aplikasi, dengan titik GPS saat pengambilan.
-- Lampiran lama tetap (kolom NULL = sebelum aturan ini). Server memeriksa titik foto terhadap poligon lahan saat laporan dikirim.
ALTER TABLE activity_attachments ADD COLUMN capture_source TEXT;
ALTER TABLE activity_attachments ADD COLUMN capture_lat REAL;
ALTER TABLE activity_attachments ADD COLUMN capture_lng REAL;
ALTER TABLE activity_attachments ADD COLUMN capture_accuracy_m REAL;
