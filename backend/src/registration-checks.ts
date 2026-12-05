// Pemeriksaan otomatis pendaftaran (keputusan pemilik program 2026-12-04) — TANPA AI, tidak ada data yang keluar dari server:
// aturan NIK & isian (src/features/ipit/registration-checks.ts), email bentrok, kualitas foto KTP/profil (image-quality.ts, dihitung dengan sharp),
// OCR lokal foto KTP (ocr.ts + ktp-text.ts: benar KTP? NIK sama dengan isian?), dan foto KTP yang dipakai ulang (sidik gambar).
// Berjalan langsung saat pendaftaran dikirim/diperbaiki dan saat admin memeriksa ulang.
// Hasil: reject (aturan pasti) / revise (minta perbaikan otomatis) / manual & pass (antrean admin). Tidak ada persetujuan otomatis.
import type { Deps } from "./types";
import { q, tx } from "./db";
import { uuid } from "./crypto";
import { audit } from "./audit";
import { conflict } from "./http";
import { require_, type User } from "./auth";
import { FINE_HASH_DUP_MAX, fineHash, grayForAnalysis, hamming } from "./images";
import { readKtp } from "./ocr";
import { ocrFindings } from "@/features/ipit/ktp-text";
import * as REG from "./registrations";
import { decideOutcome, deterministicFindings, imageFindings, OUTCOME_LABEL, type CheckFinding, type CheckOutcome } from "@/features/ipit/registration-checks";
import { ANALYSIS_LONG_SIDE, ktpQualityIssues, measureGray, profileQualityIssues, type ImageMetrics } from "@/features/ipit/image-quality";
import { DECISION_NOTE_MAX, type RevisableField } from "@/features/ipit/registration-review";

type Trigger = "submit" | "resubmit" | "recheck";
type CheckRow = { id: string; registration_id: string; revision: number; trigger: Trigger; outcome: CheckOutcome; applied: number; findings_json: string; skip_note: string | null; created_at: string };
/** Isi findings_json: temuan + nilai kualitas foto + ringkasan OCR. Tidak memuat data pribadi (NIK hasil OCR tidak disimpan). */
type OcrSummary = { ran: boolean; keywords: string[]; nikRead: boolean; nikMatch: boolean };
type Stored = { findings: CheckFinding[]; reason: string; fields: RevisableField[]; metrics: { idPhoto?: ImageMetrics; profilePhoto?: ImageMetrics }; ocr?: OcrSummary };

const autoRevisions = (d: Deps, regId: string) => q.one<{ n: number }>(d.db, "SELECT COUNT(*) AS n FROM youth_registration_decisions WHERE registration_id = ? AND action = 'revise' AND by_system = 1", regId)!.n;

function dataFindings(d: Deps, r: REG.Row, profile: REG.Profile): CheckFinding[] {
  const out: CheckFinding[] = [];
  const email = profile.email.trim().toLowerCase();
  if (q.one(d.db, "SELECT 1 FROM users WHERE email = ?", email))
    out.push({ code: "EMAIL_IN_USE", severity: "fix", source: "data", message: "Email ini sudah dipakai akun lain. Gunakan email Anda sendiri yang lain.", fields: ["email"] });
  else if (q.one(d.db, "SELECT 1 FROM youth_registrations WHERE email_hash = ? AND id <> ? AND status <> 'ditolak'", r.email_hash, r.id))
    out.push({ code: "EMAIL_DUPLICATE_REGISTRATION", severity: "review", source: "data", message: "Email yang sama dipakai pendaftaran lain (NIK berbeda); perlu dicek admin.", fields: [] });
  return out;
}

/** Kualitas foto aktif (KTP & profil). checked=false bila foto tidak dapat dianalisis (PDF lama, sharp tidak ada, berkas rusak). */
async function photoFindings(d: Deps, regId: string, nik: string): Promise<{ findings: CheckFinding[]; checked: boolean; metrics: Stored["metrics"]; ocr?: OcrSummary }> {
  const docs = REG.docsOf(d, regId); const findings: CheckFinding[] = []; const metrics: Stored["metrics"] = {}; let checked = true; let ocr: OcrSummary | undefined;
  for (const field of ["idPhoto", "profilePhoto"] as const) {
    const doc = docs.find((x) => x.doc_type === field);
    const label = field === "idPhoto" ? "Foto KTP" : "Foto profil";
    if (!doc) { checked = false; findings.push({ code: `${field.toUpperCase()}_MISSING`, severity: "review", source: "image", message: `${label} tidak ditemukan; perlu dicek admin.`, fields: [] }); continue; }
    const key = q.one<{ storage_key: string }>(d.db, "SELECT storage_key FROM youth_registration_documents WHERE id = ?", doc.id)!.storage_key;
    const data = await d.store.get(key);
    const g = data ? await grayForAnalysis(data, doc.mime, ANALYSIS_LONG_SIDE) : null;
    if (!g) {
      checked = false;
      findings.push({ code: `${field === "idPhoto" ? "KTP" : "PROFILE"}_NOT_ANALYZABLE`, severity: "review", source: "image", message: `${label} tidak dapat diperiksa otomatis${doc.mime === "application/pdf" ? " (berkas PDF)" : ""}; perlu dicek admin.`, fields: [] });
      continue;
    }
    const m = measureGray(g.gray, g.w, g.h, g.width, g.height); metrics[field] = m;
    const quality = field === "idPhoto" ? ktpQualityIssues(m) : profileQualityIssues(m);
    findings.push(...imageFindings(field, quality));
    if (field !== "idPhoto") continue;
    findings.push(...await duplicateFindings(d, regId, doc.id, data!, doc.mime));
    // OCR hanya bila foto cukup baik (foto buram/gelap sudah diminta ulang; membacanya hanya menghasilkan temuan ganda)
    if (quality.some((x) => x.severity === "fix")) continue;
    const t = await readKtp(data!);
    const of = ocrFindings(nik, t); findings.push(...of);
    ocr = { ran: !!t, keywords: t?.keywords ?? [], nikRead: !!t?.nikCandidates.length, nikMatch: of.some((x) => x.code === "KTP_NIK_MATCH") };
  }
  return { findings, checked, metrics, ocr };
}

/** Foto KTP yang sama (atau hampir sama) sudah dipakai pendaftaran lain → tandai ke admin (tidak menolak: bisa saja pendaftaran ulang orang yang sama). */
async function duplicateFindings(d: Deps, regId: string, docId: string, data: Buffer, mime: string): Promise<CheckFinding[]> {
  let h = q.one<{ phash: string | null }>(d.db, "SELECT phash FROM youth_registration_documents WHERE id = ?", docId)!.phash;
  if (!h) { h = await fineHash(data, mime); if (!h) return []; q.run(d.db, "UPDATE youth_registration_documents SET phash = ? WHERE id = ?", h, docId); }
  const others = q.all<{ phash: string; registration_number: string }>(d.db,
    "SELECT x.phash, r.registration_number FROM youth_registration_documents x JOIN youth_registrations r ON r.id = x.registration_id WHERE x.doc_type = 'idPhoto' AND x.registration_id <> ? AND x.phash IS NOT NULL AND x.replaced_at IS NULL AND x.purged_at IS NULL", regId);
  const same = [...new Set(others.filter((o) => hamming(o.phash, h) <= FINE_HASH_DUP_MAX).map((o) => o.registration_number))];
  return same.length ? [{ code: "KTP_DUPLICATE_IMAGE", severity: "review", source: "image", message: `Foto KTP sama/sangat mirip dengan foto KTP pada pendaftaran lain (${same.slice(0, 5).join(", ")}); perlu dicek admin.`, fields: [] }] : [];
}

/** Pemegang sewa job (registration-jobs.ts): hasil hanya ditulis bila sewa masih dipegang & proses tidak sedang dihentikan. */
export type JobGuard = { id: string; owner: string; aborted: () => boolean };
export class LeaseLost extends Error { constructor(m = "sewa job pemeriksaan tidak lagi dipegang worker ini") { super(m); this.name = "LeaseLost"; } }

/**
 * Pemeriksaan otomatis satu putaran. Dipanggil worker job (kirim/perbaikan; lihat registration-jobs.ts) dan admin (recheck).
 * Hasil reject/revise langsung diterapkan sebagai keputusan sistem; pass/manual → admin diberi tahu. Mengembalikan id putaran,
 * atau null bila pendaftaran tidak lagi menunggu verifikasi pada putaran yang diharapkan (hasil lama tidak pernah diterapkan).
 * Dengan `job`: catatan pemeriksaan, penerapan hasil, dan status job "completed" ditulis dalam SATU transaksi, hanya bila sewa job
 * masih dipegang worker ini — tidak ada penerapan ganda walau job diambil ulang worker lain.
 */
export async function startRegistrationCheck(d: Deps, regId: string, trigger: Trigger, opts: { revision?: number; job?: JobGuard } = {}): Promise<string | null> {
  const r0 = q.one<REG.Row>(d.db, "SELECT * FROM youth_registrations WHERE id = ?", regId);
  if (!r0 || r0.status !== "menunggu-verifikasi") return null;
  if (opts.revision !== undefined && r0.revision_count !== opts.revision) return null;
  const revision = opts.revision ?? r0.revision_count;
  const photos = await photoFindings(d, r0.id, REG.nikOf(d, r0)); // async (dekode gambar + OCR) — status dicek ulang saat diterapkan
  if (opts.job?.aborted()) throw new LeaseLost("pemeriksaan dihentikan (shutdown); job tetap tersimpan untuk dilanjutkan");
  const r = q.one<REG.Row>(d.db, "SELECT * FROM youth_registrations WHERE id = ?", regId)!;
  const profile = REG.profileOf(d, r); const nik = REG.nikOf(d, r);
  const findings = [...deterministicFindings(nik, profile), ...dataFindings(d, r, profile), ...photos.findings];
  const res = decideOutcome(findings, { imageChecked: photos.checked, autoRevisions: autoRevisions(d, r.id) });
  const id = uuid();
  const stored: Stored = { findings, reason: res.reason, fields: res.fields, metrics: photos.metrics, ...(photos.ocr ? { ocr: photos.ocr } : {}) };
  tx(d.db, () => {
    const job = opts.job;
    if (job && !q.one(d.db, "SELECT 1 FROM registration_check_jobs WHERE id = ? AND status = 'processing' AND lease_owner = ?", job.id, job.owner)) throw new LeaseLost();
    q.run(d.db, "INSERT INTO registration_checks(id,registration_id,revision,trigger,outcome,applied,findings_json,created_at) VALUES (?,?,?,?,?,0,?,?)",
      id, r.id, revision, trigger, res.outcome, JSON.stringify(stored), d.now().toISOString());
    audit(d.db, null, "registration.check", "registration", r.id, { checkId: id, trigger, outcome: res.outcome, codes: findings.filter((f) => f.severity !== "ok").map((f) => f.code), ...(job ? { jobId: job.id } : {}) }, d.now());
    applyOutcome(d, id, r.id, revision, res, trigger);
    if (job) q.run(d.db, "UPDATE registration_check_jobs SET status = 'completed', check_id = ?, lease_owner = NULL, lease_until = NULL, last_error = NULL, finished_at = ? WHERE id = ?", id, d.now().toISOString(), job.id);
  });
  return id;
}

const PUBLIC_REVISE_HEAD = "Hasil verifikasi menemukan data yang perlu diperbaiki:";
const clip = (s: string) => (s.length > DECISION_NOTE_MAX ? s.slice(0, DECISION_NOTE_MAX - 1) + "…" : s);

/** Menerapkan hasil bila pendaftaran masih pada status & putaran yang sama. Keputusan sistem dicatat (by_system=1, actor NULL) + audit. */
function applyOutcome(d: Deps, checkId: string, regId: string, revision: number, res: { outcome: CheckOutcome; fields: RevisableField[]; reason: string }, trigger: Trigger) {
  tx(d.db, () => {
    const r = q.one<REG.Row>(d.db, "SELECT * FROM youth_registrations WHERE id = ?", regId)!;
    if (r.status !== "menunggu-verifikasi" || r.revision_count !== revision) {
      q.run(d.db, "UPDATE registration_checks SET applied = 0, skip_note = ? WHERE id = ?", "Status pendaftaran berubah sebelum hasil diterapkan; hasil tidak dipakai.", checkId);
      return;
    }
    const at = d.now().toISOString();
    if (res.outcome === "reject" || res.outcome === "revise") {
      const to = res.outcome === "reject" ? "ditolak" : "perlu-perbaikan";
      const note = clip(res.outcome === "reject"
        ? `Pendaftaran ditolak karena data tidak memenuhi ketentuan. ${res.reason} Jika Anda yakin data Anda benar, hubungi admin GENTANI dengan menyebutkan nomor pendaftaran.`
        : `${PUBLIC_REVISE_HEAD}\n${res.reason.split("\n").map((l) => `• ${l}`).join("\n")}`);
      q.run(d.db, "UPDATE youth_registrations SET status = ?, public_note = ?, revision_fields_json = ?, decided_by = NULL, decided_at = ?, updated_at = ? WHERE id = ?",
        to, note, res.outcome === "revise" ? JSON.stringify(res.fields) : null, at, at, r.id);
      q.run(d.db, "INSERT INTO youth_registration_decisions(id,registration_id,action,from_status,to_status,note,fields_json,actor_id,created_at,by_system) VALUES (?,?,?,?,?,?,?,NULL,?,1)",
        uuid(), r.id, res.outcome, r.status, to, note, res.fields.length ? JSON.stringify(res.fields) : null, at);
      audit(d.db, null, `registration.auto_${res.outcome}`, "registration", r.id, { checkId, fields: res.fields }, d.now());
    } else {
      const kind = trigger === "resubmit" ? "registration.resubmitted" : trigger === "recheck" ? "registration.checked" : "registration.submitted";
      const title = trigger === "resubmit" ? "Perbaikan pendaftaran masuk" : trigger === "recheck" ? "Pemeriksaan ulang selesai" : "Pendaftaran pemuda baru";
      REG.notifyReviewers(d, r.id, r.province, kind, title, `${r.full_name} (${r.registration_number}) menunggu verifikasi. ${OUTCOME_LABEL[res.outcome]}.`);
    }
    q.run(d.db, "UPDATE registration_checks SET applied = 1 WHERE id = ?", checkId);
  });
}

/** Ringkasan putaran terakhir untuk admin. */
export function latestCheck(d: Deps, regId: string) {
  const c = q.one<CheckRow>(d.db, "SELECT * FROM registration_checks WHERE registration_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1", regId);
  if (!c) return null;
  const s = JSON.parse(c.findings_json) as Stored;
  return { id: c.id, trigger: c.trigger, outcome: c.outcome, applied: !!c.applied, findings: s.findings, reason: s.reason, metrics: s.metrics, ocr: s.ocr ?? null, note: c.skip_note, createdAt: c.created_at };
}
export const latestOutcomeSql = "(SELECT c.outcome FROM registration_checks c WHERE c.registration_id = youth_registrations.id ORDER BY c.created_at DESC, c.rowid DESC LIMIT 1)";

/** POST /ipit/registrations/:id/recheck — admin menjalankan ulang pemeriksaan (mis. setelah ambang diubah). */
export async function recheckRegistration(d: Deps, user: User | null, id: string) {
  const u = require_(user, "registration:review");
  const r = REG.getScoped(d, u, id);
  if (r.status !== "menunggu-verifikasi") throw conflict("NOT_CHECKABLE", "Pemeriksaan ulang hanya untuk pendaftaran yang menunggu verifikasi.");
  // Job otomatis putaran ini masih antre/berjalan → jangan jalankan OCR kedua (hasil ganda); tunggu hasilnya.
  if (q.one(d.db, "SELECT 1 FROM registration_check_jobs WHERE registration_id = ? AND revision = ? AND status IN ('pending','processing')", r.id, r.revision_count))
    throw conflict("CHECK_IN_PROGRESS", "Pemeriksaan otomatis untuk putaran ini masih berjalan. Tunggu hasilnya sebelum memeriksa ulang.");
  const checkId = await startRegistrationCheck(d, r.id, "recheck");
  if (!checkId) throw conflict("NOT_CHECKABLE", "Pendaftaran tidak dapat diperiksa ulang.");
  // Job otomatis yang gagal permanen untuk putaran ini dianggap tertangani oleh pemeriksaan ulang admin.
  const resolved = q.run(d.db, "UPDATE registration_check_jobs SET status = 'completed', check_id = ?, finished_at = ?, last_error = COALESCE(last_error, '') || ' [ditangani: Periksa ulang admin]' WHERE registration_id = ? AND revision = ? AND status = 'failed'", checkId, d.now().toISOString(), r.id, r.revision_count).changes;
  audit(d.db, u, "registration.recheck", "registration", r.id, { checkId, ...(resolved ? { resolvedFailedJob: true } : {}) }, d.now());
  return latestCheck(d, r.id);
}
