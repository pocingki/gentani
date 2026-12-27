// Router HTTP + middleware keamanan. Tanpa framework: node:http. Semua otorisasi ditegakkan di layanan (server-side).
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { readFileSync, existsSync, readdirSync, accessSync, constants as fsc } from "node:fs";
import { randomUUID } from "node:crypto";
import { EMERGENCY_ALLOWED_MUTATIONS, isEmergencyStopped } from "./emergency";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Deps } from "./types";
import { MIGRATIONS_DIR, q, tx } from "./db";
import { log } from "./log";
import { sha256, verifySigned } from "./crypto";
import { HttpError, MAX_JSON, MAX_UPLOAD, RateLimiter, Router, bad, cors, notFound, parseCookies, parseMultipart, readBody, type Ctx, type Result } from "./http";
import { changePassword, login, logout, require_, userFromToken, type User } from "./auth";
import { aiAvailability, retryJob, startWorker } from "./ai/queue";
import { startCheckWorker, type CheckWorker } from "./registration-jobs";
import * as F from "./farmers";
import * as M from "./master";
import * as A from "./activity";
import * as R from "./review";
import * as W from "./reward";
import * as U from "./users";
import { runPostSubmit } from "./pipeline";
import { getFarmerScoped } from "./scope";
import { audit } from "./audit";
import { fileHash } from "./images";
import * as C from "./consent";
import * as G from "./governance";
import * as RS from "./reward-settings";
import * as CR from "./contributions";
import * as AIS from "./ai/settings";
import * as FA from "./ai/farmer-agent";
import * as B from "./benchmark";
import * as L from "./lands";
import * as BU from "./units";
import * as REG from "./registrations";
import * as RC from "./registration-checks";
import * as OV from "./overview";
import * as DB_ from "./dashboards";
import * as PL from "./pilot";
import * as NT from "./notifications";
import * as MFA from "./mfa";
import * as MEM from "./membership";
import { marketplaceSso } from "./marketplace";
import { startAnchorScheduler } from "./anchor";
import { FileIntegrityError, isEncryptedStore, storageErrorText } from "./storage";

const here = dirname(fileURLToPath(import.meta.url));
/** Status siklus hidup proses: draining=true sejak sinyal berhenti → /ipit/ready 503 agar proxy berhenti mengirim trafik baru. */
export const lifecycle = { draining: false };
const REQ_ID = /^[A-Za-z0-9._-]{8,64}$/;
const accessLogOn = () => (process.env.LOG_ACCESS ?? (process.env.NODE_ENV === "production" ? "true" : "false")) === "true";
const COOKIE = "ipit_session";
const PASSWORD_CHANGE_ALLOWED = new Set(["GET /ipit/auth/session", "POST /ipit/auth/password", "GET /ipit/notifications/unread-count", "GET /ipit/notifications", "GET /ipit/applications/me"]);
const obj = (b: unknown): Record<string, unknown> => (b && typeof b === "object" && !Array.isArray(b) ? (b as Record<string, unknown>) : {});
const clientIp = (req: IncomingMessage, trustProxy: boolean) => {
  if (trustProxy) { const x = req.headers["x-forwarded-for"]; const last = (Array.isArray(x) ? x.join(",") : x ?? "").split(",").map((v) => v.trim()).filter(Boolean).pop(); if (last) return last; }
  return req.socket.remoteAddress ?? "?";
};
const num = (s: string | null) => (s !== null && s !== "" && Number.isFinite(Number(s)) ? Math.trunc(Number(s)) : undefined);

export function buildRouter(d: Deps) {
  const r = new Router();
  const limiter = new RateLimiter();
  const emergencyStopped = () => isEmergencyStopped(d.cfg);

  /** Idempotensi: kunci + hash isi. Sama → ulang respons tersimpan; beda isi → 422. Hanya sukses 2xx yang disimpan. */
  const idem = async (c: Ctx, scope: string, fn: () => Promise<Result> | Result, o: { hashBody?: boolean } = {}): Promise<Result> => {
    const key = c.headers["idempotency-key"]; const user = c.user;
    if (typeof key !== "string" || !key || !user) return fn();
    if (key.length > 128) throw bad("Idempotency-Key terlalu panjang.");
    const hash = sha256(`${c.req.method}|${c.req.url}|${o.hashBody === false ? "" : JSON.stringify(c.body ?? null)}`); // submit: kunci mewakili niat "kirim laporan ini"; expectedVersion boleh berubah saat klien mengulang
    const ex = q.one<{ request_hash: string; status_code: number; response_json: string }>(d.db, "SELECT request_hash, status_code, response_json FROM idempotency_keys WHERE scope = ? AND user_id = ? AND key = ?", scope, user.id, key);
    if (ex) { if (ex.request_hash !== hash) throw new HttpError(422, "IDEMPOTENCY_MISMATCH", "Idempotency-Key sudah dipakai dengan isi permintaan yang berbeda."); return { status: ex.status_code, json: JSON.parse(ex.response_json), headers: { "Idempotent-Replayed": "true" } }; }
    const res = await fn();
    if ((res.status ?? 200) < 300) q.run(d.db, "INSERT OR IGNORE INTO idempotency_keys(scope,user_id,key,request_hash,status_code,response_json,created_at) VALUES (?,?,?,?,?,?,?)", scope, user.id, key, hash, res.status ?? 200, JSON.stringify(res.json ?? null), d.now().toISOString());
    return res;
  };
  const sessionView = (u: User) => ({
    id: u.id, name: u.name, email: u.email, accountStatus: "aktif",
    role: u.role === "youth_companion" ? "pemuda-pendamping" : "admin", // kompatibel dengan frontend lama
    ipitRole: u.role, province: u.province, reviewLimitIdr: u.reviewLimitIdr, mustChangePassword: !!u.mustChangePassword,
  });

  // ---- Sistem
  r.get("/ipit/health", () => ({ json: { status: "ok", time: d.now().toISOString(), database: q.one<{ ok: number }>(d.db, "SELECT 1 AS ok")?.ok === 1, ai: { provider: d.cfg.ai.provider, report: aiAvailability(d, "report"), photo: aiAvailability(d, "photo") }, storage: "local-filesystem", env: d.cfg.env, emergencyStop: emergencyStopped() } }), { public: true });
  // Object storage: HeadBucket dengan batas waktu 3 dtk; hasil ditembolok (ok 15 dtk, gagal 5 dtk) agar pemantau tidak membanjiri penyedia.
  let storageProbe: { at: number; ok: boolean; pending: Promise<boolean> | null } = { at: 0, ok: false, pending: null };
  const storageReachable = async (): Promise<boolean> => {
    const now = Date.now(); if (storageProbe.at && now - storageProbe.at < (storageProbe.ok ? 15_000 : 5_000)) return storageProbe.ok;
    if (storageProbe.pending) return storageProbe.pending;
    const inner = isEncryptedStore(d.store) ? d.store.inner : d.store;
    const run = (async () => {
      let timer: NodeJS.Timeout | undefined;
      try { await Promise.race([inner.ping ? inner.ping() : Promise.resolve(), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error("timeout")), 3000); })]); return true; }
      catch (e) { log("warn", "storage-unreachable", { detail: storageErrorText(e) }); return false; }
      finally { clearTimeout(timer); }
    })();
    storageProbe.pending = run; const ok = await run; storageProbe = { at: Date.now(), ok, pending: null }; return ok;
  };
  // Readiness (untuk proxy/orkestrator/pemantau): 503 bila tidak layak menerima trafik. Tanpa path, pesan galat, atau data sensitif.
  // emergencyStop TIDAK membuat not-ready: mode hanya-baca tetap melayani baca & login (sengaja).
  r.get("/ipit/ready", async () => {
    const checks: Record<string, "ok" | "fail"> = {};
    const tryCheck = (name: string, fn: () => boolean) => { try { checks[name] = fn() ? "ok" : "fail"; } catch { checks[name] = "fail"; } };
    tryCheck("database", () => q.one<{ ok: number }>(d.db, "SELECT 1 AS ok")?.ok === 1);
    tryCheck("migrations", () => {
      const done = new Set(q.all<{ name: string }>(d.db, "SELECT name FROM schema_migrations").map((x) => x.name));
      return readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql") && !f.endsWith(".down.sql")).every((f) => done.has(f));
    });
    if (d.cfg.storage.driver === "s3") checks.storage = (await storageReachable()) ? "ok" : "fail"; // HeadBucket bertembolok singkat
    else tryCheck("storage", () => { accessSync(d.cfg.dataDir, fsc.R_OK | fsc.W_OK); return true; });
    tryCheck("keys", () => d.cfg.keyring.decryptField(d.cfg.keyring.encryptField("ready", "readiness"), "readiness") === "ready");
    checks.accepting = lifecycle.draining ? "fail" : "ok";
    const ready = Object.values(checks).every((v) => v === "ok");
    return { status: ready ? 200 : 503, json: { ready, checks, emergencyStop: emergencyStopped(), env: d.cfg.env, release: process.env.IPIT_RELEASE?.trim().slice(0, 64) || null, time: d.now().toISOString() } };
  }, { public: true });
  r.get("/ipit/openapi.yaml", () => { const p = join(here, "..", "openapi.yaml"); if (!existsSync(p)) throw notFound("Dokumen OpenAPI"); return { raw: readFileSync(p), contentType: "application/yaml; charset=utf-8" }; }, { public: true });

  // ---- Auth
  r.post("/ipit/auth/login", async (c) => {
    const b = obj(c.body); const id = typeof b.identifier === "string" ? b.identifier : typeof b.email === "string" ? b.email : ""; const pw = typeof b.password === "string" ? b.password : "";
    if (!id || !pw) throw new HttpError(401, "INVALID_CREDENTIALS", "Email atau kata sandi tidak sesuai.");
    if (!limiter.allow(`login:${c.ip}:${id.toLowerCase()}`, d.cfg.rateLimit.loginPerMin)) throw new HttpError(429, "RATE_LIMITED", "Terlalu banyak percobaan masuk. Tunggu beberapa saat lalu coba lagi.");
    const res = await login(d.db, d.cfg, id, pw, d.now());
    const maxAge = Math.floor((Date.parse(res.expiresAt) - d.now().getTime()) / 1000);
    return { json: sessionView(res.user), headers: { "Set-Cookie": `${COOKIE}=${res.token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}${d.cfg.cookieSecure ? "; Secure" : ""}` } };
  }, { public: true });
  r.post("/ipit/auth/token", async (c) => { // untuk klien non-browser (Bearer); tidak memakai cookie
    const b = obj(c.body); const id = typeof b.email === "string" ? b.email : ""; const pw = typeof b.password === "string" ? b.password : "";
    if (!limiter.allow(`login:${c.ip}:${id.toLowerCase()}`, d.cfg.rateLimit.loginPerMin)) throw new HttpError(429, "RATE_LIMITED", "Terlalu banyak percobaan masuk.");
    const res = await login(d.db, d.cfg, id, pw, d.now()); return { json: { token: res.token, expiresAt: res.expiresAt, user: sessionView(res.user) } };
  }, { public: true });
  r.get("/ipit/auth/session", (c) => { if (!c.user) throw new HttpError(401, "UNAUTHENTICATED", "Sesi Anda telah berakhir. Silakan login kembali."); return { json: sessionView(c.user) }; });
  // ---- Keanggotaan GENTANI (KTA): setiap akun = anggota. Foto KTA hanya untuk pemiliknya; verifikasi QR publik bertoken acak.
  r.get("/ipit/membership/me", (c) => ({ json: MEM.myCard(d, c.user, c.query.get("origin")) }));
  r.post("/ipit/membership/me/photo", async (c) => {
    if (c.user && !limiter.allow(`kta-photo:${c.user.id}`, 10, 15 * 60_000)) throw new HttpError(429, "RATE_LIMITED", "Terlalu sering mengganti foto. Coba lagi nanti.");
    return { status: 201, json: await MEM.uploadMemberPhoto(d, c.user, singleFile(c)) };
  });
  r.del("/ipit/membership/me/photo", async (c) => ({ json: await MEM.deleteMemberPhoto(d, c.user) }));
  r.get("/ipit/membership/me/photo", async (c) => {
    const f = await MEM.memberPhotoFile(d, c.user);
    return { raw: f.data, contentType: f.mime, headers: { "Cache-Control": "private, no-store", "Content-Security-Policy": "default-src 'none'; sandbox" } };
  });
  // Marketplace TaniPasar (layanan terpisah): token SSO singkat untuk anggota yang sedang login.
  r.post("/ipit/marketplace/sso", (c) => {
    if (c.user && !limiter.allow(`marketplace-sso:${c.user.id}`, 20, 60_000)) throw new HttpError(429, "RATE_LIMITED", "Terlalu sering. Coba lagi sebentar lagi.");
    return { json: marketplaceSso(d, c.user) };
  });
  r.get("/ipit/membership/verify/:token", (c) => {
    if (!limiter.allow(`kta-verify:${c.ip}`, 30)) throw new HttpError(429, "RATE_LIMITED", "Terlalu banyak permintaan. Coba lagi sebentar.");
    return { json: MEM.verifyMember(d, c.params.token!) };
  }, { public: true });
  r.post("/ipit/auth/password", async (c) => {
    if (c.user && !limiter.allow(`pw:${c.user.id}`, 5, 15 * 60_000)) throw new HttpError(429, "RATE_LIMITED", "Terlalu banyak percobaan. Coba lagi nanti.");
    return { json: await changePassword(d.db, c.user, tokenOf(c.req), obj(c.body), d.now()) };
  });
  r.post("/ipit/auth/logout", (c) => { const t = tokenOf(c.req); if (t) logout(d.db, t, d.now()); return { status: 204, headers: { "Set-Cookie": `${COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0` } }; }, { public: true });

  // ---- MFA (TOTP). Pembatas laju per akun untuk semua percobaan kode (selain penguncian 5x di mfa.ts).
  const mfaLimit = (c: Ctx) => { if (c.user && !limiter.allow(`mfa:${c.user.id}`, 10)) throw new HttpError(429, "RATE_LIMITED", "Terlalu banyak percobaan verifikasi. Tunggu sebentar."); };
  r.get("/ipit/auth/mfa", (c) => ({ json: MFA.mfaStatus(d, c.user) }));
  r.post("/ipit/auth/mfa/enroll", async (c) => (mfaLimit(c), { json: await MFA.startEnrollment(d, c.user, obj(c.body)) }));
  r.post("/ipit/auth/mfa/activate", (c) => (mfaLimit(c), { json: MFA.activateEnrollment(d, c.user, obj(c.body)) }));
  r.post("/ipit/auth/mfa/recover", async (c) => { mfaLimit(c); const t = tokenOf(c.req); return { json: await MFA.recoverMfa(d, c.user, obj(c.body), t ? sha256(t) : null) }; });
  r.post("/ipit/auth/mfa/disable", async (c) => (mfaLimit(c), { json: await MFA.disableMfa(d, c.user, obj(c.body)) }));

  // ---- Admin pengguna
  r.post("/ipit/admin/users", async (c) => ({ status: 201, json: await U.adminCreateUser(d, c.user, obj(c.body)) }));
  r.get("/ipit/admin/users", (c) => ({ json: { items: U.adminListUsers(d, c.user) } }));
  r.patch("/ipit/admin/users/:id", (c) => ({ json: U.adminUpdateUser(d, c.user, c.params.id!, obj(c.body)) }));
  r.post("/ipit/admin/users/:id/password-reset", async (c) => ({ json: await U.adminResetPassword(d, c.user, c.params.id!, obj(c.body)) }));

  // ---- Petani & master
  r.post("/ipit/farmers", (c) => idem(c, "farmer.create", () => { const v = F.createFarmer(d, c.user, obj(c.body)); FA.safeEnqueueFarmerReview(d, v.id, c.user); return { status: 201, json: v }; }));
  // POST agar kata kunci (bisa NIK) tidak masuk URL/log akses. GET /ipit/farmers lama tetap ada (tanpa pencarian NIK).
  r.post("/ipit/farmers/search", (c) => ({ json: F.searchFarmersV2(d, c.user, obj(c.body)) }));
  r.post("/ipit/farmers/duplicate-check", (c) => {
    if (c.user && !limiter.allow(`dupcheck:${c.user.id}`, 30)) throw new HttpError(429, "RATE_LIMITED", "Terlalu banyak pemeriksaan duplikat. Tunggu sebentar.");
    return { json: F.duplicateCheck(d, c.user, obj(c.body)) };
  });
  r.get("/ipit/companions/me/capacity", (c) => ({ json: F.myCapacity(d, c.user) }));
  r.get("/ipit/farmers", (c) => ({ json: F.searchFarmers(d, c.user, { query: c.query.get("query") ?? undefined, province: c.query.get("province") ?? undefined, page: num(c.query.get("page")), pageSize: num(c.query.get("pageSize")) }) }));
  r.get("/ipit/farmers/:id", (c) => ({ json: F.getFarmer(d, c.user, c.params.id!) }));
  r.patch("/ipit/farmers/:id", (c) => { const v = F.updateFarmer(d, c.user, c.params.id!, obj(c.body)); FA.safeEnqueueFarmerReview(d, c.params.id!, c.user); return { json: v }; });
  r.get("/ipit/farmers/:id/ai-reviews", (c) => ({ json: FA.farmerAiReviews(d, c.user, c.params.id!) }));
  r.post("/ipit/farmers/:id/ai-reviews", (c) => ({ json: FA.requestFarmerAiReview(d, c.user, c.params.id!, obj(c.body).kind) }));
  r.post("/ipit/farmers/:id/verification", (c) => ({ json: F.setVerification(d, c.user, c.params.id!, obj(c.body)) }));
  r.get("/ipit/farmers/:id/history", (c) => ({ json: F.farmerHistory(d, c.user, c.params.id!) }));
  r.post("/ipit/farmers/:id/reveal-nik", (c) => ({ json: F.revealNik(d, c.user, c.params.id!, String(obj(c.body).reason ?? "")) }));
  r.get("/ipit/farmers/:id/consents", (c) => ({ json: C.listConsents(d, c.user, c.params.id!) }));
  r.post("/ipit/farmers/:id/consents", (c) => ({ status: 201, json: C.recordConsent(d, c.user, c.params.id!, obj(c.body)) }));
  r.get("/ipit/farmers/:id/assignments", (c) => ({ json: F.listAssignments(d, c.user, c.params.id!) }));
  r.post("/ipit/farmers/:id/consent-evidence", async (c) => {
    const file = singleFile(c); await F.uploadConsentEvidence(d, c.user, c.params.id!, file); return { status: 204 };
  });
  r.get("/ipit/farmers/:id/business-units", (c) => ({ json: BU.unitsByFarmer(d, c.user, c.params.id!) }));
  r.post("/ipit/farmers/:id/assignments", (c) => ({ json: F.assignCompanion(d, c.user, c.params.id!, String(obj(c.body).companionId ?? ""), String(obj(c.body).reason ?? "")) }));
  r.get("/ipit/farmers/:id/master", (c) => ({ json: M.listMaster(d, c.user, c.params.id!) }));
  r.post("/ipit/farmers/:id/lands", (c) => ({ status: 201, json: M.createLand(d, c.user, c.params.id!, obj(c.body)) }));
  r.post("/ipit/farmers/:id/business-units", (c) => ({ status: 201, json: M.createUnit(d, c.user, c.params.id!, obj(c.body)) }));
  // ---- Lahan (kontrak 03C)
  r.post("/ipit/land/search", (c) => ({ json: L.searchLands(d, c.user, obj(c.body)) }));
  r.post("/ipit/land/validate-geometry", (c) => ({ json: L.validateGeometry(c.user, obj(c.body)) }));
  r.post("/ipit/land", (c) => idem(c, "land.create", () => ({ status: 201, json: L.createLandV2(d, c.user, obj(c.body)) })));
  r.get("/ipit/land/:id", (c) => ({ json: L.getLand(d, c.user, c.params.id!) }));
  r.patch("/ipit/land/:id", (c) => ({ json: L.updateLandV2(d, c.user, c.params.id!, obj(c.body)) }));
  r.get("/ipit/land/:id/geometry-history", (c) => ({ json: L.geometryHistory(d, c.user, c.params.id!) }));
  r.post("/ipit/land/:id/survey/start", (c) => ({ json: L.startSurvey(d, c.user, c.params.id!) }));
  r.put("/ipit/land/:id/survey-draft", (c) => ({ json: L.saveSurveyDraft(d, c.user, c.params.id!, obj(c.body)) }));
  r.post("/ipit/land/:id/survey/submit", (c) => idem(c, "land.survey_submit", () => ({ json: L.submitSurvey(d, c.user, c.params.id!, obj(c.body)) })));
  r.post("/ipit/land/:id/photos", async (c) => {
    if (!c.contentType.startsWith("multipart/form-data") || !c.raw) throw bad("Gunakan multipart/form-data dengan bagian 'file' dan 'metadata'.");
    const parts = parseMultipart(c.raw, c.contentType); const file = parts.find((p) => p.name === "file" && p.filename !== undefined); const meta = parts.find((p) => p.name === "metadata");
    if (!file) throw bad("Bagian 'file' wajib.", { file: "Berkas wajib." });
    let m: Record<string, unknown> = {}; try { m = meta ? JSON.parse(meta.data.toString("utf8")) : {}; } catch { throw bad("Metadata bukan JSON."); }
    await L.uploadLandPhoto(d, c.user, c.params.id!, { data: file.data, name: file.filename ?? "foto" }, m); return { status: 204 };
  });
  r.post("/ipit/land/:id/overlap-check", (c) => ({ json: L.overlapCheck(d, c.user, c.params.id!, obj(c.body)) }));
  r.post("/ipit/land/:id/verification-requests", (c) => ({ json: L.requestVerification(d, c.user, c.params.id!) }));
  r.post("/ipit/land/:id/review", (c) => ({ json: L.reviewLand(d, c.user, c.params.id!, obj(c.body)) }));

  // ---- Unit usaha (kontrak 03D). Semua mutasi mengembalikan unit lengkap.
  r.post("/ipit/business-units/search", (c) => ({ json: BU.searchUnits(d, c.user, obj(c.body)) }));
  r.post("/ipit/business-units", (c) => idem(c, "unit.create", () => ({ status: 201, json: BU.createUnitV2(d, c.user, obj(c.body)) })));
  r.get("/ipit/business-units/:id", (c) => ({ json: BU.getUnit(d, c.user, c.params.id!) }));
  r.patch("/ipit/business-units/:id", (c) => ({ json: BU.updateUnitV2(d, c.user, c.params.id!, obj(c.body)) }));
  r.get("/ipit/business-units/:id/history", (c) => ({ json: BU.unitHistory(d, c.user, c.params.id!) }));
  r.post("/ipit/business-units/:id/commodities", (c) => ({ status: 201, json: BU.addCommodityV2(d, c.user, c.params.id!, obj(c.body)) }));
  r.patch("/ipit/business-units/:id/commodities/:cid", (c) => ({ json: BU.updateCommodityV2(d, c.user, c.params.id!, c.params.cid!, obj(c.body)) }));
  r.del("/ipit/business-units/:id/commodities/:cid", (c) => ({ json: BU.deleteCommodityV2(d, c.user, c.params.id!, c.params.cid!) }));
  r.post("/ipit/business-units/:id/production-cycles", (c) => ({ status: 201, json: BU.addCycleV2(d, c.user, c.params.id!, obj(c.body)) }));
  r.patch("/ipit/business-units/:id/production-cycles/:cid", (c) => ({ json: BU.updateCycleV2(d, c.user, c.params.id!, c.params.cid!, obj(c.body)) }));
  r.post("/ipit/business-units/:id/production-cycles/:cid/status", (c) => ({ json: BU.cycleStatusV2(d, c.user, c.params.id!, c.params.cid!, obj(c.body)) }));
  r.post("/ipit/business-units/:id/lands", (c) => ({ json: BU.attachLandV2(d, c.user, c.params.id!, obj(c.body)) }));
  r.del("/ipit/business-units/:id/lands/:landId", (c) => ({ json: BU.detachLandV2(d, c.user, c.params.id!, c.params.landId!) }));
  r.post("/ipit/commodities/:id/cycles", (c) => ({ status: 201, json: M.createCycle(d, c.user, c.params.id!, obj(c.body)) }));
  r.get("/ipit/farmers/:id/activity-reports", (c) => ({ json: A.byFarmer(d, c.user, c.params.id!) }));
  r.get("/ipit/companions/me/activity-reports", (c) => ({ json: A.byMe(d, c.user) }));

  // ---- Laporan aktivitas (kontrak 03E)
  r.post("/ipit/activity-reports/search", (c) => ({ json: A.searchReports(d, c.user, obj(c.body) as never) }));
  r.get("/ipit/activity-reports/summary", (c) => ({ json: A.summaryReports(d, c.user, c.query.get("from"), c.query.get("to")) }));
  r.post("/ipit/activity-reports/validate", (c) => ({ json: A.validateInput(d, c.user, obj(c.body)) }));
  r.post("/ipit/activity-reports", (c) => idem(c, "report.create", () => {
    const b = obj(c.body); const created = A.createReport(d, c.user, b);
    if (b.submit !== true) return { status: 201, json: created };
    const sub = A.submitReport(d, c.user, created.id, { expectedVersion: created.version }); runPostSubmit(d, sub.id, c.user); // submit langsung: server menegakkan dokumentasi wajib
    return { status: 201, json: A.getReport(d, c.user, sub.id) };
  }));
  r.get("/ipit/activity-reports/:id", (c) => ({ json: A.getReport(d, c.user, c.params.id!) }));
  r.patch("/ipit/activity-reports/:id", (c) => ({ json: A.updateDraft(d, c.user, c.params.id!, obj(c.body)) }));
  r.get("/ipit/activity-reports/:id/history", (c) => ({ json: A.getHistory(d, c.user, c.params.id!) }));
  r.post("/ipit/activity-reports/:id/submit", (c) => idem(c, "report.submit", () => { const v = A.submitReport(d, c.user, c.params.id!, obj(c.body)); runPostSubmit(d, v.id, c.user); return { json: A.getReport(d, c.user, v.id) }; }, { hashBody: false }));
  r.post("/ipit/activity-reports/:id/corrections", (c) => { const v = A.correctReport(d, c.user, c.params.id!, obj(c.body)); runPostSubmit(d, v.id, c.user); return { json: A.getReport(d, c.user, v.id) }; });
  r.post("/ipit/activity-reports/:id/needs-correction", (c) => ({ json: A.markNeedsCorrection(d, c.user, c.params.id!, obj(c.body)) }));
  r.post("/ipit/activity-reports/:id/archive", (c) => ({ json: A.archiveReport(d, c.user, c.params.id!, obj(c.body)) }));
  r.post("/ipit/activity-reports/:id/attachments", async (c) => {
    if (!c.contentType.startsWith("multipart/form-data") || !c.raw) throw bad("Gunakan multipart/form-data dengan bagian 'file' dan 'metadata'.");
    const parts = parseMultipart(c.raw, c.contentType); const file = parts.find((p) => p.name === "file" && p.filename !== undefined); const meta = parts.find((p) => p.name === "metadata");
    if (!file) throw bad("Bagian 'file' wajib.", { file: "Berkas wajib." });
    let m: { id?: string; fileName?: string; mimeType?: string; capture?: unknown } = {}; try { m = meta ? JSON.parse(meta.data.toString("utf8")) : {}; } catch { throw bad("Metadata bukan JSON."); }
    const attId = (typeof c.headers["idempotency-key"] === "string" && c.headers["idempotency-key"]) || m.id || ""; if (!attId) throw bad("ID lampiran wajib (Idempotency-Key atau metadata.id).");
    const v = await A.addAttachment(d, c.user, c.params.id!, { data: file.data, name: m.fileName || file.filename || "berkas", claimedMime: m.mimeType || file.type || "", capture: A.parseCapture(m.capture) }, attId);
    runAssessSafe(d, v.id, c.user); return { status: 201, json: v };
  });
  r.del("/ipit/activity-reports/:id/attachments/:attId", async (c) => ({ json: await A.removeAttachment(d, c.user, c.params.id!, c.params.attId!) }));

  // ---- Berkas bertanda (kemampuan berumur pendek; tidak perlu cookie, tetapi tidak dapat ditebak)
  r.get("/ipit/files/:id", async (c) => {
    const u = c.user!; // wajib sesi: tautan bertanda saja TIDAK cukup (mencegah tautan bocor/dibagikan dipakai pihak lain)
    const exp = Number(c.query.get("exp")), sig = c.query.get("sig") ?? "";
    if (!Number.isFinite(exp) || !verifySigned(d.cfg.hmacKey, c.params.id!, exp, sig, Math.floor(d.now().getTime() / 1000))) throw new HttpError(403, "LINK_INVALID", "Tautan berkas tidak valid atau sudah kedaluwarsa.");
    const a = q.one<{ storage_key: string; mime: string; file_name: string; report_id: string; sha256: string; purged_at: string | null }>(d.db, "SELECT storage_key, mime, file_name, report_id, sha256, purged_at FROM activity_attachments WHERE id = ?", c.params.id!);
    if (!a) throw notFound("Berkas");
    A.readableReport(d, u, a.report_id); // cakupan: pemilik, atau peninjau dalam wilayahnya
    if (a.purged_at) throw new HttpError(410, "FILE_PURGED", "Berkas sudah dihapus sesuai kebijakan retensi. Metadata dan sidik jari (SHA-256) tetap tercatat.");
    let data: Buffer | null;
    try { data = await d.store.get(a.storage_key); } catch (e) { if (!(e instanceof FileIntegrityError)) throw e; data = Buffer.alloc(0); } // gagal dekripsi/autentikasi → diperlakukan sebagai berkas rusak
    if (!data) throw notFound("Berkas");
    if (fileHash(data) !== a.sha256) { audit(d.db, u, "file.integrity_failed", "activity_report", a.report_id, { attachmentId: c.params.id }, d.now()); throw new HttpError(500, "FILE_INTEGRITY", "Berkas gagal pemeriksaan integritas dan tidak dapat ditampilkan."); }
    audit(d.db, u, "file.download", "activity_report", a.report_id, { attachmentId: c.params.id }, d.now());
    const safe = a.file_name.replace(/[^\w.\- ()]/g, "_");
    return { raw: data, contentType: a.mime, headers: { "Content-Disposition": `inline; filename="${safe}"`, "Cache-Control": "private, max-age=60", "Content-Security-Policy": "default-src 'none'; sandbox" } };
  });

  // ---- Review manusia
  r.get("/ipit/review/queue", (c) => ({ json: R.reviewQueue(d, c.user, { status: c.query.get("status") ?? undefined, risk: c.query.get("risk") ?? undefined, page: num(c.query.get("page")), pageSize: num(c.query.get("pageSize")) }) }));
  r.get("/ipit/review/reports/:id", (c) => ({ json: R.reviewDetail(d, c.user, c.params.id!) }));
  r.post("/ipit/review/reports/:id/decision", (c) => ({ json: R.reviewReport(d, c.user, c.params.id!, obj(c.body)) }));
  r.post("/ipit/review/ai-jobs/:id/retry", (c) => { const u = require_(c.user, "ai:retry"); const j = q.one<{ report_id: string }>(d.db, "SELECT report_id FROM ai_jobs WHERE id = ?", c.params.id!); if (!j) throw notFound("Job AI"); R.reviewDetail(d, u, j.report_id); return { json: retryJob(d, u, c.params.id!) }; });

  // ---- Reward
  r.get("/ipit/rewards/ledger", (c) => ({ json: W.listLedger(d, c.user, { status: c.query.get("status") ?? undefined, companionId: c.query.get("companionId") ?? undefined, period: c.query.get("period") ?? undefined, reportId: c.query.get("reportId") ?? undefined, page: num(c.query.get("page")), pageSize: num(c.query.get("pageSize")) }) }));
  r.post("/ipit/rewards/:id/decision", (c) => ({ json: W.reviewReward(d, c.user, c.params.id!, obj(c.body)) }));
  r.post("/ipit/rewards/:id/reverse", (c) => ({ status: 201, json: W.reverseReward(d, c.user, c.params.id!, obj(c.body)) }));
  r.post("/ipit/rewards/:id/adjust", (c) => ({ status: 201, json: W.adjustReward(d, c.user, c.params.id!, obj(c.body)) }));
  // Tata kelola reward (Phase 5) — kebijakan DRAFT sampai persetujuan pemilik program dicatat.
  r.get("/ipit/ai-settings", (c) => ({ json: AIS.aiSettingsView(d, c.user) }));
  r.post("/ipit/ai-settings/:channel", (c) => ({ json: AIS.saveAiChannel(d, c.user, c.params.channel!, obj(c.body)) }));
  r.post("/ipit/ai-settings/:channel/test", async (c) => ({ json: await AIS.testAiChannel(d, c.user, c.params.channel!) }));
  r.get("/ipit/reward-settings", (c) => ({ json: RS.getRewardSetting(d, c.user) }));
  r.post("/ipit/reward-settings", (c) => ({ json: RS.setRewardSetting(d, c.user, obj(c.body)) }));
  r.post("/ipit/reward-settings/disable", (c) => ({ json: RS.disableRewardSetting(d, c.user, obj(c.body)) }));
  // ---- Reward kontribusi (pendaftaran petani, pengukuran lahan, unit usaha)
  r.get("/ipit/reward-settings/contributions", (c) => ({ json: CR.contributionAmounts(d, c.user) }));
  r.post("/ipit/reward-settings/contributions", (c) => ({ json: CR.setContributionAmount(d, c.user, obj(c.body)) }));
  r.get("/ipit/rewards/contributions/outstanding", (c) => ({ json: CR.outstandingContributions(d, c.user) }));
  r.get("/ipit/rewards/contributions", (c) => ({ json: CR.listContributionRewards(d, c.user, { status: c.query.get("status") ?? undefined, kind: c.query.get("kind") ?? undefined, page: num(c.query.get("page")), pageSize: num(c.query.get("pageSize")) }) }));
  r.post("/ipit/rewards/contributions/:id/decision", (c) => ({ json: CR.decideContributionReward(d, c.user, c.params.id!, obj(c.body)) }));
  r.post("/ipit/rewards/contributions/:id/reverse", (c) => ({ json: CR.reverseContributionReward(d, c.user, c.params.id!, obj(c.body)) }));
  const contribPhoto = (kind: "farmer" | "unit") => async (c: Ctx): Promise<Result> => {
    if (!c.contentType.startsWith("multipart/form-data") || !c.raw) throw bad("Gunakan multipart/form-data dengan bagian 'file' dan 'metadata'.");
    const parts = parseMultipart(c.raw, c.contentType); const file = parts.find((p) => p.name === "file" && p.filename !== undefined); const meta = parts.find((p) => p.name === "metadata");
    if (!file) throw bad("Bagian 'file' wajib.", { file: "Berkas wajib." });
    let m: Record<string, unknown> = {}; try { m = meta ? JSON.parse(meta.data.toString("utf8")) : {}; } catch { throw bad("Metadata bukan JSON."); }
    return { status: 201, json: await CR.uploadContributionPhoto(d, c.user, kind, c.params.id!, { data: file.data, name: file.filename ?? "foto" }, m) };
  };
  r.post("/ipit/farmers/:id/photos", contribPhoto("farmer"));
  r.get("/ipit/farmers/:id/photos", (c) => ({ json: CR.listContributionPhotos(d, c.user, "farmer", c.params.id!) }));
  r.post("/ipit/business-units/:id/photos", contribPhoto("unit"));
  r.get("/ipit/business-units/:id/photos", (c) => ({ json: CR.listContributionPhotos(d, c.user, "unit", c.params.id!) }));
  r.get("/ipit/contribution-photos/:id", async (c) => {
    const f = await CR.contributionPhotoFile(d, c.user, c.params.id!);
    return { raw: f.data, contentType: f.mime, headers: { "Cache-Control": "private, max-age=300", "Content-Security-Policy": "default-src 'none'; sandbox" } };
  });
  r.get("/ipit/reward-policies", (c) => ({ json: G.listPolicies(d, c.user) }));
  r.post("/ipit/reward-policies", (c) => ({ status: 201, json: G.createPolicy(d, c.user, obj(c.body)) }));
  r.post("/ipit/reward-policies/:id/approve", (c) => ({ json: G.approvePolicy(d, c.user, c.params.id!, obj(c.body)) }));
  r.post("/ipit/reward-policies/:id/retire", (c) => ({ json: G.retirePolicy(d, c.user, c.params.id!, obj(c.body)) }));
  // ---- Controlled Pilot: evidence append-only berantai hash; status DIHITUNG (tidak dapat ditandai manual); sign-off kata sandi + MFA.
  r.get("/ipit/pilot/workflow", async (c) => ({ json: await PL.pilotWorkflow(d, c.user) }));
  r.get("/ipit/pilot/tests/:id", (c) => ({ json: PL.pilotTest(d, c.user, c.params.id!) }));
  r.post("/ipit/pilot/attachments", async (c) => {
    if (!c.contentType.startsWith("multipart/form-data") || !c.raw) throw bad("Gunakan multipart/form-data dengan bagian 'file'.");
    const f = parseMultipart(c.raw, c.contentType).find((p) => p.name === "file" && p.filename !== undefined);
    return { status: 201, json: await PL.uploadAttachment(d, c.user, f ? { data: f.data, name: f.filename } : null) };
  });
  r.get("/ipit/pilot/attachments/:id", async (c) => {
    const f = await PL.getAttachment(d, c.user, c.params.id!);
    const inline = f.mime === "application/pdf" || f.mime === "image/png" || f.mime === "image/jpeg";
    return { raw: f.data, contentType: f.mime, headers: { "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${f.fileName}"`, "Cache-Control": "private, no-store", "Content-Security-Policy": "default-src 'none'; sandbox", "X-Content-SHA256": f.sha256 } };
  });
  r.post("/ipit/pilot/evidence", (c) => ({ status: 201, json: PL.recordEvidence(d, c.user, obj(c.body)) }));
  r.post("/ipit/pilot/evidence/:id/review", (c) => ({ json: PL.reviewEvidence(d, c.user, c.params.id!, obj(c.body)) }));
  r.post("/ipit/pilot/signoffs", async (c) => (mfaLimit(c), { status: 201, json: await PL.signOff(d, c.user, obj(c.body)) }));
  r.get("/ipit/pilot/integrity", async (c) => ({ json: await PL.pilotIntegrity(d, c.user) }));
  r.get("/ipit/pilot/report", async (c): Promise<Result> => {
    const rep = await PL.pilotReport(d, c.user); const stamp = rep.generatedAt.slice(0, 19).replace(/[:T]/g, "");
    if (c.query.get("format") === "md") return { raw: Buffer.from(PL.reportMarkdown(rep), "utf8"), contentType: "text/markdown; charset=utf-8", headers: { "Content-Disposition": `attachment; filename="laporan-pilot-${stamp}.md"`, "Cache-Control": "private, no-store" } };
    return { json: rep, headers: { "Cache-Control": "private, no-store" } };
  });
  r.get("/ipit/review-reason-codes", (c) => ({ json: G.listReasonCodes(d, c.user) }));
  r.get("/ipit/appeals", (c) => ({ json: G.listAppeals(d, c.user, { status: c.query.get("status") ?? undefined, reportId: c.query.get("reportId") ?? undefined }) }));
  r.post("/ipit/appeals", (c) => ({ status: 201, json: G.fileAppeal(d, c.user, obj(c.body)) }));
  r.post("/ipit/appeals/:id/start", (c) => ({ json: G.startAppeal(d, c.user, c.params.id!) }));
  r.post("/ipit/appeals/:id/resolve", (c) => ({ json: G.resolveAppeal(d, c.user, c.params.id!, obj(c.body)) }));
  r.post("/ipit/appeals/:id/withdraw", (c) => ({ json: G.withdrawAppeal(d, c.user, c.params.id!, obj(c.body)) }));
  // Benchmark berlabel manusia (Phase 4)
  r.get("/ipit/benchmark/datasets", (c) => ({ json: B.listDatasets(d, c.user) }));
  r.post("/ipit/benchmark/datasets", (c) => ({ status: 201, json: B.createDataset(d, c.user, obj(c.body)) }));
  r.get("/ipit/benchmark/datasets/:id/tasks", (c) => ({ json: B.labelingTasks(d, c.user, c.params.id!) }));
  r.post("/ipit/benchmark/datasets/:id/freeze", (c) => ({ json: B.freezeDataset(d, c.user, c.params.id!) }));
  r.post("/ipit/benchmark/datasets/:id/versions", (c) => ({ status: 201, json: B.newVersion(d, c.user, c.params.id!, obj(c.body)) }));
  r.post("/ipit/benchmark/datasets/:id/runs", (c) => ({ status: 201, json: B.evaluateDataset(d, c.user, c.params.id!) }));
  r.post("/ipit/benchmark/items/:id/labels", (c) => ({ status: 201, json: B.addLabel(d, c.user, c.params.id!, obj(c.body)) }));
  r.get("/ipit/reward-rules", (c) => ({ json: { items: W.listRules(d, c.user), notice: "Nominal dan ambang pada aturan bertanda demo adalah contoh konfigurasi, bukan kebijakan program resmi." } }));
  r.post("/ipit/reward-rules", (c) => ({ status: 201, json: W.createRule(d, c.user, obj(c.body)) }));
  r.post("/ipit/reward-rules/:id/active", (c) => ({ json: W.setRuleActive(d, c.user, c.params.id!, obj(c.body).active === true, String(obj(c.body).reason ?? "")) }));

  // ---- Dashboard & audit
  r.get("/ipit/dashboard/operations", (c) => ({ json: R.dashboard(d, c.user) }));
  r.get("/ipit/dashboard/overview", (c) => ({ json: OV.overview(d, c.user) }));
  r.get("/ipit/dashboard/national", (c) => ({ json: DB_.national(d, c.user) }));
  r.get("/ipit/dashboard/national/lands", (c) => ({ json: DB_.nationalLandMap(d, c.user) }));
  r.get("/ipit/dashboard/province", (c) => ({ json: DB_.province(d, c.user, c.query.get("province")) }));
  r.get("/ipit/dashboard/field", (c) => ({ json: DB_.field(d, c.user) }));
  r.get("/ipit/companions", (c) => ({ json: DB_.companions(d, c.user, c.query.get("province")) }));
  r.get("/ipit/notifications/unread-count", (c) => ({ json: NT.unreadCount(d, c.user) }));
  r.get("/ipit/notifications", (c) => ({ json: NT.listNotifications(d, c.user, { page: Number(c.query.get("page") ?? 1) || 1, pageSize: Number(c.query.get("pageSize") ?? 20) || 20, unreadOnly: c.query.get("unread") === "1" }) }));
  r.post("/ipit/notifications/read-all", (c) => ({ json: NT.markAllRead(d, c.user) }));
  r.post("/ipit/notifications/:id/read", (c) => ({ json: NT.markRead(d, c.user, c.params.id!) }));

  // ---- Pendaftaran pemuda (Phase 02). POST publik + batas laju per IP; dokumen terenkripsi.
  r.post("/ipit/registrations", async (c) => {
    if (!limiter.allow(`registration:${c.ip}`, 5, 10 * 60_000)) throw new HttpError(429, "RATE_LIMITED", "Terlalu banyak pendaftaran dari jaringan ini. Coba lagi nanti.");
    if (!c.contentType.startsWith("multipart/form-data") || !c.raw) throw bad("Gunakan multipart/form-data.");
    const parts = parseMultipart(c.raw, c.contentType); const fields: Record<string, string> = {};
    for (const p of parts) if (p.filename === undefined) fields[p.name] = p.data.toString("utf8");
    const files = parts.filter((p) => p.filename !== undefined && p.data.length).map((p) => ({ field: p.name, data: p.data, name: p.filename ?? p.name }));
    return { status: 201, json: await REG.submitRegistration(d, fields, files) };
  }, { public: true });
  r.get("/ipit/registrations", (c) => ({ json: REG.listRegistrations(d, c.user, { page: num(c.query.get("page")), pageSize: num(c.query.get("pageSize")), status: c.query.get("status") ?? undefined, q: c.query.get("q") ?? undefined }) }));
  // Publik: cek status & perbaikan oleh pendaftar (nomor pendaftaran + tanggal lahir). Dibatasi per IP DAN per nomor (cegah tebak tanggal lahir).
  const applicantLimit = (c: Ctx, kind: string, perIp: number, number: unknown) => {
    const n = typeof number === "string" ? number.trim().toUpperCase().slice(0, 40) : "";
    if (!limiter.allow(`${kind}:ip:${c.ip}`, perIp, 10 * 60_000) || (n && !limiter.allow(`${kind}:num:${n}`, 10, 60 * 60_000)))
      throw new HttpError(429, "RATE_LIMITED", "Terlalu banyak percobaan. Coba lagi nanti.");
  };
  r.post("/ipit/registrations/status", (c) => { const b = obj(c.body); applicantLimit(c, "regstatus", 20, b.registrationNumber); return { json: REG.lookupRegistrationStatus(d, b) }; }, { public: true });
  r.post("/ipit/registrations/:id/recheck", async (c) => ({ json: await RC.recheckRegistration(d, c.user, c.params.id!) }));
  r.post("/ipit/registrations/activate", async (c) => { const b = obj(c.body); applicantLimit(c, "regactivate", 5, b.registrationNumber); return { json: await REG.activateRegistrationAccount(d, b) }; }, { public: true });
  r.post("/ipit/registrations/resubmit", async (c) => {
    if (!c.contentType.startsWith("multipart/form-data") || !c.raw) throw bad("Gunakan multipart/form-data.");
    const parts = parseMultipart(c.raw, c.contentType); const fields: Record<string, string> = {};
    for (const p of parts) if (p.filename === undefined) fields[p.name] = p.data.toString("utf8");
    applicantLimit(c, "regresubmit", 5, fields.registrationNumber);
    const files = parts.filter((p) => p.filename !== undefined && p.data.length).map((p) => ({ field: p.name, data: p.data, name: p.filename ?? p.name }));
    const key = c.headers["idempotency-key"]; // kunci acak per kiriman dari formulir perbaikan: kirim ulang setelah timeout = respons yang sama
    const res = await REG.resubmitRegistration(d, fields, files, typeof key === "string" && key ? key : null);
    return { status: res.checkInProgress ? 202 : 200, json: res }; // 202: perbaikan tersimpan, pemeriksaan otomatis masih berjalan
  }, { public: true });
  r.get("/ipit/registrations/:id", (c) => ({ json: REG.getRegistration(d, c.user, c.params.id!) }));
  r.get("/ipit/registrations/:id/documents/:docId", async (c) => {
    const f = await REG.getRegistrationDocument(d, c.user, c.params.id!, c.params.docId!);
    const inline = f.mime === "application/pdf" || f.mime === "image/png" || f.mime === "image/jpeg";
    return { raw: f.data, contentType: f.mime, headers: { "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${f.fileName}"`, "Cache-Control": "private, no-store", "Content-Security-Policy": "default-src none; sandbox", "X-Content-SHA256": f.sha256 } };
  });
  r.post("/ipit/registrations/:id/decision", async (c) => ({ json: await REG.decideRegistration(d, c.user, c.params.id!, obj(c.body)) }));
  r.get("/ipit/applications/me", (c) => ({ json: REG.myApplication(d, c.user) }));
  r.get("/ipit/audit", (c) => ({ json: R.auditList(d, c.user, { entityType: c.query.get("entityType") ?? undefined, entityId: c.query.get("entityId") ?? undefined, actorId: c.query.get("actorId") ?? undefined, action: c.query.get("action") ?? undefined, page: num(c.query.get("page")), pageSize: num(c.query.get("pageSize")) }) }));
  r.get("/ipit/audit/verify", (c) => ({ json: R.auditVerify(d, c.user) }));

  void getFarmerScoped;
  return { router: r, limiter, emergencyStopped };
}
function singleFile(c: Ctx) {
  if (!c.contentType.startsWith("multipart/form-data") || !c.raw) throw bad("Gunakan multipart/form-data dengan bagian 'file'.");
  const f = parseMultipart(c.raw, c.contentType).find((p) => p.name === "file" && p.filename !== undefined);
  if (!f) throw bad("Bagian 'file' wajib.", { file: "Berkas wajib." });
  return { data: f.data, name: f.filename ?? "berkas" };
}
function tokenOf(req: IncomingMessage): string | null {
  const a = req.headers.authorization; if (a?.startsWith("Bearer ")) return a.slice(7).trim() || null;
  return parseCookies(req.headers.cookie)[COOKIE] ?? null;
}
function runAssessSafe(d: Deps, id: string, u: User | null) { const rep = A.getRow(d, id); if (rep && rep.status !== "draft") runPostSubmit(d, id, u); }
export function createHandler(d: Deps) {
  const { router, limiter, emergencyStopped } = buildRouter(d);
  return async (req: IncomingMessage, res: ServerResponse) => {
    // ID permintaan: dari reverse proxy (X-Request-Id) bila formatnya aman, selain itu dibuat. Dikembalikan ke klien & dicatat di log.
    const inId = req.headers["x-request-id"]; const reqId = typeof inId === "string" && REQ_ID.test(inId) ? inId : randomUUID();
    res.setHeader("X-Request-Id", reqId);
    if (accessLogOn()) {
      const t0 = process.hrtime.bigint(); let uid: string | null = null;
      res.on("finish", () => {
        // Hanya path (tanpa query string: bisa berisi kata kunci pencarian), tanpa IP (dicatat proxy), tanpa isi.
        const path = (req.url ?? "/").split("?")[0]!.slice(0, 200);
        log(res.statusCode >= 500 ? "error" : "info", "http", { reqId, method: req.method, path, status: res.statusCode, ms: Number((process.hrtime.bigint() - t0) / 1_000_000n), userId: uid });
      });
      (res as ServerResponse & { __setUid?: (v: string | null) => void }).__setUid = (v) => { uid = v; };
    }
    // Header keamanan pada SEMUA respons (writeHead di bawah dapat menimpa per-rute, mis. berkas).
    res.setHeader("X-Frame-Options", "DENY"); res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
    res.setHeader("Cross-Origin-Resource-Policy", "same-site"); res.setHeader("Permissions-Policy", "geolocation=(), camera=(), microphone=(), payment=()");
    if (d.cfg.env === "production") res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    const send = (status: number, body: unknown, headers: Record<string, string> = {}, raw?: Buffer, ct = "application/json; charset=utf-8") => {
      res.writeHead(status, { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Cache-Control": "no-store", ...(raw ? { "Content-Type": ct } : body === undefined ? {} : { "Content-Type": ct }), ...headers });
      res.end(raw ?? (body === undefined ? undefined : JSON.stringify(body)));
    };
    try {
      cors(d.cfg, req, res);
      if (req.method === "OPTIONS") { res.writeHead(204); res.end(); return; }
      const url = new URL(req.url ?? "/", "http://x"); const ip = clientIp(req, d.cfg.trustProxy);
      // Batas laju berlapis: plafon per IP (murah, sebelum DB) → per pengguna bila bersesi, per IP bila anonim.
      // Pendamping di balik NAT/Wi-Fi yang sama tidak lagi saling menghabiskan kuota (lihat docs/PILOT-OPERATIONS-HARDENING.md).
      const RL = "Terlalu banyak permintaan. Coba lagi sebentar.";
      if (!limiter.allow(`ip:${ip}`, d.cfg.rateLimit.ipCeilingPerMin)) throw new HttpError(429, "RATE_LIMITED", RL);
      const m = router.match(req.method ?? "GET", url.pathname);
      if (!m.route) { if (m.pathMatched) throw new HttpError(405, "METHOD_NOT_ALLOWED", "Metode tidak diizinkan."); throw notFound("Endpoint"); }
      // Emergency stop: SEMUA mutasi ditolak kecuali allowlist eksplisit per rute (docs/EMERGENCY-STOP-COVERAGE.md). Dicek sebelum auth & sebelum isi dibaca.
      if (!["GET", "HEAD"].includes(req.method ?? "") && emergencyStopped() && !EMERGENCY_ALLOWED_MUTATIONS.has(`${m.route.method} ${m.route.path}`))
        throw new HttpError(503, "EMERGENCY_STOP", "Layanan sedang dalam mode darurat (hanya-baca). Data Anda yang belum terkirim tetap tersimpan di perangkat; coba lagi nanti.");
      const bearer = req.headers.authorization?.startsWith("Bearer ");
      const user = userFromToken(d.db, tokenOf(req), d.now());
      (res as ServerResponse & { __setUid?: (v: string | null) => void }).__setUid?.(user?.id ?? null);
      if (!(user ? limiter.allow(`user:${user.id}`, d.cfg.rateLimit.perUserPerMin) : limiter.allow(`anon:${ip}`, d.cfg.rateLimit.apiPerMin))) throw new HttpError(429, "RATE_LIMITED", RL);
      // CSRF: permintaan mengubah data yang memakai COOKIE wajib membawa header kustom (tidak dapat dikirim lintas-situs tanpa preflight CORS).
      if (!["GET", "HEAD"].includes(req.method ?? "") && !bearer && parseCookies(req.headers.cookie)[COOKIE] && req.headers["x-ipit-csrf"] !== "1")
        throw new HttpError(403, "CSRF", "Permintaan ditolak (CSRF).");
      if (!m.route.public && !user) throw new HttpError(401, "UNAUTHENTICATED", "Sesi Anda telah berakhir. Silakan login kembali.");
      // Kata sandi sementara (akun dari pendaftaran yang disetujui): hanya sesi, ganti sandi, keluar, dan notifikasi yang dilayani sampai sandi diganti.
      if (user?.mustChangePassword && !m.route.public && !PASSWORD_CHANGE_ALLOWED.has(`${m.route.method} ${m.route.path}`))
        throw new HttpError(403, "PASSWORD_CHANGE_REQUIRED", "Ganti kata sandi sementara Anda terlebih dahulu di menu Profil dan Pengaturan.");
      const contentType = req.headers["content-type"] ?? ""; let body: unknown = undefined; let raw: Buffer | null = null;
      if (!["GET", "HEAD", "DELETE"].includes(req.method ?? "")) {
        if (contentType.startsWith("multipart/form-data")) raw = await readBody(req, MAX_UPLOAD);
        else { const b = await readBody(req, MAX_JSON); if (b.length) { try { body = JSON.parse(b.toString("utf8")); } catch { throw bad("Isi permintaan bukan JSON yang valid."); } } }
      }
      const out = await m.route.h({ req, res, params: m.params, query: url.searchParams, body, raw, contentType, user, ip, headers: req.headers });
      send(out.status ?? 200, out.json, out.headers, out.raw, out.contentType);
    } catch (e) {
      if (e instanceof HttpError) return send(e.status, { message: e.message, code: e.code, ...(e.fieldErrors ? { fieldErrors: e.fieldErrors } : {}), ...(e.extra ?? {}), ...(e.extra?.serverVersion !== undefined ? { serverRevision: e.extra.serverVersion } : {}) }); // serverRevision = nama yang dibaca api-client frontend
      log("error", "server-error", { reqId, name: (e as Error).name, message: (e as Error).message }); // tanpa isi permintaan (bisa berisi data sensitif)
      send(500, { message: "Terjadi kesalahan di server. Coba lagi beberapa saat lagi.", code: "INTERNAL" });
    }
  };
}
export function startHttp(d: Deps): { server: Server; stopWorker: () => void; checkWorker: CheckWorker } {
  const server = createServer(createHandler(d)); const host = process.env.HOST?.trim(); if (host) server.listen(d.cfg.port, host); else server.listen(d.cfg.port); // HOST=127.0.0.1 untuk instalasi tanpa kontainer
  const stopAi = startWorker(d); const stopAnchor = startAnchorScheduler(d.db, d.cfg, d.now);
  // Reward kontribusi yang syaratnya sudah terpenuhi sebelum nominal ditetapkan (idempoten; tidak menghentikan server bila gagal).
  try { const n = tx(d.db, () => CR.backfillContributionRewards(d)); if (n) log("info", "contribution-backfill", { created: n }); }
  catch (e) { log("error", "contribution-backfill", { name: (e as Error).name, message: (e as Error).message }); }
  const checkWorker = startCheckWorker(d); // job pemeriksaan pendaftaran (tahan crash); dihentikan terpisah saat shutdown (menunggu job aktif)
  return { server, stopWorker: () => { stopAi(); stopAnchor(); }, checkWorker };
}
