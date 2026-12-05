// Pendaftaran pemuda pendamping (Phase 02: src/services/ipit/registration.service.ts, application.service.ts).
// Publik (tanpa sesi) — dibatasi laju di router. Data pribadi disimpan TERENKRIPSI (profile_enc, nik_enc); NIK di-HMAC untuk cegah ganda;
// dokumen diperiksa dari ISI berkas dan disimpan terenkripsi di penyimpanan privat. Validasi memakai modul frontend yang sama (validation.ts).
// Keputusan pendaftaran (setujui/perbaiki/tolak/buka kembali) oleh Super Admin & Admin Provinsi; cek status & perbaikan publik — lihat bagian bawah.
import type { Deps } from "./types";
import { q, tx } from "./db";
import { hashPassword, hmac, maskNik, uuid } from "./crypto";
import { audit } from "./audit";
import { bad, conflict, HttpError } from "./http";
import { require_, type Role, type User } from "./auth";
import { notify } from "./notifications";
import { sniff, fileHash, compressPhoto } from "./images";
import { STORE_JPEG_QUALITY, STORE_LONG_SIDE } from "@/features/ipit/image-quality";
import { randomBytes } from "node:crypto";
import { latestCheck, latestOutcomeSql, startRegistrationCheck } from "./registration-checks";
import { validateEducation, validateIdentity, validateResidence, emptyValues } from "@/features/ipit/validation";
import { documentRequirements } from "@/config/ipit";
import type { RegistrationValues } from "@/features/ipit/types";
import { ALLOWED_DECISIONS, DECISION_NOTE_MAX, DECISION_NOTE_MIN, DECISION_TARGET, REVISABLE_DOC_FIELDS, isRevisableField, type RegistrationDecision, type RevisableField, type StoredRegistrationStatus } from "@/features/ipit/registration-review";

const aad = (f: string, id: string) => `youth_registrations.${f}:${id}`;
const TEXT_FIELDS = Object.keys(emptyValues).filter((k) => !k.startsWith("consent")) as (keyof RegistrationValues)[];
const ALPH = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const regNumber = (now: Date) => `REG-${now.getFullYear()}-${[...randomBytes(8)].map((b) => ALPH[b % ALPH.length]).join("")}`; // acak: tidak dapat ditebak/diurutkan

export type RegFile = { field: string; data: Buffer; name: string };
export async function submitRegistration(d: Deps, fields: Record<string, string>, files: RegFile[]) {
  const v = { ...emptyValues } as RegistrationValues;
  for (const k of TEXT_FIELDS) (v as Record<string, unknown>)[k] = (fields[k] ?? "").slice(0, 2000);
  const fe = { ...validateIdentity(v, d.now()), ...validateResidence(v), ...validateEducation(v) };
  for (const req of documentRequirements) {
    const f = files.find((x) => x.field === req.id);
    if (!f) { if (req.required) fe[req.id] = `${req.label} wajib diunggah.`; continue; }
    if (!f.data.length || f.data.length > req.maxSizeMB * 1024 * 1024) { fe[req.id] = `Ukuran berkas maksimal ${req.maxSizeMB} MB.`; continue; }
    const s = sniff(f.data); if (!s || !req.accept.includes(s.mime)) fe[req.id] = "Jenis berkas tidak didukung.";
  }
  if (files.some((f) => !documentRequirements.some((r) => r.id === f.field))) fe.documents = "Berkas tidak dikenal.";
  if (Object.keys(fe).length) throw bad("Data pendaftaran belum valid. Periksa kembali isian Anda.", fe);
  const nik = v.nik.trim(); const nikHash = hmac(d.cfg.hmacKey, nik);
  if (q.one(d.db, "SELECT 1 FROM youth_registrations WHERE nik_hash = ?", nikHash)) throw conflict("DUPLICATE_REGISTRATION", "NIK ini sudah pernah didaftarkan. Hubungi admin program bila Anda perlu memperbarui pendaftaran.");
  const id = uuid(); const now = d.now(); const number = regNumber(now);
  const { nik: _n, ...profile } = v; void _n;
  const stored: { key: string; f: RegFile; mime: string }[] = [];
  try {
    for (const f0 of files) { const key = `registration/${id}/${f0.field}`; const { f, mime } = await shrink(f0); await d.store.put(key, f.data, mime); stored.push({ key, f, mime }); }
    tx(d.db, () => {
      q.run(d.db, "INSERT INTO youth_registrations(id,registration_number,full_name,nik_enc,nik_hash,nik_masked,email_hash,profile_enc,province,regency,status,consent_notice_version,consent_recorded_at,submitted_at) VALUES (?,?,?,?,?,?,?,?,?,?,'menunggu-verifikasi',?,?,?)",
        id, number, v.fullName.trim(), d.cfg.keyring.encryptField(nik, aad("nik_enc", id)), nikHash, maskNik(nik), hmac(d.cfg.hmacKey, v.email.trim().toLowerCase()),
        d.cfg.keyring.encryptField(JSON.stringify(profile), aad("profile_enc", id)), v.provinceName.trim(), v.regencyName.trim(), d.cfg.consent.noticeVersion, now.toISOString(), now.toISOString());
      for (const s of stored) q.run(d.db, "INSERT INTO youth_registration_documents(id,registration_id,doc_type,storage_key,sha256,mime,size_bytes,file_name,uploaded_at) VALUES (?,?,?,?,?,?,?,?,?)",
        uuid(), id, s.f.field, s.key, fileHash(s.f.data), s.mime, s.f.data.length, s.f.name.replace(/[^\w.\- ()]/g, "_").slice(0, 120) || s.f.field, now.toISOString());
      audit(d.db, null, "registration.submit", "registration", id, { registrationNumber: number, province: v.provinceName.trim(), documents: stored.map((s) => s.f.field) }, now);
    });
  } catch (e) {
    for (const s of stored) await d.store.delete(s.key);
    // Balapan: dua pendaftaran paralel NIK sama — yang kalah mendapat 409 yang sama dengan jalur berurutan (bukan 500).
    if (/UNIQUE constraint failed: youth_registrations\.nik_hash/.test((e as Error).message)) throw conflict("DUPLICATE_REGISTRATION", "NIK ini sudah pernah didaftarkan. Hubungi admin program bila Anda perlu memperbarui pendaftaran.");
    throw e;
  }
  // Pemeriksaan otomatis (dekode gambar, foto ganda, OCR KTP — dapat > 30 dtk untuk foto yang sulit dibaca) TIDAK menahan respons:
  // pendaftaran sudah tersimpan & berstatus menunggu-verifikasi; hasil pemeriksaan diterapkan begitu selesai (applyOutcome memeriksa ulang status).
  scheduleRegistrationCheck(d, id, "submit", v.provinceName.trim(), `${v.fullName.trim()} (${number}) menunggu verifikasi.`);
  return { registrationNumber: number, submittedAt: now.toISOString() };
}

/** Pemeriksaan pendaftaran yang sedang berjalan di latar belakang (dilacak agar shutdown & tes dapat menunggu sampai selesai). */
const inflightChecks = new Set<Promise<void>>();
function scheduleRegistrationCheck(d: Deps, id: string, trigger: "submit" | "resubmit", province: string, body: string) {
  const p: Promise<void> = new Promise<void>((res) => setImmediate(res)) // respons HTTP dikirim lebih dulu
    .then(() => runCheckSafely(d, id, trigger, province, body))
    .catch((e) => console.error("[registration-check]", (e as Error).message))
    .finally(() => { inflightChecks.delete(p); });
  inflightChecks.add(p);
}
/** Menunggu semua pemeriksaan latar belakang selesai (termasuk yang dijadwalkan selama menunggu). false bila batas waktu habis. */
export async function settleRegistrationChecks(timeoutMs = Infinity): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (inflightChecks.size) {
    const left = deadline - Date.now(); if (left <= 0) return false;
    let timer: NodeJS.Timeout | undefined;
    const timedOut = await Promise.race([Promise.allSettled([...inflightChecks]).then(() => false), new Promise<boolean>((r) => { timer = setTimeout(() => r(true), Math.min(left, 2 ** 31 - 1)); })]);
    clearTimeout(timer); if (timedOut) return false;
  }
  return true;
}
export const pendingRegistrationChecks = () => inflightChecks.size;

/** Pemeriksaan otomatis setelah simpan. Bila pemeriksaan itu sendiri gagal (bug/DB), admin tetap diberi tahu: pendaftaran tidak hilang dari antrean. */
async function runCheckSafely(d: Deps, id: string, trigger: "submit" | "resubmit", province: string, body: string) {
  try { await startRegistrationCheck(d, id, trigger); }
  catch (e) {
    console.error("[registration-check]", (e as Error).message);
    notifyReviewers(d, id, province, trigger === "submit" ? "registration.submitted" : "registration.resubmitted", trigger === "submit" ? "Pendaftaran pemuda baru" : "Perbaikan pendaftaran masuk", `${body} Pemeriksaan otomatis gagal; periksa manual.`);
  }
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Keputusan pendaftaran (keputusan pemilik program 2026-12-04).

export type RegRow = { id: string; registration_number: string; full_name: string; nik_enc: string; nik_masked: string; email_hash: string; profile_enc: string; province: string; regency: string;
  status: StoredRegistrationStatus; public_note: string | null; submitted_at: string; revision_fields_json: string | null; revision_count: number; decided_by: string | null; decided_at: string | null; account_user_id: string | null; updated_at: string | null };
export type Row = RegRow;

/** Foto diperkecil & dikompres sebelum disimpan (hemat penyimpanan, metadata EXIF/GPS terbuang). PDF disimpan apa adanya. */
async function shrink(f: RegFile): Promise<{ f: RegFile; mime: string }> {
  const c = await compressPhoto(f.data, sniff(f.data)!.mime, STORE_LONG_SIDE, STORE_JPEG_QUALITY);
  return { f: c.compressed ? { ...f, data: c.data, name: f.name.replace(/.(png|jpe?g)$/i, "") + ".jpg" } : f, mime: c.mime };
}
export type Profile = Omit<RegistrationValues, "nik">;
export const nikOf = (d: Deps, r: Pick<RegRow, "id" | "nik_enc">) => d.cfg.keyring.decryptField(r.nik_enc, aad("nik_enc", r.id));
export const profileOf = (d: Deps, r: Pick<RegRow, "id" | "profile_enc">): Profile => JSON.parse(d.cfg.keyring.decryptField(r.profile_enc, aad("profile_enc", r.id))) as Profile;
const fieldsOf = (r: Pick<RegRow, "revision_fields_json">): RevisableField[] => { try { const x = JSON.parse(r.revision_fields_json ?? "[]"); return Array.isArray(x) ? x.filter(isRevisableField) : []; } catch { return []; } };

/** Super Admin: semua provinsi. Admin Provinsi: hanya pendaftar di provinsinya (province NULL = tidak ada akses). */
const inScope = (u: User, r: Pick<RegRow, "province">) => u.role === "super_admin" || (u.role === "provincial_admin" && !!u.province && u.province === r.province);
export function getScoped(d: Deps, u: User, id: string): RegRow {
  const r = q.one<RegRow>(d.db, "SELECT * FROM youth_registrations WHERE id = ?", id);
  if (!r || !inScope(u, r)) throw new HttpError(404, "NOT_FOUND", "Pendaftaran tidak ditemukan.");
  return r;
}
/** Penerima notifikasi pendaftaran: Super Admin aktif + Admin Provinsi aktif di provinsi pendaftar. */
export function notifyReviewers(d: Deps, regId: string, province: string, kind: string, title: string, body: string, actorId?: string) {
  const ids = q.all<{ id: string }>(d.db, "SELECT id FROM users WHERE active = 1 AND (role = 'super_admin' OR (role = 'provincial_admin' AND province = ?))", province).map((x) => x.id);
  notify(d, ids, { kind, title, body, link: `/ipit/dashboard/pendaftaran/${regId}`, entityType: "registration", entityId: regId }, actorId);
}
export const docsOf = (d: Deps, regId: string) => q.all<{ id: string; doc_type: string; mime: string; size_bytes: number; file_name: string; uploaded_at: string; sha256: string }>(d.db,
  "SELECT id, doc_type, mime, size_bytes, file_name, uploaded_at, sha256 FROM youth_registration_documents WHERE registration_id = ? AND purged_at IS NULL AND replaced_at IS NULL ORDER BY uploaded_at", regId);

/** GET /ipit/registrations — daftar berhalaman untuk verifikator (NIK tersamar; profil tetap terenkripsi). Filter: status, pencarian nama/nomor. */
export function listRegistrations(d: Deps, user: User | null, p: { page?: number; pageSize?: number; status?: string; q?: string }) {
  const u = require_(user, "registration:review");
  const size = Math.min(50, Math.max(1, p.pageSize ?? 20)); const page = Math.max(1, p.page ?? 1);
  const where: string[] = []; const params: unknown[] = [];
  if (u.role !== "super_admin") { if (!u.province) return { items: [], total: 0, page, pageSize: size }; where.push("province = ?"); params.push(u.province); }
  if (p.status) { where.push("status = ?"); params.push(p.status); }
  const term = (p.q ?? "").trim().slice(0, 80);
  if (term) { where.push("(full_name LIKE ? ESCAPE '\\' OR registration_number LIKE ? ESCAPE '\\')"); const like = `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`; params.push(like, like); }
  const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const total = q.one<{ n: number }>(d.db, `SELECT COUNT(*) AS n FROM youth_registrations ${w}`, ...params)!.n;
  const items = q.all<RegRow & { check_outcome: string | null }>(d.db, `SELECT *, ${latestOutcomeSql} AS check_outcome FROM youth_registrations ${w} ORDER BY CASE status WHEN 'menunggu-verifikasi' THEN 0 WHEN 'perlu-perbaikan' THEN 1 ELSE 2 END, COALESCE(updated_at, submitted_at) DESC LIMIT ? OFFSET ?`, ...params, size, (page - 1) * size)
    .map((r) => ({ id: r.id, registrationNumber: r.registration_number, fullName: r.full_name, nikMasked: r.nik_masked, provinceName: r.province, regencyName: r.regency, status: r.status, submittedAt: r.submitted_at, updatedAt: r.updated_at, revisionCount: r.revision_count, checkOutcome: r.check_outcome,
      documents: docsOf(d, r.id).map((x) => x.doc_type) }));
  return { items, total, page, pageSize: size };
}

/** GET /ipit/registrations/:id — detail untuk verifikator: profil didekripsi (tanpa NIK lengkap), dokumen aktif, riwayat keputusan. Akses dicatat di audit. */
export function getRegistration(d: Deps, user: User | null, id: string) {
  const u = require_(user, "registration:review");
  const r = getScoped(d, u, id); const profile = profileOf(d, r);
  audit(d.db, u, "registration.read", "registration", r.id, {}, d.now());
  const history = q.all<{ id: string; action: string; from_status: string; to_status: string; note: string | null; fields_json: string | null; actor_id: string | null; actor_name: string | null; created_at: string; by_system: number }>(d.db,
    "SELECT x.*, us.name AS actor_name FROM youth_registration_decisions x LEFT JOIN users us ON us.id = x.actor_id WHERE x.registration_id = ? ORDER BY x.created_at, x.rowid", r.id)
    .map((h) => ({ id: h.id, action: h.action, fromStatus: h.from_status, toStatus: h.to_status, note: h.note, fields: fieldsOf({ revision_fields_json: h.fields_json }), actorName: h.by_system ? "Sistem (pemeriksaan otomatis)" : h.actor_id ? h.actor_name ?? "(akun dihapus)" : "Pendaftar", bySystem: !!h.by_system, at: h.created_at }));
  return {
    id: r.id, registrationNumber: r.registration_number, fullName: r.full_name, nikMasked: r.nik_masked, provinceName: r.province, regencyName: r.regency,
    status: r.status, publicNote: r.public_note, revisionFields: r.status === "perlu-perbaikan" ? fieldsOf(r) : [], revisionCount: r.revision_count,
    submittedAt: r.submitted_at, updatedAt: r.updated_at, decidedAt: r.decided_at, accountUserId: r.account_user_id, accountActivation: accountActivation(d, r),
    profile, documents: docsOf(d, r.id).map((x) => ({ id: x.id, docType: x.doc_type, mime: x.mime, sizeBytes: x.size_bytes, fileName: x.file_name, uploadedAt: x.uploaded_at })),
    allowedDecisions: ALLOWED_DECISIONS[r.status] ?? [], history, check: latestCheck(d, r.id),
  };
}

/** GET /ipit/registrations/:id/documents/:docId — isi dokumen (didekripsi; hash diverifikasi). Akses dicatat di audit. */
export async function getRegistrationDocument(d: Deps, user: User | null, id: string, docId: string) {
  const u = require_(user, "registration:review");
  const r = getScoped(d, u, id);
  const doc = q.one<{ id: string; storage_key: string; sha256: string; mime: string; file_name: string; doc_type: string }>(d.db,
    "SELECT id, storage_key, sha256, mime, file_name, doc_type FROM youth_registration_documents WHERE id = ? AND registration_id = ? AND purged_at IS NULL", docId, r.id);
  if (!doc) throw new HttpError(404, "NOT_FOUND", "Dokumen tidak ditemukan.");
  const data = await d.store.get(doc.storage_key);
  if (!data) throw new HttpError(404, "NOT_FOUND", "Berkas dokumen tidak tersedia.");
  if (fileHash(data) !== doc.sha256) throw new HttpError(500, "INTEGRITY", "Integritas berkas dokumen tidak sesuai. Hubungi operator.");
  audit(d.db, u, "registration.document.read", "registration", r.id, { documentId: doc.id, docType: doc.doc_type }, d.now());
  return { data, mime: doc.mime, fileName: doc.file_name.replace(/["\\\r\n]/g, "_"), sha256: doc.sha256 };
}

const PUBLIC_NOTE_APPROVED = "Pendaftaran Anda disetujui dan akun pendamping sudah dibuat. Aktifkan akun dengan membuat kata sandi Anda sendiri di halaman ini, lalu masuk ke IPIT.";

/**
 * POST /ipit/registrations/:id/decision — { decision: approve|revise|reject|reopen, note, fields?: RevisableField[], expectedStatus? }.
 * approve: akun pendamping (email, nama, provinsi dari formulir) dibuat dalam transaksi yang sama; kata sandi sementara dikembalikan SEKALI dan tidak disimpan/dicatat.
 * revise/reopen: wajib catatan + minimal satu isian yang harus diperbaiki. reject: wajib catatan; final kecuali dibuka kembali (reopen).
 */
export async function decideRegistration(d: Deps, user: User | null, id: string, b: Record<string, unknown>) {
  const u = require_(user, "registration:review");
  const r = getScoped(d, u, id);
  const decision = b.decision as RegistrationDecision;
  if (!["approve", "revise", "reject", "reopen"].includes(decision)) throw bad("Keputusan tidak dikenal.", { decision: "Pilih setujui, minta perbaikan, tolak, atau buka kembali." });
  if (typeof b.expectedStatus === "string" && b.expectedStatus !== r.status) throw conflict("STATUS_CHANGED", "Status pendaftaran sudah berubah. Muat ulang halaman lalu periksa kembali.", { status: r.status });
  if (!(ALLOWED_DECISIONS[r.status] ?? []).includes(decision)) throw conflict("DECISION_NOT_ALLOWED", `Keputusan ini tidak dapat diambil untuk pendaftaran berstatus "${r.status}".`, { status: r.status });
  const note = typeof b.note === "string" ? b.note.trim() : "";
  const fe: Record<string, string> = {};
  if (decision !== "approve" && note.length < DECISION_NOTE_MIN) fe.note = `Catatan untuk pendaftar wajib diisi (min. ${DECISION_NOTE_MIN} karakter).`;
  if (note.length > DECISION_NOTE_MAX) fe.note = `Catatan maksimal ${DECISION_NOTE_MAX} karakter.`;
  let fields: RevisableField[] = [];
  if (decision === "revise" || decision === "reopen") {
    const raw = Array.isArray(b.fields) ? b.fields : [];
    fields = [...new Set(raw.filter(isRevisableField))];
    if (!fields.length || fields.length !== raw.length) fe.fields = "Pilih minimal satu isian yang perlu diperbaiki (hanya isian yang dikenal).";
  }
  if (Object.keys(fe).length) throw bad("Periksa kembali keputusan Anda.", fe);
  const to = DECISION_TARGET[decision]; const now = d.now().toISOString();

  let account: { userId: string; email: string; activationPending: true } | null = null;
  let passwordHash = ""; let email = "";
  if (decision === "approve") {
    email = profileOf(d, r).email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw bad("Email pendaftar tidak valid. Minta perbaikan email terlebih dahulu.", { email: "Email tidak valid." });
    if (q.one(d.db, "SELECT 1 FROM users WHERE email = ?", email)) throw conflict("EMAIL_IN_USE", "Email pendaftar sudah dipakai akun lain. Minta pendaftar memperbaiki email, atau periksa akun yang ada di menu Pengguna.");
    // Akun terkunci: kata sandi acak yang langsung dibuang (tidak dikembalikan, tidak dicatat). Pendaftar mengaktifkan sendiri.
    passwordHash = await hashPassword(randomBytes(32).toString("base64url"));
  }
  tx(d.db, () => {
    const cur = q.one<{ status: string }>(d.db, "SELECT status FROM youth_registrations WHERE id = ?", r.id);
    if (cur?.status !== r.status) throw conflict("STATUS_CHANGED", "Status pendaftaran sudah berubah. Muat ulang halaman lalu periksa kembali.", { status: cur?.status });
    let accountId: string | null = null;
    if (decision === "approve") {
      if (q.one(d.db, "SELECT 1 FROM users WHERE email = ?", email)) throw conflict("EMAIL_IN_USE", "Email pendaftar sudah dipakai akun lain.");
      accountId = uuid();
      q.run(d.db, "INSERT INTO users(id,email,name,password_hash,role,province,review_limit_idr,created_at,activation_pending) VALUES (?,?,?,?,?,?,?,?,1)", accountId, email, r.full_name, passwordHash, "youth_companion", r.province, null, now);
      audit(d.db, u, "user.create", "user", accountId, { role: "youth_companion", province: r.province, source: "registration", registrationId: r.id }, d.now());
      account = { userId: accountId, email, activationPending: true };
    }
    const publicNote = decision === "approve" ? (note || PUBLIC_NOTE_APPROVED) : note;
    q.run(d.db, `UPDATE youth_registrations SET status = ?, public_note = ?, revision_fields_json = ?, decided_by = ?, decided_at = ?, updated_at = ?${accountId ? ", account_user_id = ?" : ""} WHERE id = ?`,
      to, publicNote, fields.length ? JSON.stringify(fields) : null, u.id, now, now, ...(accountId ? [accountId] : []), r.id);
    q.run(d.db, "INSERT INTO youth_registration_decisions(id,registration_id,action,from_status,to_status,note,fields_json,actor_id,created_at) VALUES (?,?,?,?,?,?,?,?,?)",
      uuid(), r.id, decision, r.status, to, note || null, fields.length ? JSON.stringify(fields) : null, u.id, now);
    audit(d.db, u, `registration.${decision}`, "registration", r.id, { from: r.status, to, fields, noteLength: note.length, ...(accountId ? { accountUserId: accountId } : {}) }, d.now());
    if (accountId) notify(d, [accountId], { kind: "registration.approved", title: "Selamat datang di IPIT", body: "Pendaftaran Anda disetujui. Lengkapi profil dan aktifkan keamanan akun (MFA).", link: "/ipit/dashboard/profil", entityType: "registration", entityId: r.id });
  });
  return { id: r.id, status: to, ...(account ? { account } : {}) };
}

// ---- Publik: cek status & kirim perbaikan dengan nomor pendaftaran + tanggal lahir (tanpa akun).

const GENERIC_LOOKUP = "Nomor pendaftaran atau tanggal lahir tidak cocok.";
function findForApplicant(d: Deps, b: Record<string, unknown>): { r: RegRow; profile: Profile } {
  const number = typeof b.registrationNumber === "string" ? b.registrationNumber.trim().toUpperCase() : "";
  const birth = typeof b.birthDate === "string" ? b.birthDate.trim() : "";
  if (!/^REG-\d{4}-[A-Z0-9]{8}$/.test(number) || !/^\d{4}-\d{2}-\d{2}$/.test(birth)) throw new HttpError(404, "NOT_FOUND", GENERIC_LOOKUP);
  const r = q.one<RegRow>(d.db, "SELECT * FROM youth_registrations WHERE registration_number = ?", number);
  if (!r) throw new HttpError(404, "NOT_FOUND", GENERIC_LOOKUP);
  const profile = profileOf(d, r);
  if (profile.birthDate !== birth) throw new HttpError(404, "NOT_FOUND", GENERIC_LOOKUP);
  return { r, profile };
}
/** Status akun dari pendaftaran yang disetujui: menunggu aktivasi pendaftar, sudah aktif, atau dinonaktifkan admin. */
function accountActivation(d: Deps, r: RegRow): "pending" | "active" | "inactive" | null {
  if (!r.account_user_id) return null;
  const u = q.one<{ active: number; activation_pending: number }>(d.db, "SELECT active, activation_pending FROM users WHERE id = ?", r.account_user_id);
  if (!u || !u.active) return "inactive";
  return u.activation_pending ? "pending" : "active";
}
/** Status yang ditampilkan ke pendaftar. Disetujui + akun sudah diaktifkan → "aktif". Tanpa catatan internal; hanya public_note. */
function publicView(d: Deps, r: RegRow) {
  const acc = accountActivation(d, r);
  const status = r.status === "disetujui" ? (acc === "active" ? "aktif" : "disetujui") : r.status;
  const email = r.status === "disetujui" && r.account_user_id ? q.one<{ email: string }>(d.db, "SELECT email FROM users WHERE id = ?", r.account_user_id)?.email : undefined;
  return { registrationNumber: r.registration_number, applicantName: r.full_name, submittedAt: r.submitted_at, status, ...(r.public_note ? { publicNote: r.public_note } : {}),
    ...(r.status === "perlu-perbaikan" ? { revisionFields: fieldsOf(r) } : {}), revisionCount: r.revision_count,
    ...(r.status === "disetujui" && acc ? { accountActivation: acc, ...(email ? { loginEmail: email } : {}) } : {}) };
}

/**
 * POST /ipit/registrations/activate (publik, dibatasi laju) — { registrationNumber, birthDate, password }.
 * Pendaftar yang disetujui membuat kata sandinya sendiri. Sekali saja: setelah aktif (atau setelah Super Admin mengatur ulang kata sandi) ditolak.
 * Nilai kata sandi tidak dicatat. Sesi lama (seharusnya tidak ada) dicabut.
 */
export async function activateRegistrationAccount(d: Deps, b: Record<string, unknown>) {
  const { r } = findForApplicant(d, b);
  if (r.status !== "disetujui" || !r.account_user_id) throw conflict("NOT_APPROVED", "Pendaftaran ini belum disetujui, jadi akun belum dapat diaktifkan.");
  const pw = typeof b.password === "string" ? b.password : "";
  if (pw.length < 10) throw bad("Periksa kembali kata sandi Anda.", { password: "Kata sandi minimal 10 karakter." });
  if (pw.length > 200) throw bad("Periksa kembali kata sandi Anda.", { password: "Kata sandi terlalu panjang." });
  const hash = await hashPassword(pw); const now = d.now().toISOString();
  return tx(d.db, () => {
    const u = q.one<{ id: string; email: string; role: Role; active: number; activation_pending: number }>(d.db, "SELECT id, email, role, active, activation_pending FROM users WHERE id = ?", r.account_user_id);
    if (!u || !u.active) throw conflict("ACCOUNT_INACTIVE", "Akun ini dinonaktifkan. Hubungi admin GENTANI.");
    if (!u.activation_pending) throw conflict("ALREADY_ACTIVATED", "Akun sudah aktif. Masuk lewat halaman Login; bila lupa kata sandi, hubungi admin GENTANI.");
    q.run(d.db, "UPDATE users SET password_hash = ?, activation_pending = 0, must_change_password = 0, failed_logins = 0, locked_until = NULL WHERE id = ?", hash, u.id);
    q.run(d.db, "UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL", now, u.id);
    q.run(d.db, "UPDATE youth_registrations SET account_activated_at = ?, updated_at = ? WHERE id = ?", now, now, r.id);
    audit(d.db, { id: u.id, role: u.role }, "registration.account_activated", "registration", r.id, { accountUserId: u.id }, d.now());
    return { activated: true, email: u.email };
  });
}
/** POST /ipit/registrations/status (publik, dibatasi laju) — { registrationNumber, birthDate }. Respons tidak memuat data pribadi selain nama. */
export function lookupRegistrationStatus(d: Deps, b: Record<string, unknown>) {
  return publicView(d, findForApplicant(d, b).r);
}

/**
 * POST /ipit/registrations/resubmit (publik, multipart, dibatasi laju) — registrationNumber + birthDate (saat ini) + isian/dokumen yang diminta.
 * Hanya isian yang diminta admin yang diterima; data gabungan divalidasi ulang dengan aturan formulir yang sama. Dokumen lama tetap disimpan (replaced_at).
 */
export async function resubmitRegistration(d: Deps, fields: Record<string, string>, files: RegFile[]) {
  const { r, profile } = findForApplicant(d, fields);
  if (r.status !== "perlu-perbaikan") throw conflict("NOT_REVISABLE", "Pendaftaran ini tidak sedang menunggu perbaikan.");
  const wanted = fieldsOf(r); const wantedDocs = wanted.filter((f) => (REVISABLE_DOC_FIELDS as string[]).includes(f));
  const next = { ...emptyValues, ...profile, nik: d.cfg.keyring.decryptField(r.nik_enc, aad("nik_enc", r.id)) } as RegistrationValues;
  for (const f of wanted) if (!wantedDocs.includes(f as never)) (next as Record<string, unknown>)[f] = (fields[`value.${f}`] ?? "").slice(0, 2000);
  if (wanted.includes("provinceName")) next.provinceId = ""; if (wanted.includes("regencyName")) next.regencyId = "";
  if (wanted.includes("districtName")) next.districtId = ""; if (wanted.includes("villageName")) next.villageId = "";
  const all = { ...validateIdentity(next, d.now()), ...validateResidence(next), ...validateEducation(next) };
  const fe: Record<string, string> = {};
  for (const [k, msg] of Object.entries(all)) fe[wanted.includes(k as RevisableField) ? `value.${k}` : k] = msg;
  for (const field of wantedDocs) {
    const req = documentRequirements.find((x) => x.id === field)!;
    const f = files.find((x) => x.field === `file.${field}`);
    if (!f) { fe[`file.${field}`] = `${req.label} yang baru wajib diunggah.`; continue; }
    if (!f.data.length || f.data.length > req.maxSizeMB * 1024 * 1024) { fe[`file.${field}`] = `Ukuran berkas maksimal ${req.maxSizeMB} MB.`; continue; }
    const s = sniff(f.data); if (!s || !req.accept.includes(s.mime)) fe[`file.${field}`] = "Jenis berkas tidak didukung.";
  }
  if (files.some((f) => !wantedDocs.some((w) => `file.${w}` === f.field))) fe.documents = "Hanya dokumen yang diminta admin yang dapat diunggah.";
  if (Object.keys(fe).length) throw bad("Perbaikan belum valid. Periksa kembali isian Anda.", fe);

  const now = d.now(); const at = now.toISOString(); const rev = r.revision_count + 1;
  const stored: { key: string; f: RegFile; mime: string; field: string }[] = [];
  try {
    for (const field of wantedDocs) {
      const { f, mime } = await shrink(files.find((x) => x.field === `file.${field}`)!); const key = `registration/${r.id}/${field}-r${rev}`;
      await d.store.put(key, f.data, mime); stored.push({ key, f, mime, field });
    }
    const { nik: _n, ...nextProfile } = next; void _n;
    tx(d.db, () => {
      const cur = q.one<{ status: string; revision_count: number }>(d.db, "SELECT status, revision_count FROM youth_registrations WHERE id = ?", r.id);
      if (cur?.status !== "perlu-perbaikan" || cur.revision_count !== r.revision_count) throw conflict("NOT_REVISABLE", "Pendaftaran ini tidak sedang menunggu perbaikan.");
      for (const s of stored) {
        q.run(d.db, "UPDATE youth_registration_documents SET replaced_at = ? WHERE registration_id = ? AND doc_type = ? AND replaced_at IS NULL AND purged_at IS NULL", at, r.id, s.field);
        q.run(d.db, "INSERT INTO youth_registration_documents(id,registration_id,doc_type,storage_key,sha256,mime,size_bytes,file_name,uploaded_at) VALUES (?,?,?,?,?,?,?,?,?)",
          uuid(), r.id, s.field, s.key, fileHash(s.f.data), s.mime, s.f.data.length, s.f.name.replace(/[^\w.\- ()]/g, "_").slice(0, 120) || s.field, at);
      }
      q.run(d.db, "UPDATE youth_registrations SET full_name = ?, profile_enc = ?, province = ?, regency = ?, email_hash = ?, status = 'menunggu-verifikasi', public_note = NULL, revision_fields_json = NULL, revision_count = ?, updated_at = ? WHERE id = ?",
        next.fullName.trim(), d.cfg.keyring.encryptField(JSON.stringify(nextProfile), aad("profile_enc", r.id)), next.provinceName.trim(), next.regencyName.trim(), hmac(d.cfg.hmacKey, next.email.trim().toLowerCase()), rev, at, r.id);
      q.run(d.db, "INSERT INTO youth_registration_decisions(id,registration_id,action,from_status,to_status,note,fields_json,actor_id,created_at) VALUES (?,?,?,?,?,?,?,?,?)",
        uuid(), r.id, "resubmit", "perlu-perbaikan", "menunggu-verifikasi", null, JSON.stringify(wanted), null, at);
      audit(d.db, null, "registration.resubmit", "registration", r.id, { fields: wanted, revision: rev }, now);
    });
  } catch (e) {
    for (const s of stored) await d.store.delete(s.key);
    throw e;
  }
  await runCheckSafely(d, r.id, "resubmit", next.provinceName.trim(), `${next.fullName.trim()} (${r.registration_number}) mengirim perbaikan.`);
  // Status setelah pemeriksaan lapis 1 (bisa langsung diminta perbaikan lagi / ditolak bila aturan pasti dilanggar).
  const after = q.one<{ status: string }>(d.db, "SELECT status FROM youth_registrations WHERE id = ?", r.id)!.status;
  return { registrationNumber: r.registration_number, status: after, revisionCount: rev };
}

/**
 * GET /ipit/applications/me — pendaftaran yang emailnya sama dengan akun yang login (HMAC email). 404 bila tidak ada.
 * Akun yang dibuat manual oleh Super Admin (sebelum ada keputusan di sistem) untuk pendaftaran yang masih "menunggu-verifikasi" dilaporkan "aktif".
 */
export function myApplication(d: Deps, user: User | null) {
  if (!user) throw new HttpError(401, "UNAUTHENTICATED", "Sesi Anda telah berakhir. Silakan login kembali.");
  const r = q.one<RegRow>(d.db, "SELECT * FROM youth_registrations WHERE email_hash = ? ORDER BY submitted_at DESC LIMIT 1", hmac(d.cfg.hmacKey, user.email.trim().toLowerCase()));
  if (!r) throw new HttpError(404, "NOT_FOUND", "Belum ada pendaftaran untuk akun ini.");
  const v = publicView(d, r);
  const status = r.status === "menunggu-verifikasi" || r.status === "disetujui" ? "aktif" : v.status;
  return { registrationNumber: v.registrationNumber, applicantName: v.applicantName, submittedAt: v.submittedAt, status, ...(r.public_note ? { publicNote: r.public_note } : status === "aktif" ? { publicNote: "Akun pendamping Anda sudah aktif." } : {}) };
}
