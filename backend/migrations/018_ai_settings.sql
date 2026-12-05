-- 018: Pengaturan AI lewat aplikasi (Super Admin) + hasil Agen Data Petani / ringkasan perkembangan.
-- Dua kanal terpisah dengan API key masing-masing: 'text' (analisis teks) dan 'image' (analisis gambar).
-- API key disimpan TERENKRIPSI (keyring aplikasi, AAD per kanal); hanya 4 karakter terakhir yang pernah ditampilkan.
CREATE TABLE ai_settings (
  channel TEXT PRIMARY KEY CHECK (channel IN ('text','image')),
  base_url TEXT NOT NULL,
  model TEXT NOT NULL,
  api_key_enc TEXT,
  key_hint TEXT,
  updated_by TEXT REFERENCES users(id),
  updated_at TEXT NOT NULL
);
-- Hasil agen untuk satu petani: 'data' (kelengkapan/konsistensi/indikasi ganda) dan 'progress' (ringkasan perkembangan dari laporan).
-- Tidak ada identitas petani di muatan yang dikirim ke penyedia AI; output hanya catatan bagi manusia.
CREATE TABLE farmer_ai_reviews (
  id TEXT PRIMARY KEY,
  farmer_id TEXT NOT NULL REFERENCES farmers(id),
  kind TEXT NOT NULL CHECK (kind IN ('data','progress')),
  status TEXT NOT NULL CHECK (status IN ('queued','running','succeeded','failed','unavailable')),
  attempts INTEGER NOT NULL DEFAULT 0,
  output_json TEXT,
  model TEXT,
  prompt_version TEXT,
  last_error TEXT,
  requested_by TEXT,
  created_at TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT
);
CREATE INDEX ix_farmer_ai_reviews ON farmer_ai_reviews(farmer_id, kind, created_at);
CREATE INDEX ix_farmer_ai_reviews_status ON farmer_ai_reviews(status, created_at);
