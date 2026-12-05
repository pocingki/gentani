-- Job pemeriksaan otomatis pendaftaran yang TAHAN CRASH (keputusan 2026-12-05): pemeriksaan (dekode gambar + OCR KTP, dapat > 30 dtk)
-- tidak lagi menahan respons kirim/perbaikan. Job disimpan dalam transaksi yang SAMA dengan pendaftaran/perbaikannya, lalu diambil worker
-- dengan sewa (lease) berbatas waktu. Job yang ditinggal proses mati diambil ulang setelah sewanya habis (pemulihan saat start).
-- Satu job per (pendaftaran, putaran): kiriman ulang/percobaan ulang tidak membuat job ganda.
-- Tidak ada backfill: pendaftaran lama (sebelum migrasi ini) TIDAK dibuatkan job dan tidak diperiksa ulang otomatis.
CREATE TABLE registration_check_jobs (
  id TEXT PRIMARY KEY,
  registration_id TEXT NOT NULL REFERENCES youth_registrations(id),
  revision INTEGER NOT NULL,                       -- youth_registrations.revision_count saat job dibuat; hasil hanya diterapkan pada putaran ini
  trigger TEXT NOT NULL CHECK (trigger IN ('submit', 'resubmit')),
  status TEXT NOT NULL CHECK (status IN ('pending', 'processing', 'completed', 'failed', 'superseded')),
  attempts INTEGER NOT NULL DEFAULT 0,             -- jumlah pengambilan oleh worker (termasuk yang ditinggal proses mati)
  next_run_at TEXT NOT NULL,                       -- tidak diambil sebelum waktu ini (jeda percobaan ulang / backoff)
  lease_owner TEXT,                                -- id worker pemegang sewa (host:pid:acak); NULL bila tidak diproses
  lease_until TEXT,                                -- sewa habis → job dapat diambil worker lain (proses mati / macet)
  request_key TEXT,                                -- kunci idempotensi kiriman perbaikan dari klien (kirim ulang setelah timeout = respons sama)
  check_id TEXT REFERENCES registration_checks(id),-- putaran pemeriksaan yang dihasilkan job ini
  last_error TEXT,                                 -- pesan galat teknis terakhir (tanpa NIK/nama)
  created_at TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT,
  UNIQUE (registration_id, revision)
);
CREATE INDEX idx_registration_check_jobs_due ON registration_check_jobs(status, next_run_at);
CREATE UNIQUE INDEX idx_registration_check_jobs_key ON registration_check_jobs(registration_id, request_key) WHERE request_key IS NOT NULL;
