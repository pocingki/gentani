// Dasbor & data per peran (Super Admin / Admin Provinsi / Pemuda Pendamping) lewat HTTP nyata.
// Membuktikan: peran & wilayah diambil dari sesi server; parameter/query/badan dari klien tidak dapat memperluas cakupan.
// Data pada tes ini adalah fixture uji (akun @t.id, petani sintetis) — bukan data operasional.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createUser } from "../src/auth";
import { makeWorld, farmerFor, PW } from "./helpers";
import { startApi } from "./http-helper";

async function world() {
  const w = await makeWorld();
  // Wilayah kedua: Admin Provinsi + pendamping Jawa Timur dengan petani sendiri
  await createUser(w.d.db, { email: "pa-jt@t.id", name: "Admin Jatim", password: PW, role: "provincial_admin", province: "Jawa Timur" }, w.clock.t);
  const c3 = await createUser(w.d.db, { email: "c3@t.id", name: "Pendamping Jatim", password: PW, role: "youth_companion", province: "Jawa Timur" }, w.clock.t);
  await createUser(w.d.db, { email: "pa-null@t.id", name: "Admin Tanpa Provinsi", password: PW, role: "provincial_admin", province: null }, w.clock.t);
  const jb = farmerFor(w, w.c1, 1, "Jawa Barat");
  farmerFor(w, w.c2, 2, "Jawa Barat");
  const jt = farmerFor(w, c3, 3, "Jawa Timur");
  const api = await startApi(w);
  const get = async (email: string, path: string, headers?: Record<string, string>) => api.call("GET", path, { token: await api.as(email), headers });
  return { w, api, get, jb, jt, c3 };
}

test("ROLE-NATIONAL: hanya Super Admin; memuat semua provinsi; peran lain 403 walau memalsukan parameter/header", async () => {
  const x = await world();
  try {
    const r = await x.get("sa@t.id", "/ipit/dashboard/national"); assert.equal(r.status, 200);
    assert.equal(r.json.scope, "national"); assert.equal(r.json.totals.farmers, 3);
    const prov = Object.fromEntries(r.json.byProvince.map((p: { province: string; farmers: number; provincialAdmins: number }) => [p.province, p]));
    assert.equal(prov["Jawa Barat"].farmers, 2); assert.equal(prov["Jawa Timur"].farmers, 1); assert.equal(prov["Jawa Timur"].provincialAdmins, 1);
    for (const e of ["pa@t.id", "c1@t.id", "rv@t.id"]) {
      assert.equal((await x.get(e, "/ipit/dashboard/national")).status, 403, e);
      assert.equal((await x.get(e, "/ipit/dashboard/national?role=super_admin", { "x-ipit-role": "super_admin" })).status, 403, `${e} memalsukan peran`);
    }
  } finally { await x.api.close(); }
});

test("ROLE-NATIONAL-MAP: peta nasional hanya Super Admin; hanya lahan terverifikasi berpoligon; tanpa identitas petani", async () => {
  const x = await world();
  try {
    const ring = [[107.6, -6.9], [107.601, -6.9], [107.601, -6.899], [107.6, -6.899], [107.6, -6.9]];
    const g = JSON.stringify({ type: "Polygon", coordinates: [ring] });
    // fixture uji: satu lahan terverifikasi, satu poligon belum diverifikasi, satu tanpa poligon
    x.w.d.db.prepare("UPDATE lands SET geometry_json = ?, verification_status = 'terverifikasi', status = 'terverifikasi', land_code = 'LHN-2026-000001', verification_at = '2026-11-01T00:00:00Z' WHERE id = ?").run(g, x.jb.land.id);
    x.w.d.db.prepare("UPDATE lands SET geometry_json = ?, verification_status = 'menunggu', status = 'menunggu-verifikasi' WHERE id = ?").run(g, x.jt.land.id);
    const r = await x.get("sa@t.id", "/ipit/dashboard/national/lands"); assert.equal(r.status, 200);
    assert.equal(r.json.total, 1); assert.equal(r.json.truncated, false);
    const it = r.json.items[0];
    assert.equal(it.id, x.jb.land.id); assert.equal(it.landId, "LHN-2026-000001"); assert.equal(it.geometry.type, "Polygon"); assert.equal(it.centroid.length, 2);
    const raw = JSON.stringify(r.json);
    assert.ok(!raw.includes("Petani Uji") && !raw.includes("320100000000"), "tanpa nama/NIK petani");
    assert.equal(it.farmerId, undefined);
    for (const e of ["pa@t.id", "c1@t.id", "rv@t.id"]) assert.equal((await x.get(e, "/ipit/dashboard/national/lands")).status, 403, e);
  } finally { await x.api.close(); }
});

test("ROLE-PROVINCE: Admin Provinsi hanya provinsinya; provinsi lain → 403; tanpa provinsi → 403; Super Admin wajib memilih", async () => {
  const x = await world();
  try {
    const own = await x.get("pa@t.id", "/ipit/dashboard/province"); assert.equal(own.status, 200);
    assert.equal(own.json.province, "Jawa Barat"); assert.equal(own.json.stats.farmers, 2);
    assert.deepEqual(own.json.companions.map((c: { name: string }) => c.name).sort(), ["c1", "c2"], "tanpa pendamping Jawa Timur");
    assert.equal((await x.get("pa@t.id", "/ipit/dashboard/province?province=Jawa%20Timur")).status, 403, "lintas provinsi");
    assert.equal((await x.get("pa@t.id", "/ipit/dashboard/province?province=Jawa%20Barat")).status, 200);
    const jt = await x.get("pa-jt@t.id", "/ipit/dashboard/province"); assert.equal(jt.json.province, "Jawa Timur"); assert.equal(jt.json.stats.farmers, 1);
    assert.equal((await x.get("pa-null@t.id", "/ipit/dashboard/province")).status, 403);
    assert.equal((await x.get("sa@t.id", "/ipit/dashboard/province")).status, 403, "Super Admin wajib memilih provinsi");
    assert.equal((await x.get("sa@t.id", "/ipit/dashboard/province?province=Jawa%20Timur")).json.stats.farmers, 1);
    for (const e of ["c1@t.id", "rv@t.id"]) assert.equal((await x.get(e, "/ipit/dashboard/province?province=Jawa%20Barat")).status, 403, e);
  } finally { await x.api.close(); }
});

test("ROLE-COMPANIONS: daftar pendamping per wilayah; tanpa email; lintas provinsi 403; pendamping/reviewer 403", async () => {
  const x = await world();
  try {
    const pa = await x.get("pa@t.id", "/ipit/companions"); assert.equal(pa.status, 200);
    assert.deepEqual(pa.json.items.map((c: { name: string }) => c.name).sort(), ["c1", "c2"]);
    assert.ok(!JSON.stringify(pa.json).includes("@t.id"), "tanpa email");
    assert.equal(pa.json.items.find((c: { name: string }) => c.name === "c1").activeFarmers, 1);
    assert.equal((await x.get("pa@t.id", "/ipit/companions?province=Jawa%20Timur")).status, 403);
    const sa = await x.get("sa@t.id", "/ipit/companions"); assert.equal(sa.json.items.length, 3);
    assert.deepEqual((await x.get("sa@t.id", "/ipit/companions?province=Jawa%20Timur")).json.items.map((c: { name: string }) => c.name), ["Pendamping Jatim"]);
    for (const e of ["c1@t.id", "rv@t.id"]) assert.equal((await x.get(e, "/ipit/companions")).status, 403, e);
  } finally { await x.api.close(); }
});

test("ROLE-FIELD: pendamping hanya petani dampingannya; petani pendamping lain tidak terlihat (dasbor & detail 404); peran lain 403", async () => {
  const x = await world();
  try {
    const f = await x.get("c1@t.id", "/ipit/dashboard/field"); assert.equal(f.status, 200);
    assert.equal(f.json.scope, "field"); assert.equal(f.json.farmers, 1); assert.equal(f.json.lands, 1); assert.equal(f.json.businessUnits, 1); assert.equal(f.json.commodities, 1);
    assert.ok(f.json.landsToSurvey.every((l: { farmerName: string }) => l.farmerName === "Petani Uji 1"), "hanya lahan dampingan sendiri");
    // akses langsung ke petani yang bukan dampingannya (wilayah sama & lain) → 404, tidak membocorkan keberadaan
    assert.equal((await x.get("c1@t.id", `/ipit/farmers/${x.jt.f.id}`)).status, 404);
    const c2Farmer = (await x.get("c2@t.id", "/ipit/farmers")).json.items[0].id;
    assert.equal((await x.get("c1@t.id", `/ipit/farmers/${c2Farmer}`)).status, 404);
    assert.equal((await x.get("c1@t.id", `/ipit/farmers/${x.jb.f.id}`)).status, 200);
    // daftar petani admin provinsi tidak memuat provinsi lain
    const paList = (await x.get("pa@t.id", "/ipit/farmers")).json.items.map((i: { id: string }) => i.id);
    assert.ok(!paList.includes(x.jt.f.id)); assert.equal((await x.get("pa@t.id", `/ipit/farmers/${x.jt.f.id}`)).status, 404);
    for (const e of ["sa@t.id", "pa@t.id", "rv@t.id"]) assert.equal((await x.get(e, "/ipit/dashboard/field")).status, 403, e);
  } finally { await x.api.close(); }
});

test("ROLE-ESCALATION: Admin Provinsi & pendamping tidak dapat memakai fitur Super Admin (akun, audit, pilot, NIK) lewat API langsung", async () => {
  const x = await world();
  try {
    const sa = [["GET", "/ipit/admin/users"], ["GET", "/ipit/audit"], ["GET", "/ipit/pilot/workflow"], ["GET", "/ipit/pilot/integrity"], ["GET", "/ipit/dashboard/national"]] as const;
    for (const e of ["pa@t.id", "c1@t.id"]) for (const [, p] of sa) assert.equal((await x.get(e, p)).status, 403, `${e} ${p}`);
    // membuat akun / menaikkan peran sendiri ditolak
    const tok = await x.api.as("pa@t.id");
    assert.equal((await x.api.call("POST", "/ipit/admin/users", { token: tok, body: { email: "baru@t.id", name: "Baru", password: "Sandi-Kuat-123!", role: "super_admin" } })).status, 403);
    // pendamping tidak dapat mengakses fitur Admin Provinsi
    const c1 = await x.api.as("c1@t.id");
    for (const p of ["/ipit/registrations", "/ipit/review/queue", "/ipit/companions", "/ipit/dashboard/operations"]) assert.equal((await x.api.call("GET", p, { token: c1 })).status, 403, p);
    assert.equal((await x.api.call("POST", `/ipit/farmers/${x.jb.f.id}/assignments`, { token: c1, body: { companionId: x.c3.id, reason: "uji eskalasi" } })).status, 403);
  } finally { await x.api.close(); }
});
