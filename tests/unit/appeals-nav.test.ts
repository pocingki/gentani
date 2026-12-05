import { test } from "node:test";
import assert from "node:assert/strict";
import { appealKindForLedger, canFileAppeal, canResolveAppeal, canStartAppeal, canWithdrawAppeal } from "../../src/features/ipit/review/appeals";
import type { Appeal } from "../../src/features/ipit/review/types";
import { canAccessRoute, navFor } from "../../src/content/dashboard-nav";

const ap = (o: Partial<Appeal> = {}): Appeal => ({ id: "a", reportId: "r", ledgerId: null, kind: "report-decision", filedBy: "u1", reason: "x", status: "open", handledBy: null, resolution: null, resolvedBy: null, resolvedAt: null, outcomeLedgerId: null, createdAt: "", version: 1, ...o });

test("banding: siapa boleh apa (selaras governance.ts)", () => {
  assert.equal(canFileAppeal("youth_companion"), true); assert.equal(canFileAppeal("reviewer"), false);
  assert.equal(canStartAppeal("reviewer", ap(), "u2"), true); assert.equal(canStartAppeal("youth_companion", ap(), "u2"), false);
  assert.equal(canStartAppeal("super_admin", ap(), "u1"), false, "pengaju tidak menangani bandingnya sendiri");
  assert.equal(canResolveAppeal("reviewer", ap({ status: "in-review" }), "u2"), false, "reviewer tidak memutus");
  assert.equal(canResolveAppeal("provincial_admin", ap({ status: "in-review" }), "u2"), true);
  assert.equal(canResolveAppeal("provincial_admin", ap({ status: "open" }), "u2"), false);
  assert.equal(canWithdrawAppeal(ap(), "u1"), true); assert.equal(canWithdrawAppeal(ap(), "u2"), false); assert.equal(canWithdrawAppeal(ap({ status: "upheld" }), "u1"), false);
  assert.equal(appealKindForLedger("rejected", "reward"), "reward-decision"); assert.equal(appealKindForLedger("approved", "reward"), "reward-amount");
  assert.equal(appealKindForLedger("pending", "reward"), null); assert.equal(appealKindForLedger("approved", "reversal"), null);
});

test("menu: Pengaturan Reward & Pengaturan AI hanya Super Admin; Banding untuk semua peran", () => {
  const hrefs = (r: string) => navFor(r).flatMap((g) => g.items.map((i) => i.href));
  for (const p of ["pengaturan-reward", "pengaturan-ai"]) {
    assert.ok(hrefs("super_admin").includes(`/ipit/dashboard/${p}`), p); assert.equal(canAccessRoute(`/ipit/dashboard/${p}`, "super_admin"), true, p);
    for (const r of ["provincial_admin", "youth_companion", "reviewer"]) {
      assert.ok(!hrefs(r).includes(`/ipit/dashboard/${p}`), `${r} ${p}`);
      assert.equal(canAccessRoute(`/ipit/dashboard/${p}`, r), false, `${r} ${p}`);
    }
  }
  for (const r of ["super_admin", "provincial_admin", "youth_companion", "reviewer"]) {
    assert.ok(hrefs(r).includes("/ipit/dashboard/banding"), r); assert.equal(canAccessRoute("/ipit/dashboard/banding", r), true, r);
  }
});
