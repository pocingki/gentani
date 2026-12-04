// PHASE 4 — Workflow benchmark berlabel MANUSIA.
// Alur: impor laporan → label primer (reviewer A) → verifikasi sekunder independen (reviewer B, buta terhadap label A dan keluaran sistem)
// → adjudikasi bila berbeda (Admin Provinsi/Super Admin, bukan A/B) → bekukan (hash isi) → versi baru = salinan → evaluasi (metrik + matriks kebingungan).
// Dataset "synthetic" HANYA uji teknis; hanya dataset "field" yang dibekukan dengan label manusia yang dapat dipakai sebagai validasi lapangan.
// Tidak ada angka yang dihasilkan tanpa data: metrik dihitung dari label tersimpan dan selalu disertai N serta label validitas.
import { createHash } from "node:crypto";
import type { Deps } from "./types";
import { q, tx } from "./db";
import { uuid } from "./crypto";
import { audit } from "./audit";
import { bad, conflict, forbidden, notFound } from "./http";
import { require_, type User } from "./auth";
import { roleRank } from "./reward";
import { assertReviewScope, getRow } from "./activity";
import { latestAssessment } from "./evidence";

export const LEVELS = ["low", "medium", "high"] as const; type Level = (typeof LEVELS)[number];
type DsRow = { id: string; name: string; version: number; source: "synthetic" | "field"; status: "draft" | "frozen"; parent_id: string | null; notes: string | null; content_hash: string | null; created_by: string; created_at: string; frozen_by: string | null; frozen_at: string | null };
type ItemRow = { id: string; dataset_id: string; report_id: string; report_version: number; system_json: string; created_at: string };
type LabelRow = { id: string; item_id: string; round: "primary" | "secondary" | "adjudication"; reviewer_id: string; risk_level: Level; evidence_sufficient: number; notes: string | null; created_at: string };
const getDs = (d: Pick<Deps, "db">, id: string) => { const r = q.one<DsRow>(d.db, "SELECT * FROM benchmark_datasets WHERE id = ?", id); if (!r) throw notFound("Dataset"); return r; };
const labelsOf = (d: Pick<Deps, "db">, itemId: string) => q.all<LabelRow>(d.db, "SELECT * FROM benchmark_labels WHERE item_id = ? ORDER BY created_at", itemId);
const manage = (u: User | null) => { const x = require_(u, "review:report"); if (x.role !== "super_admin") throw forbidden("Hanya Super Admin yang mengelola dataset benchmark."); return x; };

/** Label final: sepakat primer+sekunder → itu; berbeda → adjudikasi (bila ada); selain itu belum final. */
export function finalLabel(ls: LabelRow[]): { state: "unlabeled" | "needs-secondary" | "agreed" | "needs-adjudication" | "adjudicated"; risk: Level | null; evidenceSufficient: boolean | null } {
  const p = ls.find((l) => l.round === "primary"), s = ls.find((l) => l.round === "secondary"), a = ls.find((l) => l.round === "adjudication");
  if (!p) return { state: "unlabeled", risk: null, evidenceSufficient: null };
  if (!s) return { state: "needs-secondary", risk: null, evidenceSufficient: null };
  if (p.risk_level === s.risk_level && p.evidence_sufficient === s.evidence_sufficient) return { state: "agreed", risk: p.risk_level, evidenceSufficient: !!p.evidence_sufficient };
  if (!a) return { state: "needs-adjudication", risk: null, evidenceSufficient: null };
  return { state: "adjudicated", risk: a.risk_level, evidenceSufficient: !!a.evidence_sufficient };
}
const systemSnapshot = (d: Deps, reportId: string) => {
  const a = latestAssessment(d, reportId);
  const adv = q.one<{ output_json: string; model: string }>(d.db, "SELECT output_json, model FROM ai_results WHERE report_id = ? AND kind = 'reward' ORDER BY created_at DESC", reportId);
  return { riskLevel: a?.riskLevel ?? null, riskScore: a?.riskScore ?? null, evidenceScore: a?.evidenceScore ?? null, flags: a?.flags.map((f) => f.code) ?? [], aiRecommendation: adv ? (JSON.parse(adv.output_json) as { recommendation?: string }).recommendation ?? null : null, aiModel: adv?.model ?? null };
};

/** Impor: membuat dataset draft dari laporan yang sudah dinilai sistem. `source` dinyatakan pengimpor dan dicatat di audit. */
export function createDataset(d: Deps, user: User | null, b: Record<string, unknown>) {
  const u = manage(user); const name = typeof b.name === "string" ? b.name.trim() : "";
  if (!/^[a-z0-9][a-z0-9-]{2,60}$/.test(name)) throw bad("Nama dataset tidak valid.", { name: "Huruf kecil, angka, tanda hubung." });
  if (!["synthetic", "field"].includes(b.source as string)) throw bad("Sumber wajib.", { source: "synthetic | field" });
  const ids = b.reportIds; if (!Array.isArray(ids) || ids.length === 0 || ids.length > 5000 || !ids.every((x) => typeof x === "string")) throw bad("Daftar laporan wajib.", { reportIds: "1–5000 ID laporan." });
  if (q.one(d.db, "SELECT 1 AS x FROM benchmark_datasets WHERE name = ?", name)) throw conflict("DATASET_EXISTS", "Nama dataset sudah dipakai; gunakan versi baru.");
  for (const id of ids as string[]) { const r = getRow(d, id); if (!r) throw notFound(`Laporan ${id}`); if (!latestAssessment(d, id)) throw conflict("NOT_ASSESSED", `Laporan ${id} belum dinilai sistem.`); }
  const dsId = uuid(); const now = d.now().toISOString();
  tx(d.db, () => {
    q.run(d.db, "INSERT INTO benchmark_datasets(id,name,version,source,status,notes,created_by,created_at) VALUES (?,?,1,?,'draft',?,?,?)", dsId, name, b.source, typeof b.notes === "string" ? b.notes.slice(0, 1000) : null, u.id, now);
    for (const id of new Set(ids as string[])) q.run(d.db, "INSERT INTO benchmark_items(id,dataset_id,report_id,report_version,system_json,created_at) VALUES (?,?,?,?,?,?)", uuid(), dsId, id, getRow(d, id)!.version, JSON.stringify(systemSnapshot(d, id)), now);
    audit(d.db, u, "benchmark.import", "benchmark_dataset", dsId, { name, source: b.source, items: new Set(ids as string[]).size }, d.now());
  });
  return datasetView(d, dsId);
}
export function datasetView(d: Pick<Deps, "db">, id: string) {
  const ds = getDs(d, id); const items = q.all<ItemRow>(d.db, "SELECT * FROM benchmark_items WHERE dataset_id = ?", id);
  const states: Record<string, number> = {}; for (const it of items) { const s = finalLabel(labelsOf(d, it.id)).state; states[s] = (states[s] ?? 0) + 1; }
  return { id: ds.id, name: ds.name, version: ds.version, source: ds.source, validity: ds.source === "synthetic" ? "UJI TEKNIS SAJA — data sintetis, bukan validasi lapangan" : "Data lapangan — validitas bergantung pada label manusia & ukuran sampel", status: ds.status, parentId: ds.parent_id, notes: ds.notes, contentHash: ds.content_hash, createdAt: ds.created_at, frozenAt: ds.frozen_at, items: items.length, labelStates: states };
}
export function listDatasets(d: Deps, user: User | null) { require_(user, "review:report"); return { items: q.all<{ id: string }>(d.db, "SELECT id FROM benchmark_datasets ORDER BY name, version DESC").map((r) => datasetView(d, r.id)) }; }

/** Tugas pelabelan untuk pengguna ini — BUTA: tanpa keluaran sistem dan tanpa label reviewer lain. */
export function labelingTasks(d: Deps, user: User | null, datasetId: string) {
  const u = require_(user, "review:report"); const ds = getDs(d, datasetId); if (ds.status === "frozen") return { items: [] };
  const out: { itemId: string; reportId: string; reportVersion: number; round: "primary" | "secondary" | "adjudication" }[] = [];
  for (const it of q.all<ItemRow>(d.db, "SELECT * FROM benchmark_items WHERE dataset_id = ? ORDER BY created_at, id", datasetId)) {
    const r = getRow(d, it.report_id)!; try { assertReviewScope(d, u, r); } catch { continue; } if (r.companion_id === u.id) continue;
    const ls = labelsOf(d, it.id); const st = finalLabel(ls).state; const mine = ls.some((l) => l.reviewer_id === u.id);
    if (st === "unlabeled") out.push({ itemId: it.id, reportId: it.report_id, reportVersion: it.report_version, round: "primary" });
    else if (st === "needs-secondary" && !mine) out.push({ itemId: it.id, reportId: it.report_id, reportVersion: it.report_version, round: "secondary" });
    else if (st === "needs-adjudication" && !mine && roleRank(u.role) >= roleRank("provincial_admin")) out.push({ itemId: it.id, reportId: it.report_id, reportVersion: it.report_version, round: "adjudication" });
  }
  return { items: out, notice: "Beri label berdasarkan laporan & bukti saja. Keluaran sistem/AI dan label reviewer lain sengaja tidak ditampilkan." };
}
export function addLabel(d: Deps, user: User | null, itemId: string, b: Record<string, unknown>) {
  const u = require_(user, "review:report");
  const it = q.one<ItemRow>(d.db, "SELECT * FROM benchmark_items WHERE id = ?", itemId); if (!it) throw notFound("Item");
  if (getDs(d, it.dataset_id).status === "frozen") throw conflict("DATASET_FROZEN", "Dataset sudah dibekukan; buat versi baru.");
  const r = getRow(d, it.report_id)!; assertReviewScope(d, u, r); if (r.companion_id === u.id) throw forbidden("Tidak dapat melabeli laporan sendiri.", "SELF_LABEL");
  const round = b.round as LabelRow["round"]; if (!["primary", "secondary", "adjudication"].includes(round)) throw bad("Ronde tidak dikenal.", { round: "primary | secondary | adjudication" });
  if (!LEVELS.includes(b.riskLevel as Level)) throw bad("Tingkat risiko wajib.", { riskLevel: "low | medium | high" });
  if (typeof b.evidenceSufficient !== "boolean") throw bad("Kecukupan bukti wajib.", { evidenceSufficient: "true | false" });
  const ls = labelsOf(d, it.id); const st = finalLabel(ls).state;
  if (ls.some((l) => l.reviewer_id === u.id)) throw forbidden("Satu reviewer hanya memberi satu label per item (independensi).", "NOT_INDEPENDENT");
  const want = st === "unlabeled" ? "primary" : st === "needs-secondary" ? "secondary" : st === "needs-adjudication" ? "adjudication" : null;
  if (round !== want) throw conflict("INVALID_ROUND", want ? `Ronde yang diharapkan: ${want}.` : "Item sudah memiliki label final.");
  if (round === "adjudication" && roleRank(u.role) < roleRank("provincial_admin")) throw forbidden("Adjudikasi oleh Admin Provinsi atau Super Admin.", "ROLE_NOT_SUFFICIENT");
  const id = uuid();
  tx(d.db, () => {
    q.run(d.db, "INSERT INTO benchmark_labels(id,item_id,round,reviewer_id,risk_level,evidence_sufficient,notes,created_at) VALUES (?,?,?,?,?,?,?,?)", id, it.id, round, u.id, b.riskLevel, b.evidenceSufficient ? 1 : 0, typeof b.notes === "string" ? b.notes.slice(0, 1000) : null, d.now().toISOString());
    audit(d.db, u, "benchmark.label", "benchmark_item", it.id, { round, datasetId: it.dataset_id }, d.now());
  });
  return { itemId: it.id, round, state: finalLabel(labelsOf(d, it.id)).state };
}

/** Hash isi kanonik: item (laporan, versi, snapshot sistem) + label final + label mentah. Dipakai untuk membekukan dan memverifikasi. */
export function contentHash(d: Pick<Deps, "db">, datasetId: string) {
  const items = q.all<ItemRow>(d.db, "SELECT * FROM benchmark_items WHERE dataset_id = ? ORDER BY report_id", datasetId);
  const canon = items.map((it) => { const ls = labelsOf(d, it.id); return { reportId: it.report_id, reportVersion: it.report_version, system: JSON.parse(it.system_json), labels: ls.map((l) => [l.round, l.reviewer_id, l.risk_level, l.evidence_sufficient]).sort(), final: finalLabel(ls) }; });
  return createHash("sha256").update(JSON.stringify(canon)).digest("hex");
}
export function freezeDataset(d: Deps, user: User | null, id: string) {
  const u = manage(user); const ds = getDs(d, id); if (ds.status === "frozen") throw conflict("DATASET_FROZEN", "Sudah dibekukan.");
  const pending = q.all<ItemRow>(d.db, "SELECT * FROM benchmark_items WHERE dataset_id = ?", id).filter((it) => !["agreed", "adjudicated"].includes(finalLabel(labelsOf(d, it.id)).state)).length;
  if (pending) throw conflict("LABELS_INCOMPLETE", `${pending} item belum memiliki label final (perlu label sekunder/adjudikasi).`);
  const h = contentHash(d, id);
  tx(d.db, () => { q.run(d.db, "UPDATE benchmark_datasets SET status='frozen', content_hash=?, frozen_by=?, frozen_at=? WHERE id=?", h, u.id, d.now().toISOString(), id); audit(d.db, u, "benchmark.freeze", "benchmark_dataset", id, { contentHash: h }, d.now()); });
  return datasetView(d, id);
}
/** Versi baru: salinan item + label dari dataset beku (mis. untuk menambah item). Label lama tetap; label baru hanya untuk item baru. */
export function newVersion(d: Deps, user: User | null, id: string, b: Record<string, unknown>) {
  const u = manage(user); const ds = getDs(d, id); if (ds.status !== "frozen") throw conflict("NOT_FROZEN", "Versi baru dibuat dari dataset yang sudah dibekukan.");
  const add = Array.isArray(b.addReportIds) ? (b.addReportIds as unknown[]).filter((x): x is string => typeof x === "string") : [];
  const nid = uuid(); const now = d.now().toISOString(); const v = q.one<{ v: number }>(d.db, "SELECT MAX(version) AS v FROM benchmark_datasets WHERE name = ?", ds.name)!.v + 1;
  for (const rid of add) { if (!getRow(d, rid)) throw notFound(`Laporan ${rid}`); if (!latestAssessment(d, rid)) throw conflict("NOT_ASSESSED", `Laporan ${rid} belum dinilai sistem.`); }
  tx(d.db, () => {
    q.run(d.db, "INSERT INTO benchmark_datasets(id,name,version,source,status,parent_id,notes,created_by,created_at) VALUES (?,?,?,?,'draft',?,?,?,?)", nid, ds.name, v, ds.source, id, typeof b.notes === "string" ? b.notes.slice(0, 1000) : ds.notes, u.id, now);
    for (const it of q.all<ItemRow>(d.db, "SELECT * FROM benchmark_items WHERE dataset_id = ?", id)) {
      const niid = uuid(); q.run(d.db, "INSERT INTO benchmark_items(id,dataset_id,report_id,report_version,system_json,created_at) VALUES (?,?,?,?,?,?)", niid, nid, it.report_id, it.report_version, it.system_json, now);
      for (const l of labelsOf(d, it.id)) q.run(d.db, "INSERT INTO benchmark_labels(id,item_id,round,reviewer_id,risk_level,evidence_sufficient,notes,created_at) VALUES (?,?,?,?,?,?,?,?)", uuid(), niid, l.round, l.reviewer_id, l.risk_level, l.evidence_sufficient, l.notes, l.created_at);
    }
    const have = new Set(q.all<{ report_id: string }>(d.db, "SELECT report_id FROM benchmark_items WHERE dataset_id = ?", nid).map((r) => r.report_id));
    for (const rid of add) if (!have.has(rid)) q.run(d.db, "INSERT INTO benchmark_items(id,dataset_id,report_id,report_version,system_json,created_at) VALUES (?,?,?,?,?,?)", uuid(), nid, rid, getRow(d, rid)!.version, JSON.stringify(systemSnapshot(d, rid)), now);
    audit(d.db, u, "benchmark.new_version", "benchmark_dataset", nid, { parentId: id, version: v, added: add.length }, d.now());
  });
  return datasetView(d, nid);
}

/** Metrik multi-kelas + biner (positif = "high") + kesepakatan antar-penilai (persentase & Cohen's kappa). Murni dari data. */
export function computeMetrics(pairs: { truth: Level; pred: Level | null }[], raters: { a: Level; b: Level }[]) {
  const n = pairs.length; const scored = pairs.filter((p) => p.pred !== null) as { truth: Level; pred: Level }[];
  const cm = Object.fromEntries(LEVELS.map((t) => [t, Object.fromEntries(LEVELS.map((p) => [p, 0]))])) as Record<Level, Record<Level, number>>;
  for (const p of scored) cm[p.truth][p.pred]++;
  const correct = scored.filter((p) => p.truth === p.pred).length; const ratio = (a: number, b: number) => (b === 0 ? null : Math.round((a / b) * 10000) / 10000);
  const perClass = Object.fromEntries(LEVELS.map((c) => { const tp = cm[c][c]; const fp = LEVELS.reduce((s, t) => s + (t !== c ? cm[t][c] : 0), 0); const fn = LEVELS.reduce((s, p) => s + (p !== c ? cm[c][p] : 0), 0); return [c, { support: tp + fn, precision: ratio(tp, tp + fp), recall: ratio(tp, tp + fn), tp, fp, fn }]; }));
  const tp = cm.high.high, fn = cm.high.low + cm.high.medium, fp = cm.low.high + cm.medium.high, tn = scored.length - tp - fn - fp;
  const agree = raters.filter((r) => r.a === r.b).length; const po = raters.length ? agree / raters.length : null;
  const pe = raters.length ? LEVELS.reduce((s, c) => s + (raters.filter((r) => r.a === c).length / raters.length) * (raters.filter((r) => r.b === c).length / raters.length), 0) : null;
  const kappa = po === null || pe === null || pe === 1 ? null : Math.round(((po - pe) / (1 - pe)) * 10000) / 10000;
  return { n, scored: scored.length, noPrediction: n - scored.length, accuracy: ratio(correct, scored.length), confusionMatrix: { rows: "label manusia (truth)", cols: "prediksi sistem", matrix: cm }, perClass,
    binaryHighRisk: { positive: "high", tp, fp, fn, tn, precision: ratio(tp, tp + fp), recall: ratio(tp, tp + fn), falsePositiveRate: ratio(fp, fp + tn), falseNegativeRate: ratio(fn, fn + tp) },
    interRater: { pairs: raters.length, percentAgreement: po === null ? null : Math.round(po * 10000) / 10000, cohensKappa: kappa } };
}
/** Evaluasi: hanya dataset beku dengan hash yang masih cocok. Prediksi = snapshot sistem saat impor (reproducible). */
export function evaluateDataset(d: Deps, user: User | null, id: string) {
  const u = manage(user); const ds = getDs(d, id); if (ds.status !== "frozen") throw conflict("NOT_FROZEN", "Evaluasi hanya pada dataset yang sudah dibekukan.");
  const h = contentHash(d, id); if (h !== ds.content_hash) throw conflict("DATASET_TAMPERED", "Hash isi dataset tidak cocok dengan saat dibekukan.");
  const pairs: { truth: Level; pred: Level | null }[] = []; const raters: { a: Level; b: Level }[] = [];
  for (const it of q.all<ItemRow>(d.db, "SELECT * FROM benchmark_items WHERE dataset_id = ?", id)) {
    const ls = labelsOf(d, it.id); const f = finalLabel(ls); const sys = JSON.parse(it.system_json) as { riskLevel: Level | null };
    pairs.push({ truth: f.risk!, pred: sys.riskLevel }); const p = ls.find((l) => l.round === "primary")!, s = ls.find((l) => l.round === "secondary")!; raters.push({ a: p.risk_level, b: s.risk_level });
  }
  const m = computeMetrics(pairs, raters);
  const validity = ds.source === "synthetic" ? "UJI TEKNIS SAJA — dataset sintetis; metrik ini TIDAK boleh dikutip sebagai akurasi lapangan."
    : m.n < 30 ? `Data lapangan, N=${m.n} < 30 — TIDAK memadai untuk klaim akurasi; hanya deskriptif.` : `Data lapangan berlabel manusia, N=${m.n}. Interpretasi tetap memerlukan tinjauan pemilik program.`;
  const runId = uuid();
  tx(d.db, () => {
    q.run(d.db, "INSERT INTO benchmark_runs(id,dataset_id,dataset_hash,system,metrics_json,validity,created_by,created_at) VALUES (?,?,?,?,?,?,?,?)", runId, id, h, "evidence-risk-level@snapshot", JSON.stringify(m), validity, u.id, d.now().toISOString());
    audit(d.db, u, "benchmark.evaluate", "benchmark_run", runId, { datasetId: id, n: m.n, source: ds.source }, d.now());
  });
  return { runId, dataset: datasetView(d, id), system: "evidence-risk-level@snapshot", validity, metrics: m };
}
