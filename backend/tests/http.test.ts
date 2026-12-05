import { test } from "node:test";
import assert from "node:assert/strict";
import { makeWorld, farmerFor, baseInput, jpeg, demoRule, PW, type World, CONSENTS } from "./helpers";
import { startApi, upload } from "./http-helper";
import { processPending } from "../src/ai/queue";
import { q } from "../src/db";

const roles = ["sa@t.id", "pa@t.id", "rv@t.id", "c1@t.id"] as const;

test("autentikasi: 401 tanpa sesi; kredensial salah seragam; penguncian setelah 5 gagal", async () => {
  const w = await makeWorld(); const api = await startApi(w);
  try {
    assert.equal((await api.call("GET", "/ipit/health")).status, 200);
    for (const p of ["/ipit/farmers", "/ipit/review/queue", "/ipit/rewards/ledger", "/ipit/dashboard/operations", "/ipit/auth/session"]) assert.equal((await api.call("GET", p)).status, 401, p);
    const a = await api.call("POST", "/ipit/auth/token", { body: { email: "c1@t.id", password: "salah-salah-1" } }); const b = await api.call("POST", "/ipit/auth/token", { body: { email: "tidak-ada@t.id", password: "salah-salah-1" } });
    assert.equal(a.status, 401); assert.equal(b.status, 401); assert.equal(a.json.message, b.json.message, "tidak membocorkan keberadaan akun");
    for (let i = 0; i < 5; i++) await api.call("POST", "/ipit/auth/token", { body: { email: "c2@t.id", password: "salah-salah-1" } });
    assert.equal((await api.call("POST", "/ipit/auth/token", { body: { email: "c2@t.id", password: PW } })).status, 429, "akun terkunci walau sandi benar");
  } finally { await api.close(); }
});
test("sesi cookie: HttpOnly, CSRF wajib untuk mutasi, logout mencabut sesi", async () => {
  const w = await makeWorld(); const api = await startApi(w);
  try {
    const l = await fetch(`${api.base}/ipit/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ identifier: "c1@t.id", password: PW, rememberMe: false }) });
    assert.equal(l.status, 200); const sc = l.headers.get("set-cookie")!; assert.match(sc, /ipit_session=/); assert.match(sc, /HttpOnly/); assert.match(sc, /SameSite=Lax/); const cookie = sc.split(";")[0]!;
    const body = await l.json() as { role: string; ipitRole: string; token?: string }; assert.equal(body.role, "pemuda-pendamping"); assert.equal(body.ipitRole, "youth_companion"); assert.equal(body.token, undefined, "token tidak ada di body");
    const sess = await fetch(`${api.base}/ipit/auth/session`, { headers: { cookie } }); assert.equal(sess.status, 200);
    const noCsrf = await fetch(`${api.base}/ipit/farmers`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({}) }); assert.equal(noCsrf.status, 403); assert.equal((await noCsrf.json() as { code: string }).code, "CSRF");
    const withCsrf = await fetch(`${api.base}/ipit/farmers`, { method: "POST", headers: { cookie, "content-type": "application/json", "x-ipit-csrf": "1" }, body: JSON.stringify({}) }); assert.equal(withCsrf.status, 422, "lolos CSRF lalu divalidasi");
    const out = await fetch(`${api.base}/ipit/auth/logout`, { method: "POST", headers: { cookie, "x-ipit-csrf": "1" } }); assert.equal(out.status, 204);
    assert.equal((await fetch(`${api.base}/ipit/auth/session`, { headers: { cookie } })).status, 401, "sesi dicabut di server");
  } finally { await api.close(); }
});
test("RBAC server-side: matriks peran × endpoint", async () => {
  const w = await makeWorld(); const api = await startApi(w); const s = farmerFor(w, w.c1);
  try {
    const rows: [string, string, unknown, Record<string, number>][] = [
      ["POST", "/ipit/reward-rules", { ruleKey: "uji-rbac", activityType: "penanaman", minAttachments: 1, minEvidenceScore: 50, amountIdr: 1000, periodUnit: "week", periodLimit: 1, riskHoldThreshold: 40, requiredReviewerRole: "reviewer", effectiveFrom: "2026-01-01" }, { "sa@t.id": 201, "pa@t.id": 403, "rv@t.id": 403, "c1@t.id": 403 }],
      ["GET", "/ipit/reward-rules", undefined, { "sa@t.id": 200, "pa@t.id": 200, "rv@t.id": 200, "c1@t.id": 403 }],
      ["GET", "/ipit/admin/users", undefined, { "sa@t.id": 200, "pa@t.id": 403, "rv@t.id": 403, "c1@t.id": 403 }],
      ["GET", "/ipit/audit", undefined, { "sa@t.id": 200, "pa@t.id": 403, "rv@t.id": 403, "c1@t.id": 403 }],
      ["GET", "/ipit/audit/verify", undefined, { "sa@t.id": 200, "pa@t.id": 403, "rv@t.id": 403, "c1@t.id": 403 }],
      ["GET", "/ipit/review/queue", undefined, { "sa@t.id": 200, "pa@t.id": 200, "rv@t.id": 200, "c1@t.id": 403 }],
      ["POST", "/ipit/activity-reports", baseInput(s.f.id), { "sa@t.id": 403, "pa@t.id": 403, "rv@t.id": 403, "c1@t.id": 201 }],
      ["GET", "/ipit/rewards/ledger", undefined, { "sa@t.id": 200, "pa@t.id": 200, "rv@t.id": 200, "c1@t.id": 200 }],
      ["GET", "/ipit/dashboard/operations", undefined, { "sa@t.id": 200, "pa@t.id": 200, "rv@t.id": 200, "c1@t.id": 403 }],
      // Dasbor per peran & daftar pendamping: hanya peran yang berwenang (sumber peran = sesi server)
      ["GET", "/ipit/dashboard/national", undefined, { "sa@t.id": 200, "pa@t.id": 403, "rv@t.id": 403, "c1@t.id": 403 }],
      ["GET", "/ipit/dashboard/province?province=Jawa%20Barat", undefined, { "sa@t.id": 200, "pa@t.id": 200, "rv@t.id": 403, "c1@t.id": 403 }],
      ["GET", "/ipit/dashboard/field", undefined, { "sa@t.id": 403, "pa@t.id": 403, "rv@t.id": 403, "c1@t.id": 200 }],
      ["GET", "/ipit/companions", undefined, { "sa@t.id": 200, "pa@t.id": 200, "rv@t.id": 403, "c1@t.id": 403 }],
      // Pilot Terkendali: hanya Super Admin
      ["GET", "/ipit/pilot/workflow", undefined, { "sa@t.id": 200, "pa@t.id": 403, "rv@t.id": 403, "c1@t.id": 403 }],
      ["GET", "/ipit/pilot/report", undefined, { "sa@t.id": 200, "pa@t.id": 403, "rv@t.id": 403, "c1@t.id": 403 }],
      ["POST", `/ipit/farmers/${s.f.id}/reveal-nik`, { reason: "verifikasi dokumen resmi" }, { "sa@t.id": 200, "pa@t.id": 403, "rv@t.id": 403, "c1@t.id": 403 }],
      ["POST", `/ipit/farmers/${s.f.id}/assignments`, { companionId: w.c2.id, reason: "uji penugasan" }, { "sa@t.id": 200, "pa@t.id": 200, "rv@t.id": 403, "c1@t.id": 403 }],
    ];
    for (const [m, p, b, exp] of rows) for (const r of roles) { const res = await api.call(m, p, { token: await api.as(r), body: b }); assert.equal(res.status, exp[r], `${m} ${p} sebagai ${r}: ${res.status} ${JSON.stringify(res.json)}`); }
  } finally { await api.close(); }
});
test("IDOR: pendamping lain/admin provinsi lain mendapat 404 untuk laporan, berkas, reward", async () => {
  const w = await makeWorld(); const api = await startApi(w); const s = farmerFor(w, w.c1);
  try {
    const c1 = await api.as("c1@t.id"), c2 = await api.as("c2@t.id"), rv2 = await api.as("rv2@t.id");
    const r = (await api.call("POST", "/ipit/activity-reports", { token: c1, body: baseInput(s.f.id) })).json;
    for (const t of [c2, rv2]) { assert.equal((await api.call("GET", `/ipit/activity-reports/${r.id}`, { token: t })).status, 404); assert.equal((await api.call("GET", `/ipit/activity-reports/${r.id}/history`, { token: t })).status, 404); assert.equal((await api.call("GET", `/ipit/farmers/${s.f.id}`, { token: t })).status, 404); }
    assert.equal((await api.call("GET", `/ipit/review/reports/${r.id}`, { token: rv2 })).status, 404);
    assert.equal((await api.call("POST", `/ipit/activity-reports/${r.id}/attachments`, { token: c2, form: upload(await jpeg(1), "a.jpg", "image/jpeg", "att-idor-0001") })).status, 404);
    assert.equal((await api.call("POST", "/ipit/activity-reports/search", { token: c2, body: {} })).json.total, 0);
  } finally { await api.close(); }
});
test("idempotensi: kunci sama+isi sama → respons yang sama (tanpa duplikat); isi berbeda → 422", async () => {
  const w = await makeWorld(); const api = await startApi(w); const s = farmerFor(w, w.c1);
  try {
    const t = await api.as("c1@t.id"); const h = { "Idempotency-Key": "k-create-0001" };
    const a = await api.call("POST", "/ipit/activity-reports", { token: t, body: baseInput(s.f.id), headers: h }); const b = await api.call("POST", "/ipit/activity-reports", { token: t, body: baseInput(s.f.id), headers: h });
    assert.equal(a.status, 201); assert.equal(b.status, 201); assert.equal(a.json.id, b.json.id); assert.equal(b.headers.get("idempotent-replayed"), "true");
    assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM activity_reports")!.n, 1);
    const c = await api.call("POST", "/ipit/activity-reports", { token: t, body: baseInput(s.f.id, { title: "Judul lain sama sekali" }), headers: h }); assert.equal(c.status, 422); assert.equal(c.json.code, "IDEMPOTENCY_MISMATCH");
    const up = await api.call("POST", `/ipit/activity-reports/${a.json.id}/attachments`, { token: t, form: upload(await jpeg(1), "a.jpg", "image/jpeg", "att-http-00001") });
    const s1 = await api.call("POST", `/ipit/activity-reports/${a.json.id}/submit`, { token: t, body: { expectedVersion: up.json.version }, headers: { "Idempotency-Key": "k-submit-0001" } });
    const s2 = await api.call("POST", `/ipit/activity-reports/${a.json.id}/submit`, { token: t, body: { expectedVersion: up.json.version }, headers: { "Idempotency-Key": "k-submit-0001" } });
    assert.equal(s1.status, 200); assert.equal(s2.status, 200); assert.equal(s1.json.reportNumber, s2.json.reportNumber); assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM activity_reports WHERE report_number IS NOT NULL")!.n, 1);
    const s3 = await api.call("POST", `/ipit/activity-reports/${a.json.id}/submit`, { token: t, body: { expectedVersion: up.json.version } }); assert.equal(s3.status, 409, "tanpa kunci, pengiriman ulang ditolak (bukan duplikat)");
  } finally { await api.close(); }
});
test("unggah multipart + tautan berkas bertanda: valid, kedaluwarsa, dirusak, header keamanan", async () => {
  const w = await makeWorld(); const api = await startApi(w); const s = farmerFor(w, w.c1);
  try {
    const t = await api.as("c1@t.id"); const r = (await api.call("POST", "/ipit/activity-reports", { token: t, body: baseInput(s.f.id) })).json; const img = await jpeg(5);
    const up = await api.call("POST", `/ipit/activity-reports/${r.id}/attachments`, { token: t, form: upload(img, "foto.jpg", "image/jpeg", "att-http-00002") }); assert.equal(up.status, 201);
    const url = up.json.attachments[0].url as string; const ok = await api.call("GET", url, { token: t }); assert.equal(ok.status, 200); assert.deepEqual(ok.raw, img);
    assert.equal(ok.headers.get("content-type"), "image/jpeg"); assert.equal(ok.headers.get("x-content-type-options"), "nosniff"); assert.match(ok.headers.get("content-security-policy")!, /sandbox/);
    assert.equal((await api.call("GET", url.replace(/sig=[0-9a-f]/, "sig=0"), { token: t })).status, 403, "tanda tangan dirusak");
    assert.equal((await api.call("GET", url.replace(/exp=\d+/, "exp=1"), { token: t })).status, 403, "exp dimanipulasi");
    w.clock.t = new Date(w.clock.t.getTime() + 3600_000); assert.equal((await api.call("GET", url, { token: t })).status, 403, "kedaluwarsa");
    assert.equal((await api.call("GET", "/ipit/files/att-http-00002", { token: t })).status, 403, "tanpa tanda tangan");
    const bad = await api.call("POST", `/ipit/activity-reports/${r.id}/attachments`, { token: t, form: upload(Buffer.from("bukan gambar sama sekali"), "x.jpg", "image/jpeg", "att-http-00003") }); assert.equal(bad.status, 422); assert.equal(bad.json.code, "ATTACHMENT_INVALID");
    const huge = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(10 * 1024 * 1024)]); const big = await api.call("POST", `/ipit/activity-reports/${r.id}/attachments`, { token: t, form: upload(huge, "b.jpg", "image/jpeg", "att-http-00004") }); assert.equal(big.status, 413);
  } finally { await api.close(); }
});
test("kesalahan: JSON rusak 422, rute tak dikenal 404, metode salah 405, CORS hanya untuk asal yang diizinkan, galat 500 tidak membocorkan detail", async () => {
  const w = await makeWorld({ env: { CORS_ORIGINS: "https://app.example" } }); const api = await startApi(w);
  try {
    const t = await api.as("c1@t.id"); const res = await fetch(`${api.base}/ipit/activity-reports`, { method: "POST", headers: { authorization: `Bearer ${t}`, "content-type": "application/json" }, body: "{rusak" }); assert.equal(res.status, 422);
    assert.equal((await api.call("GET", "/ipit/tidak-ada", { token: t })).status, 404); assert.equal((await api.call("DELETE", "/ipit/farmers", { token: t })).status, 405);
    const ok = await fetch(`${api.base}/ipit/health`, { headers: { origin: "https://app.example" } }); assert.equal(ok.headers.get("access-control-allow-origin"), "https://app.example"); assert.equal(ok.headers.get("access-control-allow-credentials"), "true");
    const no = await fetch(`${api.base}/ipit/health`, { headers: { origin: "https://evil.example" } }); assert.equal(no.headers.get("access-control-allow-origin"), null);
    const pre = await fetch(`${api.base}/ipit/farmers`, { method: "OPTIONS", headers: { origin: "https://app.example" } }); assert.equal(pre.status, 204);
    w.d.db.exec("DROP TABLE idempotency_keys"); const boom = await api.call("POST", "/ipit/farmers", { token: t, body: {}, headers: { "Idempotency-Key": "k" } });
    assert.equal(boom.status, 500); assert.equal(boom.json.code, "INTERNAL"); assert.ok(!JSON.stringify(boom.json).match(/sqlite|idempotency|SELECT|no such table/i));
  } finally { await api.close(); }
});
test("pembatas laju login: terlalu banyak percobaan → 429", async () => {
  const w = await makeWorld({ env: { RATE_LOGIN_PER_MIN: "3" } }); const api = await startApi(w);
  try { let last = 0; for (let i = 0; i < 5; i++) last = (await api.call("POST", "/ipit/auth/token", { body: { email: "zz@t.id", password: "x" } })).status; assert.equal(last, 429); } finally { await api.close(); }
});

/** E2E nyata lewat HTTP: pendataan → laporan → foto → kirim → AI → tinjauan → reward → ledger → audit → dashboard. */
test("E2E HTTP: alur lengkap lapangan sampai ledger", async () => {
  const w: World = await makeWorld(); const api = await startApi(w);
  try {
    const sa = await api.as("sa@t.id"), c1 = await api.as("c1@t.id"), rv = await api.as("rv@t.id"), pa = await api.as("pa@t.id");
    assert.equal((await api.call("POST", "/ipit/reward-rules", { token: sa, body: { ruleKey: "e2e-budidaya", activityType: "pendampingan-budidaya", minAttachments: 1, minEvidenceScore: 50, amountIdr: 25000, periodUnit: "week", periodLimit: 3, riskHoldThreshold: 40, requiredReviewerRole: "reviewer", effectiveFrom: "2026-01-01", isDemo: true } })).status, 201);
    const farmer = (await api.call("POST", "/ipit/farmers", { token: c1, body: { fullName: "Petani E2E", nik: "3201000000000077", provinceName: "Jawa Barat", regencyName: "Bandung", birthDate: "1981-03-03", consents: CONSENTS() } })).json; assert.match(farmer.nationalFarmerId, /^IPIT-/);
    const land = (await api.call("POST", `/ipit/farmers/${farmer.id}/lands`, { token: c1, body: { name: "Lahan E2E", lat: -6.9, lng: 107.6, areaM2: 3000 } })).json;
    const rep = (await api.call("POST", "/ipit/activity-reports", { token: c1, body: baseInput(farmer.id, { landParcelId: land.id, coordinates: { lat: -6.9001, lng: 107.6001, accuracyM: 7 } }) })).json;
    const up = (await api.call("POST", `/ipit/activity-reports/${rep.id}/attachments`, { token: c1, form: upload(await jpeg(11), "foto.jpg", "image/jpeg", "att-e2e-000001") })).json;
    const sub = await api.call("POST", `/ipit/activity-reports/${rep.id}/submit`, { token: c1, body: { expectedVersion: up.version }, headers: { "Idempotency-Key": "e2e-submit-1" } }); assert.equal(sub.status, 200); assert.equal(sub.json.status, "submitted");
    const pre = (await api.call("GET", `/ipit/review/reports/${rep.id}`, { token: rv })).json; assert.ok(pre.assessment, "penilaian deterministik tersedia segera setelah kirim"); assert.ok(pre.ai.jobs.length >= 2);
    await processPending(w.d);
    const detail = (await api.call("GET", `/ipit/review/reports/${rep.id}`, { token: rv })).json;
    assert.equal(detail.ai.configured, true); assert.equal(detail.ai.results.length, 4); assert.ok(detail.ai.results.every((x: { model: string; promptVersion: string; provider: string }) => x.model === "fake" && x.promptVersion && x.provider === "fake"));
    assert.equal(detail.evidenceFiles[0].sha256.length, 64); assert.ok(detail.evidenceFiles[0].perceptualHash); assert.ok(detail.eligibility); assert.ok(detail.ai.notice.includes("bukan fakta"));
    const queue = (await api.call("GET", "/ipit/review/queue", { token: rv })).json; assert.equal(queue.total, 1); assert.equal(queue.items[0].id, rep.id);
    assert.equal((await api.call("POST", `/ipit/review/reports/${rep.id}/decision`, { token: rv, body: { action: "approve", reason: "Bukti memadai", expectedVersion: detail.report.version } })).status, 200);
    // Notifikasi nyata untuk pendamping pemilik laporan (bukan untuk peninjau)
    const nc1 = (await api.call("GET", "/ipit/notifications", { token: c1 })).json;
    assert.equal(nc1.unread, 1); assert.equal(nc1.items[0].kind, "review.report-approve"); assert.equal(nc1.items[0].link, `/ipit/dashboard/laporan/${rep.id}`); assert.match(nc1.items[0].description, /Bukti memadai/);
    assert.equal((await api.call("GET", "/ipit/notifications/unread-count", { token: rv })).json.count, 0);
    const led = (await api.call("GET", "/ipit/rewards/ledger", { token: rv })).json; assert.equal(led.items.length, 1); assert.equal(led.items[0].approvalStatus, "pending");
    assert.equal((await api.call("POST", `/ipit/rewards/${led.items[0].id}/decision`, { token: rv, body: { action: "approve", reason: "Sesuai aturan demo" } })).status, 200);
    const mine = (await api.call("GET", "/ipit/rewards/ledger", { token: c1 })).json; assert.equal(mine.totals.approvedIdr, 25000); assert.equal(mine.items.length, 1);
    assert.equal((await api.call("GET", "/ipit/rewards/ledger", { token: await api.as("c2@t.id") })).json.total, 0);
    const trail = (await api.call("GET", `/ipit/audit?entityType=activity_report&entityId=${rep.id}`, { token: pa })).json; assert.ok(trail.items.some((x: { action: string }) => x.action === "review.report_approve"));
    assert.equal((await api.call("GET", "/ipit/audit/verify", { token: sa })).json.intact, true);
    const dash = (await api.call("GET", "/ipit/dashboard/operations", { token: rv })).json; assert.equal(dash.source, "database"); assert.equal(dash.reports.validated, 1); assert.equal(dash.rewards.approved.amountIdr, 25000);
    const hist = (await api.call("GET", `/ipit/activity-reports/${rep.id}/history`, { token: c1 })).json; assert.ok(hist.some((h: { kind: string }) => h.kind === "dikirim"));
  } finally { await api.close(); }
});
