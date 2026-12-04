import { createRequire } from "node:module";
import { loadConfig, type Config } from "../src/config";
import { migrate, openDb, q } from "../src/db";
import { MemoryFileStore } from "../src/storage";
import { ScriptedProvider, type AiProvider } from "../src/ai/provider";
import { createUser, login, userFromToken, type User } from "../src/auth";
import type { Deps } from "../src/types";
import { createFarmer } from "../src/farmers";
import { createCommodity, createCycle, createLand, createUnit } from "../src/master";
import { createRule } from "../src/reward";

const req = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const sharp = (() => { try { return req("sharp") as any; } catch { return null; } })() as ((...a: any[]) => any) | null;

/** Direktori backend (cwd untuk proses anak). */
export const BACKEND_DIR = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
/**
 * Menjalankan berkas TypeScript sebagai proses Node nyata secara PORTABEL (Windows/Linux/macOS):
 * `node --import tsx <script>` memakai tsx dari node_modules lokal (bukan path absolut mesin tertentu).
 */
export const nodeTs = (script: string, args: string[] = []): [string, string[]] => [process.execPath, ["--import", "tsx", script, ...args]];

export type World = Awaited<ReturnType<typeof makeWorld>>;
export const PW = "Sandi-Uji-12345";
import { TOTP_STEP_SEC, totp as totpSync } from "../src/mfa";
/** Persetujuan sintetis lengkap (pengumpulan data + pemrosesan AI) untuk fixture. Persetujuan WAJIB di tes (default aman). */
export const CONSENTS = (ai = true) => [
  { purpose: "data_collection", status: "granted", method: "tertulis", noticeVersion: "draft-0.1", givenOn: "2026-06-01", evidenceRef: "FORM-UJI-001" },
  ...(ai ? [{ purpose: "ai_processing", status: "granted", method: "tertulis", noticeVersion: "draft-0.1", givenOn: "2026-06-01", evidenceRef: "FORM-UJI-001" }] : []),
];
export function envFor(extra: Record<string, string> = {}): Record<string, string | undefined> {
  return { NODE_ENV: "test", AI_PROVIDER: "fake", AI_MODEL_REPORT: "test-model-r", AI_MODEL_PHOTO: "test-model-p", AI_MODEL_CONSISTENCY: "test-model-c", AI_MODEL_REWARD: "test-model-w", ...extra };
}
export async function makeWorld(opts: { provider?: AiProvider | null; env?: Record<string, string>; cfg?: Partial<Config>; db?: ReturnType<typeof openDb>; store?: import("../src/types").Deps["store"] } = {}) {
  const clock = { t: new Date("2026-06-10T08:00:00Z") };
  const cfg = { ...loadConfig(envFor(opts.env)), ...opts.cfg } as Config;
  const db = opts.db ?? openDb(":memory:"); migrate(db);
  const store = opts.store ?? new MemoryFileStore();
  const provider = opts.provider === undefined ? new ScriptedProvider(defaultHandler) : opts.provider;
  const d: Deps = { db, cfg, store, now: () => clock.t, provider };
  const mk = (email: string, role: User["role"], province: string | null, lim: number | null = null) => createUser(db, { email, name: email.split("@")[0]!, password: PW, role, province, reviewLimitIdr: lim }, clock.t);
  const sa = await mk("sa@t.id", "super_admin", null);
  const pa = await mk("pa@t.id", "provincial_admin", "Jawa Barat");
  const rv = await mk("rv@t.id", "reviewer", "Jawa Barat", 100000);
  const rv2 = await mk("rv2@t.id", "reviewer", "Jawa Timur");
  const c1 = await mk("c1@t.id", "youth_companion", "Jawa Barat");
  const c2 = await mk("c2@t.id", "youth_companion", "Jawa Barat");
  return { d, clock, sa, pa, rv, rv2, c1, c2, provider };
}
/** Petani + lahan + unit + komoditas + siklus untuk satu pendamping. */
export function farmerFor(w: World, c: User, n = 1, province = "Jawa Barat") {
  const f = createFarmer(w.d, c, { fullName: `Petani Uji ${n}`, nik: `32010000000000${String(n).padStart(2, "0")}`, provinceName: province, regencyName: "Bandung", birthDate: `1980-01-${String(n).padStart(2, "0")}`, consents: CONSENTS() });
  const land = createLand(w.d, c, f.id, { name: `Lahan ${n}`, lat: -6.9, lng: 107.6, areaM2: 4000 });
  const unit = createUnit(w.d, c, f.id, { name: `Unit ${n}`, sector: "pertanian" });
  const com = createCommodity(w.d, c, unit.id, { name: "Padi" });
  const cyc = createCycle(w.d, c, com.id, { label: "MT1" });
  return { f, land, unit, com, cyc };
}
export function demoRule(w: World, over: Record<string, unknown> = {}) {
  return createRule(w.d, w.sa, { ruleKey: "uji-budidaya", activityType: "pendampingan-budidaya", minAttachments: 1, minEvidenceScore: 50, amountIdr: 25000, periodUnit: "week", periodLimit: 3, riskHoldThreshold: 40, requiredReviewerRole: "reviewer", effectiveFrom: "2026-01-01", isDemo: true, ...over });
}
export async function jpeg(seed = 1, size = 640): Promise<Buffer> {
  if (!sharp) throw new Error("sharp tidak tersedia");
  // gambar sintetis: blok 16x16 acak deterministik per seed (dHash berbeda jauh antar seed)
  let st = (seed * 2654435761) >>> 0; const rnd = () => { st = (st * 1664525 + 1013904223) >>> 0; return st >>> 24; };
  const grid = 16, cell = size / grid; const blocks = Array.from({ length: grid * grid }, () => [rnd(), rnd(), rnd()]);
  const px = Buffer.alloc(size * size * 3);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const b = blocks[Math.floor(y / cell) * grid + Math.floor(x / cell)]!; const i = (y * size + x) * 3; px[i] = b[0]!; px[i + 1] = b[1]!; px[i + 2] = b[2]!; }
  return sharp(px, { raw: { width: size, height: size, channels: 3 } }).jpeg({ quality: 85 }).toBuffer();
}
/** Gambar sintetis mirip KTP-el (kartu biru, label & NIK) untuk uji OCR lokal. blur = sigma; dark = pengali kecerahan. */
export async function ktpJpeg(nik: string, o: { blur?: number; dark?: number; png?: boolean; name?: string } = {}): Promise<Buffer> {
  if (!sharp) throw new Error("sharp tidak tersedia");
  const rows: [string, number, number, number][] = [["PROVINSI JAWA BARAT", 60, 90, 54], ["KOTA BANDUNG", 60, 160, 54], ["NIK", 60, 270, 60], [`: ${nik}`, 330, 270, 64],
    ["Nama", 60, 360, 40], [`: ${o.name ?? "PEMUDA SINTETIS"}`, 420, 360, 40], ["Tempat/Tgl Lahir", 60, 420, 40], [": BANDUNG, 03-02-2001", 420, 420, 40], ["Jenis Kelamin", 60, 480, 40], [": LAKI-LAKI", 420, 480, 40],
    ["Agama", 60, 600, 40], [": ISLAM", 420, 600, 40], ["Berlaku Hingga", 60, 780, 40], [": SEUMUR HIDUP", 420, 780, 40]];
  const txt = rows.map(([t, x, y, s]) => `<text x="${x}" y="${y}" font-size="${s}" font-family="Arial" font-weight="bold" fill="#111">${t}</text>`).join("");
  let s = sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1010"><rect width="1600" height="1010" fill="#ddd"/><rect x="10" y="10" width="1580" height="990" rx="40" fill="#9cc3e6"/><rect x="1180" y="250" width="340" height="440" fill="#c33"/>${txt}</svg>`));
  if (o.blur) s = sharp(await s.png().toBuffer()).blur(o.blur);
  if (o.dark) s = sharp(await s.png().toBuffer()).linear(o.dark, 0);
  return o.png ? s.png().toBuffer() : s.jpeg({ quality: 90 }).toBuffer();
}
export const baseInput = (farmerId: string, over: Record<string, unknown> = {}) => ({
  farmerId, type: "pendampingan-budidaya", date: "2026-06-09", startTime: "08:00", endTime: "09:30", title: "Pendampingan budidaya padi", description: "Pendampingan teknik budidaya padi, pengecekan pertumbuhan tanaman dan pengaturan air di lahan petani.",
  provinceName: "Jawa Barat", regencyName: "Bandung", landParcelId: null, businessUnitId: null, commodityId: null, cycleId: null, coordinates: null, outcome: "Petani memahami jadwal pengairan.", followUp: "", ...over,
});
/** Handler AI deterministik yang valid terhadap skema. */
export function defaultHandler(r: { schemaName: string }): unknown {
  switch (r.schemaName) {
    case "report_understanding": return { summary: "Pendampingan budidaya padi.", activityTypeInferred: "pendampingan-budidaya", commodities: ["padi"], inputsMentioned: [], quantitiesMentioned: [], companionClaims: ["Petani memahami jadwal pengairan."], missingInformation: [], confidence: 0.8 };
    case "photo_evidence": return { visibleObjects: ["tanaman hijau", "petak sawah"], aiInterpretation: "Tampak hamparan tanaman padi muda.", companionClaim: "Pendampingan budidaya padi", unknown: ["Tidak dapat dipastikan kapan foto diambil"], activityTypeFit: "sesuai", quality: "baik", qualityNotes: [], concerns: [], confidence: 0.7 };
    case "evidence_consistency": return { consistency: "konsisten", issues: [], confidence: 0.75 };
    default: return { recommendation: "layak-ditinjau", rationale: ["Dokumentasi tersedia."], missingEvidence: [], confidence: 0.6 };
  }
}
export const asUser = (w: World, u: User) => userFromToken(w.d.db, "x", w.clock.t) ?? u;
export { q, login };

/**
 * Menyetujui keputusan pemilik program lewat ALUR RESMI (bukan sisipan langsung): dua akun approver sintetis ditunjuk (surat penunjukan
 * sintetis), Super Admin mengajukan proposal + dokumen bukti, lalu approver menyetujui sampai kuorum. Dipakai tes yang membutuhkan keputusan APPROVED.
 */
export async function approveDecision(w: World, decisionId: string, value: Record<string, unknown> = {}, o: { decidedOn?: string; evidence?: string; summary?: string } = {}) {
  const { designateApprover, proposeDecision, approveProposal } = await import("../src/governance-approval");
  const { todayIso } = await import("@/lib/field-date");
  const approvers: User[] = [];
  for (const email of ["approver1@t.id", "approver2@t.id", "approver3@t.id"]) {
    let u = q.one<{ id: string }>(w.d.db, "SELECT id FROM users WHERE email = ?", email) ? userFromToken(w.d.db, (await login(w.d.db, w.d.cfg, email, PW, w.clock.t)).token, w.clock.t)! : null;
    if (!u) u = await createUser(w.d.db, { email, name: `Approver ${email[8]}`, password: PW, role: "reviewer", province: "Jawa Barat" }, w.clock.t);
    if (!q.one(w.d.db, "SELECT 1 FROM governance_approvers WHERE user_id = ? AND revoked_at IS NULL", u.id))
      designateApprover(w.d, { userEmail: email, decisions: "*", title: "Pemilik Program (sintetis)", appointmentRef: "SK-PENUNJUKAN-SINTETIS", appointmentSha256: "e".repeat(64) }, "cli:uji");
    await enrollMfa(w, u);
    approvers.push(u);
  }
  const p = await proposeDecision(w.d, w.sa, decisionId, { value, summary: o.summary ?? `Keputusan sintetis ${decisionId} (uji)`, decidedOn: o.decidedOn ?? todayIso(w.clock.t), evidenceRef: "NOTULEN-SINTETIS-001" },
    { data: Buffer.from(o.evidence ?? `bukti-sintetis-${decisionId}-${Math.random()}`) });
  for (const a of approvers.slice(0, p.requiredApprovals)) await approveProposal(w.d, a, p.id, { contentSha256: p.contentSha256, password: PW, confirmOwnerApproved: true, otp: otpFor(w, a) });
  return { proposal: p, approvers };
}

/** Rahasia TOTP sintetis per pengguna uji (hanya di memori tes; server tidak pernah mengembalikannya lagi setelah pendaftaran). */
export const mfaSecrets = new Map<string, string>();
/** Mendaftarkan MFA lewat alur resmi (kata sandi → rahasia → kode pertama). Idempoten untuk pengguna yang sudah terdaftar di proses tes ini. */
export async function enrollMfa(w: World, u: { id: string; email: string }) {
  const { startEnrollment, activateEnrollment, totp } = await import("../src/mfa");
  const row = q.one<{ status: string }>(w.d.db, "SELECT status FROM user_mfa WHERE user_id = ?", u.id);
  if (row?.status === "active" && mfaSecrets.has(u.id)) return { secret: mfaSecrets.get(u.id)!, recoveryCodes: [] as string[] };
  const full = q.one<User>(w.d.db, "SELECT id, email, name, role, province, review_limit_idr AS reviewLimitIdr FROM users WHERE id = ?", u.id)!;
  const st = await startEnrollment(w.d, full, { password: PW });
  advanceForOtp(w, u.id);
  const act = activateEnrollment(w.d, full, { code: totp(st.secret, w.clock.t) });
  mfaSecrets.set(u.id, st.secret);
  return { secret: st.secret, recoveryCodes: act.recoveryCodes };
}
/** Memajukan jam tes ke langkah TOTP berikutnya bila langkah saat ini sudah dipakai (anti-replay server). */
export function advanceForOtp(w: World, userId: string) {
  const last = q.one<{ last_step: number }>(w.d.db, "SELECT last_step FROM user_mfa WHERE user_id = ?", userId)?.last_step ?? 0;
  const cur = Math.floor(w.clock.t.getTime() / 1000 / TOTP_STEP_SEC);
  if (last >= cur) w.clock.t = new Date((last + 1) * TOTP_STEP_SEC * 1000 + 1000);
}
/** Kode TOTP sah untuk pengguna uji pada jam tes saat ini. */
export function otpFor(w: World, u: { id: string }): string {
  const secret = mfaSecrets.get(u.id); if (!secret) throw new Error(`MFA belum didaftarkan untuk ${u.id}`);
  advanceForOtp(w, u.id);
  return totpSync(secret, w.clock.t);
}
