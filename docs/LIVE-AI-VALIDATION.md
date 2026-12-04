# LIVE AI VALIDATION

> **Diperbarui 2026-12-03:** isi dokumen ini dapat sudah usang. Status terkini ada di [`PILOT-BLOCKER-CLOSURE-REPORT.md`](PILOT-BLOCKER-CLOSURE-REPORT.md).

## Status LIVE AI: **SKIPPED** — AI live TIDAK tervalidasi
`OPENAI_API_KEY` dan `AI_MODEL_*` tidak tersedia di lingkungan ini (dan jaringan keluar diblokir). Harness mencetak: `LIVE API TEST: SKIPPED (tanpa --live)`. Tidak ada model yang dipanggil, tidak ada nama model, latensi, token, atau akurasi yang dicatat — dan tidak ada yang boleh dikutip dari dokumen ini.

## Butir brief dan statusnya
| Butir | Status | Bukti/alasan |
|---|---|---|
| Structured output diterima dari model nyata | **TIDAK DIUJI** | butuh kunci |
| Output valid terhadap skema (termasuk skema strict tanpa `maxLength`) | **TIDAK DIUJI live**; validasi lokal & `strictSchema()` diuji dengan transport palsu | `ai.test.ts` |
| Timeout & error handling | diuji **transport palsu** (bukan jaringan nyata) | harness 13/13 |
| AI tidak mengubah status laporan menjadi approved | diuji (transport palsu + ScriptedProvider): `reviewStatus` tetap `pending` | harness, `validation.test.ts` |
| AI tidak membuat ledger reward | diuji: ledger kosong tanpa keputusan manusia | harness, `validation.test.ts` |
| Payload tidak berisi NIK | diuji pada payload yang **dibangun** untuk provider (NIK/telepon/email/nama petani tidak muncul; EXIF/GPS dibuang) | `ai.test.ts` "privasi…". Bukan pemeriksaan pada lalu lintas jaringan nyata |
| Catat model, waktu, hasil, error tanpa menyimpan secret | mode `--live` mencatat model, waktu, status job, galat, token; kunci tidak pernah dicetak/ditulis (diuji pada keluaran skip) | **belum pernah dieksekusi** |

## Cara menjalankan (lingkungan dengan kunci yang sah dan disetujui)
```
cd backend
OPENAI_API_KEY=... AI_MODEL_REPORT=... AI_MODEL_PHOTO=... AI_MODEL_CONSISTENCY=... AI_MODEL_REWARD=... \
  npm run eval:ai -- --live --out eval/results/live-$(date +%F).json
```
Gunakan data **sintetis** (`eval/dataset.example.json`). Untuk gambar: `AI_SEND_IMAGES` mengatur apakah foto dikirim; foto sintetis blok warna bukan foto lapangan, sehingga hasil deskripsi foto tidak mewakili kualitas pada foto nyata. Setelah run, lampirkan JSON hasil dan perbarui dokumen ini dengan nilai nyata. Jika skema strict ditolak API (mis. kata kunci tidak didukung), catat galat apa adanya dan perbaiki `strictSchema()`.

## Risiko yang tetap
Perilaku skema strict OpenAI, format respons, penanganan `refusal`, dan kuota/429 pada model nyata belum diverifikasi; hanya divalidasi terhadap model transport palsu yang dibuat sesuai dokumentasi yang dibaca.
