import { todayIso } from "@/lib/field-date";
import { maybeCreateContributionReward } from "./contributions";
import type { Deps } from "./types";
import { q, tx } from "./db";
import { hmac, maskNik, uuid } from "./crypto";
import { decFarmerField, encFarmerField } from "./pii";
import { consentForView, fromWizardConsent, insertConsent, parseConsent, type ConsentInput } from "./consent";
import { audit } from "./audit";
import { HttpError, bad, conflict } from "./http";
import { farmerScopeSql, getFarmerScoped, activeCompanionId, type FarmerRow } from "./scope";
import { require_, type User } from "./auth";
import { sniff, fileHash } from "./images";
import { applyFarmerSearch } from "@/features/ipit/farmers/query";
import { completenessPercent } from "@/features/ipit/farmers/completeness";
import { consentEvidence } from "@/config/farmers";
import type { Farmer, FarmerListItem, FarmerSearchParams } from "@/features/ipit/farmers/types";

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const SECTORS = ["pertanian", "peternakan", "perikanan", "pengolahan"] as const;
const GENDERS = ["L", "P"] as const;
type AddrExtra = { provinceId?: string; regencyId?: string; districtId?: string; districtName?: string; villageId?: string; villageName?: string; postalCode?: string };
const parseJson = <T,>(s: string | null | undefined, fb: T): T => { if (!s) return fb; try { return JSON.parse(s) as T; } catch { return fb; } };
/** Status internal (verification_status) → status kontrak frontend. 'ditolak' tidak ada di DataVerificationStatus, jadi dipetakan ke 'perlu-perbaikan'. */
export const registrationStatusOf = (v: string) => (v === "terverifikasi" ? "disetujui" : v === "ditolak" ? "ditolak" : "diajukan");
export const verificationStatusOf = (v: string) => (v === "terverifikasi" ? "terverifikasi" : v === "ditolak" ? "perlu-perbaikan" : "belum-diverifikasi");
const companionRef = (d: Pick<Deps, "db">, farmerId: string) => { const c = activeCompanionId(d.db, farmerId); return c ? q.one<{ id: string; name: string }>(d.db, "SELECT id, name FROM users WHERE id = ?", c) : null; };
export const userName = (d: Pick<Deps, "db">, id: string | null | undefined) => (id ? q.one<{ name: string }>(d.db, "SELECT name FROM users WHERE id = ?", id)?.name ?? "—" : "—");

/** Bentuk `Farmer` kontrak 03B (src/features/ipit/farmers/types.ts). NIK lengkap TIDAK pernah ada di sini. */
export const farmerView = (d: Pick<Deps, "db" | "cfg">, f: FarmerRow) => {
  const x = parseJson<AddrExtra>(decFarmerField(d.cfg, "address_extra", f.id, f.address_extra ?? null), {});
  const c = consentForView(d, f.id);
  const ev = q.one<{ file_name: string; uploaded_at: string }>(d.db, "SELECT file_name, uploaded_at FROM farmer_consent_evidence WHERE farmer_id = ? AND purged_at IS NULL ORDER BY uploaded_at DESC, rowid DESC LIMIT 1", f.id);
  const rec = c ? q.one<{ recorded_by: string }>(d.db, "SELECT recorded_by FROM consent_records WHERE farmer_id = ? AND purpose = 'data_collection' ORDER BY recorded_at DESC, rowid DESC LIMIT 1", f.id) : null;
  return {
    id: f.id, nationalFarmerId: f.farmer_code, fullName: f.full_name, nikMasked: f.nik_masked, birthDate: f.birth_date ?? "", gender: (f.gender ?? "") as "L" | "P",
    phone: decFarmerField(d.cfg, "phone", f.id, f.phone) ?? "", email: decFarmerField(d.cfg, "email", f.id, f.email ?? null), occupation: f.occupation ?? null,
    address: { provinceId: x.provinceId ?? "", provinceName: f.province, regencyId: x.regencyId ?? "", regencyName: f.regency, districtId: x.districtId ?? "", districtName: x.districtName ?? "", villageId: x.villageId ?? "", villageName: x.villageName ?? "", address: decFarmerField(d.cfg, "address", f.id, f.address) ?? "", postalCode: x.postalCode ?? "" },
    sectors: parseJson<string[]>(f.sectors_json, []) as Farmer["sectors"], mainSector: (f.main_sector ?? null) as Farmer["mainSector"],
    registeredAt: f.created_at, registrationSource: f.registration_source === "pemuda-pendamping" ? "pemuda-pendamping" : "admin",
    registrationStatus: registrationStatusOf(f.verification_status), verificationStatus: verificationStatusOf(f.verification_status),
    activeCompanion: companionRef(d, f.id),
    consent: c ? { ...c, evidence: ev ? { fileName: ev.file_name, uploadedAt: ev.uploaded_at } : null, recordedBy: userName(d, rec?.recorded_by) } : null,
    version: f.version, createdAt: f.created_at, updatedAt: f.updated_at,
  };
};

/** Field 03B (gender/email/pekerjaan/sektor). Divalidasi bila dikirim; payload lama tanpa field ini tetap diterima. */
function parseProfile(b: Record<string, unknown>, fe: Record<string, string>) {
  const out: { gender?: string | null; email?: string | null; occupation?: string | null; sectors?: string[]; mainSector?: string | null } = {};
  if (b.gender !== undefined) { const g = str(b.gender); if (!(GENDERS as readonly string[]).includes(g)) fe.gender = "Pilih jenis kelamin."; else out.gender = g; }
  if (b.email !== undefined && b.email !== null) { const e = str(b.email); if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) fe.email = "Format email tidak valid."; else out.email = e || null; } else if (b.email === null) out.email = null;
  if (b.occupation !== undefined) out.occupation = str(b.occupation).slice(0, 120) || null;
  if (b.sectors !== undefined) {
    const s = Array.isArray(b.sectors) ? [...new Set(b.sectors.map(String))] : [];
    if (!s.length || s.some((x) => !(SECTORS as readonly string[]).includes(x))) fe.sectors = "Pilih minimal satu sektor usaha yang valid."; else out.sectors = s;
  }
  if (b.mainSector !== undefined) { const m = str(b.mainSector); if (m && out.sectors && !out.sectors.includes(m)) fe.mainSector = "Sektor utama harus salah satu sektor yang dipilih."; out.mainSector = m || null; }
  return out;
}
const extraOf = (addr: Record<string, unknown>): AddrExtra => ({ provinceId: str(addr.provinceId), regencyId: str(addr.regencyId), districtId: str(addr.districtId), districtName: str(addr.districtName), villageId: str(addr.villageId), villageName: str(addr.villageName), postalCode: str(addr.postalCode) });
const hasExtra = (x: AddrExtra) => Object.values(x).some(Boolean);

export function companionCapacity(d: Pick<Deps, "db" | "cfg">, companionId: string) {
  const n = q.one<{ n: number }>(d.db, "SELECT COUNT(*) AS n FROM farmer_assignments WHERE companion_id = ? AND status = 'active'", companionId)!.n;
  return { companionId, activeFarmers: n, maxActiveFarmers: d.cfg.companionMaxActiveFarmers, pendingIncreaseRequest: false };
}
/** GET /ipit/companions/me/capacity — hanya pendamping. Bila batas belum dikonfigurasi (keputusan pemilik program), 404 POLICY_NOT_SET. */
export function myCapacity(d: Deps, user: User | null) {
  const u = require_(user, "report:write");
  if (d.cfg.companionMaxActiveFarmers === null) throw new HttpError(404, "POLICY_NOT_SET", "Batas kapasitas pendampingan belum ditetapkan pemilik program.");
  return companionCapacity(d, u.id);
}

export function createFarmer(d: Deps, user: User | null, b: Record<string, unknown>) {
  const u = require_(user, "farmer:create");
  const fe: Record<string, string> = {};
  // Kompatibel dengan payload wizard frontend: alamat bersarang ({address: {provinceName, regencyName, districtName, ..., address}}).
  const addr = (b.address && typeof b.address === "object" ? b.address : {}) as Record<string, unknown>;
  const extra: AddrExtra = typeof b.address === "object" ? extraOf(addr) : {};
  if (typeof b.address === "object") b = { ...b, provinceName: b.provinceName ?? addr.provinceName, regencyName: b.regencyName ?? addr.regencyName, address: addr.address };
  const name = str(b.fullName), nik = str(b.nik).replace(/\s/g, ""), prov = str(b.provinceName), reg = str(b.regencyName);
  if (name.length < 3) fe.fullName = "Nama lengkap wajib diisi (minimal 3 karakter).";
  if (!/^\d{16}$/.test(nik)) fe.nik = "NIK harus 16 digit angka.";
  if (!prov) fe.provinceName = "Provinsi wajib diisi."; if (!reg) fe.regencyName = "Kabupaten/kota wajib diisi.";
  const birth = str(b.birthDate); if (birth && (!/^\d{4}-\d{2}-\d{2}$/.test(birth) || birth > todayIso(d.now()))) fe.birthDate = "Tanggal lahir tidak valid.";
  const prof = parseProfile(b, fe);
  if (Object.keys(fe).length) throw bad("Data petani belum valid.", fe);
  if (u.role !== "super_admin" && (!u.province || u.province !== prov)) throw new HttpError(403, "OUT_OF_SCOPE", "Petani di luar wilayah kewenangan Anda."); // provinsi NULL = tanpa akses (bukan semua provinsi)
  // Persetujuan dicatat ATOMIK bersama data petani: pendataan tanpa persetujuan pengumpulan data ditolak (bila diwajibkan).
  const consents: ConsentInput[] = Array.isArray(b.consents) ? b.consents.map((c, i) => parseConsent(d, c, `consents[${i}]`)) : [];
  if (b.consent !== undefined && !consents.some((c) => c.purpose === "data_collection")) consents.push(fromWizardConsent(d, b.consent)); // objek consent dari wizard frontend
  if (new Set(consents.map((c) => c.purpose)).size !== consents.length) throw bad("Satu catatan per tujuan persetujuan.", { consents: "Tujuan ganda." });
  if (d.cfg.consent.required && !consents.some((c) => c.purpose === "data_collection" && c.status === "granted"))
    throw new HttpError(422, "CONSENT_REQUIRED", "Persetujuan pengumpulan data dari petani wajib dicatat saat pendataan.", { consents: "Persetujuan pengumpulan data wajib." });
  // Konfirmasi "bukan duplikat": payload lama (confirmNotDuplicate) atau wizard (duplicateReview {acknowledged, reason}) — alasan dicatat di audit.
  const dr = (b.duplicateReview && typeof b.duplicateReview === "object" ? b.duplicateReview : null) as { acknowledged?: unknown; reason?: unknown } | null;
  const dupReason = dr?.acknowledged === true ? str(dr.reason) : "";
  if (dr && dupReason.length < 5) throw bad("Alasan peninjauan duplikat wajib (min. 5 karakter).", { duplicateReview: "Alasan wajib." });
  const confirmed = b.confirmNotDuplicate === true || !!dupReason;
  return tx(d.db, () => {
    const h = hmac(d.cfg.hmacKey, nik);
    if (q.one(d.db, "SELECT 1 FROM farmers WHERE nik_hash = ?", h)) throw conflict("DUPLICATE_NIK", "NIK ini sudah terdaftar. Periksa data petani yang sudah ada.");
    if (birth && !confirmed && q.one(d.db, "SELECT 1 FROM farmers WHERE lower(full_name) = lower(?) AND birth_date = ?", name, birth))
      throw conflict("POSSIBLE_DUPLICATE", "Ada petani dengan nama dan tanggal lahir yang sama. Periksa dahulu; kirim ulang dengan konfirmasi bila memang orang berbeda.");
    if (u.role === "youth_companion" && d.cfg.companionMaxActiveFarmers !== null && companionCapacity(d, u.id).activeFarmers >= d.cfg.companionMaxActiveFarmers)
      throw conflict("CAPACITY_FULL", "Kapasitas pendampingan Anda sudah penuh. Hubungi Admin Provinsi.");
    const id = uuid(); const now = d.now().toISOString();
    const n = (q.one<{ n: number }>(d.db, "SELECT COUNT(*) AS n FROM farmers")?.n ?? 0) + 1;
    const code = `IPIT-${d.now().getFullYear()}-${String(n).padStart(6, "0")}`;
    q.run(d.db, "INSERT INTO farmers(id,farmer_code,full_name,nik_enc,nik_hash,nik_masked,birth_date,phone,province,regency,address,created_by,created_at,updated_at,gender,email,occupation,address_extra,sectors_json,main_sector,registration_source) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      id, code, name, encFarmerField(d.cfg, "nik_enc", id, nik), h, maskNik(nik), birth || null, encFarmerField(d.cfg, "phone", id, str(b.phone) || null), prov, reg, encFarmerField(d.cfg, "address", id, str(b.address) || null), u.id, now, now,
      prof.gender ?? null, encFarmerField(d.cfg, "email", id, prof.email ?? null), prof.occupation ?? null, hasExtra(extra) ? encFarmerField(d.cfg, "address_extra", id, JSON.stringify(extra)) : null,
      JSON.stringify(prof.sectors ?? []), prof.mainSector ?? prof.sectors?.[0] ?? null, u.role === "youth_companion" ? "pemuda-pendamping" : "admin");
    if (u.role === "youth_companion") q.run(d.db, "INSERT INTO farmer_assignments(id,farmer_id,companion_id,status,started_at,reason) VALUES (?,?,?,'active',?,?)", uuid(), id, u.id, now, "Pendataan awal");
    for (const c of consents) insertConsent(d, u, id, c);
    audit(d.db, u, "farmer.create", "farmer", id, { code, province: prov, ...(dupReason ? { duplicateReviewReason: dupReason } : {}) }, d.now());
    return farmerView(d, q.one<FarmerRow>(d.db, "SELECT * FROM farmers WHERE id = ?", id)!);
  });
}
export function getFarmer(d: Deps, user: User | null, id: string) {
  const u = require_(user, "farmer:read");
  const f = getFarmerScoped(d.db, u, id);
  audit(d.db, u, "farmer.read", "farmer", id, {}, d.now());
  return farmerView(d, f);
}
/** Pembacaan NIK penuh hanya untuk super_admin dan SELALU diaudit. Tidak ada endpoint lain yang mengembalikan NIK. */
export function revealNik(d: Deps, user: User | null, id: string, reason: string) {
  const u = require_(user, "users:manage");
  if (reason.trim().length < 10) throw bad("Alasan akses NIK wajib diisi (minimal 10 karakter).", { reason: "Minimal 10 karakter." });
  const f = q.one<FarmerRow>(d.db, "SELECT * FROM farmers WHERE id = ?", id); if (!f) throw new HttpError(404, "NOT_FOUND", "Petani tidak ditemukan.");
  audit(d.db, u, "farmer.reveal_nik", "farmer", id, { reason: reason.trim() }, d.now());
  return { nik: decFarmerField(d.cfg, "nik_enc", f.id, f.nik_enc)! };
}
/** Pencarian lama (GET, query string). TIDAK mendukung NIK — UI memakai POST /ipit/farmers/search agar NIK tidak masuk URL/log. */
export function searchFarmers(d: Deps, user: User | null, p: { query?: string; province?: string; page?: number; pageSize?: number }) {
  const u = require_(user, "farmer:read");
  const sc = farmerScopeSql(u); const page = Math.max(1, p.page ?? 1); const size = Math.min(50, Math.max(1, p.pageSize ?? 10));
  let where = sc.sql; const params: unknown[] = [...sc.params];
  if (p.query?.trim()) { where += " AND (lower(f.full_name) LIKE ? OR lower(f.farmer_code) LIKE ?)"; const l = `%${p.query.trim().toLowerCase()}%`; params.push(l, l); }
  if (p.province) { where += " AND f.province = ?"; params.push(p.province); }
  const total = q.one<{ n: number }>(d.db, `SELECT COUNT(*) AS n FROM farmers f WHERE ${where}`, ...params)!.n;
  const rows = q.all<FarmerRow>(d.db, `SELECT f.* FROM farmers f WHERE ${where} ORDER BY f.created_at DESC LIMIT ? OFFSET ?`, ...params, size, (page - 1) * size);
  return { items: rows.map((r) => farmerView(d, r)), total, page, pageSize: size };
}

const SORTS = ["name", "updatedAt", "completeness", "registeredAt"];
/**
 * POST /ipit/farmers/search — kontrak FarmerSearchParams → FarmerSearchResult. Cakupan dari sesi (bukan parameter klien).
 * Kata kunci 16 digit diperlakukan sebagai NIK: dicocokkan lewat indeks buta HMAC (tidak ada LIKE pada NIK, tidak ada NIK di respons).
 * Filter/urut/paginasi memakai fungsi bersama frontend (applyFarmerSearch) agar perilaku demo = API. Dimuat per cakupan (memadai untuk skala pilot).
 */
export function searchFarmersV2(d: Deps, user: User | null, b: Record<string, unknown>) {
  const u = require_(user, "farmer:read");
  const p: FarmerSearchParams = {
    query: str(b.query).slice(0, 100), province: str(b.province), registrationStatus: str(b.registrationStatus) as FarmerSearchParams["registrationStatus"], sector: str(b.sector) as FarmerSearchParams["sector"],
    assignment: (["semua", "ditugaskan", "belum-ditugaskan"].includes(str(b.assignment)) ? str(b.assignment) : "semua") as FarmerSearchParams["assignment"],
    sortKey: (SORTS.includes(str(b.sortKey)) ? str(b.sortKey) : "updatedAt") as FarmerSearchParams["sortKey"], sortDir: b.sortDir === "asc" ? "asc" : "desc",
    page: Math.max(1, Math.trunc(Number(b.page)) || 1), pageSize: Math.min(50, Math.max(1, Math.trunc(Number(b.pageSize)) || 10)),
  };
  const sc = farmerScopeSql(u); let where = sc.sql; const params: unknown[] = [...sc.params];
  const nikQuery = /^\d{16}$/.test(p.query.replace(/\s/g, ""));
  if (nikQuery) { where += " AND f.nik_hash = ?"; params.push(hmac(d.cfg.hmacKey, p.query.replace(/\s/g, ""))); }
  const rows = q.all<FarmerRow>(d.db, `SELECT f.* FROM farmers f WHERE ${where}`, ...params);
  const items: FarmerListItem[] = rows.map((r) => {
    const v = farmerView(d, r);
    return { id: v.id, nationalFarmerId: v.nationalFarmerId, fullName: v.fullName, nikMasked: v.nikMasked, phone: v.phone, mainSector: v.mainSector, sectors: v.sectors, domicileProvince: v.address.provinceName, domicileRegency: v.address.regencyName,
      activeCompanion: v.activeCompanion, registeredAt: v.registeredAt, registrationStatus: v.registrationStatus as FarmerListItem["registrationStatus"], completeness: completenessPercent(v as unknown as Farmer), updatedAt: v.updatedAt };
  });
  const res = applyFarmerSearch(items, nikQuery ? { ...p, query: "" } : p);
  if (nikQuery) audit(d.db, u, "farmer.search_nik", "farmer", null, { results: res.total }, d.now()); // NIK TIDAK dicatat; hanya fakta pencarian NIK dilakukan
  return res;
}

/** POST /ipit/farmers/duplicate-check — hanya status (tanpa data pribadi petani lain). Dibatasi laju di router. */
export function duplicateCheck(d: Deps, user: User | null, b: Record<string, unknown>) {
  const u = require_(user, "farmer:create");
  const nik = str(b.nik).replace(/\s/g, ""); const name = str(b.fullName); const birth = str(b.birthDate);
  if (!/^\d{16}$/.test(nik)) throw bad("NIK harus 16 digit angka.", { nik: "NIK harus 16 digit angka." });
  audit(d.db, u, "farmer.duplicate_check", "farmer", null, {}, d.now()); // jejak pemakaian (deteksi enumerasi); tanpa NIK
  if (q.one(d.db, "SELECT 1 FROM farmers WHERE nik_hash = ?", hmac(d.cfg.hmacKey, nik))) return { status: "exact" as const, existingActive: true, canRequestReview: false };
  const n = name && birth ? q.one<{ n: number }>(d.db, "SELECT COUNT(*) AS n FROM farmers WHERE lower(full_name) = lower(?) AND birth_date = ?", name, birth)!.n : 0;
  return n ? { status: "possible" as const, count: n } : { status: "none" as const };
}

/** GET /ipit/farmers/{id}/assignments → AssignmentRecord[] (terbaru dulu). */
export function listAssignments(d: Deps, user: User | null, farmerId: string) {
  const u = require_(user, "farmer:read"); getFarmerScoped(d.db, u, farmerId);
  const rows = q.all<{ id: string; companion_id: string; status: string; started_at: string; ended_at: string | null; reason: string | null }>(d.db, "SELECT id, companion_id, status, started_at, ended_at, reason FROM farmer_assignments WHERE farmer_id = ? ORDER BY started_at DESC, rowid DESC", farmerId);
  const actors = q.all<{ at: string; actor_id: string | null; action: string }>(d.db, "SELECT at, actor_id, action FROM audit_logs WHERE entity_type='farmer' AND entity_id = ? AND action IN ('farmer.assign','farmer.create') ORDER BY seq", farmerId);
  return rows.map((r, i) => {
    const by = actors.find((a) => a.at === r.started_at) ?? null;
    const next = rows[i - 1]; // penugasan berikutnya (lebih baru) mengakhiri yang ini
    return { id: r.id, companion: { id: r.companion_id, name: userName(d, r.companion_id) }, startedAt: r.started_at, endedAt: r.ended_at, status: r.status === "active" ? "aktif" : "berakhir",
      assignedBy: userName(d, by?.actor_id), reason: r.reason ?? "", endedReason: r.status === "active" ? null : next?.reason ?? null };
  });
}

export function assignCompanion(d: Deps, user: User | null, farmerId: string, companionId: string, reason: string) {
  const u = require_(user, "farmer:assign");
  const f = getFarmerScoped(d.db, u, farmerId);
  const c = q.one<{ id: string; role: string; province: string | null }>(d.db, "SELECT id, role, province FROM users WHERE id = ? AND active = 1", companionId);
  if (!c || c.role !== "youth_companion") throw bad("Pendamping tidak valid.");
  if (u.role !== "super_admin" && c.province !== f.province) throw bad("Pendamping berada di luar wilayah petani.");
  if (reason.trim().length < 5) throw bad("Alasan penugasan wajib diisi.", { reason: "Alasan wajib (min. 5 karakter)." });
  if (d.cfg.companionMaxActiveFarmers !== null && companionCapacity(d, companionId).activeFarmers >= d.cfg.companionMaxActiveFarmers) throw conflict("CAPACITY_FULL", "Kapasitas pendamping tujuan sudah penuh.");
  return tx(d.db, () => {
    const now = d.now().toISOString();
    q.run(d.db, "UPDATE farmer_assignments SET status='ended', ended_at=? WHERE farmer_id=? AND status='active'", now, farmerId);
    q.run(d.db, "INSERT INTO farmer_assignments(id,farmer_id,companion_id,status,started_at,reason) VALUES (?,?,?,'active',?,?)", uuid(), farmerId, companionId, now, reason.trim());
    audit(d.db, u, "farmer.assign", "farmer", farmerId, { companionId, reason: reason.trim() }, d.now());
    return farmerView(d, f);
  });
}

const VERIFY = ["belum-diverifikasi", "terverifikasi", "ditolak"] as const;
const REDACT_IN_AUDIT = new Set(["Telepon", "Alamat", "Tanggal lahir", "Email", "Detail alamat"]);
/**
 * Ubah data petani. NIK TIDAK dapat diubah di sini. Riwayat sebelum/sesudah masuk audit (nilai pribadi disamarkan).
 * `address` boleh string (payload lama) atau objek AddressValues (wizard 03B). Pindah PROVINSI hanya Super Admin (memindahkan cakupan RBAC).
 */
export function updateFarmer(d: Deps, user: User | null, id: string, b: Record<string, unknown>) {
  const u = require_(user, "farmer:update"); const f = getFarmerScoped(d.db, u, id);
  if (u.role === "youth_companion" && activeCompanionId(d.db, id) !== u.id) throw new HttpError(403, "COMPANION_NOT_AUTHORIZED", "Anda bukan pendamping aktif petani ini.");
  if (typeof b.expectedVersion !== "number") throw bad("expectedVersion wajib.");
  if (b.expectedVersion !== f.version) throw conflict("VERSION_CONFLICT", "Data petani sudah berubah di tempat lain.", { serverVersion: f.version });
  let ch = (b.changes && typeof b.changes === "object" ? b.changes : {}) as Record<string, unknown>;
  if ("nik" in ch) throw bad("NIK tidak dapat diubah melalui pembaruan data. Hubungi Super Admin.", { nik: "NIK tidak dapat diubah." });
  const fe: Record<string, string> = {};
  let newExtra: AddrExtra | null = null; let newProvince: string | null = null;
  if (ch.address && typeof ch.address === "object") {
    const a = ch.address as Record<string, unknown>; const { address: _a, ...rest } = ch; void _a;
    ch = { ...rest, address: str(a.address), regencyName: str(a.regencyName) };
    if (str(a.provinceName) && str(a.provinceName) !== f.province) { if (u.role !== "super_admin") fe.address = "Perubahan provinsi domisili hanya dapat dilakukan Super Admin."; else newProvince = str(a.provinceName); }
    newExtra = extraOf(a);
  }
  const prof = parseProfile(ch, fe);
  const map: Record<string, [string, string]> = { fullName: ["full_name", "Nama"], birthDate: ["birth_date", "Tanggal lahir"], phone: ["phone", "Telepon"], address: ["address", "Alamat"], regencyName: ["regency", "Kabupaten/kota"] };
  const PROFILE_KEYS = new Set(["gender", "email", "occupation", "sectors", "mainSector"]);
  const sets: string[] = []; const params: unknown[] = []; const diff: { field: string; previous: unknown; next: unknown }[] = [];
  for (const [k, v] of Object.entries(ch)) {
    if (PROFILE_KEYS.has(k)) continue;
    const m = map[k]; if (!m) { fe[k] = "Field tidak dapat diubah."; continue; }
    const val = str(v); if (k === "fullName" && val.length < 3) fe[k] = "Nama lengkap minimal 3 karakter."; if (k === "birthDate" && val && !/^\d{4}-\d{2}-\d{2}$/.test(val)) fe[k] = "Tanggal lahir tidak valid."; if (k === "regencyName" && !val) fe[k] = "Wajib diisi.";
    const enc = m[0] === "phone" || m[0] === "address";
    const stored = (f as unknown as Record<string, string | null>)[m[0]] ?? null;
    const prev = (enc ? decFarmerField(d.cfg, m[0] as "phone" | "address", id, stored) : stored) ?? ""; if (prev === val) continue;
    sets.push(`${m[0]} = ?`); params.push(enc ? encFarmerField(d.cfg, m[0] as "phone" | "address", id, val || null) : val || null); diff.push({ field: m[1], previous: prev, next: val });
  }
  const plain = (col: string, label: string, next: string | null) => { const prev = (f as unknown as Record<string, string | null>)[col] ?? null; if (prev !== next) { sets.push(`${col} = ?`); params.push(next); diff.push({ field: label, previous: prev ?? "", next: next ?? "" }); } };
  if (prof.gender !== undefined) plain("gender", "Jenis kelamin", prof.gender);
  if (prof.occupation !== undefined) plain("occupation", "Pekerjaan", prof.occupation);
  if (prof.sectors !== undefined) plain("sectors_json", "Sektor usaha", JSON.stringify(prof.sectors));
  if (prof.mainSector !== undefined) plain("main_sector", "Sektor utama", prof.mainSector);
  if (prof.email !== undefined) { const prev = decFarmerField(d.cfg, "email", id, f.email ?? null); if (prev !== (prof.email ?? null)) { sets.push("email = ?"); params.push(encFarmerField(d.cfg, "email", id, prof.email ?? null)); diff.push({ field: "Email", previous: prev ?? "", next: prof.email ?? "" }); } }
  if (newExtra) { const prev = decFarmerField(d.cfg, "address_extra", id, f.address_extra ?? null); const next = hasExtra(newExtra) ? JSON.stringify(newExtra) : null; if (prev !== next) { sets.push("address_extra = ?"); params.push(encFarmerField(d.cfg, "address_extra", id, next)); diff.push({ field: "Detail alamat", previous: prev ?? "", next: next ?? "" }); } }
  if (newProvince) { sets.push("province = ?"); params.push(newProvince); diff.push({ field: "Provinsi", previous: f.province, next: newProvince }); }
  if (Object.keys(fe).length) throw bad("Perubahan data petani belum valid.", fe);
  if (!diff.length) throw bad("Belum ada perubahan.");
  const identity = diff.some((x) => x.field === "Nama" || x.field === "Tanggal lahir"); const reason = str(b.reason);
  if (identity && reason.length < 5) throw bad("Perubahan identitas memerlukan alasan (min. 5 karakter).", { reason: "Alasan wajib." });
  return tx(d.db, () => {
    q.run(d.db, `UPDATE farmers SET ${sets.join(", ")}, version = version + 1, updated_at = ?${identity ? ", verification_status = 'belum-diverifikasi'" : ""} WHERE id = ?`, ...params, d.now().toISOString(), id);
    // Minimisasi: jejak audit append-only tidak dapat di-purge, jadi nilai pribadi TIDAK disalin ke audit (hanya nama field).
    const auditDiff = diff.map((x) => (REDACT_IN_AUDIT.has(x.field) ? { field: x.field, previous: "[disamarkan]", next: "[disamarkan]" } : x));
    audit(d.db, u, "farmer.update", "farmer", id, { changes: auditDiff, reason: reason || null, verificationReset: identity }, d.now());
    return farmerView(d, q.one<FarmerRow>(d.db, "SELECT * FROM farmers WHERE id = ?", id)!);
  });
}
export function setVerification(d: Deps, user: User | null, id: string, b: Record<string, unknown>) {
  const u = require_(user, "farmer:verify"); const f = getFarmerScoped(d.db, u, id);
  const st = b.status as string; if (!(VERIFY as readonly string[]).includes(st)) throw bad("Status verifikasi tidak dikenal.", { status: VERIFY.join(" | ") });
  const reason = str(b.reason); if (reason.length < 5) throw bad("Alasan wajib (min. 5 karakter).", { reason: "Alasan wajib." });
  if (st === f.verification_status) throw conflict("INVALID_TRANSITION", "Status verifikasi sudah demikian.");
  return tx(d.db, () => {
    q.run(d.db, "UPDATE farmers SET verification_status = ?, version = version + 1, updated_at = ? WHERE id = ?", st, d.now().toISOString(), id);
    audit(d.db, u, "farmer.verify", "farmer", id, { from: f.verification_status, to: st, reason }, d.now());
    if (st === "terverifikasi") maybeCreateContributionReward(d, "farmer", id, u);
    return farmerView(d, q.one<FarmerRow>(d.db, "SELECT * FROM farmers WHERE id = ?", id)!);
  });
}
/** Riwayat perubahan petani (dari jejak audit append-only; tidak memuat NIK). */
export function farmerHistory(d: Deps, user: User | null, id: string) {
  const u = require_(user, "farmer:read"); getFarmerScoped(d.db, u, id);
  return q.all<{ seq: number; at: string; actor_id: string | null; action: string; detail_json: string }>(d.db, "SELECT seq, at, actor_id, action, detail_json FROM audit_logs WHERE entity_type = 'farmer' AND entity_id = ? AND action IN ('farmer.create','farmer.update','farmer.verify','farmer.assign') ORDER BY seq DESC", id)
    .map((r) => ({ id: `audit-${r.seq}`, at: r.at, by: r.actor_id ? q.one<{ name: string }>(d.db, "SELECT name FROM users WHERE id = ?", r.actor_id)?.name ?? null : null, action: r.action, detail: JSON.parse(r.detail_json) as Record<string, unknown> }));
}

/**
 * POST /ipit/farmers/{id}/consent-evidence — bukti persetujuan (formulir bertanda tangan). Disimpan TERENKRIPSI di penyimpanan privat;
 * tidak ada URL yang dikembalikan; jenis berkas diperiksa dari isi (bukan nama/klaim klien). Hanya pendamping aktif / admin dalam cakupan.
 */
export async function uploadConsentEvidence(d: Deps, user: User | null, farmerId: string, file: { data: Buffer; name: string }) {
  const u = require_(user, "farmer:update"); getFarmerScoped(d.db, u, farmerId);
  if (u.role === "youth_companion" && activeCompanionId(d.db, farmerId) !== u.id) throw new HttpError(403, "COMPANION_NOT_AUTHORIZED", "Anda bukan pendamping aktif petani ini.");
  if (!file.data.length) throw bad("Berkas kosong.", { file: "Berkas kosong." });
  if (file.data.length > consentEvidence.maxSizeMB * 1024 * 1024) throw bad(`Ukuran berkas maksimal ${consentEvidence.maxSizeMB} MB.`, { file: "Terlalu besar." });
  const s = sniff(file.data); if (!s || !consentEvidence.accept.includes(s.mime)) throw bad("Jenis berkas tidak didukung (JPG, PNG, atau PDF).", { file: "Jenis berkas tidak didukung." });
  const id = uuid(); const key = `consent/${farmerId}/${id}`;
  await d.store.put(key, file.data, s.mime);
  const name = file.name.replace(/[^\w.\- ()]/g, "_").slice(0, 120) || "bukti";
  // INSERT + audit dalam SATU transaksi; cakupan/pendamping aktif diperiksa ulang setelah await (penugasan bisa berubah).
  try {
    tx(d.db, () => {
      if (u.role === "youth_companion" && activeCompanionId(d.db, farmerId) !== u.id) throw new HttpError(403, "COMPANION_NOT_AUTHORIZED", "Anda bukan pendamping aktif petani ini.");
  q.run(d.db, "INSERT INTO farmer_consent_evidence(id,farmer_id,storage_key,sha256,mime,size_bytes,file_name,uploaded_by,uploaded_at) VALUES (?,?,?,?,?,?,?,?,?)", id, farmerId, key, fileHash(file.data), s.mime, file.data.length, name, u.id, d.now().toISOString());
      audit(d.db, u, "farmer.consent_evidence", "farmer", farmerId, { evidenceId: id, mime: s.mime, sizeBytes: file.data.length }, d.now());
    });
  } catch (e) { await d.store.delete(key); throw e; }
}
