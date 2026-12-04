import { todayIso } from "@/lib/field-date";
// Catatan persetujuan (consent) petani — append-only, versi teks pemberitahuan dicatat. Sistem MENCATAT dan MENEGAKKAN persetujuan;
// sistem TIDAK menentukan dasar hukum, isi pemberitahuan, atau keabsahan persetujuan (itu keputusan pemilik program + tinjauan hukum).
import type { Deps } from "./types";
import { q } from "./db";
import { uuid } from "./crypto";
import { audit } from "./audit";
import { bad, HttpError } from "./http";
import { require_, type User } from "./auth";
import { activeCompanionId, getFarmerScoped } from "./scope";

export type Purpose = "data_collection" | "ai_processing";
export const PURPOSES: Purpose[] = ["data_collection", "ai_processing"];
const STATUSES = ["granted", "withdrawn", "refused"] as const;
/** Kosakata metode sama dengan formulir frontend (src/config/farmers.ts → consentMethodOptions). */
export const METHODS = ["tertulis", "lisan-direkam", "digital", "lainnya"] as const;
export type ConsentInput = { purpose: Purpose; status: (typeof STATUSES)[number]; method: (typeof METHODS)[number]; methodNote: string | null; noticeVersion: string; givenOn: string | null; evidenceRef: string | null; reason: string | null };
type Row = { id: string; farmer_id: string; purpose: Purpose; status: string; notice_version: string; method: string; method_note: string | null; given_on: string | null; evidence_ref: string | null; reason: string | null; recorded_by: string; recorded_at: string };

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const view = (d: Deps, r: Row) => ({ id: r.id, purpose: r.purpose, status: r.status, noticeVersion: r.notice_version, method: r.method, methodNote: r.method_note, givenOn: r.given_on, evidenceRef: r.evidence_ref, reason: r.reason, recordedAt: r.recorded_at, recordedByName: q.one<{ name: string }>(d.db, "SELECT name FROM users WHERE id = ?", r.recorded_by)?.name ?? null });

export function currentConsent(d: Pick<Deps, "db">, farmerId: string, purpose: Purpose): Row | null {
  return q.one<Row>(d.db, "SELECT * FROM consent_records WHERE farmer_id = ? AND purpose = ? ORDER BY recorded_at DESC, rowid DESC LIMIT 1", farmerId, purpose);
}
/** true bila persetujuan tidak diwajibkan (hanya non-produksi) ATAU status terkini 'granted'. */
export function hasConsent(d: Pick<Deps, "db" | "cfg">, farmerId: string, purpose: Purpose): boolean {
  if (!d.cfg.consent.required) return true;
  return currentConsent(d, farmerId, purpose)?.status === "granted";
}
export function assertDataCollectionConsent(d: Deps, farmerId: string) {
  if (!hasConsent(d, farmerId, "data_collection")) throw new HttpError(409, "CONSENT_REQUIRED", "Persetujuan pengumpulan data petani belum tercatat atau sudah dicabut. Catat persetujuan sebelum menambah data.");
}

export function parseConsent(d: Pick<Deps, "cfg" | "now">, b: unknown, path = "consent"): ConsentInput {
  const o = (b && typeof b === "object" ? b : {}) as Record<string, unknown>; const e: Record<string, string> = {};
  const purpose = o.purpose as Purpose; if (!PURPOSES.includes(purpose)) e[`${path}.purpose`] = "data_collection | ai_processing";
  const status = o.status as ConsentInput["status"]; if (!STATUSES.includes(status)) e[`${path}.status`] = "granted | withdrawn | refused";
  const method = o.method as ConsentInput["method"]; if (!METHODS.includes(method)) e[`${path}.method`] = METHODS.join(" | ");
  const methodNote = typeof o.methodNote === "string" && o.methodNote.trim() ? o.methodNote.trim().slice(0, 200) : null;
  if (method === "lainnya" && !methodNote) e[`${path}.methodNote`] = "Jelaskan cara persetujuan diperoleh.";
  const noticeVersion = typeof o.noticeVersion === "string" ? o.noticeVersion.trim() : "";
  if (!/^[\w.\-]{1,40}$/.test(noticeVersion)) e[`${path}.noticeVersion`] = "Versi teks pemberitahuan wajib (huruf/angka/titik/tanda hubung, maks 40).";
  else if (d.cfg.consent.noticeVersion && noticeVersion !== d.cfg.consent.noticeVersion) e[`${path}.noticeVersion`] = `Versi teks pemberitahuan yang berlaku adalah ${d.cfg.consent.noticeVersion}.`;
  const givenOn = typeof o.givenOn === "string" && o.givenOn ? o.givenOn : null;
  if (givenOn && (!isDate(givenOn) || givenOn > todayIso(d.now()))) e[`${path}.givenOn`] = "Tanggal tidak valid atau di masa depan.";
  if (status === "granted" && !givenOn) e[`${path}.givenOn`] = "Tanggal persetujuan diberikan wajib diisi.";
  const evidenceRef = typeof o.evidenceRef === "string" && o.evidenceRef.trim() ? o.evidenceRef.trim() : null;
  if (evidenceRef && evidenceRef.length > 80) e[`${path}.evidenceRef`] = "Maksimal 80 karakter.";
  const reason = typeof o.reason === "string" && o.reason.trim() ? o.reason.trim().slice(0, 300) : null;
  if (status === "withdrawn" && (!reason || reason.length < 5)) e[`${path}.reason`] = "Alasan pencabutan wajib (min. 5 karakter).";
  if (Object.keys(e).length) throw bad("Catatan persetujuan belum valid.", e);
  return { purpose, status, method, methodNote, noticeVersion, givenOn, evidenceRef, reason };
}

/**
 * Memetakan objek `consent` dari wizard frontend ({informed, given, consentDate, method, methodNote, textVersion}) menjadi catatan
 * persetujuan PENGUMPULAN DATA. informed && given → granted; selain itu → refused (pendataan lalu ditolak bila persetujuan wajib).
 */
export function fromWizardConsent(d: Pick<Deps, "cfg" | "now">, c: unknown): ConsentInput {
  const o = (c && typeof c === "object" ? c : {}) as Record<string, unknown>;
  return parseConsent(d, { purpose: "data_collection", status: o.informed === true && o.given === true ? "granted" : "refused", method: o.method, methodNote: o.methodNote, noticeVersion: o.textVersion, givenOn: o.consentDate }, "consent");
}

/** Menyisipkan satu catatan (dipanggil di dalam transaksi pemanggil). Audit TIDAK memuat rujukan dokumen/alasan/catatan (minimisasi). */
export function insertConsent(d: Deps, u: User, farmerId: string, c: ConsentInput) {
  const id = uuid();
  q.run(d.db, "INSERT INTO consent_records(id,farmer_id,purpose,status,notice_version,method,method_note,given_on,evidence_ref,reason,recorded_by,recorded_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
    id, farmerId, c.purpose, c.status, c.noticeVersion, c.method, c.methodNote, c.givenOn, c.evidenceRef, c.reason, u.id, d.now().toISOString());
  audit(d.db, u, `consent.${c.status}`, "farmer", farmerId, { consentId: id, purpose: c.purpose, noticeVersion: c.noticeVersion, method: c.method }, d.now());
  return id;
}

export function recordConsent(d: Deps, user: User | null, farmerId: string, b: Record<string, unknown>) {
  const u = require_(user, "farmer:update"); getFarmerScoped(d.db, u, farmerId);
  if (u.role === "youth_companion" && activeCompanionId(d.db, farmerId) !== u.id) throw new HttpError(403, "COMPANION_NOT_AUTHORIZED", "Anda bukan pendamping aktif petani ini.");
  const c = parseConsent(d, b);
  const cur = currentConsent(d, farmerId, c.purpose);
  if (c.status === "withdrawn" && cur?.status !== "granted") throw new HttpError(409, "INVALID_TRANSITION", "Hanya persetujuan yang berlaku yang dapat dicabut.");
  if (cur && cur.status === c.status && cur.notice_version === c.noticeVersion) throw new HttpError(409, "CONSENT_UNCHANGED", "Status persetujuan sudah demikian.");
  insertConsent(d, u, farmerId, c);
  return listConsents(d, u, farmerId);
}

export function listConsents(d: Deps, user: User | null, farmerId: string) {
  const u = require_(user, "farmer:read"); getFarmerScoped(d.db, u, farmerId);
  const rows = q.all<Row>(d.db, "SELECT * FROM consent_records WHERE farmer_id = ? ORDER BY recorded_at DESC, rowid DESC", farmerId);
  const cur = (p: Purpose) => { const r = currentConsent(d, farmerId, p); return { status: r?.status ?? "none", noticeVersion: r?.notice_version ?? null, recordedAt: r?.recorded_at ?? null, effective: hasConsent(d, farmerId, p) }; };
  return { required: d.cfg.consent.required, currentNoticeVersion: d.cfg.consent.noticeVersion, current: { dataCollection: cur("data_collection"), aiProcessing: cur("ai_processing") }, history: rows.map((r) => view(d, r)),
    notice: "Sistem hanya mencatat persetujuan. Isi pemberitahuan dan dasar hukum ditetapkan pemilik program (DRAFT sampai disetujui)." };
}

/** Ringkasan persetujuan pengumpulan data dalam bentuk yang dibaca frontend (Farmer.consent). null bila belum ada. */
export function consentForView(d: Pick<Deps, "db">, farmerId: string) {
  const r = currentConsent(d, farmerId, "data_collection"); if (!r) return null;
  return { informed: r.status === "granted", given: r.status === "granted", status: r.status, consentDate: r.given_on, method: r.method, methodNote: r.method_note, textVersion: r.notice_version, evidence: null, recordedAt: r.recorded_at,
    aiProcessing: currentConsent(d, farmerId, "ai_processing")?.status ?? "none" };
}
