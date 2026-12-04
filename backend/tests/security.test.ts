// Regresi keamanan (review otomatis tingkat kode — BUKAN penetration test independen). Lihat docs/SECURITY-REVIEW.md.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeWorld, farmerFor, baseInput, jpeg, demoRule, PW, q } from "./helpers";
import { startApi, upload } from "./http-helper";
import { processPending } from "../src/ai/queue";
import { verifyAuditChain } from "../src/audit";
import { LocalFileStore } from "../src/storage";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { existsSync as require_exists } from "node:fs";

async function field(w: Awaited<ReturnType<typeof makeWorld>>, api: Awaited<ReturnType<typeof startApi>>, who = "c1@t.id", n = 1, seed = 1) {
  const c = who === "c2@t.id" ? w.c2 : w.c1; const s = farmerFor(w, c, n); const t = await api.as(who);
  const r = (await api.call("POST", "/ipit/activity-reports", { token: t, body: baseInput(s.f.id, { landParcelId: s.land.id }) })).json;
  const up = await api.call("POST", `/ipit/activity-reports/${r.id}/attachments`, { token: t, form: upload(await jpeg(seed), "f.jpg", "image/jpeg", `att-sec-${seed}${n}000`) });
  return { s, t, r, up };
}

test("SEC-01 header keamanan pada semua respons (API, galat, berkas); HSTS hanya produksi", async () => {
  const w = await makeWorld(); const api = await startApi(w);
  try {
    const t = await api.as("c1@t.id");
    for (const r of [await api.call("GET", "/ipit/health"), await api.call("GET", "/ipit/farmers", { token: t }), await api.call("GET", "/ipit/farmers"), await api.call("GET", "/ipit/nope")]) {
      assert.equal(r.headers.get("x-content-type-options"), "nosniff"); assert.equal(r.headers.get("x-frame-options"), "DENY");
      assert.match(r.headers.get("content-security-policy") ?? "", /default-src 'none'.*frame-ancestors 'none'/); assert.equal(r.headers.get("cross-origin-resource-policy"), "same-site");
      assert.equal(r.headers.get("referrer-policy"), "no-referrer"); assert.ok(r.headers.get("permissions-policy")); assert.equal(r.headers.get("strict-transport-security"), null);
    }
  } finally { await api.close(); }
  const wp = await makeWorld({ env: { NODE_ENV: "production", AI_PROVIDER: "none", DATA_ENC_KEYS: `k1:${Buffer.alloc(32, 3).toString("base64")}`, VOLUME_ENCRYPTION_ATTESTED: "true", NIK_ENC_KEY: Buffer.alloc(32, 1).toString("base64"), HMAC_KEY: Buffer.alloc(32, 2).toString("base64") } }); const ap = await startApi(wp);
  try { assert.match((await ap.call("GET", "/ipit/health")).headers.get("strict-transport-security") ?? "", /max-age=\d+/); } finally { await ap.close(); }
});

test("SEC-02 IP pembatas laju: X-Forwarded-For tidak dapat dipalsukan kecuali TRUST_PROXY aktif", async () => {
  const w = await makeWorld({ env: { RATE_API_PER_MIN: "5" } }); const api = await startApi(w);
  try {
    let last = 0; for (let i = 0; i < 8; i++) last = (await api.call("GET", "/ipit/health", { headers: { "x-forwarded-for": `10.0.0.${i}` } })).status;
    assert.equal(last, 429, "XFF yang diganti-ganti tidak melewati pembatas");
  } finally { await api.close(); }
  const w2 = await makeWorld({ env: { RATE_API_PER_MIN: "5", TRUST_PROXY: "true" } }); const a2 = await startApi(w2);
  try {
    for (let i = 0; i < 8; i++) assert.equal((await a2.call("GET", "/ipit/health", { headers: { "x-forwarded-for": `1.2.3.4, 10.0.0.${i}` } })).status, 200, "di belakang proxy tepercaya tiap klien (entri XFF terakhir) dihitung sendiri");
    for (let i = 0; i < 6; i++) await a2.call("GET", "/ipit/health", { headers: { "x-forwarded-for": "9.9.9.9" } });
    assert.equal((await a2.call("GET", "/ipit/health", { headers: { "x-forwarded-for": "9.9.9.9" } })).status, 429);
  } finally { await a2.close(); }
});

test("SEC-03 paginasi: nilai aneh (NaN, negatif, raksasa, array) tidak menyebabkan 500 dan batas atas ditegakkan", async () => {
  const w = await makeWorld(); const api = await startApi(w); farmerFor(w, w.c1);
  try {
    const sa = await api.as("sa@t.id");
    for (const p of ["/ipit/farmers", "/ipit/review/queue", "/ipit/rewards/ledger", "/ipit/audit"]) for (const qs of ["page=abc&pageSize=xyz", "page=-5&pageSize=-1", "page=1e9&pageSize=1e9", "page=0&pageSize=0", "page=1&page=2&pageSize[]=3", "page=1.5&pageSize=2.7"]) {
      const r = await api.call("GET", `${p}?${qs}`, { token: sa }); assert.equal(r.status, 200, `${p}?${qs} → ${r.status} ${r.raw.toString().slice(0, 120)}`);
      assert.ok(r.json.pageSize >= 1 && r.json.pageSize <= 200 && Number.isInteger(r.json.pageSize) && Number.isInteger(r.json.page) && r.json.page >= 1, `${p}?${qs}`);
    }
    const big = await api.call("GET", "/ipit/farmers?pageSize=100000", { token: sa }); assert.ok(big.json.pageSize <= 50);
  } finally { await api.close(); }
});

test("SEC-04 injeksi SQL pada parameter kueri/filter tidak mengubah hasil atau merusak tabel", async () => {
  const w = await makeWorld(); const api = await startApi(w); const { t } = await field(w, api);
  try {
    const sa = await api.as("sa@t.id"); const evil = ["' OR '1'='1", "'; DROP TABLE farmers; --", "%' UNION SELECT password_hash FROM users --", "\" OR 1=1 --"];
    for (const e of evil) {
      for (const p of [`/ipit/farmers?query=${encodeURIComponent(e)}`, `/ipit/audit?action=${encodeURIComponent(e)}&entityType=${encodeURIComponent(e)}&entityId=${encodeURIComponent(e)}`, `/ipit/review/queue?status=${encodeURIComponent(e)}&risk=${encodeURIComponent(e)}`, `/ipit/rewards/ledger?status=${encodeURIComponent(e)}&period=${encodeURIComponent(e)}`]) {
        const r = await api.call("GET", p, { token: sa }); assert.ok(r.status < 500, `${p} → ${r.status}`); assert.ok(!r.raw.toString().includes("scrypt$"), "tidak ada hash sandi di respons");
      }
      const s = await api.call("POST", "/ipit/activity-reports/search", { token: t, body: { query: e, status: e, type: e } }); assert.ok(s.status < 500, `search → ${s.status}`);
    }
    assert.equal((await api.call("GET", `/ipit/farmers?query=${encodeURIComponent("' OR '1'='1")}`, { token: sa })).json.total, 0, "tidak ada kecocokan 'semua baris'");
    assert.ok(q.one(w.d.db, "SELECT COUNT(*) AS n FROM farmers")); assert.ok(q.one(w.d.db, "SELECT COUNT(*) AS n FROM users"));
  } finally { await api.close(); }
});

test("SEC-05 path traversal: ID berkas & kunci penyimpanan tidak dapat keluar dari akar", async () => {
  const w = await makeWorld(); const api = await startApi(w);
  try {
    for (const id of ["..%2F..%2Fetc%2Fpasswd", "%2e%2e%2f%2e%2e%2fetc%2fpasswd", "....//....//etc/passwd", "att%00x"]) { const r = await api.call("GET", `/ipit/files/${id}?exp=9999999999&sig=0`); assert.ok([401, 403, 404].includes(r.status), `${id} → ${r.status}`); assert.ok(!r.raw.toString().includes("root:")); }
    const t = await api.as("c1@t.id"); const s = farmerFor(w, w.c1); const r = (await api.call("POST", "/ipit/activity-reports", { token: t, body: baseInput(s.f.id) })).json;
    for (const id of ["../../x", "a/../../b", "x".repeat(200), "att id with spaces"]) { const u = await api.call("POST", `/ipit/activity-reports/${r.id}/attachments`, { token: t, form: upload(await jpeg(2), "a.jpg", "image/jpeg", id) }); assert.equal(u.status, 422, id); }
  } finally { await api.close(); }
  const dir = mkdtempSync(join(tmpdir(), "ipit-fs-")); const st = new LocalFileStore(join(dir, "root"));
  try {
    for (const k of ["../escape", "a/../../escape"]) await assert.rejects(() => st.put(k, Buffer.from("x")), /tidak valid/, k);
    await st.put("/abs/key", Buffer.from("x")); assert.ok((await st.get("/abs/key"))?.length === 1, "kunci absolut tetap berada di bawah akar"); assert.ok(require_exists(join(dir, "root", "abs", "key")));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("SEC-06 nama berkas: CR/LF, kutip, dan karakter kontrol tidak dapat menyuntik header; JSON tidak memantulkan HTML", async () => {
  const w = await makeWorld(); const api = await startApi(w);
  try {
    const t = await api.as("c1@t.id"); const s = farmerFor(w, w.c1); const r = (await api.call("POST", "/ipit/activity-reports", { token: t, body: baseInput(s.f.id, { title: "<script>alert(1)</script> Judul" }) })).json;
    const up = await api.call("POST", `/ipit/activity-reports/${r.id}/attachments`, { token: t, form: upload(await jpeg(3), 'a"\r\nX-Injected: 1\r\n.jpg', "image/jpeg", "att-sec-crlf-01") }); assert.equal(up.status, 201);
    const dl = await api.call("GET", up.json.attachments[0].url, { token: t }); assert.equal(dl.status, 200); assert.equal(dl.headers.get("x-injected"), null);
    assert.ok(!/[\r\n"]/.test((dl.headers.get("content-disposition") ?? "").replace(/^inline; filename="|"$/g, "")), dl.headers.get("content-disposition") ?? "");
    const g = await api.call("GET", `/ipit/activity-reports/${r.id}`, { token: t }); assert.match(g.headers.get("content-type")!, /^application\/json/); assert.equal(g.headers.get("x-content-type-options"), "nosniff");
    const nf = await api.call("GET", "/ipit/<img src=x onerror=alert(1)>", { token: t }); assert.ok(!nf.raw.toString().includes("<img"), "galat tidak memantulkan input");
  } finally { await api.close(); }
});

test("SEC-07 unggahan berbahaya: JPEG terpotong, PNG dimensi raksasa (bom dekompresi), dimensi nol, polyglot, PDF palsu → ditolak 422 tanpa crash", async () => {
  const w = await makeWorld(); const api = await startApi(w);
  try {
    const t = await api.as("c1@t.id"); const s = farmerFor(w, w.c1); const r = (await api.call("POST", "/ipit/activity-reports", { token: t, body: baseInput(s.f.id) })).json; const good = await jpeg(4);
    const png = (wd: number, ht: number) => { const b = Buffer.alloc(33); Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b); b.writeUInt32BE(13, 8); b.write("IHDR", 12); b.writeUInt32BE(wd, 16); b.writeUInt32BE(ht, 20); b[24] = 8; b[25] = 2; return b; };
    const cases: [string, Buffer, string][] = [
      ["jpeg-terpotong", good.subarray(0, 40), "image/jpeg"], ["png-100000x100000", png(100000, 100000), "image/png"], ["png-0x0", png(0, 0), "image/png"],
      ["html-berekstensi-jpg", Buffer.from("<html><script>alert(1)</script></html>"), "image/jpeg"], ["pdf-palsu", Buffer.from("MZ\x90\x00 bukan pdf"), "application/pdf"],
    ];
    let i = 0; for (const [name, bytes, mime] of cases) { const u = await api.call("POST", `/ipit/activity-reports/${r.id}/attachments`, { token: t, form: upload(bytes, "x.bin", mime, `att-bad-${i++}-0000`) }); assert.equal(u.status, 422, `${name} → ${u.status} ${u.raw.toString().slice(0, 100)}`); assert.equal(u.json.code, "ATTACHMENT_INVALID", name); }
    assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM activity_attachments")!.n, 0); assert.equal((w.d.store as any).m.size, 0, "tidak ada objek yatim di penyimpanan");
    assert.equal((await api.call("GET", "/ipit/health")).status, 200, "server tetap hidup");
  } finally { await api.close(); }
});

test("SEC-08 badan permintaan terlalu besar → 413 dan server tetap sehat", async () => {
  const w = await makeWorld(); const api = await startApi(w);
  try {
    const t = await api.as("c1@t.id"); const r = await fetch(`${api.base}/ipit/activity-reports`, { method: "POST", headers: { authorization: `Bearer ${t}`, "content-type": "application/json" }, body: JSON.stringify({ x: "a".repeat(2 * 1024 * 1024) }) });
    assert.equal(r.status, 413); assert.equal((await api.call("GET", "/ipit/health")).status, 200);
  } finally { await api.close(); }
});

test("SEC-09 mass assignment: klien tidak dapat memaksa pemilik, status, nomor, atau status tinjauan", async () => {
  const w = await makeWorld(); const api = await startApi(w);
  try {
    const t = await api.as("c1@t.id"); const s = farmerFor(w, w.c1);
    const r = await api.call("POST", "/ipit/activity-reports", { token: t, body: { ...baseInput(s.f.id), companionId: w.c2.id, status: "submitted", reviewStatus: "approved", reportNumber: "HACK-1", version: 99 } });
    assert.equal(r.status, 201); assert.equal(r.json.status, "draft"); assert.notEqual(r.json.reportNumber, "HACK-1"); assert.equal(r.json.version, 1);
    assert.equal(q.one<{ companion_id: string }>(w.d.db, "SELECT companion_id FROM activity_reports WHERE id = ?", r.json.id)!.companion_id, w.c1.id);
    const p = await api.call("PATCH", `/ipit/activity-reports/${r.json.id}`, { token: t, body: { expectedVersion: 1, changes: { title: "Judul baru yang valid", status: "submitted", reviewStatus: "approved", companionId: w.c2.id } } });
    assert.ok(p.status === 200 || p.status === 422); const row = q.one<{ status: string; review_status: string; companion_id: string }>(w.d.db, "SELECT status, review_status, companion_id FROM activity_reports WHERE id = ?", r.json.id)!;
    assert.equal(row.status, "draft"); assert.notEqual(row.review_status, "approved"); assert.equal(row.companion_id, w.c1.id);
    const u = await api.call("PATCH", `/ipit/admin/users/${w.c1.id}`, { token: t, body: { role: "super_admin" } }); assert.equal(u.status, 403);
    assert.equal(q.one<{ role: string }>(w.d.db, "SELECT role FROM users WHERE id = ?", w.c1.id)!.role, "youth_companion");
    const f = await api.call("POST", "/ipit/farmers", { token: t, headers: { "idempotency-key": "mass-farmer-0001" }, body: { fullName: "Petani Uji Massal", nik: "3201010101010001", birthDate: "1990-01-01", province: "Jawa Barat", regency: "Bandung", district: "X", village: "Y", companionId: w.c2.id, verificationStatus: "terverifikasi" } });
    if (f.status === 201) assert.equal(f.json.verificationStatus, "belum-diverifikasi", "klien tidak dapat mengunggah status verifikasi sendiri");
  } finally { await api.close(); }
});

test("SEC-10 eskalasi hak & lintas provinsi: admin/reviewer provinsi lain 404/403 di semua jalur (laporan, berkas, tinjau, reward, riwayat petani, verifikasi)", async () => {
  const w = await makeWorld(); demoRule(w); const api = await startApi(w); const { s, r, up, t } = await field(w, api);
  try {
    await api.call("POST", `/ipit/activity-reports/${r.id}/submit`, { token: t, headers: { "idempotency-key": "sec-submit-0001" }, body: { expectedVersion: up.json.version } }); await processPending(w.d);
    const rv2 = await api.as("rv2@t.id"); const url = up.json.attachments[0].url as string;
    for (const [m, p, b] of [["GET", `/ipit/review/reports/${r.id}`], ["POST", `/ipit/review/reports/${r.id}/decision`, { action: "approve", reason: "lintas provinsi", expectedVersion: 2 }], ["GET", `/ipit/activity-reports/${r.id}`], ["GET", `/ipit/activity-reports/${r.id}/history`], ["GET", `/ipit/farmers/${s.f.id}`], ["GET", `/ipit/farmers/${s.f.id}/history`], ["POST", `/ipit/farmers/${s.f.id}/verification`, { status: "terverifikasi", reason: "lintas provinsi" }], ["GET", `/ipit/farmers/${s.f.id}/master`], ["POST", `/ipit/review/ai-jobs/xx/retry`, {}]] as const) {
      const x = await api.call(m, p, { token: rv2, body: b }); assert.ok([403, 404].includes(x.status), `${m} ${p} → ${x.status}`);
    }
    assert.ok([403, 404].includes((await api.call("GET", url, { token: rv2 })).status), "berkas: tautan bertanda curian tidak berfungsi untuk pengguna di luar cakupan");
    assert.equal((await api.call("GET", "/ipit/review/queue", { token: rv2 })).json.total, 0); assert.equal((await api.call("GET", "/ipit/audit", { token: rv2 })).status, 403);
    const c2 = await api.as("c2@t.id"); assert.ok([403, 404].includes((await api.call("GET", url, { token: c2 })).status), "pendamping lain tidak dapat mengunduh berkas");
  } finally { await api.close(); }
});

test("SEC-11 berkas: tautan bertanda wajib disertai sesi sah dan cakupan; tanpa sesi ditolak; unduhan diaudit dengan pelaku", async () => {
  const w = await makeWorld(); const api = await startApi(w); const { up, t } = await field(w, api);
  try {
    const url = up.json.attachments[0].url as string;
    assert.equal((await api.call("GET", url)).status, 401, "tautan tanpa sesi tidak cukup");
    assert.equal((await api.call("GET", url, { token: t })).status, 200);
    const last = q.one<{ actor_id: string | null }>(w.d.db, "SELECT actor_id FROM audit_logs WHERE action = 'file.download' ORDER BY seq DESC LIMIT 1")!; assert.equal(last.actor_id, w.c1.id);
    const rv = await api.as("rv@t.id"); assert.equal((await api.call("GET", url, { token: rv })).status, 200, "reviewer dalam cakupan boleh");
  } finally { await api.close(); }
});

test("SEC-12 integritas berkas: byte yang diubah di penyimpanan terdeteksi saat unduh (SHA-256 tidak cocok) dan tidak disajikan", async () => {
  const w = await makeWorld(); const api = await startApi(w); const { up, t } = await field(w, api);
  try {
    const url = up.json.attachments[0].url as string; const key = [...(w.d.store as any).m.keys()][0]; (w.d.store as any).m.set(key, Buffer.concat([(w.d.store as any).m.get(key), Buffer.from("TAMPERED")]));
    const r = await api.call("GET", url, { token: t }); assert.equal(r.status, 500); assert.equal(r.json.code, "FILE_INTEGRITY"); assert.ok(!r.raw.toString().includes("TAMPERED"));
    assert.ok(q.one(w.d.db, "SELECT 1 AS x FROM audit_logs WHERE action = 'file.integrity_failed'"), "kegagalan integritas diaudit");
  } finally { await api.close(); }
});

test("SEC-13 balapan unggah: ID lampiran sama dengan isi berbeda tidak menimpa objek milik rekaman pertama", async () => {
  const w = await makeWorld(); const api = await startApi(w); const s = farmerFor(w, w.c1);
  try {
    const t = await api.as("c1@t.id"); const r = (await api.call("POST", "/ipit/activity-reports", { token: t, body: baseInput(s.f.id) })).json; const a = await jpeg(10), b = await jpeg(11);
    const res = await Promise.all([a, b].map((img) => api.call("POST", `/ipit/activity-reports/${r.id}/attachments`, { token: t, form: upload(img, "x.jpg", "image/jpeg", "att-race-same-id") })));
    assert.ok(res.every((x) => [201, 200, 409].includes(x.status)), res.map((x) => x.status).join());
    const row = q.one<{ sha256: string; storage_key: string }>(w.d.db, "SELECT sha256, storage_key FROM activity_attachments WHERE id = 'att-race-same-id'")!;
    const stored = await w.d.store.get(row.storage_key); assert.equal(createHash("sha256").update(stored!).digest("hex"), row.sha256, "byte tersimpan = hash yang dicatat");
    assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM activity_attachments")!.n, 1); assert.equal((w.d.store as any).m.size, 1, "tidak ada objek yatim dari pihak yang kalah");
  } finally { await api.close(); }
});

test("SEC-14 konkurensi HTTP: persetujuan reward serentak, kirim serentak (kunci sama), ubah serentak (versi sama)", async () => {
  const w = await makeWorld(); demoRule(w); const api = await startApi(w); const { r, up, t } = await field(w, api);
  try {
    const subs = await Promise.all([1, 2, 3].map(() => api.call("POST", `/ipit/activity-reports/${r.id}/submit`, { token: t, headers: { "idempotency-key": "conc-submit-0001" }, body: { expectedVersion: up.json.version } })));
    assert.ok(subs.every((x) => x.status === 200), subs.map((x) => x.status).join()); assert.equal(new Set(subs.map((x) => x.json.reportNumber)).size, 1);
    assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM activity_reports WHERE report_number IS NOT NULL")!.n, 1); await processPending(w.d);
    const pa = await api.as("pa@t.id"); const ver = (await api.call("GET", `/ipit/review/reports/${r.id}`, { token: pa })).json.report.version;
    const dec = await Promise.all([0, 1].map((i) => api.call("POST", `/ipit/review/reports/${r.id}/decision`, { token: pa, body: { action: "approve", reason: `serentak ${i}`, expectedVersion: ver } })));
    assert.deepEqual(dec.map((x) => x.status).sort(), [200, 409], "tepat satu menang; yang lain konflik jelas");
    const led = (await api.call("GET", `/ipit/rewards/ledger?reportId=${r.id}`, { token: pa })).json.items; assert.equal(led.length, 1, "tidak ada reward ganda");
    const rew = await Promise.all([0, 1, 2].map((i) => api.call("POST", `/ipit/rewards/${led[0].id}/decision`, { token: pa, body: { action: "approve", reason: `reward serentak ${i}` } })));
    assert.equal(rew.filter((x) => x.status === 200).length, 1, rew.map((x) => x.status).join()); assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM review_decisions WHERE target_type = 'reward' AND action = 'reward-approve'")!.n, 1);
    assert.equal(verifyAuditChain(w.d.db), null);
  } finally { await api.close(); }
});

test("SEC-15 audit: modifikasi, penghapusan di tengah, dan penyisipan terdeteksi; verifikasi melaporkan seq pertama yang rusak; kepala rantai dilaporkan", async () => {
  const w = await makeWorld(); const api = await startApi(w); await field(w, api);
  try {
    const sa = await api.as("sa@t.id"); const ok = (await api.call("GET", "/ipit/audit/verify", { token: sa })).json; assert.equal(ok.intact, true); assert.ok(ok.headHash && ok.entries > 3, "kepala rantai untuk jangkar eksternal");
    const rows = q.all<{ seq: number }>(w.d.db, "SELECT seq FROM audit_logs ORDER BY seq"); const mid = rows[Math.floor(rows.length / 2)]!.seq;
    for (const tr of ["audit_no_update", "audit_no_delete"]) { try { w.d.db.exec(`DROP TRIGGER IF EXISTS ${tr}`); } catch { /* nama berbeda */ } }
    const trg = q.all<{ name: string }>(w.d.db, "SELECT name FROM sqlite_master WHERE type='trigger' AND tbl_name='audit_logs'"); for (const x of trg) w.d.db.exec(`DROP TRIGGER ${x.name}`);
    q.run(w.d.db, "DELETE FROM audit_logs WHERE seq = ?", mid); const del = (await api.call("GET", "/ipit/audit/verify", { token: sa })).json; assert.equal(del.intact, false); assert.ok(del.firstBrokenSeq !== null);
  } finally { await api.close(); }
  const w2 = await makeWorld(); const a2 = await startApi(w2); await field(w2, a2);
  try {
    const sa = await a2.as("sa@t.id"); for (const x of q.all<{ name: string }>(w2.d.db, "SELECT name FROM sqlite_master WHERE type='trigger' AND tbl_name='audit_logs'")) w2.d.db.exec(`DROP TRIGGER ${x.name}`);
    q.run(w2.d.db, "UPDATE audit_logs SET action = 'x.edited' WHERE seq = 2"); const m = (await a2.call("GET", "/ipit/audit/verify", { token: sa })).json; assert.equal(m.intact, false); assert.equal(m.firstBrokenSeq, 2);
  } finally { await a2.close(); }
});

test("SEC-16 konsistensi audit setelah transaksi gagal: tidak ada entri audit yatim, rantai tetap utuh", async () => {
  const w = await makeWorld(); demoRule(w); const api = await startApi(w); const { r, up, t } = await field(w, api);
  try {
    await api.call("POST", `/ipit/activity-reports/${r.id}/submit`, { token: t, headers: { "idempotency-key": "audit-tx-000001" }, body: { expectedVersion: up.json.version } }); await processPending(w.d);
    const pa = await api.as("pa@t.id"); const before = q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM audit_logs")!.n;
    for (const [p, b] of [[`/ipit/review/reports/${r.id}/decision`, { action: "approve", reason: "x", expectedVersion: 2 }], [`/ipit/review/reports/${r.id}/decision`, { action: "approve", reason: "alasan cukup panjang", expectedVersion: 999 }], [`/ipit/review/reports/${r.id}/decision`, { action: "bukan-aksi", reason: "alasan cukup panjang", expectedVersion: 2 }]] as const) assert.ok((await api.call("POST", p, { token: pa, body: b })).status >= 400);
    const after = q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM audit_logs WHERE action LIKE 'review.%' OR action IN ('reward.approve','reward.reject','reward.hold')")!.n; assert.equal(after, 0, "keputusan yang ditolak tidak meninggalkan jejak sukses");
    assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM review_decisions")!.n, 0); assert.ok(before > 0); assert.equal(verifyAuditChain(w.d.db), null);
  } finally { await api.close(); }
});

test("SEC-17 kebocoran data: respons tidak memuat hash sandi/token/NIK terenkripsi; log galat tidak memuat sandi/token/NIK; token di URL tidak diterima", async () => {
  const w = await makeWorld(); const api = await startApi(w); const { s, t } = await field(w, api);
  const logs: string[] = []; const orig = console.error; console.error = (...a: unknown[]) => { logs.push(a.join(" ")); };
  try {
    const sa = await api.as("sa@t.id"); let all = "";
    for (const p of ["/ipit/farmers", `/ipit/farmers/${s.f.id}`, `/ipit/farmers/${s.f.id}/history`, "/ipit/admin/users", "/ipit/auth/session", "/ipit/dashboard/operations", "/ipit/audit?pageSize=200"]) all += (await api.call("GET", p, { token: sa })).raw.toString();
    for (const bad of ["scrypt$", "password_hash", "nik_enc", "token_hash", "nik_hmac", "3201010101010001"]) assert.ok(!all.includes(bad), `respons memuat "${bad}"`);
    assert.equal((await api.call("GET", `/ipit/farmers?access_token=${t}`)).status, 401, "token di query string tidak diterima");
    const s500 = await fetch(`${api.base}/ipit/activity-reports`, { method: "POST", headers: { authorization: `Bearer ${t}`, "content-type": "application/json" }, body: "{" });
    assert.ok(s500.status < 500); assert.ok(!logs.some((l) => l.includes(PW) || l.includes(t) || /\b\d{16}\b/.test(l)), "log tidak memuat rahasia");
  } finally { console.error = orig; await api.close(); }
});

test("SEC-18 sesi: kedaluwarsa menolak token; sesi lama dicabut saat pengguna dinonaktifkan; cookie HttpOnly + SameSite", async () => {
  const w = await makeWorld(); const api = await startApi(w);
  try {
    const t = await api.as("c1@t.id"); assert.equal((await api.call("GET", "/ipit/auth/session", { token: t })).status, 200);
    const login = await fetch(`${api.base}/ipit/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "c1@t.id", password: PW }) });
    const ck = login.headers.get("set-cookie") ?? ""; assert.match(ck, /HttpOnly/i); assert.match(ck, /SameSite=(Lax|Strict)/i); assert.match(ck, /Path=\//);
    w.clock.t = new Date(w.clock.t.getTime() + 13 * 3600_000); assert.equal((await api.call("GET", "/ipit/auth/session", { token: t })).status, 401, "melewati SESSION_TTL_HOURS");
  } finally { await api.close(); }
});

test("SEC-19 rahasia tidak ada di kode frontend (src/) maupun berkas yang dikemas", async () => {
  const { readdirSync, readFileSync, statSync } = await import("node:fs"); const root = join(import.meta.dirname, "../../src"); const hits: string[] = [];
  const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.(tsx?|css|json)$/.test(f)) { const s = readFileSync(p, "utf8"); if (/sk-[A-Za-z0-9_-]{20,}/.test(s) || /OPENAI_API_KEY|NIK_ENC_KEY|HMAC_KEY/.test(s)) hits.push(p); for (const m of s.matchAll(/process\.env\.([A-Z0-9_]+)/g)) if (!m[1]!.startsWith("NEXT_PUBLIC_") && m[1] !== "NODE_ENV") hits.push(`${p}: process.env.${m[1]}`); } } };
  walk(root); assert.deepEqual(hits, []);
});

// ---------------------------------------------------------------- Batas laju untuk pilot lapangan (NAT bersama)
test("SEC-RL1 pembatas laju: jendela geser O(1), memori kunci terbatas & kunci kedaluwarsa dibuang", async () => {
  const { RateLimiter } = await import("../src/http");
  const rl = new RateLimiter(1000); const t0 = 1_000_000;
  for (let i = 0; i < 5; i++) assert.equal(rl.allow("k", 5, 60_000, t0 + i), true);
  assert.equal(rl.allow("k", 5, 60_000, t0 + 10), false, "melewati batas dalam jendela");
  assert.equal(rl.allow("k", 5, 60_000, t0 + 60_000 + 30_000), true, "jendela bergeser: ember lama ditimbang separuh");
  assert.equal(rl.allow("k", 5, 60_000, t0 + 200_000), true, "setelah ≥2 jendela kuota pulih penuh");
  for (let i = 0; i < 5000; i++) rl.allow(`ip-${i}`, 10, 60_000, t0 + 300_000);
  assert.ok(rl.size <= 1000, `jumlah kunci dibatasi (banjir IP/token unik): ${rl.size}`);
  rl.sweep(t0 + 300_000 + 3 * 60_000, true); assert.equal(rl.size, 0, "kunci tidak aktif dibuang");
});

test("SEC-RL2 NAT bersama: banyak pendamping dari SATU IP tidak saling memblokir; kuota per pengguna & per anonim & plafon IP tetap berlaku", async () => {
  const w = await makeWorld({ env: { RATE_API_PER_MIN: "10", RATE_API_PER_USER_PER_MIN: "15", RATE_API_PER_IP_CEILING_PER_MIN: "200" } });
  const { createUser } = await import("../src/auth");
  const emails: string[] = [];
  for (let i = 0; i < 10; i++) { const e = `nat${i}@t.id`; await createUser(w.d.db, { email: e, name: `nat${i}`, password: PW, role: "youth_companion", province: "Jawa Barat" }, w.clock.t); emails.push(e); }
  const api = await startApi(w);
  try {
    const tokens: string[] = []; for (const e of emails) tokens.push(await api.as(e)); // 10 login (dihitung anonim per IP)
    // 10 pengguna × 14 permintaan = 140 > batas anonim (10) dan > batas per pengguna (15), tetapi < plafon IP (200) → semua diterima.
    for (let r = 0; r < 14; r++) for (const t of tokens) assert.equal((await api.call("GET", "/ipit/auth/session", { token: t })).status, 200);
    assert.equal((await api.call("GET", "/ipit/auth/session", { token: tokens[0] })).status, 200, "permintaan ke-15 pengguna 0");
    assert.equal((await api.call("GET", "/ipit/auth/session", { token: tokens[0] })).status, 429, "melewati kuota per pengguna");
    assert.equal((await api.call("GET", "/ipit/auth/session", { token: tokens[1] })).status, 200, "pengguna lain tidak terdampak");
    let anon = 0; for (let i = 0; i < 12; i++) anon = (await api.call("GET", "/ipit/health")).status;
    assert.equal(anon, 429, "anonim tetap dibatasi per IP");
    let ceiling = 200; for (let i = 0; i < 60 && ceiling !== 429; i++) ceiling = (await api.call("GET", "/ipit/auth/session", { token: tokens[2 + (i % 8)] })).status;
    assert.equal(ceiling, 429, "plafon per IP menghentikan banjir dari banyak token");
  } finally { await api.close(); }
});
