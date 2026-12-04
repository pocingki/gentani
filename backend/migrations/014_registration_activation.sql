-- Aktivasi akun oleh pendaftar (keputusan pemilik 2026-12-04, "cara 1"): akun dari pendaftaran yang disetujui dibuat TERKUNCI
-- (kata sandi acak yang tidak diketahui siapa pun). Pendaftar membuat kata sandinya sendiri lewat Cek Status
-- (nomor pendaftaran + tanggal lahir), sekali saja. Atur ulang kata sandi oleh Super Admin juga menutup aktivasi.
ALTER TABLE users ADD COLUMN activation_pending INTEGER NOT NULL DEFAULT 0;
ALTER TABLE youth_registrations ADD COLUMN account_activated_at TEXT;
