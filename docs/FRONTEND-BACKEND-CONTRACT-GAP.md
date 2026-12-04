# Celah Kontrak Frontend ↔ Backend

> **SUPERSEDED (2026-12-03, fase Integration Closure):** seluruh celah di bawah telah diaudit dan diputuskan — lihat `docs/FRONTEND-BACKEND-INTEGRATION-MATRIX.md` (keputusan per endpoint) dan `docs/FRONTEND-BACKEND-INTEGRATION-REPORT.md` (hasil uji, gate). `npm run contract:check` kini: 48/48 terlayani. Dokumen ini dipertahankan sebagai catatan historis.

Dihasilkan dari `npm run contract:check` (`scripts/contract-gap.mjs`, analisis statis) pada 2026-12-03.

**Ringkasan: 49 path unik dipanggil frontend · 23 dilayani backend · 26 TIDAK dilayani.**

Dampak: dengan `NEXT_PUBLIC_IPIT_API_URL` terisi (mode live), layar yang memanggil path di bawah ini akan gagal/menampilkan galat. Mode demo (tanpa API) tidak terdampak, tetapi tidak menyimpan data. Sesuai batasan fase ini (*tidak membangun fitur bisnis baru*), endpoint ini **tidak** diimplementasikan; ini adalah **blocker operasional inti** untuk pilot lapangan berbasis UI.

Catatan: backend memiliki fungsi sebagian dengan bentuk berbeda (mis. `GET /ipit/farmers` vs `POST /ipit/farmers/search`, `POST /ipit/farmers/{id}/reveal-nik` vs `/nik-reveal`, `GET /ipit/farmers/{id}/history` vs `/audit`, data induk lahan/unit lewat `/ipit/farmers/{id}/master`). Penyelarasan perlu keputusan arsitektur: adaptor di frontend atau endpoint baru di backend.

## Pendaftaran pemuda (Phase 02) — 2

| Metode | Path | Pemanggil |
|---|---|---|
| GET | `/ipit/applications/me` | `src/services/ipit/application.service.ts` |
| POST | `/ipit/registrations` | `src/services/ipit/registration.service.ts` |

## Unit usaha (Phase 03D) — 3

| Metode | Path | Pemanggil |
|---|---|---|
| POST | `/ipit/business-units` | `src/services/ipit/business/business.service.ts` |
| POST | `/ipit/business-units/search` | `src/services/ipit/business/business.service.ts` |
| GET | `/ipit/business-units/{x}` | `src/services/ipit/business/business.service.ts` |

## Data petani (Phase 03B) — 7

| Metode | Path | Pemanggil |
|---|---|---|
| GET | `/ipit/companions/me/capacity` | `src/services/ipit/farmers/farmer.service.ts` |
| POST | `/ipit/companions/me/capacity-requests` | `src/services/ipit/farmers/farmer.service.ts` |
| POST | `/ipit/farmers/duplicate-check` | `src/services/ipit/farmers/farmer.service.ts` |
| POST | `/ipit/farmers/search` | `src/services/ipit/farmers/farmer.service.ts` |
| GET | `/ipit/farmers/{x}/audit` | `src/services/ipit/farmers/farmer.service.ts` |
| POST | `/ipit/farmers/{x}/consent-evidence` | `src/services/ipit/farmers/farmer.service.ts` |
| POST | `/ipit/farmers/{x}/nik-reveal` | `src/services/ipit/farmers/farmer.service.ts` |

## Dashboard (Phase 03A) — 2

| Metode | Path | Pemanggil |
|---|---|---|
| GET | `/ipit/dashboard/overview` | `src/services/ipit/dashboard/dashboard.service.ts` |
| GET | `/ipit/notifications/unread-count` | `src/services/ipit/dashboard/dashboard.service.ts` |

## Pemetaan lahan (Phase 03C) — 12

| Metode | Path | Pemanggil |
|---|---|---|
| POST | `/ipit/land` | `src/services/ipit/land/land.service.ts` |
| POST | `/ipit/land/search` | `src/services/ipit/land/land.service.ts` |
| POST | `/ipit/land/validate-geometry` | `src/services/ipit/land/land.service.ts` |
| GET, PATCH | `/ipit/land/{x}` | `src/services/ipit/land/land.service.ts` |
| GET | `/ipit/land/{x}/geometry-history` | `src/services/ipit/land/land.service.ts` |
| POST | `/ipit/land/{x}/overlap-check` | `src/services/ipit/land/land.service.ts` |
| GET | `/ipit/land/{x}/photos` | `src/services/ipit/land/land.service.ts` |
| POST | `/ipit/land/{x}/review` | `src/services/ipit/land/land.service.ts` |
| PUT | `/ipit/land/{x}/survey-draft` | `src/services/ipit/land/land.service.ts` |
| POST | `/ipit/land/{x}/survey/start` | `src/services/ipit/land/land.service.ts` |
| POST | `/ipit/land/{x}/survey/submit` | `src/services/ipit/land/land.service.ts` |
| POST | `/ipit/land/{x}/verification-requests` | `src/services/ipit/land/land.service.ts` |

## Yang SUDAH selaras (diverifikasi E2E live)
Login/logout/sesi (`tests/e2e-live/auth.spec.ts`, 6/6, desktop+mobile). Path lain yang tercatat "dilayani" hanya cocok secara statis (path), **bukan** diverifikasi bentuk payload/respons-nya.
