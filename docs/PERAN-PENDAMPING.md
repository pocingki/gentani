# Panduan operasional — Pemuda Pendamping (Youth Companion)

**Yang dapat dilakukan:** mendaftarkan dan memperbarui petani dampingan; membuat, mengedit draf, melampirkan foto/dokumen, mengirim, dan mengoreksi laporan; melihat ledger reward milik sendiri dan dasbor operasi cakupan sendiri.
**Tidak dapat:** meninjau/menyetujui laporan atau reward (termasuk milik sendiri), melihat petani yang bukan dampingan, melihat antrean tinjauan atau jejak audit. Batas ini ditegakkan server, bukan hanya disembunyikan di menu.

## Alur kerja
1. Buat laporan; pilih petani dampingan, lahan, unit usaha, komoditas, siklus. Simpan sebagai draf kapan saja.
2. Lampirkan dokumentasi sesuai tipe aktivitas. Foto yang punya data lokasi membantu pemeriksaan, tetapi lokasi bukan bukti mutlak.
3. Kirim. Sistem menerbitkan nomor laporan, lalu menjalankan penilaian bukti dan (bila AI dikonfigurasi) analisis AI. Bila AI tidak tersedia, laporan tetap masuk dan ditinjau manual.
4. Bila reviewer meminta koreksi, ubah lewat fitur Koreksi dengan alasan. Versi lama tetap tersimpan; laporan terkirim tidak pernah dihapus.
5. Reward yang memenuhi aturan muncul di Ledger Reward sebagai "Menunggu" sampai reviewer memutuskan. Ini catatan, bukan pembayaran.

## Offline
Draf dapat disimpan di perangkat saat tidak ada sinyal dan dikirim ulang dengan kunci idempotensi yang sama (tanpa duplikat). **Pengiriman otomatis di latar belakang tidak ada** (tidak ada service worker): sinkronisasi berjalan saat aplikasi dibuka dan Anda menekan kirim/sinkronkan.
