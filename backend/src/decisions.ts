// Register keputusan pemilik program + legal hold.
// Sistem MENCATAT keputusan, tidak pernah memutuskan dan tidak mengisi nilai. APPROVED hanya lewat alur persetujuan
// (governance-approval.ts): proposal immutable → kuorum approver yang DITUNJUK (akun aplikasi terautentikasi). Catatan append-only (trigger DB).
import type { Db } from "./db";
import { q, tx } from "./db";
import { uuid } from "./crypto";
import { audit } from "./audit";
import type { Deps } from "./types";
import { verifyApprovedRecord } from "./governance-approval";

export type DecisionStatus = "draft" | "pending-owner" | "approved" | "rejected" | "superseded" | "revoked";
export type DecisionDef = { id: string; title: string; question: string; risk: string; recommendation: string; gateB: boolean;
  /** Validasi nilai terstruktur (mis. jumlah hari). null = keputusan berupa dokumen/teks tanpa nilai mesin. */
  value: null | { kind: "days" } | { kind: "capacity" } | { kind: "ai" } | { kind: "consentVersion" } };

export const DECISIONS: DecisionDef[] = [
  { id: "DEC-01", title: "Kebijakan reward", gateB: true, value: null, question: "Apakah kebijakan reward (nominal, batas periode, peran peninjau, masa berlaku) disetujui?", risk: "Tanpa kebijakan disetujui, produksi tidak membentuk reward; insentif pendamping tidak berjalan.", recommendation: "Catat lewat API kebijakan (empat mata) DAN alur persetujuan register ini; nonaktifkan aturan DEMO." },
  { id: "DEC-02", title: "Kriteria laporan yang memenuhi syarat", gateB: true, value: null, question: "Bukti minimum, ambang skor bukti, dan kondisi tahan (hold) apa yang membuat laporan layak reward?", risk: "Peninjau menilai tidak konsisten; sengketa.", recommendation: "Selaraskan dengan evidenceRequirements pada kebijakan reward." },
  { id: "DEC-03", title: "Teks persetujuan petani", gateB: true, value: { kind: "consentVersion" }, question: "Teks pemberitahuan & persetujuan petani versi berapa yang disetujui?", risk: "Pengumpulan data pribadi tanpa dasar persetujuan yang sah.", recommendation: "Nilai noticeVersion harus sama dengan CONSENT_NOTICE_VERSION (dicek preflight)." },
  { id: "DEC-04", title: "Teks persetujuan pemuda/pendamping", gateB: true, value: null, question: "Teks persetujuan pendaftaran pemuda disetujui?", risk: "Pendaftaran publik mengumpulkan NIK/dokumen tanpa persetujuan sah.", recommendation: "" },
  { id: "DEC-05", title: "SOP-01 s.d. SOP-12", gateB: true, value: null, question: "Apakah SOP-01..12 (docs/sop) disetujui untuk pilot?", risk: "Operator tanpa prosedur baku; insiden ditangani ad hoc.", recommendation: "Rujukan bukti = nomor dokumen persetujuan seluruh SOP." },
  { id: "DEC-06", title: "Retensi foto lahan", gateB: true, value: { kind: "days" }, question: "Berapa lama foto lahan disimpan (dihitung sejak unggah)?", risk: "Berkas disimpan tanpa batas waktu.", recommendation: "Retensi tidak dijalankan sampai keputusan ini APPROVED." },
  { id: "DEC-07", title: "Retensi bukti aktivitas", gateB: true, value: { kind: "days" }, question: "Berapa lama lampiran laporan aktivitas disimpan setelah laporan final?", risk: "Penghapusan prematur/terlambat bukti reward.", recommendation: "Di produksi RETENTION_ATTACHMENTS_DAYS harus sama dengan nilai disetujui." },
  { id: "DEC-08", title: "Retensi bukti consent", gateB: true, value: { kind: "days" }, question: "Berapa lama berkas bukti persetujuan petani disimpan?", risk: "Kehilangan bukti dasar hukum pemrosesan.", recommendation: "Pertimbangkan masa setelah persetujuan dicabut/relasi berakhir." },
  { id: "DEC-09", title: "Retensi dokumen pendaftaran", gateB: true, value: { kind: "days" }, question: "Berapa lama dokumen pendaftaran pemuda disimpan (termasuk yang ditolak)?", risk: "Dokumen identitas disimpan tanpa batas.", recommendation: "" },
  { id: "DEC-10", title: "Batas kapasitas pendamping", gateB: true, value: { kind: "capacity" }, question: "Maksimum petani aktif per pendamping?", risk: "Beban berlebih menurunkan kualitas data.", recommendation: "Nilai = COMPANION_MAX_ACTIVE_FARMERS (dicek preflight)." },
  { id: "DEC-11", title: "Penugasan ulang pendamping", gateB: true, value: null, question: "Siapa yang boleh memindahkan petani antar pendamping, dengan alasan & persetujuan apa?", risk: "Pemindahan tanpa kendali; konflik reward.", recommendation: "API reassign sudah teraudit; UI pemilih belum ada." },
  { id: "DEC-12", title: "Review pendaftaran pemuda", gateB: true, value: null, question: "Siapa yang meninjau pendaftaran pemuda dan kriteria penerimaannya?", risk: "Pendaftar menunggu tanpa proses.", recommendation: "Alur peninjauan di aplikasi belum ada (status tetap menunggu-verifikasi)." },
  { id: "DEC-13", title: "Permintaan tambahan kapasitas", gateB: false, value: null, question: "Bagaimana pendamping meminta & siapa menyetujui tambahan kapasitas?", risk: "Fitur saat ini NOT_IMPLEMENTED; dilakukan manual.", recommendation: "Boleh manual selama pilot terbatas." },
  { id: "DEC-14", title: "Penggunaan AI selama pilot", gateB: true, value: { kind: "ai" }, question: "Apakah AI dipakai selama pilot (provider: none/anthropic/openai)?", risk: "AI belum divalidasi live; keputusan otomatis keliru.", recommendation: "none sampai validasi live L0–L7 lulus." },
  { id: "DEC-15", title: "Kustodian jangkar audit & kunci enkripsi backup", gateB: true, value: null, question: "Siapa pemegang kunci DATA_ENC_KEYS/HMAC/NIK dan lokasi jangkar audit terpisah?", risk: "Kunci hilang = backup tak terbaca; satu orang dapat memalsukan jejak.", recommendation: "Minimal dua kustodian; jangkar di lokasi berbeda dari server." },
  { id: "DEC-16", title: "Koreksi data, penolakan, banding, sengketa", gateB: true, value: null, question: "Prosedur & tenggat koreksi data, penolakan laporan, banding, dan penyelesaian sengketa?", risk: "Keputusan peninjau tidak dapat dipertanggungjawabkan.", recommendation: "Mekanisme banding & kode alasan sudah ada di sistem." },
  { id: "DEC-17", title: "Mekanisme pembayaran reward", gateB: true, value: null, question: "Mekanisme pembayaran reward apa yang digunakan dan sudah diverifikasi?", risk: "Sistem tidak membayar; ledger approved tanpa pembayaran nyata.", recommendation: "Tidak ada transaksi reward nyata sebelum DEC-01 dan DEC-17 APPROVED." },
  { id: "DEC-18", title: "Kebijakan legal hold", gateB: false, value: null, question: "Kapan dan oleh siapa legal hold dipasang/dilepas?", risk: "Data yang dibutuhkan sengketa terhapus retensi.", recommendation: "Mekanisme legal hold tersedia (CLI); dasar hukum ditetapkan pemilik program." },
];
export const RETENTION_DECISION = { land_photo: "DEC-06", activity_attachment: "DEC-07", consent_evidence: "DEC-08", registration_document: "DEC-09" } as const;

export type DecisionRecord = { id: string; decisionId: string; status: DecisionStatus; value: Record<string, unknown>; summary: string; approverName: string | null; approverRole: string | null;
  decidedOn: string | null; evidenceRef: string | null; evidenceSha256: string | null; recordedBy: string; recordedAt: string; proposalId: string | null; contentSha256: string | null };
type Row = { id: string; decision_id: string; status: DecisionStatus; value_json: string; summary: string; approver_name: string | null; approver_role: string | null; decided_on: string | null; evidence_ref: string | null; evidence_sha256: string | null; recorded_by: string; recorded_at: string; proposal_id: string | null; content_sha256: string | null };
const view = (r: Row): DecisionRecord => ({ id: r.id, decisionId: r.decision_id, status: r.status, value: JSON.parse(r.value_json) as Record<string, unknown>, summary: r.summary, approverName: r.approver_name, approverRole: r.approver_role,
  decidedOn: r.decided_on, evidenceRef: r.evidence_ref, evidenceSha256: r.evidence_sha256, recordedBy: r.recorded_by, recordedAt: r.recorded_at, proposalId: r.proposal_id ?? null, contentSha256: r.content_sha256 ?? null });

/** Catatan TERAKHIR (mentah, belum diverifikasi). Untuk keputusan operasional gunakan effectiveDecision/approvedValue. */
export function currentDecision(db: Db, id: string): DecisionRecord | null {
  const r = q.one<Row>(db, "SELECT * FROM owner_decision_records WHERE decision_id = ? ORDER BY rowid DESC LIMIT 1", id); return r ? view(r) : null;
}
export function decisionHistory(db: Db, id: string) { return q.all<Row>(db, "SELECT * FROM owner_decision_records WHERE decision_id = ? ORDER BY rowid", id).map(view); }

export type EffectiveStatus = DecisionStatus | "invalid" | "none";
/**
 * Status EFEKTIF: APPROVED hanya bila catatan approved terverifikasi penuh (proposal immutable + hash isi, kuorum approver yang ditunjuk,
 * MAC tiap persetujuan, approver ≠ pengusul). Catatan approved yang gagal verifikasi (mis. disisipkan langsung ke DB / catatan CLI lama)
 * → "invalid" dan TIDAK berlaku. Lihat governance-approval.ts.
 */
export function effectiveDecision(d: Pick<Deps, "db" | "cfg">, id: string): { status: EffectiveStatus; record: DecisionRecord | null; problems: string[] } {
  const rec = currentDecision(d.db, id); if (!rec) return { status: "none", record: null, problems: [] };
  if (rec.status !== "approved") return { status: rec.status, record: rec, problems: [] };
  const problems = verifyApprovedRecord(d, rec);
  return { status: problems.length ? "invalid" : "approved", record: rec, problems };
}
export function decisionRegister(d: Pick<Deps, "db" | "cfg">) { return DECISIONS.map((x) => { const e = effectiveDecision(d, x.id); return { ...x, effectiveStatus: e.status, current: e.record, problems: e.problems }; }); }
/** Nilai keputusan hanya bila APPROVED dan terverifikasi; selain itu null (tidak ada angka rekaan, tidak ada persetujuan palsu). */
export function approvedValue(d: Pick<Deps, "db" | "cfg">, id: string): Record<string, unknown> | null { const e = effectiveDecision(d, id); return e.status === "approved" ? e.record!.value : null; }
export function approvedDays(d: Pick<Deps, "db" | "cfg">, id: string): number | null { const v = approvedValue(d, id)?.days; return typeof v === "number" ? v : null; }
/** Daftar keputusan berstatus approved yang GAGAL verifikasi (untuk preflight & `decision-verify`). */
export function invalidApprovals(d: Pick<Deps, "db" | "cfg">) { return DECISIONS.map((x) => ({ id: x.id, ...effectiveDecision(d, x.id) })).filter((x) => x.status === "invalid").map((x) => ({ decisionId: x.id, problems: x.problems })); }

export const isDate = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
export class DecisionError extends Error {}

/** Validasi nilai terstruktur keputusan (dipakai saat pengajuan proposal). */
export function decisionValueErrors(def: DecisionDef, value: Record<string, unknown>): string[] {
  const e: string[] = []; if (!def.value) return e;
  const k = def.value.kind;
  if (k === "days" && !(Number.isInteger(value.days) && (value.days as number) >= 1 && (value.days as number) <= 36_500)) e.push("value.days bilangan bulat 1..36500");
  if (k === "capacity" && !(Number.isInteger(value.maxActiveFarmers) && (value.maxActiveFarmers as number) >= 1 && (value.maxActiveFarmers as number) <= 10_000)) e.push("value.maxActiveFarmers bilangan bulat ≥1");
  if (k === "ai" && !["none", "anthropic", "openai"].includes(value.provider as string)) e.push("value.provider none|anthropic|openai");
  if (k === "consentVersion" && !(typeof value.noticeVersion === "string" && value.noticeVersion.trim().length >= 1 && !/draft/i.test(value.noticeVersion))) e.push("value.noticeVersion wajib dan bukan versi draft");
  return e;
}

/** Setiap catatan keputusan wajib punya entri audit (deteksi sisipan langsung ke DB yang melewati alur resmi). */
export function decisionsWithoutAudit(db: Db): string[] {
  return q.all<{ id: string }>(db, "SELECT r.id FROM owner_decision_records r WHERE NOT EXISTS (SELECT 1 FROM audit_logs a WHERE a.entity_type = 'owner_decision' AND a.entity_id = r.id)").map((r) => r.id);
}

// ------------------------------------------------------------------ Legal hold
export type HoldScope = "farmer" | "land" | "report" | "registration" | "file";
export function placeHold(db: Db, i: { scope: HoldScope; scopeId: string; reason: string; reference?: string }, actor: string, now = new Date()) {
  if (!["farmer", "land", "report", "registration", "file"].includes(i.scope)) throw new DecisionError("scope: farmer|land|report|registration|file");
  if (!i.scopeId || i.scopeId.length > 80) throw new DecisionError("ID cakupan wajib.");
  if (!i.reason || i.reason.trim().length < 5) throw new DecisionError("Alasan wajib (min. 5 karakter).");
  return tx(db, () => {
    const id = uuid();
    q.run(db, "INSERT INTO legal_holds(id,scope_type,scope_id,reason,reference,placed_by,placed_at) VALUES (?,?,?,?,?,?,?)", id, i.scope, i.scopeId, i.reason.trim().slice(0, 500), i.reference?.slice(0, 200) ?? null, actor.slice(0, 80), now.toISOString());
    audit(db, null, "legal_hold.place", "legal_hold", id, { scope: i.scope, scopeId: i.scopeId, reference: i.reference ?? null, actor: actor.slice(0, 80) }, now);
    return id;
  });
}
export function releaseHold(db: Db, holdId: string, reason: string, actor: string, now = new Date()) {
  if (!reason || reason.trim().length < 5) throw new DecisionError("Alasan pelepasan wajib.");
  return tx(db, () => {
    const n = Number(q.run(db, "UPDATE legal_holds SET released_by = ?, released_at = ?, release_reason = ? WHERE id = ? AND released_at IS NULL", actor.slice(0, 80), now.toISOString(), reason.trim().slice(0, 500), holdId).changes);
    if (!n) throw new DecisionError("Hold tidak ditemukan atau sudah dilepas.");
    audit(db, null, "legal_hold.release", "legal_hold", holdId, { reason: reason.trim().slice(0, 500), actor: actor.slice(0, 80) }, now);
  });
}
export const activeHolds = (db: Db) => q.all<{ id: string; scope_type: string; scope_id: string; reason: string; placed_at: string }>(db, "SELECT id, scope_type, scope_id, reason, placed_at FROM legal_holds WHERE released_at IS NULL ORDER BY placed_at");

/** Kondisi SQL "tidak sedang di bawah legal hold" per sumber berkas (alias tabel berkas = f). */
const H = (scope: HoldScope, expr: string) => `EXISTS (SELECT 1 FROM legal_holds h WHERE h.released_at IS NULL AND h.scope_type = '${scope}' AND h.scope_id = ${expr})`;
export const NOT_HELD: Record<keyof typeof RETENTION_DECISION, string> = {
  activity_attachment: `NOT (${H("file", "f.id")} OR ${H("report", "f.report_id")} OR ${H("farmer", "(SELECT r2.farmer_id FROM activity_reports r2 WHERE r2.id = f.report_id)")})`,
  land_photo: `NOT (${H("file", "f.id")} OR ${H("land", "f.land_id")} OR ${H("farmer", "(SELECT l2.farmer_id FROM lands l2 WHERE l2.id = f.land_id)")})`,
  consent_evidence: `NOT (${H("file", "f.id")} OR ${H("farmer", "f.farmer_id")})`,
  registration_document: `NOT (${H("file", "f.id")} OR ${H("registration", "f.registration_id")})`,
};
