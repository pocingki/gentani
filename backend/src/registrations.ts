// Pendaftaran pemuda pendamping (Phase 02: src/services/ipit/registration.service.ts, application.service.ts).
// Publik (tanpa sesi) — dibatasi laju di router. Data pribadi disimpan TERENKRIPSI (profile_enc, nik_enc); NIK di-HMAC untuk cegah ganda;
// dokumen diperiksa dari ISI berkas dan disimpan terenkripsi di penyimpanan privat. Validasi memakai modul frontend yang sama (validation.ts).
// DI LUAR CAKUPAN (keputusan pemilik program, belum ada UI/API): alur peninjauan pendaftaran oleh admin. Akun dibuat Super Admin lewat /ipit/admin/users.
import type { Deps } from "./types";
import { q, tx } from "./db";
import { hmac, maskNik, uuid } from "./crypto";
import { audit } from "./audit";
import { bad, conflict, HttpError } from "./http";
import { require_, type User } from "./auth";
import { sniff, fileHash } from "./images";
import { randomBytes } from "node:crypto";
import { validateEducation, validateIdentity, validateResidence, emptyValues } from "@/features/ipit/validation";
import { documentRequirements } from "@/config/ipit";
import type { RegistrationValues } from "@/features/ipit/types";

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
    for (const f of files) { const key = `registration/${id}/${f.field}`; const mime = sniff(f.data)!.mime; await d.store.put(key, f.data, mime); stored.push({ key, f, mime }); }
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
  return { registrationNumber: number, submittedAt: now.toISOString() };
}

/**
 * GET /ipit/applications/me — pendaftaran yang emailnya sama dengan akun yang login (HMAC email). 404 bila tidak ada.
 * Status: akun hanya ada bila Super Admin telah membuatnya, sehingga pendaftaran yang masih "menunggu-verifikasi" milik akun aktif dilaporkan "aktif".
 */
export function myApplication(d: Deps, user: User | null) {
  if (!user) throw new HttpError(401, "UNAUTHENTICATED", "Sesi Anda telah berakhir. Silakan login kembali.");
  const r = q.one<{ registration_number: string; full_name: string; submitted_at: string; status: string; public_note: string | null }>(d.db,
    "SELECT registration_number, full_name, submitted_at, status, public_note FROM youth_registrations WHERE email_hash = ? ORDER BY submitted_at DESC LIMIT 1", hmac(d.cfg.hmacKey, user.email.trim().toLowerCase()));
  if (!r) throw new HttpError(404, "NOT_FOUND", "Belum ada pendaftaran untuk akun ini.");
  const status = r.status === "menunggu-verifikasi" ? "aktif" : r.status;
  return { registrationNumber: r.registration_number, applicantName: r.full_name, submittedAt: r.submitted_at, status, ...(r.public_note ? { publicNote: r.public_note } : status === "aktif" ? { publicNote: "Akun pendamping Anda sudah aktif." } : {}) };
}

/** GET /ipit/registrations — daftar untuk Super Admin (tanpa NIK lengkap, tanpa kontak; isi profil tetap terenkripsi). */
export function listRegistrations(d: Deps, user: User | null, p: { page?: number; pageSize?: number }) {
  require_(user, "users:manage");
  const size = Math.min(50, Math.max(1, p.pageSize ?? 20)); const page = Math.max(1, p.page ?? 1);
  const total = q.one<{ n: number }>(d.db, "SELECT COUNT(*) AS n FROM youth_registrations")!.n;
  const items = q.all<{ id: string; registration_number: string; full_name: string; nik_masked: string; province: string; regency: string; status: string; submitted_at: string }>(d.db,
    "SELECT id, registration_number, full_name, nik_masked, province, regency, status, submitted_at FROM youth_registrations ORDER BY submitted_at DESC LIMIT ? OFFSET ?", size, (page - 1) * size)
    .map((r) => ({ id: r.id, registrationNumber: r.registration_number, fullName: r.full_name, nikMasked: r.nik_masked, provinceName: r.province, regencyName: r.regency, status: r.status, submittedAt: r.submitted_at,
      documents: q.all<{ doc_type: string }>(d.db, "SELECT doc_type FROM youth_registration_documents WHERE registration_id = ? AND purged_at IS NULL", r.id).map((x) => x.doc_type) }));
  return { items, total, page, pageSize: size };
}
