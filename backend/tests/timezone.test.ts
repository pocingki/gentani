// Aturan tanggal input = kalender WIB (UTC+7) di server, API, dan DB. Enam titik waktu wajib.
// Domain (createReport, persetujuan petani) + API HTTP nyata + nilai yang tersimpan di DB.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeWorld, baseInput, q } from "./helpers";
import { startApi } from "./http-helper";
import { createFarmer } from "../src/farmers";
import * as A from "../src/activity";
import { todayIso } from "@/lib/field-date";

const CASES: [string, string, string][] = [
  ["00:00 WIB", "2026-12-03T17:00:00Z", "2026-12-04"], ["06:59 WIB", "2026-12-03T23:59:00Z", "2026-12-04"], ["07:00 WIB", "2026-12-04T00:00:00Z", "2026-12-04"],
  ["21:59 WIB", "2026-12-04T14:59:00Z", "2026-12-04"], ["22:00 WIB", "2026-12-04T15:00:00Z", "2026-12-04"], ["23:59 WIB", "2026-12-04T16:59:00Z", "2026-12-04"],
];
const next = (d: string) => new Date(Date.parse(d + "T00:00:00Z") + 86_400_000).toISOString().slice(0, 10);
const consents = (on: string) => ["data_collection", "ai_processing"].map((purpose) => ({ purpose, status: "granted", method: "tertulis", noticeVersion: "draft-0.1", givenOn: on }));
const fieldErr = (fn: () => unknown, key: RegExp) => { try { fn(); return false; } catch (e) { return Object.keys((e as { fieldErrors?: Record<string, string> }).fieldErrors ?? {}).some((k) => key.test(k)); } };

test("TZ-WIB domain: enam titik waktu — persetujuan & laporan bertanggal hari ini WIB diterima, esok ditolak", async () => {
  let n = 0;
  for (const [label, utc, wib] of CASES) {
    const w = await makeWorld(); w.clock.t = new Date(utc); n++;
    assert.equal(todayIso(w.clock.t), wib, label);
    const f = createFarmer(w.d, w.c1, { fullName: `Petani ${n}`, nik: `32017777000000${String(n).padStart(2, "0")}`, provinceName: "Jawa Barat", regencyName: "Bandung", birthDate: "1980-01-01", consents: consents(wib) });
    assert.ok(f.id, `${label}: persetujuan hari ini`);
    assert.ok(fieldErr(() => createFarmer(w.d, w.c1, { fullName: `Esok ${n}`, nik: `32018888000000${String(n).padStart(2, "0")}`, provinceName: "Jawa Barat", regencyName: "Bandung", birthDate: "1980-01-01", consents: consents(next(wib)) }), /givenOn$/), `${label}: persetujuan esok ditolak`);
    const r = A.createReport(w.d, w.c1, baseInput(f.id, { date: wib })); assert.ok(r.id, `${label}: laporan hari ini`);
    assert.ok(fieldErr(() => A.createReport(w.d, w.c1, baseInput(f.id, { date: next(wib) })), /^date$/), `${label}: laporan esok ditolak`);
    assert.equal(q.one<{ date: string }>(w.d.db, "SELECT date FROM activity_reports WHERE id = ?", r.id)!.date, wib, `${label}: DB menyimpan tanggal kalender apa adanya`);
  }
});

test("TZ-WIB API HTTP: 06:59 WIB & 22:00 WIB — POST laporan tanggal hari ini 201, esok 422", async () => {
  for (const [label, utc, wib] of [CASES[1]!, CASES[4]!]) {
    const w = await makeWorld(); w.clock.t = new Date(utc);
    const f = createFarmer(w.d, w.c1, { fullName: "Petani API", nik: "3201999900000001", provinceName: "Jawa Barat", regencyName: "Bandung", birthDate: "1980-01-01", consents: consents(wib) });
    const api = await startApi(w);
    try {
      const t = await api.as("c1@t.id");
      const ok = await api.call("POST", "/ipit/activity-reports", { token: t, body: baseInput(f.id, { date: wib }) });
      assert.equal(ok.status, 201, `${label}: ${JSON.stringify(ok.json)}`); assert.equal(ok.json.date, wib);
      const bad = await api.call("POST", "/ipit/activity-reports", { token: t, body: baseInput(f.id, { date: next(wib) }) });
      assert.equal(bad.status, 422, label); assert.ok(bad.json.fieldErrors?.date);
    } finally { await api.close(); }
  }
});
