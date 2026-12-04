import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

test("EVAL: harness runs, transport suite passes, live is SKIPPED without key, no fabricated accuracy", () => {
  const out = join(mkdtempSync(join(tmpdir(), "ipit-eval-")), "r.json");
  const env = { ...process.env }; delete env.OPENAI_API_KEY;
  const r = spawnSync(process.execPath, [...process.execArgv.filter((a) => !a.startsWith("--test")), "scripts/evaluate-ai.ts", "--out", out], { cwd: join(import.meta.dirname, ".."), env, encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /LIVE API TEST: SKIPPED/);
  assert.match(r.stdout, /Akurasi: TIDAK DIHITUNG/);
  assert.match(r.stdout, /SEMUA LULUS/);
  const j = JSON.parse(readFileSync(out, "utf8"));
  assert.equal(j.live.status, "SKIPPED");
  assert.ok(j.transportSuite.length >= 13 && j.transportSuite.every((x: { pass: boolean }) => x.pass));
  assert.equal(j.riskAgreement, undefined);
  assert.ok(!JSON.stringify(j).includes("sk-harness"));
});
