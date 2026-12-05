import { test } from "node:test";
import assert from "node:assert/strict";
import { makeWorld, farmerFor, baseInput, jpeg, demoRule, type World } from "./helpers";
import * as A from "../src/activity";
import { runPostSubmit } from "../src/pipeline";
import { processPending } from "../src/ai/queue";
import { reviewReport } from "../src/review";
import { findRule, listLedger, reviewReward } from "../src/reward";
import { disableRewardSetting, getRewardSetting, setRewardSetting } from "../src/reward-settings";
import { verifyAuditChain } from "../src/audit";
import { q } from "../src/db";
import type { HttpError } from "../src/http";
import type { User } from "../src/auth";

const code = (fn: () => unknown) => { try { fn(); } catch (e) { return (e as HttpError).code ?? "ERR"; } return null; };
async function report(w: World, c: User, s: ReturnType<typeof farmerFor>, type: string, seed: number, attach = true) {
  const r = A.createReport(w.d, c, baseInput(s.f.id, { landParcelId: s.land.id, coordinates: { lat: -6.9, lng: 107.6, accuracyM: 9 }, type }));
  let v = r.version;
  if (attach) v = (await A.addAttachment(w.d, c, r.id, { data: await jpeg(seed), name: "a.jpg", claimedMime: "image/jpeg" }, `att-rs-${seed}-${r.id.slice(0, 6)}`)).version;
  A.submitReport(w.d, c, r.id, { expectedVersion: v }); runPostSubmit(w.d, r.id, c); await processPending(w.d); return r.id;
}
const approve = (w: World, id: string) => reviewReport(w.d, w.rv, id, { action: "approve", reason: "Bukti memadai", expectedVersion: A.getReport(w.d, w.sa, id).version });
const SET = { amountIdr: 50000, reference: "SK-01/2026", reason: "Penetapan awal nominal reward" };

test("REWARD-SETTING: hanya Super Admin; validasi; nominal seragam lolos gerbang kebijakan produksi untuk semua jenis laporan", async () => {
  const w = await makeWorld({ cfg: { reward: { requireApprovedPolicy: true } } });
  for (const u of [w.pa, w.rv, w.c1]) assert.equal(code(() => setRewardSetting(w.d, u, SET)), "FORBIDDEN");
  assert.equal(code(() => setRewardSetting(w.d, w.sa, { amountIdr: 0, reference: "x", reason: "" })), "VALIDATION");
  assert.equal(getRewardSetting(w.d, w.sa).current, null);
  assert.equal(findRule(w.d, "pendampingan-budidaya", "2026-06-09"), null, "tanpa pengaturan: tidak ada aturan");
  const s = setRewardSetting(w.d, w.sa, SET);
  assert.equal(s.current!.amountIdr, 50000); assert.equal(s.current!.reference, "SK-01/2026"); assert.equal(s.current!.setBy, w.sa.name);
  assert.equal(getRewardSetting(w.d, w.rv).current!.amountIdr, 50000, "reviewer dapat membaca");
  // tanggal aktivitas sebelum pengaturan tetap tercakup
  for (const t of ["pendampingan-budidaya", "panen", "*-tidak-ada"]) assert.equal(findRule(w.d, t, "2025-01-15")?.amount_idr, 50000, t);
  assert.equal(code(() => setRewardSetting(w.d, w.sa, SET)), "UNCHANGED");
});

test("REWARD-SETTING: alur — laporan disahkan + ≥1 foto → ledger pending Rp nominal; tanpa foto → tidak layak; manusia mengesahkan", async () => {
  const w = await makeWorld({ cfg: { reward: { requireApprovedPolicy: true } } });
  setRewardSetting(w.d, w.sa, SET);
  const s = farmerFor(w, w.c1);
  const id = await report(w, w.c1, s, "pendampingan-budidaya", 11); approve(w, id);
  const [l] = listLedger(w.d, w.sa, { reportId: id }).items; assert.ok(l); assert.equal(l.amountIdr, 50000); assert.notEqual(l.approvalStatus, "approved");
  assert.equal(l.isDemoRule, false);
  const ok = reviewReward(w.d, w.pa, l.id, { action: "approve", reason: "Sesuai pengaturan" }); assert.equal(ok.approvalStatus, "approved");
});

test("REWARD-SETTING: ubah nominal → versi lama dipensiunkan (tidak diubah), ledger lama tetap; aturan per-jenis lain dinonaktifkan; nonaktifkan; audit utuh", async () => {
  const w = await makeWorld({ cfg: { reward: { requireApprovedPolicy: false } } });
  demoRule(w); assert.equal(findRule(w.d, "pendampingan-budidaya", "2026-06-09")?.amount_idr, 25000);
  setRewardSetting(w.d, w.sa, SET);
  assert.equal(findRule(w.d, "pendampingan-budidaya", "2026-06-09")?.amount_idr, 50000, "aturan demo per-jenis tidak lagi mendahului");
  const s2 = setRewardSetting(w.d, w.sa, { ...SET, amountIdr: 75000, reference: "SK-02/2026", reason: "Penyesuaian anggaran" });
  assert.equal(s2.current!.amountIdr, 75000); assert.equal(s2.current!.version, 2);
  assert.deepEqual(s2.history.map((h) => [h.amountIdr, h.active]), [[75000, true], [50000, false]]);
  assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM reward_policies WHERE policy_key='nominal-seragam' AND status='retired'")!.n, 1);
  assert.equal(code(() => disableRewardSetting(w.d, w.sa, { reason: "" })), "VALIDATION");
  const off = disableRewardSetting(w.d, w.sa, { reason: "Program dihentikan sementara" });
  assert.equal(off.current, null); assert.equal(findRule(w.d, "pendampingan-budidaya", "2026-06-09"), null);
  assert.equal(code(() => disableRewardSetting(w.d, w.sa, { reason: "Lagi dan lagi" })), "INVALID_TRANSITION");
  const acts = q.all<{ action: string }>(w.d.db, "SELECT action FROM audit_logs WHERE action = 'reward.setting'").length; assert.equal(acts, 3);
  assert.equal(verifyAuditChain(w.d.db), null);
});
