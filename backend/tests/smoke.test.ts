import { test } from "node:test";
import assert from "node:assert/strict";
import { makeWorld, farmerFor, baseInput, jpeg } from "./helpers";
import * as A from "../src/activity";
import { runPostSubmit } from "../src/pipeline";
import { processPending } from "../src/ai/queue";

test("smoke: laporan → kirim → AI → penilaian", async () => {
  const w = await makeWorld(); const { f, land } = farmerFor(w, w.c1);
  const r = A.createReport(w.d, w.c1, baseInput(f.id, { landParcelId: land.id }));
  assert.equal(r.status, "draft");
  await A.addAttachment(w.d, w.c1, r.id, { data: await jpeg(1), name: "a.jpg", claimedMime: "image/jpeg" }, "att-00000001");
  const cur = A.getReport(w.d, w.c1, r.id);
  const s = A.submitReport(w.d, w.c1, r.id, { expectedVersion: cur.version });
  assert.equal(s.status, "submitted"); assert.match(s.reportNumber!, /^LAP-2026-/);
  runPostSubmit(w.d, r.id, w.c1);
  await processPending(w.d);
  console.log(JSON.stringify(w.d.db.prepare("select kind,status,last_error from ai_jobs").all()));
  console.log(JSON.stringify(w.d.db.prepare("select evidence_score,risk_score,risk_level from evidence_assessments").all()));
});
