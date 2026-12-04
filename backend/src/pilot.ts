// Controlled Pilot: evidence capture, status workflow, sign-off, laporan. Lihat docs/CONTROLLED-PILOT-EXECUTION.md.
//
// Prinsip:
// - Status TIDAK pernah disimpan atau ditandai manual: selalu DIHITUNG dari catatan evidence append-only berantai hash (pilot_records).
// - PASS hanya bila evidence terakhir = PASS, dari lingkungan NYATA (staging/field), memenuhi syarat uji (lampiran ber-SHA-256, perangkat,
//   autentikator, laporan diagnostik Android nyata bila diwajibkan), DAN diterima verifikator pihak kedua (bukan pencatat).
// - local/ci tidak pernah menghasilkan PASS (tes otomatis ≠ bukti pilot). Diagnostik yang dibuat otomasi (navigator.webdriver) ditolak sebagai bukti perangkat.
// - Keputusan DEC-01..18 dibaca dari register governance resmi (effectiveDecision); modul ini tidak dapat menyetujui keputusan apa pun.
// - Evidence ditolak bila memuat kredensial/rahasia MFA/kode pemulihan/NIK/kunci (findSensitive).
// - Modul ini tidak mengubah data operasional (petani, lahan, laporan, reward).
import { createHash } from "node:crypto";
import type { Deps } from "./types";
import type { User, Role } from "./auth";
import { q, tx } from "./db";
import { sha256, uuid } from "./crypto";
import { audit } from "./audit";
import { HttpError, bad, conflict, forbidden, notFound } from "./http";
import { DECISIONS, effectiveDecision } from "./decisions";
import { requireGovernanceMfa, mfaHoldUntil } from "./mfa";
import { reauth } from "./governance-approval";
import { PILOT_PLAN_VERSION, PILOT_STAGES, PILOT_TESTS, REAL_ENVS, SIGNOFF_AREAS, testDef, type PilotEnv, type StageDef, type TestDef } from "./pilot-plan";

export type PilotStatus = "NOT STARTED" | "BLOCKED" | "READY" | "IN PROGRESS" | "PASS" | "FAIL" | "NOT VERIFIED";
export const PILOT_STATUSES: PilotStatus[] = ["NOT STARTED", "BLOCKED", "READY", "IN PROGRESS", "PASS", "FAIL", "NOT VERIFIED"];
type Result = "PASS" | "FAIL" | "BLOCKED";
const OPS: Role[] = ["super_admin", "provincial_admin"];
const ALL: Role[] = ["super_admin", "provincial_admin", "reviewer", "youth_companion"];

// ------------------------------------------------------------------ Penyaringan data sensitif
const SENSITIVE: [RegExp, string][] = [
  [/otpauth:\/\//i, "URI otpauth:// (rahasia MFA)"],
  [/data:image\/[a-z0-9.+-]+;base64,/i, "gambar data URI (dapat berisi QR MFA)"],
  [/(?<![A-Z2-7])[A-Z2-7]{32}(?![A-Z2-7])/, "kunci TOTP (base32)"],
  [/\b(?:[A-Z2-7]{4}[ -]){7}[A-Z2-7]{4}\b/, "kunci TOTP (base32 berkelompok)"],
  [/\b[0-9A-F]{5}-[0-9A-F]{5}\b/i, "kode pemulihan MFA"],
  // NIK: kode wilayah (6) + tanggal lahir DD (+40 perempuan) MM YY + nomor urut (4). Bukan bagian pecahan desimal (mis. 0.1234…).
  [/(?<![\d.])[1-9]\d{5}(?:0[1-9]|[12]\d|3[01]|4[1-9]|[56]\d|7[01])(?:0[1-9]|1[0-2])\d{2}\d{4}(?!\d)/, "NIK (16 digit)"],
  [/\b(password|passwd|kata ?sandi|sandi)\b\s*[:=]\s*\S+/i, "kata sandi"],
  [/"(password|otp|secret|recoveryCode|recovery_code|token|totp)"\s*:\s*"[^"]+"/i, "field rahasia (JSON)"],
  [/\b(otp|kode ?mfa|kode ?otp)\b\s*[:=]?\s*\d{6}\b/i, "kode OTP"],
  [/\bbearer\s+[A-Za-z0-9._~+/=-]{20,}/i, "token bearer"],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "kunci privat"],
  [/\b(NIK_ENC_KEY|HMAC_KEY|DATA_ENC_KEYS|SESSION_SECRET)\s*[=:]\s*\S{8,}/, "nilai kunci server"],
  [/\b(ipit_session|__Host-ipit[\w-]*)=|set-cookie\s*:/i, "cookie sesi"],
];
/** Jenis data sensitif yang ditemukan (nilai TIDAK dikembalikan/dicatat). */
export function findSensitive(text: string): string[] {
  const hits = new Set<string>(); for (const [re, label] of SENSITIVE) if (re.test(text)) hits.add(label); return [...hits];
}
function rejectSensitive(where: string, texts: string[]) {
  const hits = findSensitive(texts.join("\n"));
  if (hits.length) throw bad(`Evidence ditolak: ${where} memuat data yang tidak boleh disimpan (${hits.join(", ")}). Hapus/buramkan lalu kirim ulang.`, { sensitive: hits.join(", ") }, "PILOT_SENSITIVE_DATA");
}

// ------------------------------------------------------------------ Rantai hash
const canon = (v: unknown): unknown => Array.isArray(v) ? v.map(canon) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v as object).sort().filter((k) => (v as Record<string, unknown>)[k] !== undefined).map((k) => [k, canon((v as Record<string, unknown>)[k])])) : v;
type RecordRow = { seq: number; id: string; kind: "evidence" | "review" | "signoff"; test_id: string | null; ref_id: string | null; actor_id: string; actor_role: string; at: string; body_json: string; prev_hash: string; hash: string };
const recHash = (prev: string, r: Omit<RecordRow, "seq" | "prev_hash" | "hash">) =>
  createHash("sha256").update(["ipit-pilot-v1", prev, r.id, r.kind, r.test_id ?? "", r.ref_id ?? "", r.actor_id, r.actor_role, r.at, r.body_json].join("\n")).digest("hex");
function append(d: Deps, u: User, kind: RecordRow["kind"], testId: string | null, refId: string | null, body: Record<string, unknown>) {
  const prev = q.one<{ hash: string }>(d.db, "SELECT hash FROM pilot_records ORDER BY seq DESC LIMIT 1")?.hash ?? "GENESIS";
  const r = { id: uuid(), kind, test_id: testId, ref_id: refId, actor_id: u.id, actor_role: u.role, at: d.now().toISOString(), body_json: JSON.stringify(canon(body)) };
  const hash = recHash(prev, r);
  q.run(d.db, "INSERT INTO pilot_records(id,kind,test_id,ref_id,actor_id,actor_role,at,body_json,prev_hash,hash) VALUES (?,?,?,?,?,?,?,?,?,?)", r.id, kind, testId, refId, u.id, u.role, r.at, r.body_json, prev, hash);
  return { ...r, prev_hash: prev, hash };
}
export function verifyPilotChain(db: Deps["db"]) {
  const rows = q.all<RecordRow>(db, "SELECT * FROM pilot_records ORDER BY seq"); let prev = "GENESIS"; let firstBrokenSeq: number | null = null;
  for (const r of rows) { if (r.prev_hash !== prev || r.hash !== recHash(prev, r)) { firstBrokenSeq = r.seq; break; } prev = r.hash; }
  return { intact: firstBrokenSeq === null, firstBrokenSeq, entries: rows.length, headHash: rows.at(-1)?.hash ?? null };
}
/** Hash lampiran di penyimpanan vs SHA-256 tercatat. */
export async function verifyPilotAttachments(d: Pick<Deps, "db" | "store">) {
  const rows = q.all<{ id: string; storage_key: string; sha256: string }>(d.db, "SELECT id, storage_key, sha256 FROM pilot_attachments ORDER BY uploaded_at");
  const missing: string[] = [], mismatch: string[] = [], unreadable: string[] = [];
  for (const a of rows) { let b: Buffer | null = null; try { b = await d.store.get(a.storage_key); } catch { unreadable.push(a.id); continue; } if (!b) missing.push(a.id); else if (sha256(b) !== a.sha256) mismatch.push(a.id); }
  return { ok: !missing.length && !mismatch.length && !unreadable.length, total: rows.length, missing, mismatch, unreadable };
}

// ------------------------------------------------------------------ Lampiran
type DiagSummary = { kind: string; createdAt: string | null; deviceLabel: string | null; isAndroid: boolean; webdriver: boolean | null; userAgent: string | null; geoOk: number; geoMedianM: number | null; cameraFresh: boolean; idbOk: boolean; battery: boolean; release: string | null };
type AttachmentRow = { id: string; storage_key: string; sha256: string; mime: string; file_name: string; size: number; diagnostic_json: string | null; uploaded_by: string; uploaded_at: string };
function sniff(b: Buffer): { mime: string; text: string | null } {
  if (b.subarray(0, 5).toString("latin1") === "%PDF-") return { mime: "application/pdf", text: null };
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: "image/png", text: null };
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: "image/jpeg", text: null };
  if (b.includes(0)) return { mime: "", text: null };
  const text = new TextDecoder("utf-8", { fatal: false }).decode(b);
  if (text.includes("�")) return { mime: "", text: null };
  try { JSON.parse(text); return { mime: "application/json", text }; } catch { return { mime: "text/plain", text }; }
}
/** Ringkasan laporan Diagnostik Perangkat (IPIT-DEVICE-DIAGNOSTIC/1) — dipakai untuk syarat bukti perangkat NYATA. */
export function summarizeDiagnostic(j: unknown): DiagSummary | null {
  const o = j as Record<string, any> | null;
  if (!o || typeof o !== "object" || o.kind !== "IPIT-DEVICE-DIAGNOSTIC/1" || !o.env || typeof o.env !== "object") return null;
  const env = o.env as Record<string, any>;
  return {
    kind: o.kind, createdAt: typeof o.createdAt === "string" ? o.createdAt.slice(0, 40) : null, deviceLabel: typeof o.deviceLabel === "string" ? o.deviceLabel.slice(0, 40) : null,
    isAndroid: env.isAndroid === true && /Android/i.test(String(env.userAgent ?? "")), webdriver: typeof env.webdriver === "boolean" ? env.webdriver : null,
    userAgent: typeof env.userAgent === "string" ? env.userAgent.slice(0, 300) : null,
    geoOk: Number(o.geo?.summary?.okCount) || 0, geoMedianM: typeof o.geo?.summary?.medianM === "number" ? o.geo.summary.medianM : null,
    cameraFresh: o.camera?.freshFromCamera === true, idbOk: o.idb?.ok === true, battery: !!env.battery && typeof env.battery.levelPct === "number",
    release: typeof o.release === "string" ? o.release.slice(0, 64) : null,
  };
}
export async function uploadAttachment(d: Deps, user: User | null, file: { data: Buffer; name?: string } | null) {
  const u = need(user, ALL);
  if (!file || !file.data.length) throw bad("Berkas evidence wajib (bagian 'file').");
  const { mime, text } = sniff(file.data);
  if (!mime) throw new HttpError(415, "UNSUPPORTED_MEDIA", "Jenis berkas tidak didukung. Gunakan PDF, PNG, JPEG, JSON, atau teks.");
  let diagnostic: DiagSummary | null = null;
  if (text !== null) { rejectSensitive("lampiran", [text]); if (mime === "application/json") diagnostic = summarizeDiagnostic(JSON.parse(text)); }
  const name = (file.name ?? "evidence").replace(/[^\w.\- ()]/g, "_").slice(0, 120) || "evidence";
  rejectSensitive("nama berkas", [name]);
  const id = uuid(); const key = `pilot/${id}`; const h = sha256(file.data);
  await d.store.put(key, file.data, mime);
  try {
    tx(d.db, () => {
      q.run(d.db, "INSERT INTO pilot_attachments(id,storage_key,sha256,mime,file_name,size,diagnostic_json,uploaded_by,uploaded_at) VALUES (?,?,?,?,?,?,?,?,?)", id, key, h, mime, name, file.data.length, diagnostic ? JSON.stringify(diagnostic) : null, u.id, d.now().toISOString());
      audit(d.db, u, "pilot.attachment", "pilot_attachment", id, { sha256: h, mime, size: file.data.length, diagnostic: !!diagnostic }, d.now());
    });
  } catch (e) { await d.store.delete(key).catch(() => undefined); throw e; }
  return { id, sha256: h, mime, fileName: name, size: file.data.length, diagnostic };
}
export async function getAttachment(d: Deps, user: User | null, id: string) {
  const u = need(user, ALL);
  const a = q.one<AttachmentRow>(d.db, "SELECT * FROM pilot_attachments WHERE id = ?", id); if (!a) throw notFound("Lampiran evidence");
  if (!OPS.includes(u.role) && a.uploaded_by !== u.id) throw forbidden("Lampiran evidence hanya dapat dibuka verifikator atau pengunggahnya.");
  const data = await d.store.get(a.storage_key); if (!data) throw notFound("Berkas lampiran");
  if (sha256(data) !== a.sha256) throw new HttpError(500, "PILOT_ATTACHMENT_INTEGRITY", "Hash lampiran tidak cocok dengan catatan evidence.");
  audit(d.db, u, "pilot.attachment.read", "pilot_attachment", id, {}, d.now());
  return { data, mime: a.mime, fileName: a.file_name, sha256: a.sha256 };
}

// ------------------------------------------------------------------ Evidence & review
const need = (user: User | null, roles: Role[]) => {
  if (!user) throw new HttpError(401, "UNAUTHENTICATED", "Sesi Anda telah berakhir. Silakan login kembali.");
  if (!roles.includes(user.role)) throw forbidden("Akun Anda tidak berhak melakukan tindakan ini pada modul pilot.");
  return user;
};
const s = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const HEX64 = /^[0-9a-f]{64}$/;
export type EvidenceBody = {
  planVersion: string; testId: string; title: string; description: string; expected: string; environment: PilotEnv; target: string; operator: string; executedAt: string;
  actual: string; result: Result; reason: string | null; appVersion: string; serverRelease: string | null;
  device: { model: string; os: string; browser: string } | null; authenticator: { app: string; version: string } | null;
  attachments: { id: string; sha256: string; mime: string; fileName: string; size: number; diagnostic: DiagSummary | null }[];
  references: { label: string; sha256: string | null }[];
};
export function recordEvidence(d: Deps, user: User | null, b: Record<string, unknown>) {
  const u = need(user, ALL);
  const def = testDef(s(b.testId, 20)); if (!def) throw notFound("Uji pilot");
  if (!def.req.roles.includes(u.role)) throw forbidden(`Peran Anda tidak mencatat evidence untuk ${def.id}.`, "PILOT_ROLE");
  const fe: Record<string, string> = {};
  const environment = s(b.environment, 10) as PilotEnv; if (!["staging", "field", "local", "ci"].includes(environment)) fe.environment = "Lingkungan: staging, field, local, atau ci.";
  const target = s(b.target, 120); if (target.length < 2) fe.target = "Host/perangkat yang diuji wajib.";
  const operator = s(b.operator, 80); if (operator.length < 2) fe.operator = "Nama operator/penguji wajib.";
  const executedAt = s(b.executedAt, 40); const t = Date.parse(executedAt);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z$/.test(executedAt) || Number.isNaN(t)) fe.executedAt = "Waktu pelaksanaan UTC ISO-8601 (akhiran Z).";
  else if (t > d.now().getTime() + 5 * 60000) fe.executedAt = "Waktu pelaksanaan tidak boleh di masa depan.";
  const actual = s(b.actual, 4000); if (actual.length < 10) fe.actual = "Hasil aktual wajib (min. 10 karakter): apa yang benar-benar teramati.";
  const result = s(b.result, 10) as Result; if (!["PASS", "FAIL", "BLOCKED"].includes(result)) fe.result = "Hasil: PASS, FAIL, atau BLOCKED.";
  const reason = s(b.reason, 2000); if ((result === "FAIL" || result === "BLOCKED") && reason.length < 10) fe.reason = "Alasan wajib untuk FAIL/BLOCKED (min. 10 karakter).";
  const appVersion = s(b.appVersion, 64); if (!/^[\w.+\-]{1,64}$/.test(appVersion)) fe.appVersion = "Versi aplikasi yang diuji wajib (mis. tag rilis/commit).";
  const dv = b.device && typeof b.device === "object" ? b.device as Record<string, unknown> : null;
  const device = dv ? { model: s(dv.model, 80), os: s(dv.os, 80), browser: s(dv.browser, 80) } : null;
  const av = b.authenticator && typeof b.authenticator === "object" ? b.authenticator as Record<string, unknown> : null;
  const authenticator = av ? { app: s(av.app, 80), version: s(av.version, 40) } : null;
  const attIds = Array.isArray(b.attachments) ? b.attachments.filter((x): x is string => typeof x === "string").slice(0, 20) : [];
  const attachments = attIds.map((id) => {
    const a = q.one<AttachmentRow>(d.db, "SELECT * FROM pilot_attachments WHERE id = ?", id);
    if (!a) { fe.attachments = `Lampiran ${id.slice(0, 8)}… tidak ditemukan.`; return null; }
    if (a.uploaded_by !== u.id) { fe.attachments = "Lampiran harus diunggah oleh pencatat evidence ini."; return null; }
    return { id: a.id, sha256: a.sha256, mime: a.mime, fileName: a.file_name, size: a.size, diagnostic: a.diagnostic_json ? JSON.parse(a.diagnostic_json) as DiagSummary : null };
  }).filter((x): x is NonNullable<typeof x> => !!x);
  const references = (Array.isArray(b.references) ? b.references : []).slice(0, 20).map((r) => {
    const o = r && typeof r === "object" ? r as Record<string, unknown> : {}; const label = s(o.label, 200); const h = s(o.sha256, 64).toLowerCase();
    if (label.length < 3) fe.references = "Setiap rujukan butuh label (min. 3 karakter)."; if (h && !HEX64.test(h)) fe.references = "SHA-256 rujukan harus 64 heksadesimal.";
    return { label, sha256: h || null };
  });
  if (Object.keys(fe).length) throw bad("Evidence belum valid.", fe);
  rejectSensitive("isian evidence", [target, operator, actual, reason, appVersion, ...(device ? Object.values(device) : []), ...(authenticator ? Object.values(authenticator) : []), ...references.map((r) => r.label)]);
  const body: EvidenceBody = { planVersion: PILOT_PLAN_VERSION, testId: def.id, title: def.title, description: def.description, expected: def.expected, environment, target, operator, executedAt: new Date(t).toISOString(),
    actual, result, reason: reason || null, appVersion, serverRelease: process.env.IPIT_RELEASE?.trim().slice(0, 64) || null, device, authenticator, attachments, references };
  const rec = tx(d.db, () => { const r = append(d, u, "evidence", def.id, null, body as unknown as Record<string, unknown>); audit(d.db, u, "pilot.evidence", "pilot_record", r.id, { testId: def.id, result, environment, recordHash: r.hash }, d.now()); return r; });
  return { id: rec.id, hash: rec.hash, test: testState(d, def) };
}
export function reviewEvidence(d: Deps, user: User | null, evidenceId: string, b: Record<string, unknown>) {
  const u = need(user, OPS);
  const ev = q.one<RecordRow>(d.db, "SELECT * FROM pilot_records WHERE id = ? AND kind = 'evidence'", evidenceId); if (!ev) throw notFound("Evidence");
  if (ev.actor_id === u.id) throw forbidden("Verifikasi harus oleh pihak kedua, bukan pencatat evidence.", "PILOT_SELF_REVIEW");
  const decision = s(b.decision, 10); if (decision !== "accept" && decision !== "reject") throw bad("Keputusan verifikasi: accept atau reject.", { decision: "accept/reject" });
  const note = s(b.note, 1000); if (decision === "reject" && note.length < 10) throw bad("Alasan penolakan wajib (min. 10 karakter).", { note: "Alasan penolakan wajib." });
  rejectSensitive("catatan verifikasi", [note]);
  if (q.one(d.db, "SELECT 1 FROM pilot_records WHERE kind = 'review' AND ref_id = ? AND actor_id = ?", ev.id, u.id)) throw conflict("PILOT_ALREADY_REVIEWED", "Anda sudah memverifikasi evidence ini.");
  const rec = tx(d.db, () => { const r = append(d, u, "review", ev.test_id, ev.id, { decision, note: note || null, evidenceHash: ev.hash }); audit(d.db, u, "pilot.review", "pilot_record", r.id, { evidenceId: ev.id, testId: ev.test_id, decision }, d.now()); return r; });
  return { id: rec.id, test: testState(d, testDef(ev.test_id!)!) };
}

// ------------------------------------------------------------------ Perhitungan status
type Rec = RecordRow & { body: Record<string, any> };
const load = (db: Deps["db"]) => q.all<RecordRow>(db, "SELECT * FROM pilot_records ORDER BY seq").map((r) => ({ ...r, body: JSON.parse(r.body_json) as Record<string, any> }));
const name = (db: Deps["db"], id: string) => q.one<{ name: string }>(db, "SELECT name FROM users WHERE id = ?", id)?.name ?? "?";

/** Syarat bukti untuk PASS. Mengembalikan daftar kekurangan (kosong = memenuhi). */
export function qualify(def: TestDef, e: EvidenceBody): string[] {
  const p: string[] = [];
  if (!REAL_ENVS.includes(e.environment)) p.push(`Lingkungan '${e.environment}' bukan lingkungan nyata — hasil otomatis/lokal tidak dihitung sebagai bukti pilot.`);
  else if (!def.req.envs.includes(e.environment)) p.push(`Uji ini harus dijalankan di ${def.req.envs.join("/")}.`);
  const n = e.attachments.length + e.references.filter((r) => r.sha256).length;
  if (n < def.req.minEvidence) p.push("Tidak ada lampiran atau rujukan ber-SHA-256 — centang manual tanpa bukti tidak dihitung.");
  if (def.req.device && !(e.device?.model && e.device?.os)) p.push("Perangkat/host (model & OS) wajib dicatat.");
  if (def.req.authenticator && !(e.authenticator?.app && e.authenticator?.version)) p.push("Aplikasi autentikator & versinya wajib dicatat.");
  if (def.req.diagnostic) {
    const diags = e.attachments.map((a) => a.diagnostic).filter((x): x is DiagSummary => !!x);
    const real = diags.filter((x) => x.isAndroid && x.webdriver !== true);
    if (!diags.length) p.push("Wajib melampirkan laporan Diagnostik Perangkat (JSON) dari ponsel yang diuji.");
    else if (!real.length) p.push(diags.some((x) => x.webdriver === true) ? "Laporan diagnostik dibuat oleh otomasi/webdriver (mis. Playwright) — bukan perangkat nyata." : "Laporan diagnostik bukan dari perangkat Android.");
    else {
      if (def.req.diagnostic.includes("geo") && !real.some((x) => x.geoOk > 0)) p.push("Diagnostik tanpa sampel GPS yang berhasil.");
      if (def.req.diagnostic.includes("camera") && !real.some((x) => x.cameraFresh)) p.push("Diagnostik tanpa foto baru dari kamera (galeri/berkas lama tidak dihitung).");
      if (def.req.diagnostic.includes("idb") && !real.some((x) => x.idbOk)) p.push("Diagnostik: uji IndexedDB tidak lulus.");
      if (def.req.diagnostic.includes("battery") && !real.some((x) => x.battery)) p.push("Diagnostik tanpa data baterai.");
    }
  }
  return p;
}
export type TestState = { id: string; stage: string; title: string; status: PilotStatus; reasons: string[]; evidenceCount: number; latest: null | { id: string; at: string; recordedBy: string; result: Result; environment: string; hash: string; reviews: { id: string; by: string; decision: string; note: string | null; at: string }[] }; acceptedReviewIds: string[] };
function testStateFrom(db: Deps["db"], def: TestDef, recs: Rec[]): TestState {
  const evs = recs.filter((r) => r.kind === "evidence" && r.test_id === def.id);
  const base = { id: def.id, stage: def.stage, title: def.title, evidenceCount: evs.length };
  if (!evs.length) return { ...base, status: "NOT VERIFIED", reasons: ["Belum ada evidence aktual."], latest: null, acceptedReviewIds: [] };
  const ev = evs.at(-1)!; const e = ev.body as EvidenceBody;
  const reviews = recs.filter((r) => r.kind === "review" && r.ref_id === ev.id);
  const latest = { id: ev.id, at: ev.at, recordedBy: name(db, ev.actor_id), result: e.result, environment: e.environment, hash: ev.hash, reviews: reviews.map((r) => ({ id: r.id, by: name(db, r.actor_id), decision: r.body.decision as string, note: (r.body.note as string | null) ?? null, at: r.at })) };
  if (e.result === "FAIL") return { ...base, status: "FAIL", reasons: [e.reason ?? "FAIL"], latest, acceptedReviewIds: [] };
  if (e.result === "BLOCKED") return { ...base, status: "BLOCKED", reasons: [e.reason ?? "BLOCKED"], latest, acceptedReviewIds: [] };
  const problems = qualify(def, e);
  const rejected = reviews.filter((r) => r.body.decision === "reject");
  const accepted = reviews.filter((r) => r.body.decision === "accept" && r.actor_id !== ev.actor_id);
  if (rejected.length) problems.push(...rejected.map((r) => `Ditolak verifikator: ${r.body.note}`));
  if (!problems.length && !accepted.length) problems.push("Menunggu verifikasi pihak kedua (super admin / admin provinsi selain pencatat).");
  return problems.length ? { ...base, status: "NOT VERIFIED", reasons: problems, latest, acceptedReviewIds: [] } : { ...base, status: "PASS", reasons: [], latest, acceptedReviewIds: accepted.map((r) => r.id) };
}
export const testState = (d: Pick<Deps, "db">, def: TestDef) => testStateFrom(d.db, def, load(d.db));

function aggregate(tests: TestState[], prereqOk: boolean): { status: PilotStatus; reasons: string[] } {
  const r = (st: PilotStatus, rs: string[]) => ({ status: st, reasons: rs });
  if (tests.some((t) => t.status === "FAIL")) return r("FAIL", tests.filter((t) => t.status === "FAIL").map((t) => `${t.id}: FAIL`));
  if (tests.some((t) => t.status === "BLOCKED")) return r("BLOCKED", tests.filter((t) => t.status === "BLOCKED").map((t) => `${t.id}: BLOCKED`));
  if (tests.length && tests.every((t) => t.status === "PASS")) return r("PASS", []);
  if (tests.some((t) => t.evidenceCount > 0)) {
    const open = tests.filter((t) => t.status !== "PASS").map((t) => t.id);
    return tests.every((t) => t.evidenceCount > 0) ? r("NOT VERIFIED", [`Evidence belum memenuhi syarat/terverifikasi: ${open.join(", ")}`]) : r("IN PROGRESS", [`Belum lulus: ${open.join(", ")}`]);
  }
  return prereqOk ? r("READY", ["Prasyarat terpenuhi; belum ada evidence."]) : r("NOT STARTED", ["Prasyarat belum PASS; belum ada evidence."]);
}
export type StageState = { id: string; n: number; title: string; description: string; status: PilotStatus; reasons: string[]; prerequisites: string[]; tests: TestState[]; computed?: Record<string, unknown> };
export type AreaState = { id: string; title: string; status: PilotStatus; reasons: string[]; snapshotHash: string; required: number; approvals: { by: string; at: string; note: string }[]; rejections: { by: string; at: string; note: string }[]; staleSignoffs: number; signed: boolean };
export type Workflow = { planVersion: string; generatedAt: string; stages: StageState[]; areas: AreaState[]; chain: ReturnType<typeof verifyPilotChain>; attachments: Awaited<ReturnType<typeof verifyPilotAttachments>> | null; decisions: { id: string; title: string; gateB: boolean; status: string }[]; approverReadiness: { required: number; ready: number; approvers: { name: string; mfa: boolean; hold: string | null }[] }; pilotComplete: boolean; rewardProduction: { status: "DISABLED"; reason: string } };

export async function computeWorkflow(d: Pick<Deps, "db" | "cfg" | "now" | "store">, o: { verifyFiles?: boolean } = {}): Promise<Workflow> {
  const recs = load(d.db);
  const states = new Map(PILOT_TESTS.map((t) => [t.id, testStateFrom(d.db, t, recs)]));
  const chain = verifyPilotChain(d.db);
  const attachments = o.verifyFiles === false ? null : await verifyPilotAttachments(d);
  const decisions = DECISIONS.map((x) => ({ id: x.id, title: x.title, gateB: x.gateB, status: effectiveDecision(d, x.id).status as string }));
  const required = d.cfg.governance.requiredApprovals;
  const approverRows = q.all<{ user_id: string; name: string; mfa: string | null }>(d.db, "SELECT DISTINCT g.user_id, u.name, m.status AS mfa FROM governance_approvers g JOIN users u ON u.id = g.user_id LEFT JOIN user_mfa m ON m.user_id = g.user_id WHERE g.revoked_at IS NULL AND u.active = 1");
  const approvers = approverRows.map((a) => ({ name: a.name, mfa: a.mfa === "active", hold: mfaHoldUntil(d, a.user_id) }));
  const readyApprovers = approvers.filter((a) => (a.mfa || !d.cfg.governance.mfaRequired) && !a.hold).length;

  const out: StageState[] = []; const byId = new Map<string, StageState>();
  const prereqOk = (st: StageDef) => st.prerequisites.every((p) => byId.get(p)?.status === "PASS");
  const evidenceStages = PILOT_STAGES.filter((x) => x.n <= 8).map((x) => x.id);
  for (const st of PILOT_STAGES) {
    const tests = st.tests.map((id) => states.get(id)!);
    let res = aggregate(tests, prereqOk(st)); let computed: Record<string, unknown> | undefined;
    if (st.computed === "governance-decisions") {
      const gate = decisions.filter((x) => x.gateB); const invalid = decisions.filter((x) => x.status === "invalid"); const open = gate.filter((x) => x.status !== "approved");
      computed = { gateBDecisions: gate.length, approved: decisions.filter((x) => x.status === "approved").length, pending: decisions.filter((x) => x.status !== "approved").map((x) => x.id) };
      res = invalid.length ? { status: "FAIL", reasons: [`Catatan keputusan tidak sah: ${invalid.map((x) => x.id).join(", ")}`] }
        : open.length ? { status: "BLOCKED", reasons: [`Keputusan pemilik belum APPROVED lewat governance resmi: ${open.map((x) => x.id).join(", ")}`] } : { status: "PASS", reasons: [] };
    } else if (st.computed === "approver-mfa") {
      computed = { required, ready: readyApprovers };
      if (readyApprovers < required && res.status !== "FAIL") res = { status: "BLOCKED", reasons: [`Approver ditunjuk ber-MFA aktif (tanpa masa tahan): ${readyApprovers}/${required}.`, ...res.reasons] };
    } else if (st.computed === "evidence-integrity") {
      const pending = evidenceStages.filter((id) => byId.get(id)?.status !== "PASS");
      computed = { chainIntact: chain.intact, entries: chain.entries, attachmentsOk: attachments?.ok ?? null };
      res = !chain.intact ? { status: "FAIL", reasons: [`Rantai evidence rusak di seq ${chain.firstBrokenSeq}.`] }
        : attachments && !attachments.ok ? { status: "FAIL", reasons: [`Lampiran evidence rusak/hilang: ${[...attachments.missing, ...attachments.mismatch, ...attachments.unreadable].length}.`] }
        : !pending.length ? { status: "PASS", reasons: [] }
        : recs.some((r) => r.kind === "evidence") ? { status: "IN PROGRESS", reasons: [`Tahap belum PASS: ${pending.map((id) => byId.get(id)!.n).join(", ")}`] } : { status: "NOT STARTED", reasons: ["Belum ada evidence."] };
    }
    const ss: StageState = { id: st.id, n: st.n, title: st.title, description: st.description, status: res.status, reasons: res.reasons, prerequisites: st.prerequisites, tests, ...(computed ? { computed } : {}) };
    out.push(ss); byId.set(st.id, ss);
  }
  // Sign-off per area: hanya sah untuk potret (snapshot) hasil saat ini; evidence berubah → sign-off lama kedaluwarsa.
  const signoffs = recs.filter((r) => r.kind === "signoff");
  const areas: AreaState[] = SIGNOFF_AREAS.map((a) => {
    const ts = a.tests.map((id) => states.get(id)!); const sts = a.stages.map((id) => byId.get(id)!);
    const snapshotHash = sha256(JSON.stringify(["ipit-pilot-area-v1", a.id, ts.map((t) => [t.id, t.status, t.latest?.id ?? null, t.acceptedReviewIds]), sts.map((x) => [x.id, x.status]),
      a.stages.includes("governance") ? decisions.map((x) => [x.id, x.status]) : []]));
    const notPass = [...ts.filter((t) => t.status !== "PASS").map((t) => `${t.id}: ${t.status}`), ...sts.filter((x) => x.status !== "PASS").map((x) => `Tahap ${x.n}: ${x.status}`)];
    const cur = signoffs.filter((r) => r.ref_id === a.id && r.body.snapshotHash === snapshotHash);
    const approvals = cur.filter((r) => r.body.decision === "approve").map((r) => ({ by: name(d.db, r.actor_id), at: r.at, note: r.body.note as string, uid: r.actor_id }));
    const uniq = [...new Map(approvals.map((x) => [x.uid, x])).values()].map(({ uid: _u, ...x }) => x);
    const rejections = cur.filter((r) => r.body.decision === "reject").map((r) => ({ by: name(d.db, r.actor_id), at: r.at, note: r.body.note as string }));
    const evidenceStatus: PilotStatus = notPass.length ? (ts.some((t) => t.status === "FAIL") || sts.some((x) => x.status === "FAIL") ? "FAIL" : ts.some((t) => t.status === "BLOCKED") || sts.some((x) => x.status === "BLOCKED") ? "BLOCKED" : "NOT VERIFIED") : "PASS";
    const signed = evidenceStatus === "PASS" && !rejections.length && uniq.length >= required;
    return { id: a.id, title: a.title, status: evidenceStatus, reasons: notPass, snapshotHash, required, approvals: uniq, rejections, staleSignoffs: signoffs.filter((r) => r.ref_id === a.id).length - cur.length, signed };
  });
  const so = byId.get("signoff")!;
  if (so.status === "PASS" || so.status === "READY" || so.status === "NOT STARTED" || so.status === "IN PROGRESS" || so.status === "NOT VERIFIED") {
    const opsPass = so.tests.every((t) => t.status === "PASS"); const evOk = byId.get("evidence")!.status === "PASS";
    if (areas.some((a) => a.rejections.length)) { so.status = "FAIL"; so.reasons = areas.filter((a) => a.rejections.length).map((a) => `Sign-off ditolak: ${a.title}`); }
    else if (opsPass && evOk && areas.every((a) => a.signed)) { so.status = "PASS"; so.reasons = []; }
    else if (so.status === "PASS") { so.status = "IN PROGRESS"; so.reasons = areas.filter((a) => !a.signed).map((a) => `Belum sign-off: ${a.title} (${a.approvals.length}/${a.required})`); if (!evOk) so.reasons.unshift("Tahap 9 (evidence) belum PASS."); }
  }
  const pilotComplete = so.status === "PASS";
  return { planVersion: PILOT_PLAN_VERSION, generatedAt: d.now().toISOString(), stages: out, areas, chain, attachments, decisions, approverReadiness: { required, ready: readyApprovers, approvers }, pilotComplete,
    rewardProduction: { status: "DISABLED", reason: "Modul pilot tidak mengaktifkan reward. Reward produksi tetap nonaktif sampai DEC-01/DEC-02/DEC-17 APPROVED lewat governance resmi, kebijakan reward disetujui, dan preflight DATA-REWARD-* PASS." } };
}

// ------------------------------------------------------------------ Sign-off
export async function signOff(d: Deps, user: User | null, b: Record<string, unknown>) {
  const u = need(user, ALL);
  const isApprover = !!q.one(d.db, "SELECT 1 FROM governance_approvers WHERE user_id = ? AND revoked_at IS NULL", u.id);
  if (u.role !== "super_admin" && !isApprover) throw forbidden("Sign-off pilot hanya oleh Super Admin atau approver governance yang ditunjuk.", "PILOT_SIGNER");
  const area = SIGNOFF_AREAS.find((a) => a.id === s(b.area, 40)); if (!area) throw notFound("Area sign-off");
  const decision = s(b.decision, 10); if (decision !== "approve" && decision !== "reject") throw bad("Keputusan sign-off: approve atau reject.", { decision: "approve/reject" });
  const note = s(b.note, 1000); if (note.length < 10) throw bad("Catatan sign-off wajib (min. 10 karakter): dasar keputusan.", { note: "Catatan wajib." });
  rejectSensitive("catatan sign-off", [note]);
  await reauth(d, u, b.password, "pilot.signoff");
  requireGovernanceMfa(d, u, b.otp, "pilot.signoff");
  const wf = await computeWorkflow(d);
  const st = wf.areas.find((a) => a.id === area.id)!;
  if (decision === "approve" && st.status !== "PASS") throw conflict("PILOT_AREA_NOT_PASS", `Area belum dapat disetujui — hasil aktual belum PASS (${st.reasons.slice(0, 5).join("; ")}). Tes otomatis yang lulus tidak cukup.`, { reasons: st.reasons });
  if (q.all<RecordRow>(d.db, "SELECT * FROM pilot_records WHERE kind = 'signoff' AND ref_id = ? AND actor_id = ?", area.id, u.id).some((r) => (JSON.parse(r.body_json) as Record<string, unknown>).snapshotHash === st.snapshotHash))
    throw conflict("PILOT_ALREADY_SIGNED", "Anda sudah memberi sign-off untuk hasil area ini.");
  const rec = tx(d.db, () => { const r = append(d, u, "signoff", null, area.id, { area: area.id, decision, note, snapshotHash: st.snapshotHash, areaStatus: st.status, signerIsApprover: isApprover }); audit(d.db, u, "pilot.signoff", "pilot_record", r.id, { area: area.id, decision, snapshotHash: st.snapshotHash }, d.now()); return r; });
  return { id: rec.id, area: (await computeWorkflow(d, { verifyFiles: false })).areas.find((a) => a.id === area.id)! };
}

// ------------------------------------------------------------------ Baca & laporan
export async function pilotWorkflow(d: Deps, user: User | null) { need(user, ALL); return computeWorkflow(d, { verifyFiles: false }); }
export function pilotTest(d: Deps, user: User | null, id: string) {
  need(user, ALL); const def = testDef(id); if (!def) throw notFound("Uji pilot");
  const recs = load(d.db);
  const history = recs.filter((r) => r.kind === "evidence" && r.test_id === id).reverse().map((r) => ({ id: r.id, seq: r.seq, at: r.at, recordedBy: name(d.db, r.actor_id), recordedRole: r.actor_role, hash: r.hash, evidence: r.body as EvidenceBody,
    qualification: (r.body as EvidenceBody).result === "PASS" ? qualify(def, r.body as EvidenceBody) : [],
    reviews: recs.filter((x) => x.kind === "review" && x.ref_id === r.id).map((x) => ({ id: x.id, by: name(d.db, x.actor_id), decision: x.body.decision, note: x.body.note ?? null, at: x.at })) }));
  return { test: def, state: testStateFrom(d.db, def, recs), history };
}
export async function pilotReport(d: Deps, user: User | null) {
  const u = need(user, OPS); const r = await buildPilotReport(d, u.name);
  audit(d.db, u, "pilot.report", "pilot", null, { chainHead: r.chain.headHash, entries: r.chain.entries }, d.now());
  return r;
}
/** Laporan tanpa pemeriksaan peran (dipakai CLI operator di server; pemanggil HTTP lewat pilotReport). */
export async function buildPilotReport(d: Pick<Deps, "db" | "cfg" | "now" | "store">, generatedBy: string) {
  const wf = await computeWorkflow(d);
  const recs = load(d.db);
  const evidence = PILOT_TESTS.map((t) => ({ id: t.id, stage: t.stage, title: t.title, expected: t.expected, ref: t.ref, state: wf.stages.flatMap((x) => x.tests).find((x) => x.id === t.id)!,
    history: recs.filter((r) => r.kind === "evidence" && r.test_id === t.id).map((r) => ({ id: r.id, at: r.at, hash: r.hash, recordedBy: name(d.db, r.actor_id), ...(r.body as EvidenceBody) })) }));
  return { kind: "IPIT-PILOT-REPORT/1", generatedBy, serverRelease: process.env.IPIT_RELEASE?.trim().slice(0, 64) || null, env: d.cfg.env, ...wf, evidence,
    statement: "Status dihitung dari evidence append-only berantai hash. PASS memerlukan bukti dari lingkungan nyata dan verifikasi pihak kedua. Laporan ini bukan bukti bila rantai/lampiran tidak utuh." };
}
export type PilotReport = Awaited<ReturnType<typeof buildPilotReport>>;
const md = (v: unknown) => String(v ?? "—").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
export function reportMarkdown(r: PilotReport): string {
  const L: string[] = [];
  L.push(`# Laporan Controlled Pilot — GENTANI/IPIT`, "", `- Dibuat: ${r.generatedAt} oleh ${md(r.generatedBy)}`, `- Rencana: ${r.planVersion}`, `- Rilis server: ${md(r.serverRelease)} · env: ${r.env}`,
    `- Rantai evidence: ${r.chain.intact ? "UTUH" : `RUSAK di seq ${r.chain.firstBrokenSeq}`} (${r.chain.entries} catatan, kepala ${r.chain.headHash?.slice(0, 16) ?? "—"})`,
    `- Lampiran: ${r.attachments ? (r.attachments.ok ? `utuh (${r.attachments.total})` : `RUSAK/HILANG ${[...r.attachments.missing, ...r.attachments.mismatch, ...r.attachments.unreadable].length}`) : "tidak diperiksa"}`,
    `- **Pilot selesai: ${r.pilotComplete ? "YA" : "TIDAK"}** · Reward produksi: **${r.rewardProduction.status}**`, "", `> ${r.statement}`, "", "## Tahapan", "", "| # | Tahap | Status | Catatan |", "|---|---|---|---|");
  for (const s of r.stages) L.push(`| ${s.n} | ${md(s.title)} | **${s.status}** | ${md(s.reasons.slice(0, 3).join("; "))} |`);
  L.push("", "## Keputusan pemilik (register governance)", "", "| ID | Gate B | Status |", "|---|---|---|");
  for (const x of r.decisions) L.push(`| ${x.id} | ${x.gateB ? "ya" : "—"} | ${x.status} |`);
  L.push("", `Approver ber-MFA siap: ${r.approverReadiness.ready}/${r.approverReadiness.required}`, "", "## Sign-off", "", "| Area | Hasil aktual | Sign-off | Catatan |", "|---|---|---|---|");
  for (const a of r.areas) L.push(`| ${md(a.title)} | **${a.status}** | ${a.signed ? "TERTANDA" : `${a.approvals.length}/${a.required}`}${a.rejections.length ? ` · DITOLAK ${a.rejections.length}` : ""}${a.staleSignoffs ? ` · ${a.staleSignoffs} kedaluwarsa` : ""} | ${md([...a.approvals.map((x) => `${x.by} (${x.at})`), ...a.reasons.slice(0, 3)].join("; "))} |`);
  L.push("", "## Uji & evidence", "", "| Uji | Judul | Status | Evidence terakhir | Alasan |", "|---|---|---|---|---|");
  for (const t of r.evidence) { const h = t.history.at(-1); L.push(`| ${t.id} | ${md(t.title)} | **${t.state.status}** | ${h ? `${h.result} · ${h.environment} · ${md(h.target)} · ${md(h.operator)} · ${h.executedAt} · v${md(h.appVersion)} · ${h.attachments.length} lampiran · #${h.hash.slice(0, 12)}` : "—"} | ${md(t.state.reasons.slice(0, 2).join("; "))} |`); }
  L.push("", "## Rincian evidence", "");
  for (const t of r.evidence) for (const h of t.history) {
    L.push(`### ${t.id} — ${md(h.title)} (${h.at})`, "", `- Deskripsi: ${md(h.description)}`, `- Lingkungan: ${h.environment} · Target: ${md(h.target)}${h.device ? ` · Perangkat: ${md(h.device.model)} / ${md(h.device.os)} / ${md(h.device.browser)}` : ""}${h.authenticator ? ` · Autentikator: ${md(h.authenticator.app)} ${md(h.authenticator.version)}` : ""}`,
      `- Operator: ${md(h.operator)} · dicatat oleh ${md(h.recordedBy)} · dilaksanakan ${h.executedAt} (UTC) · versi diuji ${md(h.appVersion)} · rilis server ${md(h.serverRelease)}`,
      `- Diharapkan: ${md(h.expected)}`, `- Aktual: ${md(h.actual)}`, `- Hasil: **${h.result}**${h.reason ? ` · Alasan: ${md(h.reason)}` : ""}`,
      ...h.attachments.map((a) => `- Lampiran: ${md(a.fileName)} (${a.mime}, ${a.size} B) sha256 ${a.sha256}${a.diagnostic ? ` · diagnostik: Android=${a.diagnostic.isAndroid}, webdriver=${a.diagnostic.webdriver}, GPS ok=${a.diagnostic.geoOk}, kamera baru=${a.diagnostic.cameraFresh}` : ""}`),
      ...h.references.map((x) => `- Rujukan: ${md(x.label)}${x.sha256 ? ` sha256 ${x.sha256}` : ""}`), `- Hash catatan: ${h.hash}`, "");
  }
  return L.join("\n") + "\n";
}
export async function pilotIntegrity(d: Deps, user: User | null) { need(user, OPS); return { chain: verifyPilotChain(d.db), attachments: await verifyPilotAttachments(d) }; }
