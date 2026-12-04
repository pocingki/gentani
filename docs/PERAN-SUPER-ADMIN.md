# Panduan operasional — Super Admin

Cakupan seluruh provinsi. Tambahan di atas Admin Provinsi: mengelola pengguna (`/ipit/admin/users`: buat, ubah peran/provinsi/batas nominal, nonaktifkan — sesi pengguna nonaktif dicabut; tidak dapat menonaktifkan diri sendiri), mengelola versi aturan reward (`/ipit/reward-rules`), membuka Jejak Audit global, dan memverifikasi rantai hash audit.

## Setup awal
```bash
cd backend
cp .env.example .env     # isi NIK_ENC_KEY, HMAC_KEY, SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD
npm run seed             # membuat Super Admin (tanpa kata sandi bawaan)
npm start                # http://localhost:4000
```
Data demo hanya untuk pengembangan: `npm run seed -- --demo` (akun `@demo.ipit.local`, aturan bertanda demo; ditolak di produksi). Dasbor menampilkan peringatan bila basis data berisi data demo.

## Aturan reward
Aturan berversi, dibuat lewat API; setiap perubahan membuat versi baru dan tercatat di audit. **Nominal dan ambang di seed adalah contoh konfigurasi, bukan kebijakan program resmi.** Isi sesuai kebijakan yang berlaku sebelum dipakai.

## Kunci dan cadangan
Kehilangan `NIK_ENC_KEY`/`HMAC_KEY` membuat NIK tidak dapat dibaca atau dicari. Cadangkan file SQLite (`DATABASE_PATH`) dan folder `DATA_DIR` bersama kunci, di tempat terpisah. Pencadangan otomatis tidak disediakan.
