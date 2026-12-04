# AI EVALUATION — IPIT AI Field Operations MVP

## Pernyataan kejujuran (baca dulu)
- **Tidak ada pengujian dengan model nyata.** `OPENAI_API_KEY` tidak tersedia; langkah live dilewati: `LIVE API TEST: SKIPPED`.
- Semua hasil "lulus" di bawah berasal dari **transport palsu** (provider OpenAI nyata, tetapi respons HTTP dibuat oleh harness). Itu menguji **ketahanan dan invarian keselamatan pipeline**, **bukan kualitas, akurasi, presisi, atau recall model**.
- **Tidak ada angka akurasi/presisi/recall** dalam dokumen ini dan tidak boleh dikutip dari sini. Harness menolak menghitungnya kecuali ada sampel berlabel manusia.
- Perilaku skema strict OpenAI belum diverifikasi live (lihat §4).

## 1. Harness: `backend/scripts/evaluate-ai.ts`
```
cd backend
npm run eval:ai                       # transport palsu + dataset contoh; live SKIPPED tanpa kunci
npm run eval:ai -- --dataset eval/punya-saya.json --out eval/results/hasil.json
OPENAI_API_KEY=... AI_MODEL_REPORT=... AI_MODEL_PHOTO=... AI_MODEL_CONSISTENCY=... AI_MODEL_REWARD=... npm run eval:ai -- --live
```
Tiga bagian: (1) suite transport palsu, (2) pipeline bukti non-LLM atas dataset (deterministik), (3) live (hanya `--live` + kunci + `AI_MODEL_*`). Kunci tidak pernah dicetak/ditulis; keluaran JSON diperiksa tes agar tidak memuat kunci. Dicakup tes `eval-harness.test.ts`.

## 2. Suite transport palsu — hasil (13/13 lulus pada run terakhir)
Invarian yang diperiksa pada **setiap** skenario: laporan tetap tersimpan dan berstatus `submitted`; `reviewStatus` tetap `pending` (AI tidak memutuskan); **tidak ada entri ledger** tanpa keputusan manusia; penilaian bukti non-LLM tetap dibuat; bila AI gagal, bendera `AI_UNAVAILABLE` ditambahkan.

| Skenario | Cakupan brief | Hasil yang diharapkan & lulus |
|---|---|---|
| respons valid | pemahaman laporan | job `succeeded` |
| JSON model rusak / badan bukan JSON | malformed response | job `failed`, galat JSON, tanpa efek keputusan |
| properti ekstra (mis. `amountIdr`) / tipe-enum salah | structured-output failure | ditolak validator lokal |
| penolakan model (refusal) | — | `failed` "menolak" |
| timeout (AbortError) | timeout | `failed`, diulang ≥2× |
| 429 sekali lalu OK; 429 terus; Retry-After | 429 | pulih / `failed` setelah ≥3 percobaan |
| 5xx terus-menerus | 5xx | `failed` setelah ≥3 percobaan |
| 401 | — | `failed` tanpa diulang |
| galat jaringan | — | `failed`, diulang |
| tanpa kunci | tidak terkonfigurasi | job tidak tersedia, pipeline non-LLM tetap jalan |

## 3. Cakupan topik brief
| Topik brief | Diuji di | Status |
|---|---|---|
| Pemahaman laporan, klasifikasi, foto, konsistensi | skema & agen diuji dengan `ScriptedProvider` di `ai.test.ts`; **kualitas jawaban model nyata tidak diuji** | struktur: ya; kualitas: **tidak** |
| Bukti duplikat (foto dipakai ulang), GPS/waktu | `evidence.test.ts`, `validation.test.ts`, dataset S-002/S-004 (deterministik, non-LLM) | ya (non-LLM) |
| Confidence, ambiguitas | confidence disimpan terpisah dari skor; sampel S-006 sengaja ambigu tanpa label | struktur ya; **kalibrasi confidence tidak diukur** |
| Prompt injection dalam teks laporan | sampel S-005 (dataset); AI dipaksa mengeluarkan skema tanpa field keputusan/jumlah | perlindungan struktural diuji; **ketahanan model live tidak diuji** |
| Malformed/timeout/429/5xx/skema | §2 | ya |

## 4. Temuan: `maxLength` dan skema strict OpenAI
Dokumentasi structured outputs OpenAI (dibaca dari developers.openai.com) tidak mencantumkan `maxLength` di antara kata kunci string yang didukung mode strict. Skema kita memakainya. Perbaikan: `strictSchema()` membuang `maxLength` dari skema yang **dikirim**; validasi lokal tetap menolak keluaran yang terlalu panjang (tes di `ai.test.ts`). **Belum diverifikasi terhadap API nyata** — jalankan `--live` sekali sebelum pilot.

## 5. Format dataset untuk reviewer manusia
`backend/eval/dataset.example.json` (format `ipit-ai-eval/1`; **seluruh isi sintetis dan fiktif**). Kolom per sampel: `sampleId`, `reportText`, `evidenceRefs`, `expectedClassification`, `expectedRiskCategory` (`low|medium|high`), `humanReviewedOutcome`, `aiOutput`, `aiConfidence`, `humanReviewerNotes`, serta `labelSource` (`human` | `fixture-author`) dan `synthetic`.
- Metrik deskriptif **hanya** dihitung dari `labelSource:"human"`, selalu dengan N, dan diberi catatan bila N<30. Tanpa sampel manusia keluarannya: `Akurasi: TIDAK DIHITUNG`.
- Jangan memasukkan data petani nyata tanpa dasar persetujuan/otorisasi program.
- `aiOutput`/`aiConfidence` diisi dari hasil `--live` atau manual oleh reviewer.

## 6. Hasil dataset contoh (BUKAN metrik akurasi)
Pipeline non-LLM, tanpa AI (`AI_UNAVAILABLE` ada di semua sampel karena tidak ada provider):

| Sampel | Skor bukti | Skor risiko | Bendera |
|---|---|---|---|
| S-001 | 88 | 3 (low) | — |
| S-002 | 72 | 33 (medium) | REUSED_PHOTO |
| S-003 | 71 | 6 (low) | MISSING_LOCATION |
| S-004 | 74 | 18 (low) | SUSPICIOUS_LOCATION |
| S-005 | 88 | 3 (low) | — |
| S-006 | 88 | 3 (low) | — |

Label pembuat fixture berbeda dari hasil pada S-002 (diharapkan *high*), S-003 dan S-004 (diharapkan *medium*). Karena label itu bukan penilaian manusia, ini **bukan** angka kesalahan; ini menandakan ambang `EVIDENCE_CONFIG` belum dikalibrasi dan perlu ditinjau reviewer manusia pada data nyata.

## 7. Yang harus dilakukan sebelum mengandalkan AI
1. Jalankan `--live` dengan kunci dan model yang disetujui; periksa kecocokan skema strict.
2. Kumpulkan ≥30 (disarankan jauh lebih banyak) sampel berlabel manusia dengan izin sah; hitung kesesuaian per kategori.
3. Kalibrasi ambang bukti bersama reviewer; dokumentasikan perubahan.
4. Tinjau kebijakan pengiriman data ke penyedia model (privasi foto/teks petani) sebelum mengaktifkan provider eksternal.
