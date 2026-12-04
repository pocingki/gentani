// Retensi data yang dapat dikonfigurasi + job purge dengan jejak audit. Nilai hari diisi OPERATOR (RETENTION_*_DAYS); kosong = tidak dihapus.
// Sistem TIDAK menetapkan masa retensi resmi; nilai yang dipakai harus disetujui pemilik program (lihat docs/DATA-PROTECTION-IMPLEMENTATION.md).
import type { Deps } from "./types";
import { q, tx } from "./db";
import { uuid } from "./crypto";
import { audit } from "./audit";
import { isEmergencyStopped } from "./emergency";
import { NOT_HELD, RETENTION_DECISION, approvedDays, effectiveDecision } from "./decisions";

/** Sumber berkas di luar lampiran aktivitas. Masa retensi HANYA dari keputusan pemilik program berstatus APPROVED di register (bukan env, tidak ada angka bawaan). */
export const FILE_SOURCES = {
  land_photo: { table: "land_photos", decision: RETENTION_DECISION.land_photo },
  consent_evidence: { table: "farmer_consent_evidence", decision: RETENTION_DECISION.consent_evidence },
  registration_document: { table: "youth_registration_documents", decision: RETENTION_DECISION.registration_document },
} as const;
export type FileSource = keyof typeof FILE_SOURCES;

/** Laporan "selesai" = keputusan tinjauan final atau diarsipkan, TANPA reward yang masih pending/on-hold dan tanpa banding terbuka. */
const TERMINAL_REPORT = `(r.review_status IN ('approved','rejected') OR r.status = 'archived')
  AND NOT EXISTS (SELECT 1 FROM reward_ledger l WHERE l.report_id = r.id AND l.approval_status IN ('pending','on-hold'))`;
const appealsTable = (d: Pick<Deps, "db">) => !!q.one(d.db, "SELECT 1 AS x FROM sqlite_master WHERE type='table' AND name='appeals'");
const noOpenAppeal = (d: Pick<Deps, "db">) => (appealsTable(d) ? " AND NOT EXISTS (SELECT 1 FROM appeals ap WHERE ap.report_id = r.id AND ap.status IN ('open','in-review'))" : "");

export type RetentionPlan = {
  policy: Deps["cfg"]["retentionDays"]; cutoffs: Record<string, string | null>;
  attachments: { id: string; reportId: string; storageKey: string }[]; aiResults: string[]; sessions: number; idempotencyKeys: number;
  files: { source: FileSource; id: string; storageKey: string }[];
  fileSources: Record<FileSource, { decision: string; decisionStatus: string; days: number | null; cutoff: string | null; candidates: number }>;
  notes: string[];
};
const cutoff = (now: Date, days: number | null) => (days === null ? null : new Date(now.getTime() - days * 86_400_000).toISOString());

export function planRetention(d: Pick<Deps, "db" | "cfg" | "now">): RetentionPlan {
  const p = d.cfg.retentionDays; const now = d.now(); const notes: string[] = [];
  // Produksi: masa retensi lampiran aktivitas dari env HARUS sama dengan keputusan DEC-07 yang APPROVED; bila tidak, lampiran tidak di-purge.
  let attDays = p.attachments;
  if (attDays !== null && d.cfg.env === "production") {
    const ok = approvedDays(d, RETENTION_DECISION.activity_attachment);
    if (ok !== attDays) { notes.push(`Lampiran aktivitas dilewati: RETENTION_ATTACHMENTS_DAYS=${attDays} tidak sesuai keputusan ${RETENTION_DECISION.activity_attachment} yang disetujui (${ok ?? "belum ada"}).`); attDays = null; }
  }
  const c = { attachments: cutoff(now, attDays), aiResults: cutoff(now, p.aiResults), sessions: cutoff(now, p.sessions), idempotency: cutoff(now, p.idempotency) };
  const attachments = c.attachments ? q.all<{ id: string; report_id: string; storage_key: string }>(d.db,
    `SELECT a.id, a.report_id, a.storage_key FROM activity_attachments a JOIN activity_reports r ON r.id = a.report_id
     WHERE a.purged_at IS NULL AND a.uploaded_at < ? AND r.updated_at < ? AND ${TERMINAL_REPORT}${noOpenAppeal(d)} AND ${NOT_HELD.activity_attachment.replace(/\bf\./g, "a.")} ORDER BY a.uploaded_at`, c.attachments, c.attachments)
    .map((a) => ({ id: a.id, reportId: a.report_id, storageKey: a.storage_key })) : [];
  const aiResults = c.aiResults ? q.all<{ id: string }>(d.db, `SELECT x.id FROM ai_results x JOIN activity_reports r ON r.id = x.report_id WHERE x.created_at < ? AND ${TERMINAL_REPORT}${noOpenAppeal(d)}`, c.aiResults).map((x) => x.id) : [];
  const sessions = c.sessions ? q.one<{ n: number }>(d.db, "SELECT COUNT(*) AS n FROM sessions WHERE expires_at < ? OR (revoked_at IS NOT NULL AND revoked_at < ?)", c.sessions, c.sessions)!.n : 0;
  const idempotencyKeys = c.idempotency ? q.one<{ n: number }>(d.db, "SELECT COUNT(*) AS n FROM idempotency_keys WHERE created_at < ?", c.idempotency)!.n : 0;
  const files: RetentionPlan["files"] = []; const fileSources = {} as RetentionPlan["fileSources"];
  for (const [src, def] of Object.entries(FILE_SOURCES) as [FileSource, (typeof FILE_SOURCES)[FileSource]][]) {
    const days = approvedDays(d, def.decision); const cut = cutoff(now, days);
    const rows = cut ? q.all<{ id: string; storage_key: string }>(d.db, `SELECT f.id, f.storage_key FROM ${def.table} f WHERE f.purged_at IS NULL AND f.uploaded_at < ? AND ${NOT_HELD[src]} ORDER BY f.uploaded_at`, cut) : [];
    for (const x of rows) files.push({ source: src, id: x.id, storageKey: x.storage_key });
    fileSources[src] = { decision: def.decision, decisionStatus: ((st) => st === "none" ? "belum-dicatat" : st)(effectiveDecision(d, def.decision).status), days, cutoff: cut, candidates: rows.length };
    if (days === null) notes.push(`${src}: tidak di-purge — keputusan ${def.decision} belum APPROVED.`);
  }
  return { policy: p, cutoffs: c, attachments, aiResults, sessions, idempotencyKeys, files, fileSources, notes };
}

export type RetentionResult = { runId: string; mode: "dry-run" | "execute"; plan: RetentionPlan; purged: { attachments: number; aiResults: number; sessions: number; idempotencyKeys: number; files: number }; fileDeleteErrors: string[] };

/**
 * Menjalankan retensi. Default DRY-RUN (hanya menghitung + mencatat). execute=true: berkas bukti dihapus dari penyimpanan (metadata + SHA-256 tetap,
 * ditandai purged_at), hasil AI/sesi/kunci idempotensi lama dihapus. Setiap run tercatat di retention_runs DAN di jejak audit (hanya ID & jumlah, tanpa isi).
 */
export async function runRetention(d: Deps, o: { execute: boolean; actor: string }): Promise<RetentionResult> {
  const plan = planRetention(d); const runId = uuid(); const mode = o.execute ? "execute" : "dry-run";
  q.run(d.db, "INSERT INTO retention_runs(id,started_at,mode,policy_json,actor) VALUES (?,?,?,?,?)", runId, d.now().toISOString(), mode, JSON.stringify({ policy: plan.policy, cutoffs: plan.cutoffs }), o.actor.slice(0, 80));
  const purged = { attachments: 0, aiResults: 0, sessions: 0, idempotencyKeys: 0, files: 0 }; const fileDeleteErrors: string[] = [];
  if (o.execute) {
    if (isEmergencyStopped(d.cfg, -1)) throw new Error("Retensi --execute ditolak: mode darurat aktif.");
    // Syarat DIPERIKSA ULANG di dalam transaksi (BEGIN IMMEDIATE) per baris: legal hold / banding / reward pending yang muncul
    // setelah rencana dibuat tetap dihormati. Objek berkas HANYA dihapus untuk baris yang benar-benar berubah menjadi purged.
    const purgedKeys: { label: string; key: string }[] = []; const purgedIds = { attachments: [] as string[], files: [] as string[] };
    tx(d.db, () => {
      const at = d.now().toISOString();
      const attStillEligible = `EXISTS (SELECT 1 FROM activity_reports r WHERE r.id = a.report_id AND ${TERMINAL_REPORT}${noOpenAppeal(d)}) AND ${NOT_HELD.activity_attachment.replace(/\bf\./g, "a.")}`;
      for (const x of plan.attachments) if (Number(q.run(d.db, `UPDATE activity_attachments AS a SET purged_at = ?, purge_run_id = ? WHERE a.id = ? AND a.purged_at IS NULL AND ${attStillEligible}`, at, runId, x.id).changes)) {
        purged.attachments++; purgedIds.attachments.push(x.id); purgedKeys.push({ label: x.id, key: x.storageKey });
      }
      for (const id of plan.aiResults) purged.aiResults += Number(q.run(d.db, "DELETE FROM ai_results WHERE id = ?", id).changes);
      if (plan.cutoffs.sessions) purged.sessions = Number(q.run(d.db, "DELETE FROM sessions WHERE expires_at < ? OR (revoked_at IS NOT NULL AND revoked_at < ?)", plan.cutoffs.sessions, plan.cutoffs.sessions).changes);
      for (const f of plan.files) if (Number(q.run(d.db, `UPDATE ${FILE_SOURCES[f.source].table} AS f SET purged_at = ? WHERE f.id = ? AND f.purged_at IS NULL AND ${NOT_HELD[f.source]}`, at, f.id).changes)) {
        purged.files++; purgedIds.files.push(`${f.source}:${f.id}`); purgedKeys.push({ label: `${f.source}:${f.id}`, key: f.storageKey });
      }
      if (plan.cutoffs.idempotency) purged.idempotencyKeys = Number(q.run(d.db, "DELETE FROM idempotency_keys WHERE created_at < ?", plan.cutoffs.idempotency).changes);
      // Audit di DALAM transaksi: bila audit gagal, seluruh purge metadata dibatalkan dan TIDAK ada berkas yang dihapus.
      audit(d.db, null, "retention.purge", "retention_run", runId, { actor: o.actor.slice(0, 80), policy: plan.policy, purged, attachmentIds: purgedIds.attachments, aiResultIds: plan.aiResults, fileIds: purgedIds.files,
        skippedSincePlan: plan.attachments.length + plan.files.length - purgedKeys.length }, d.now());
    });
    // Objek dihapus SETELAH metadata ditandai. Kegagalan dicatat; run berikutnya mencoba ulang semua objek yang metadatanya sudah purged.
    for (const k of purgedKeys) { try { await d.store.delete(k.key); } catch (e) { fileDeleteErrors.push(`${k.label}: ${(e as Error).message.slice(0, 120)}`); } }
    const done = new Set(purgedKeys.map((k) => k.key));
    for (const r of q.all<{ source: string; id: string; storage_key: string }>(d.db, "SELECT source, id, storage_key FROM stored_files WHERE purged_at IS NOT NULL")) {
      if (done.has(r.storage_key)) continue;
      try { await d.store.delete(r.storage_key); } catch (e) { fileDeleteErrors.push(`retry ${r.source}:${r.id}: ${(e as Error).message.slice(0, 120)}`); }
    }
    if (fileDeleteErrors.length) audit(d.db, null, "retention.file_delete_failed", "retention_run", runId, { errors: fileDeleteErrors }, d.now());
  } else {
    audit(d.db, null, "retention.dry_run", "retention_run", runId, { actor: o.actor.slice(0, 80), policy: plan.policy, wouldPurge: { attachments: plan.attachments.length, aiResults: plan.aiResults.length, sessions: plan.sessions, idempotencyKeys: plan.idempotencyKeys, files: plan.files.length } }, d.now());
  }
  const result: RetentionResult = { runId, mode, plan, purged, fileDeleteErrors };
  q.run(d.db, "UPDATE retention_runs SET finished_at = ?, result_json = ? WHERE id = ?", d.now().toISOString(), JSON.stringify({ purged, wouldPurge: { attachments: plan.attachments.length, aiResults: plan.aiResults.length, sessions: plan.sessions, idempotencyKeys: plan.idempotencyKeys, files: plan.files.length }, fileDeleteErrors }), runId);
  return result;
}

/**
 * Laporan inventaris retensi (READ-ONLY, tanpa purge): jumlah berkas per sumber per umur, status keputusan, legal hold,
 * dan — bila operator memberi `assume` — jumlah yang AKAN terdampak pada masa HIPOTETIS (ditandai jelas, tidak pernah dieksekusi).
 */
export function retentionReport(d: Pick<Deps, "db" | "cfg" | "now">, assume: Partial<Record<FileSource | "activity_attachment", number>> = {}) {
  const now = d.now(); const ageDays = (iso: string) => (now.getTime() - Date.parse(iso)) / 86_400_000;
  const buckets = (rows: { uploaded_at: string }[]) => { const b = { "<30": 0, "30-89": 0, "90-179": 0, "180-364": 0, ">=365": 0 }; for (const r of rows) { const a = ageDays(r.uploaded_at); b[a < 30 ? "<30" : a < 90 ? "30-89" : a < 180 ? "90-179" : a < 365 ? "180-364" : ">=365"]++; } return b; };
  const sources = { activity_attachment: { table: "activity_attachments", decision: RETENTION_DECISION.activity_attachment }, ...FILE_SOURCES } as Record<string, { table: string; decision: string }>;
  const out = Object.entries(sources).map(([src, def]) => {
    const live = q.all<{ id: string; uploaded_at: string }>(d.db, `SELECT f.id, f.uploaded_at FROM ${def.table} f WHERE f.purged_at IS NULL`);
    const held = q.one<{ n: number }>(d.db, `SELECT COUNT(*) AS n FROM ${def.table} f WHERE f.purged_at IS NULL AND NOT (${NOT_HELD[src as keyof typeof NOT_HELD]})`)!.n;
    const dec = effectiveDecision(d, def.decision); const days = approvedDays(d, def.decision); const hyp = assume[src as FileSource];
    const count = (n: number) => q.one<{ n: number }>(d.db, `SELECT COUNT(*) AS n FROM ${def.table} f WHERE f.purged_at IS NULL AND f.uploaded_at < ? AND ${NOT_HELD[src as keyof typeof NOT_HELD]}`, cutoff(now, n))!.n;
    return { source: src, decision: def.decision, decisionStatus: dec.status === "none" ? "belum-dicatat" : dec.status, approvedDays: days, liveFiles: live.length, underLegalHold: held, ageBuckets: buckets(live),
      wouldBeAffectedUnderApproved: days === null ? null : count(days),
      hypothetical: typeof hyp === "number" && hyp > 0 ? { days: hyp, label: "HIPOTETIS — bukan kebijakan; hanya untuk bahan keputusan pemilik program", wouldBeAffected: count(hyp) } : null,
      note: src === "activity_attachment" ? "Lampiran aktivitas juga mensyaratkan laporan final tanpa reward pending & tanpa banding terbuka." : "Dihitung sejak unggah; legal hold dikecualikan." };
  });
  return { generatedAt: now.toISOString(), readOnly: true, sources: out };
}
