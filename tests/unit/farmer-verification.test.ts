import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { canAssignCompanion, canVerifyFarmer, verificationActions, verificationExplainer } from "../../src/features/ipit/farmers/verification";

test("verifikasi petani: peran verifikator sama dengan izin server farmer:verify; penugasan = farmer:assign", () => {
  const auth = readFileSync("backend/src/auth.ts", "utf8");
  const roles = (perm: string) => JSON.parse(new RegExp(String.raw`"${perm}": (\[[^\]]*\])`).exec(auth)![1]!) as string[];
  for (const r of ["super_admin", "provincial_admin", "youth_companion", "reviewer"]) {
    assert.equal(canVerifyFarmer(r), roles("farmer:verify").includes(r), `verify ${r}`);
    assert.equal(canAssignCompanion(r), roles("farmer:assign").includes(r), `assign ${r}`);
  }
  assert.equal(canVerifyFarmer(undefined), false);
});

test("verifikasi petani: tiap status punya jalan keluar; nilai sesuai backend VERIFY", () => {
  const back = readFileSync("backend/src/farmers.ts", "utf8");
  const VERIFY = JSON.parse(/const VERIFY = (\[[^\]]*\])/.exec(back)![1]!) as string[];
  assert.deepEqual(verificationActions("diajukan").map((a) => a.status), ["terverifikasi", "ditolak"]);
  assert.deepEqual(verificationActions("disetujui").map((a) => a.status), ["belum-diverifikasi", "ditolak"]);
  assert.deepEqual(verificationActions("ditolak").map((a) => a.status), ["terverifikasi", "belum-diverifikasi"]);
  for (const s of ["diajukan", "disetujui", "ditolak"] as const) {
    for (const a of verificationActions(s)) assert.ok(VERIFY.includes(a.status), a.status);
    assert.ok(verificationExplainer(s).length > 10);
  }
  assert.match(verificationExplainer("diajukan"), /Admin Provinsi, Super Admin, atau Reviewer/);
});

test("detail petani memasang panel verifikasi & form penugasan; layanan memanggil endpoint yang dilayani backend", () => {
  const detail = readFileSync("src/components/dashboard/farmers/FarmerDetail.tsx", "utf8");
  assert.match(detail, /<FarmerVerificationPanel f=\{f\}/);
  assert.match(detail, /<AssignCompanionForm f=\{f\}/);
  const svc = readFileSync("src/services/ipit/farmers/farmer.service.ts", "utf8");
  const app = readFileSync("backend/src/app.ts", "utf8");
  assert.match(svc, /\/verification`, \{ method: "POST"/);
  assert.match(app, /r\.post\("\/ipit\/farmers\/:id\/verification"/);
  assert.match(app, /r\.post\("\/ipit\/farmers\/:id\/assignments"/);
});
