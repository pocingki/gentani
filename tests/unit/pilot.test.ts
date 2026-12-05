import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { PILOT_STATUSES, STATUS_TONE, evidenceErrors, localToUtcIso, type EvidenceInput } from "../../src/features/ipit/pilot/types";
import { createPilotService } from "../../src/services/ipit/pilot/pilot.service";
import { canAccessRoute, crumbsFor, findNavItem, navFor } from "../../src/content/dashboard-nav";

const base: EvidenceInput = { testId: "D4", environment: "field", target: "HP-01", operator: "Penguji", executedAt: "2026-12-04T01:00:00.000Z", actual: "Akurasi median 8 m (5/5).", result: "PASS", appVersion: "rc1", attachments: [], references: [] };

test("PILOT-FE status: 7 status sesuai spesifikasi, masing-masing punya warna; hanya PASS bernada sukses", () => {
  assert.deepEqual(PILOT_STATUSES, ["NOT STARTED", "BLOCKED", "READY", "IN PROGRESS", "PASS", "FAIL", "NOT VERIFIED"]);
  for (const s of PILOT_STATUSES) assert.ok(STATUS_TONE[s]); assert.deepEqual(PILOT_STATUSES.filter((s) => STATUS_TONE[s] === "success"), ["PASS"]);
});

test("PILOT-FE validasi evidence: perangkat/autentikator wajib untuk PASS; alasan wajib FAIL/BLOCKED; waktu dikirim UTC", () => {
  assert.deepEqual(evidenceErrors({ ...base, device: { model: "SM-A145F", os: "Android 14", browser: "Chrome" } }, { envs: ["field"], minEvidence: 1, device: true, roles: [] }), {});
  assert.ok(evidenceErrors(base, { envs: ["field"], minEvidence: 1, device: true, roles: [] }).device);
  assert.ok(evidenceErrors({ ...base, result: "BLOCKED" }, { envs: ["field"], minEvidence: 1, roles: [] }).reason);
  assert.ok(evidenceErrors({ ...base, testId: "RA-02" }, { envs: ["staging"], minEvidence: 1, authenticator: true, roles: [] }).authenticator);
  assert.ok(evidenceErrors({ ...base, appVersion: "" }, { envs: ["field"], minEvidence: 1, roles: [] }).appVersion);
  assert.match(localToUtcIso("2026-12-04T08:30")!, /Z$/); assert.equal(localToUtcIso(""), null);
});

test("PILOT-FE layanan: tanpa backend → unconfigured (tidak ada mode demo/palsu); jalur API sesuai backend", async () => {
  const s = createPilotService("");
  for (const r of [await s.workflow(), await s.test("S-01"), await s.record(base), await s.review("x", "accept", ""), await s.signoff("sop", "approve", "catatan cukup panjang", { password: "x", otp: "123456" }), await s.reportMarkdown()]) assert.equal(r.kind, "unconfigured");
  const calls: { url: string; init: RequestInit }[] = []; const orig = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: RequestInit) => { calls.push({ url, init }); return new Response(JSON.stringify({ ok: 1 }), { status: 200, headers: { "content-type": "application/json" } }); }) as typeof fetch;
  try {
    const api = createPilotService("https://api.contoh.invalid");
    await api.workflow(); await api.test("RA-01"); await api.record(base); await api.review("e1", "reject", "alasan"); await api.signoff("sop", "approve", "catatan", { password: "p", otp: "123456" });
    assert.deepEqual(calls.map((c) => `${c.init.method ?? "GET"} ${c.url.replace("https://api.contoh.invalid", "")}`), ["GET /ipit/pilot/workflow", "GET /ipit/pilot/tests/RA-01", "POST /ipit/pilot/evidence", "POST /ipit/pilot/evidence/e1/review", "POST /ipit/pilot/signoffs"]);
    assert.equal((calls[2]!.init.headers as Record<string, string>)["X-IPIT-CSRF"], "1");
  } finally { globalThis.fetch = orig; }
});

test("PILOT-FE UI: menu & breadcrumb; halaman ada; UI tidak menetapkan status sendiri dan tidak menyimpan kata sandi/OTP", () => {
  // Pilot Terkendali: HANYA Super Admin (menu & akses halaman); server juga menolak peran lain (403).
  const href = "/ipit/dashboard/pilot";
  assert.equal(findNavItem(href, "super_admin")?.group.id, "kesiapan");
  for (const r of ["youth_companion", "reviewer", "provincial_admin"]) {
    assert.ok(!navFor(r).flatMap((g) => g.items).some((i) => i.href === href), r);
    for (const p of [href, `${href}/S-01`]) assert.equal(canAccessRoute(p, r), false, `${r} ${p}`);
  }
  assert.equal(canAccessRoute(`${href}/S-01`, "super_admin"), true);
  assert.deepEqual(crumbsFor("/ipit/dashboard/pilot/S-01").map((c) => c.label), ["Pilot Terkendali", "S-01"]);
  assert.ok(existsSync("src/app/ipit/dashboard/pilot/page.tsx") && existsSync("src/app/ipit/dashboard/pilot/[id]/page.tsx"));
  const src = ["PilotWorkflow", "PilotTestDetail", "shared"].map((f) => readFileSync(`src/components/dashboard/pilot/${f}.tsx`, "utf8")).join("\n");
  assert.ok(!/localStorage|sessionStorage|console\.log/.test(src));
  assert.ok(!/status:\s*"PASS"|setStatus\(/.test(src), "status hanya dari server");
});
