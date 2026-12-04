# Panduan operasional — Reviewer

**Yang dapat dilakukan:** membuka Antrean Tinjauan (cakupan provinsi Anda), memeriksa bukti, penilaian, panel AI, kelayakan reward; memutuskan laporan (setujui / minta koreksi / eskalasi / tolak) dan reward (setujui / tahan / tolak); mengulang tugas AI yang gagal; memverifikasi data petani.
**Batas:** tidak dapat meninjau laporan sendiri; laporan yang dieskalasi hanya diputuskan Admin Provinsi/Super Admin; persetujuan reward di atas batas nominal Anda (`reviewLimitIdr`) ditolak server; reward hanya dapat disetujui bila laporannya sudah disetujui.

## Cara membaca halaman detail
- **Skor Bukti, Skor Risiko, Keyakinan AI, Kelayakan Reward adalah empat nilai terpisah.** Tidak ada yang memutuskan reward sendirian; Anda yang memutuskan.
- **Bendera** menjelaskan *mengapa* sebuah laporan perlu diperiksa (mis. foto sama dengan laporan lain, lokasi jauh dari lahan, dokumentasi kurang). Kata "perlu verifikasi" berarti pemeriksaan manusia, bukan tuduhan.
- **Panel AI** memisahkan: objek terlihat, interpretasi AI, klaim pendamping, dan hal yang tidak diketahui. Foto tidak membuktikan aktivitas terjadi. Bila AI tidak tersedia, halaman menyatakannya dan Anda meninjau manual.
- Laporan berisiko tinggi otomatis menghasilkan reward berstatus **Ditahan** sampai Anda memutuskan.
- Setiap keputusan wajib beralasan (min. 5 karakter) dan tercatat: siapa, kapan, status sebelum/sesudah.
