# Audit baseline (sebelum IPIT AI Field Operations)

Diperiksa di awal pekerjaan; semua butir di bawah dibaca dari repositori, bukan diasumsikan.

| Area | Kondisi baseline |
|---|---|
| Aplikasi | Next.js App Router + TypeScript + Tailwind v4. Landing GENTANI (Phase 01), portal IPIT: registrasi/login/status (02), dashboard, petani, lahan, unit usaha (03A–03D), laporan aktivitas (03E). |
| Backend | **Tidak ada.** Layanan frontend memakai pola `apiUrl` kosong → mode demo di memori; kontrak API hanya berupa komentar usulan di tiap `*.service.ts`. |
| Data | Tidak ada basis data. Draf offline laporan disimpan di IndexedDB/localStorage perangkat. |
| Auth | Tidak ada autentikasi server; peran di UI hanya untuk menyembunyikan aksi. |
| AI | Tidak ada. |
| Tes | Unit (`tests/unit`, node:test + tsx) dan E2E Playwright (`tests/e2e`). Tidak ada tes terhadap backend sungguhan. |
| Fitur yang dipertahankan | Seluruh fitur Phase 01–03E tidak dihapus; tes lama tidak dihapus. Perubahan frontend: header `X-IPIT-CSRF` di `apiFetch`, penjaga sinkronisasi draf bersamaan di `offline/sync.ts`, `ipitRole` pada sesi, menu "Tinjauan dan Operasi" (`operationsNav`, terpisah dari `dashboardNav` agar spesifikasi menu 03A utuh), halaman tinjauan/ledger/audit/operasi. |
| Keputusan stack | Atas pilihan pengguna: backend Node/TypeScript + SQLite (`node:sqlite`) yang dapat diuji di lingkungan ini. Laravel, PostgreSQL/PostGIS, S3 **tidak** dibangun (lihat Batasan di README). |
