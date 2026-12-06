// REWARD KONTRIBUSI pemuda pendamping (keputusan pemilik 2026-12-06). Selain laporan aktivitas (reward.ts), pendamping mendapat reward untuk:
//   - pendaftaran petani   → setelah petani DIVERIFIKASI + minimal 1 foto kamera aplikasi saat pendataan;
//   - pengukuran lahan     → setelah poligon DIVERIFIKASI (bukan oleh pengukur) + minimal 1 foto lahan dari kamera aplikasi;
//   - pendaftaran unit usaha → setelah minimal 1 foto kamera aplikasi (pengesahan reward oleh manusia = verifikasinya).
// Nominal per jenis ditetapkan Super Admin (append-only, beralasan, tercatat di audit); tidak ada nominal bawaan.
// Reward selalu "Menunggu" lalu disahkan/ditolak manusia (bukan pemiliknya sendiri). Koreksi atas yang disahkan = reversal.
import type { Deps } from "./types";
import { q, tx } from "./db";
import { uuid } from "./crypto";
import { audit } from "./audit";
import { notify } from "./notifications";
import { HttpError, bad, conflict, forbidden, notFound } from "./http";
import { require_, type User } from "./auth";
import { farmerInScope, activeCompanionId, getFarmerScoped } from "./scope";
import { fileHash, perceptualHash, sniff } from "./images";
import { assertCameraUpload, parseCapture } from "./activity";
import { roleRank } from "./reward";

export const CONTRIB_KINDS = ["farmer", "land", "unit"] as const;
export type ContribKind = (typeof CONTRIB_KINDS)[number];
export const KIND_LABEL: Record<ContribKind, string> = { farmer: "Pendaftaran petani", land: "Pengukuran lahan (poligon)", unit: "Pendaftaran unit usaha" };
const MAX_PHOTOS = 8, MAX_BYTES = 8 * 1024 * 1024;

type FarmerLite = { id: string; province: string; full_name: string; created_by: string; verification_status: string };
const farmerRow = (d: Deps, id: string) => q.one<FarmerLite>(d.db, "SELECT id, province, full_name, created_by, verification_status FROM farmers WHERE id = ?", id);
const userRole = (d: Deps, id: string | null | undefined) => (id ? q.one<{ role: string; name: string }>(d.db, "SELECT role, name FROM users WHERE id = ?", id) : null);

/** Sumber kontribusi → petani pemilik, pendamping penerima reward, label, dan apakah syaratnya sudah terpenuhi. */
function sourceInfo(d: Deps, kind: ContribKind, id: string): { farmerId: string; companionId: string | null; title: string; ready: boolean; missing: string | null } | null {
  if (kind === "farmer") {
    const f = farmerRow(d, id); if (!f) return null;
    const photos = countPhotos(d, "farmer", id);
    const missing = f.verification_status !== "terverifikasi" ? "Petani belum diverifikasi." : photos < 1 ? "Belum ada foto kamera saat pendataan petani." : null;
    return { farmerId: f.id, companionId: f.created_by, title: f.full_name, ready: !missing, missing };
  }
  if (kind === "land") {
    const l = q.one<{ id: string; farmer_id: string; name: string | null; verification_status: string; created_by: string | null }>(d.db, "SELECT id, farmer_id, name, verification_status, created_by FROM lands WHERE id = ?", id); if (!l) return null;
    const surveyor = q.one<{ changed_by: string }>(d.db, "SELECT changed_by FROM land_geometry_revisions WHERE land_id = ? ORDER BY revision ASC LIMIT 1", id)?.changed_by ?? null;
    const photos = q.one<{ n: number }>(d.db, "SELECT COUNT(*) AS n FROM land_photos WHERE land_id = ? AND capture_source = 'camera' AND purged_at IS NULL", id)!.n;
    const missing = !surveyor ? "Lahan belum diukur." : l.verification_status !== "terverifikasi" ? "Poligon lahan belum diverifikasi." : photos < 1 ? "Belum ada foto lahan dari kamera aplikasi." : null;
    return { farmerId: l.farmer_id, companionId: surveyor, title: l.name ?? "Lahan", ready: !missing, missing };
  }
  const u = q.one<{ id: string; farmer_id: string; name: string; created_by: string | null }>(d.db, "SELECT id, farmer_id, name, created_by FROM business_units WHERE id = ?", id); if (!u) return null;
  const missing = countPhotos(d, "unit", id) < 1 ? "Belum ada foto kamera unit usaha." : null;
  return { farmerId: u.farmer_id, companionId: u.created_by, title: u.name, ready: !missing, missing };
}
const countPhotos = (d: Deps, t: "farmer" | "unit", id: string) => q.one<{ n: number }>(d.db, "SELECT COUNT(*) AS n FROM contribution_photos WHERE source_type = ? AND source_id = ?", t, id)!.n;

// ---------------------------------------------------------------- nominal per jenis (Super Admin)
type AmountRow = { id: string; kind: ContribKind; amount_idr: number | null; reference: string | null; reason: string; set_by: string; set_at: string };
export function currentAmount(d: Deps, kind: ContribKind): AmountRow | null {
  const r = q.one<AmountRow>(d.db, "SELECT * FROM contribution_reward_amounts WHERE kind = ? ORDER BY set_at DESC, rowid DESC LIMIT 1", kind);
  return r && r.amount_idr !== null ? r : null;
}
const amountView = (d: Deps, r: AmountRow) => ({ kind: r.kind, amountIdr: r.amount_idr, reference: r.reference, reason: r.reason, setBy: userRole(d, r.set_by)?.name ?? "—", setAt: r.set_at });
export function contributionAmounts(d: Deps, user: User | null) {
  require_(user, "rules:read");
  return {
    kinds: CONTRIB_KINDS.map((k) => { const c = currentAmount(d, k); return { kind: k, label: KIND_LABEL[k], current: c ? amountView(d, c) : null }; }),
    history: q.all<AmountRow>(d.db, "SELECT * FROM contribution_reward_amounts ORDER BY set_at DESC, rowid DESC LIMIT 100").map((r) => ({ ...amountView(d, r), label: KIND_LABEL[r.kind] })),
  };
}
export function setContributionAmount(d: Deps, user: User | null, b: Record<string, unknown>) {
  const u = require_(user, "rules:manage");
  const kind = b.kind as ContribKind; if (!CONTRIB_KINDS.includes(kind)) throw bad("Jenis kontribusi tidak dikenal.", { kind: CONTRIB_KINDS.join(" | ") });
  const stop = b.amountIdr === null;
  const amount = b.amountIdr;
  const e: Record<string, string> = {};
  if (!stop && (typeof amount !== "number" || !Number.isInteger(amount) || amount < 1 || amount > 100_000_000)) e.amountIdr = "Nominal bilangan bulat Rp 1 – Rp 100.000.000.";
  const reference = typeof b.reference === "string" ? b.reference.trim().slice(0, 120) : "";
  if (!stop && reference.length < 3) e.reference = "Dasar keputusan wajib (mis. nomor SK atau notulen rapat).";
  const reason = typeof b.reason === "string" ? b.reason.trim().slice(0, 500) : "";
  if (reason.length < 5) e.reason = "Alasan wajib (min. 5 karakter).";
  if (Object.keys(e).length) throw bad("Pengaturan reward belum valid.", e);
  const cur = currentAmount(d, kind);
  if (stop && !cur) throw conflict("INVALID_TRANSITION", "Reward jenis ini memang belum diatur.");
  if (!stop && cur?.amount_idr === amount) throw conflict("UNCHANGED", "Nominal sama dengan yang sedang berlaku.");
  return tx(d.db, () => {
    const id = uuid();
    q.run(d.db, "INSERT INTO contribution_reward_amounts(id,kind,amount_idr,reference,reason,set_by,set_at) VALUES (?,?,?,?,?,?,?)", id, kind, stop ? null : amount, stop ? null : reference, reason, u.id, d.now().toISOString());
    audit(d.db, u, "reward.contribution_amount", "contribution_reward_amount", id, { kind, from: cur?.amount_idr ?? null, to: stop ? null : amount, reference: stop ? null : reference, reason }, d.now());
    // Kontribusi yang SUDAH memenuhi syarat sebelum nominal ditetapkan ikut tercatat (Menunggu; tetap disahkan manusia).
    const created = stop ? 0 : backfillContributionRewards(d, kind, u);
    return { ...contributionAmounts(d, u), created };
  });
}

// ---------------------------------------------------------------- foto kamera (petani & unit usaha)
function photoTarget(d: Deps, u: User, kind: "farmer" | "unit", id: string, write: boolean): string /* farmerId */ {
  if (kind === "farmer") { const f = getFarmerScoped(d.db, u, id); if (write) assertCompanion(d, u, f.id); return f.id; }
  const unit = q.one<{ farmer_id: string }>(d.db, "SELECT farmer_id FROM business_units WHERE id = ?", id); if (!unit) throw notFound("Unit usaha");
  const f = farmerRow(d, unit.farmer_id); if (!f || !farmerInScope(d.db, u, f)) throw notFound("Unit usaha");
  if (write) assertCompanion(d, u, f.id);
  return f.id;
}
function assertCompanion(d: Deps, u: User, farmerId: string) {
  if (u.role === "youth_companion" && activeCompanionId(d.db, farmerId) !== u.id) throw new HttpError(403, "COMPANION_NOT_AUTHORIZED", "Anda bukan pendamping aktif petani ini.");
}
type PhotoRow = { id: string; source_type: string; source_id: string; file_name: string; mime: string; size_bytes: number; sha256: string; storage_key: string; captured_at: string; capture_lat: number; capture_lng: number; capture_accuracy_m: number | null; uploaded_by: string; uploaded_at: string };
const photoView = (p: PhotoRow & { purged_at?: string | null }) => ({ purged: !!p.purged_at, id: p.id, fileName: p.file_name, sizeBytes: p.size_bytes, capturedAt: p.captured_at, lat: p.capture_lat, lng: p.capture_lng, accuracyM: p.capture_accuracy_m, uploadedAt: p.uploaded_at, url: `/ipit/contribution-photos/${p.id}` });

export async function uploadContributionPhoto(d: Deps, user: User | null, kind: "farmer" | "unit", sourceId: string, file: { data: Buffer; name: string }, meta: Record<string, unknown>) {
  const u = require_(user, "master:write");
  photoTarget(d, u, kind, sourceId, true);
  const clientId = typeof meta.id === "string" ? meta.id : ""; if (!/^[\w-]{1,80}$/.test(clientId)) throw bad("metadata.id wajib.", { metadata: "id wajib." });
  const existing = q.one<PhotoRow>(d.db, "SELECT * FROM contribution_photos WHERE source_type = ? AND source_id = ? AND client_photo_id = ?", kind, sourceId, clientId);
  if (existing) return photoView(existing); // unggah ulang (sinkronisasi) — idempoten
  if (countPhotos(d, kind, sourceId) >= MAX_PHOTOS) throw conflict("PHOTO_LIMIT", `Maksimal ${MAX_PHOTOS} foto.`);
  if (!file.data.length || file.data.length > MAX_BYTES) throw bad("Ukuran foto 1 byte – 8 MB.", { file: "Ukuran tidak valid." });
  const s = sniff(file.data); if (!s) throw bad("Format foto tidak didukung.", { file: "Jenis berkas tidak didukung." });
  const cap = parseCapture(meta.capture);
  assertCameraUpload(d, s.mime, file.data, cap); // selalu: fitur baru, tanpa unggahan lama yang perlu dihormati
  const sha = fileHash(file.data);
  if (q.one(d.db, "SELECT 1 FROM contribution_photos WHERE sha256 = ?", sha)) throw conflict("DUPLICATE_PHOTO", "Foto yang sama persis sudah pernah diunggah. Ambil foto baru.");
  const id = uuid(); const key = `contrib/${kind}/${sourceId}/${id}`;
  const ph = await perceptualHash(file.data, s.mime).catch(() => null);
  await d.store.put(key, file.data, s.mime);
  try {
    return tx(d.db, () => {
      q.run(d.db, "INSERT INTO contribution_photos(id,source_type,source_id,client_photo_id,file_name,mime,size_bytes,sha256,phash,storage_key,captured_at,capture_lat,capture_lng,capture_accuracy_m,uploaded_by,uploaded_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        id, kind, sourceId, clientId, `foto-${kind}-${cap.capturedAt.slice(0, 10)}.jpg`, s.mime, file.data.length, sha, ph, key, cap.capturedAt, cap.lat, cap.lng, cap.accuracyM, u.id, d.now().toISOString());
      audit(d.db, u, "contribution.photo_upload", kind === "farmer" ? "farmer" : "business_unit", sourceId, { photoId: id, sizeBytes: file.data.length }, d.now());
      maybeCreateContributionReward(d, kind, sourceId, u);
      return photoView(q.one<PhotoRow>(d.db, "SELECT * FROM contribution_photos WHERE id = ?", id)!);
    });
  } catch (e) { await d.store.delete(key); throw e; }
}
export function listContributionPhotos(d: Deps, user: User | null, kind: "farmer" | "unit", sourceId: string) {
  const u = require_(user, "farmer:read"); photoTarget(d, u, kind, sourceId, false);
  return { items: q.all<PhotoRow>(d.db, "SELECT * FROM contribution_photos WHERE source_type = ? AND source_id = ? ORDER BY uploaded_at", kind, sourceId).map(photoView) };
}
export async function contributionPhotoFile(d: Deps, user: User | null, photoId: string) {
  const u = require_(user, "farmer:read");
  const p = q.one<PhotoRow & { purged_at: string | null }>(d.db, "SELECT * FROM contribution_photos WHERE id = ?", photoId); if (!p) throw notFound("Foto");
  photoTarget(d, u, p.source_type as "farmer" | "unit", p.source_id, false);
  if (p.purged_at) throw new HttpError(410, "FILE_PURGED", "Foto sudah dihapus sesuai kebijakan retensi.");
  const data = await d.store.get(p.storage_key).catch(() => null);
  if (!data || fileHash(data) !== p.sha256) throw new HttpError(500, "FILE_INTEGRITY", "Foto gagal pemeriksaan integritas.");
  return { data, mime: p.mime };
}

// ---------------------------------------------------------------- ledger kontribusi
type RewardRow = { id: string; kind: ContribKind; source_id: string; companion_id: string; farmer_id: string; entry_type: "reward" | "reversal"; amount_idr: number; amount_setting_id: string | null; status: "pending" | "approved" | "rejected"; reason: string; reverses_id: string | null; version: number; created_at: string; decided_at: string | null; decided_by: string | null };

/**
 * Dipanggil setelah peristiwa yang dapat memenuhi syarat (verifikasi petani/lahan, unggah foto kamera). Idempoten: satu reward per sumber.
 * Hanya untuk pemuda pendamping; tanpa nominal yang berlaku → tidak ada reward (tidak ada nominal bawaan).
 */
export function maybeCreateContributionReward(d: Deps, kind: ContribKind, sourceId: string, actor: { id: string; role: string } | null) {
  const amount = currentAmount(d, kind); if (!amount) return null;
  const s = sourceInfo(d, kind, sourceId); if (!s || !s.ready || !s.companionId) return null;
  if (userRole(d, s.companionId)?.role !== "youth_companion") return null;
  if (q.one(d.db, "SELECT 1 FROM contribution_rewards WHERE kind = ? AND source_id = ? AND entry_type = 'reward'", kind, sourceId)) return null;
  const id = uuid();
  q.run(d.db, "INSERT INTO contribution_rewards(id,kind,source_id,companion_id,farmer_id,entry_type,amount_idr,amount_setting_id,status,reason,created_at) VALUES (?,?,?,?,?,'reward',?,?,'pending',?,?)",
    id, kind, sourceId, s.companionId, s.farmerId, amount.amount_idr, amount.id, `${KIND_LABEL[kind]}: syarat terpenuhi, menunggu pengesahan.`, d.now().toISOString());
  audit(d.db, actor, "contribution_reward.create", "contribution_reward", id, { kind, sourceId, amountIdr: amount.amount_idr }, d.now());
  notify(d, [s.companionId], { kind: "reward.contribution", title: "Reward kontribusi menunggu pengesahan", body: `${KIND_LABEL[kind]}: ${s.title}`, link: "/ipit/dashboard/ledger-reward", entityType: "contribution_reward", entityId: id }, actor?.id);
  return id;
}

/** Kandidat sumber per jenis (hanya yang dibuat/diukur pemuda pendamping & belum punya entri reward). */
function candidates(d: Deps, kind: ContribKind, companionId?: string): string[] {
  const own = companionId ? " AND x.c = ?" : ""; const p = companionId ? [companionId] : [];
  const sql = kind === "farmer" ? "SELECT x.id FROM (SELECT f.id, f.created_by AS c FROM farmers f) x"
    : kind === "land" ? "SELECT x.id FROM (SELECT l.id, COALESCE((SELECT changed_by FROM land_geometry_revisions g WHERE g.land_id = l.id ORDER BY revision ASC LIMIT 1), l.created_by) AS c FROM lands l) x"
    : "SELECT x.id FROM (SELECT b.id, b.created_by AS c FROM business_units b) x";
  return q.all<{ id: string }>(d.db, `${sql} JOIN users u ON u.id = x.c AND u.role = 'youth_companion' WHERE NOT EXISTS (SELECT 1 FROM contribution_rewards r WHERE r.kind = ? AND r.source_id = x.id AND r.entry_type = 'reward')${own} LIMIT 5000`, kind, ...p).map((r) => r.id);
}
/**
 * Catat reward untuk kontribusi yang sudah memenuhi syarat tetapi belum tercatat (mis. syarat terpenuhi sebelum nominal ditetapkan).
 * Idempoten (satu reward per sumber). Dipanggil saat nominal ditetapkan dan saat server mulai.
 */
export function backfillContributionRewards(d: Deps, kind?: ContribKind, actor: { id: string; role: string } | null = null): number {
  let n = 0;
  for (const k of kind ? [kind] : CONTRIB_KINDS) {
    if (!currentAmount(d, k)) continue;
    for (const id of candidates(d, k)) if (maybeCreateContributionReward(d, k, id, actor)) n++;
  }
  return n;
}
/** GET /ipit/rewards/contributions/outstanding — pendamping: kontribusinya yang BELUM menghasilkan reward + alasannya. */
export function outstandingContributions(d: Deps, user: User | null) {
  const u = require_(user, "reward:read:own");
  if (u.role !== "youth_companion") return { items: [] };
  const items = CONTRIB_KINDS.flatMap((k) => {
    const amount = currentAmount(d, k);
    return candidates(d, k, u.id).slice(0, 100).flatMap((id) => {
      const s = sourceInfo(d, k, id); if (!s) return [];
      const missing = s.missing ?? (!amount ? "Nominal reward jenis ini belum ditetapkan Super Admin." : null);
      return missing ? [{ kind: k, kindLabel: KIND_LABEL[k], sourceId: id, sourceTitle: s.title, sourceLink: sourceLink(k, id), missing }] : [];
    });
  });
  return { items };
}

const sourceLink = (kind: ContribKind, id: string) => kind === "farmer" ? `/ipit/dashboard/petani/${id}` : kind === "land" ? `/ipit/dashboard/lahan/${id}` : `/ipit/dashboard/unit-usaha/${id}`;
function rewardView(d: Deps, r: RewardRow) {
  const s = sourceInfo(d, r.kind, r.source_id);
  return { id: r.id, kind: r.kind, kindLabel: KIND_LABEL[r.kind], sourceId: r.source_id, sourceTitle: s?.title ?? "—", sourceLink: sourceLink(r.kind, r.source_id),
    companionId: r.companion_id, companionName: userRole(d, r.companion_id)?.name ?? "", farmerId: r.farmer_id, farmerName: farmerRow(d, r.farmer_id)?.full_name ?? "",
    entryType: r.entry_type, amountIdr: r.amount_idr, status: r.status, reason: r.reason, reversesId: r.reverses_id, reversed: !!q.one(d.db, "SELECT 1 FROM contribution_rewards WHERE reverses_id = ?", r.id),
    version: r.version, createdAt: r.created_at, decidedAt: r.decided_at, decidedBy: r.decided_by ? userRole(d, r.decided_by)?.name ?? null : null };
}
function scoped(d: Deps, u: User, r: RewardRow) {
  if (u.role === "youth_companion") { if (r.companion_id !== u.id) throw notFound("Reward"); return; }
  const f = farmerRow(d, r.farmer_id); if (!f || !farmerInScope(d.db, u, f)) throw notFound("Reward");
}
export function listContributionRewards(d: Deps, user: User | null, p: { status?: string; kind?: string; page?: number; pageSize?: number }) {
  if (!user) throw new HttpError(401, "UNAUTHENTICATED", "Sesi Anda telah berakhir. Silakan login kembali.");
  const own = user.role === "youth_companion"; require_(user, own ? "reward:read:own" : "reward:read:all");
  const where: string[] = []; const params: unknown[] = [];
  if (own) { where.push("r.companion_id = ?"); params.push(user.id); }
  else if (user.role !== "super_admin") { where.push("f.province = ?"); params.push(user.province ?? "\u0000"); }
  if (p.status) { where.push("r.status = ?"); params.push(p.status); }
  if (p.kind) { where.push("r.kind = ?"); params.push(p.kind); }
  const base = `FROM contribution_rewards r JOIN farmers f ON f.id = r.farmer_id ${where.length ? `WHERE ${where.join(" AND ")}` : ""}`;
  const total = q.one<{ n: number }>(d.db, `SELECT COUNT(*) AS n ${base}`, ...params)!.n;
  const size = Math.min(100, Math.max(1, p.pageSize ?? 20)); const page = Math.max(1, p.page ?? 1);
  const rows = q.all<RewardRow>(d.db, `SELECT r.* ${base} ORDER BY r.created_at DESC, r.rowid DESC LIMIT ? OFFSET ?`, ...params, size, (page - 1) * size);
  const sums = q.all<{ status: string; s: number; n: number }>(d.db, `SELECT r.status, SUM(r.amount_idr) AS s, COUNT(*) AS n ${base} GROUP BY r.status`, ...params);
  const g = (s: string) => sums.find((x) => x.status === s);
  return { items: rows.map((r) => rewardView(d, r)), total, page, pageSize: size,
    totals: { approvedIdr: g("approved")?.s ?? 0, pendingIdr: g("pending")?.s ?? 0, counts: { pending: g("pending")?.n ?? 0, approved: g("approved")?.n ?? 0, rejected: g("rejected")?.n ?? 0 } } };
}
const needReason = (b: Record<string, unknown>) => { const r = typeof b.reason === "string" ? b.reason.trim() : ""; if (r.length < 5) throw bad("Alasan wajib diisi (min. 5 karakter).", { reason: "Alasan wajib diisi (min. 5 karakter)." }); return r.slice(0, 500); };

export function decideContributionReward(d: Deps, user: User | null, id: string, b: Record<string, unknown>) {
  const u = require_(user, "review:reward");
  const r = q.one<RewardRow>(d.db, "SELECT * FROM contribution_rewards WHERE id = ?", id); if (!r) throw notFound("Reward");
  scoped(d, u, r);
  const action = b.action; if (action !== "approve" && action !== "reject") throw bad("Aksi tidak dikenal.", { action: "approve | reject" });
  const reason = needReason(b);
  if (typeof b.expectedVersion === "number" && b.expectedVersion !== r.version) throw conflict("VERSION_CONFLICT", "Reward sudah berubah di tempat lain.", { serverVersion: r.version });
  if (r.entry_type !== "reward" || r.status !== "pending") throw conflict("INVALID_TRANSITION", "Hanya reward berstatus Menunggu yang dapat diputuskan.");
  if (r.companion_id === u.id) throw forbidden("Tidak dapat memutuskan reward milik sendiri.", "SELF_APPROVAL");
  if (action === "approve") {
    if (u.role === "reviewer" && u.reviewLimitIdr !== null && r.amount_idr > u.reviewLimitIdr) throw forbidden(`Nominal melebihi batas pengesahan akun Anda (Rp ${u.reviewLimitIdr}).`, "REVIEW_LIMIT_EXCEEDED");
    const s = sourceInfo(d, r.kind, r.source_id);
    if (!s?.ready) throw conflict("NOT_ELIGIBLE", `Syarat reward tidak lagi terpenuhi: ${s?.missing ?? "sumber tidak ditemukan."}`);
  }
  const next = action === "approve" ? "approved" : "rejected";
  return tx(d.db, () => {
    q.run(d.db, "UPDATE contribution_rewards SET status = ?, reason = ?, decided_at = ?, decided_by = ?, version = version + 1 WHERE id = ?", next, reason, d.now().toISOString(), u.id, id);
    audit(d.db, u, `contribution_reward.${action}`, "contribution_reward", id, { reason, amountIdr: r.amount_idr, kind: r.kind }, d.now());
    notify(d, [r.companion_id], { kind: `reward.contribution.${action}`, title: action === "approve" ? "Reward kontribusi disahkan" : "Reward kontribusi ditolak", body: `${KIND_LABEL[r.kind]} — ${reason}`, link: "/ipit/dashboard/ledger-reward", entityType: "contribution_reward", entityId: id }, u.id);
    return rewardView(d, q.one<RewardRow>(d.db, "SELECT * FROM contribution_rewards WHERE id = ?", id)!);
  });
}
export function reverseContributionReward(d: Deps, user: User | null, id: string, b: Record<string, unknown>) {
  const u = require_(user, "review:reward");
  if (roleRank(u.role) < roleRank("provincial_admin")) throw forbidden("Reversal hanya dapat dilakukan Admin Provinsi atau Super Admin.", "ROLE_NOT_SUFFICIENT");
  const r = q.one<RewardRow>(d.db, "SELECT * FROM contribution_rewards WHERE id = ?", id); if (!r) throw notFound("Reward");
  scoped(d, u, r);
  const reason = needReason(b);
  if (r.entry_type !== "reward" || r.status !== "approved") throw conflict("INVALID_TRANSITION", "Hanya reward yang sudah disahkan yang dapat di-reversal.");
  if (q.one(d.db, "SELECT 1 FROM contribution_rewards WHERE reverses_id = ?", id)) throw conflict("ALREADY_REVERSED", "Reward ini sudah pernah di-reversal.");
  return tx(d.db, () => {
    const nid = uuid(); const now = d.now().toISOString();
    q.run(d.db, "INSERT INTO contribution_rewards(id,kind,source_id,companion_id,farmer_id,entry_type,amount_idr,amount_setting_id,status,reason,reverses_id,created_at,decided_at,decided_by) VALUES (?,?,?,?,?,'reversal',?,?,'approved',?,?,?,?,?)",
      nid, r.kind, r.source_id, r.companion_id, r.farmer_id, -r.amount_idr, r.amount_setting_id, reason, id, now, now, u.id);
    audit(d.db, u, "contribution_reward.reverse", "contribution_reward", nid, { reverses: id, amountIdr: -r.amount_idr, reason }, d.now());
    return rewardView(d, q.one<RewardRow>(d.db, "SELECT * FROM contribution_rewards WHERE id = ?", nid)!);
  });
}
