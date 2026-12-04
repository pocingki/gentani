import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { makeWorld, farmerFor, baseInput } from "./helpers";
import * as A from "../src/activity";
import { q } from "../src/db";
import { readAnchors, verifyAnchors, writeAnchor } from "../src/anchor";

const dirOf = () => mkdtempSync(join(tmpdir(), "ipit-anc-"));
test("ANCHOR: jangkar berantai, cocok dengan basis; entri baru setelah jangkar tetap lolos", async () => {
  const w = await makeWorld(); const f = join(dirOf(), "sub", "a.jsonl"); const s = farmerFor(w, w.c1);
  A.createReport(w.d, w.c1, baseInput(s.f.id, { landParcelId: s.land.id })); const a1 = writeAnchor(w.d.db, f);
  A.createReport(w.d, w.c1, baseInput(s.f.id, { landParcelId: s.land.id, startTime: "11:00", endTime: "11:30" })); const a2 = writeAnchor(w.d.db, f);
  assert.equal(a2.prevAnchor, a1.anchor); assert.ok(a2.entries > a1.entries); assert.equal(readAnchors(f).length, 2);
  A.createReport(w.d, w.c1, baseInput(s.f.id, { landParcelId: s.land.id, startTime: "13:00", endTime: "13:30" }));
  const v = verifyAnchors(w.d.db, f); assert.equal(v.ok, true, v.problems.join()); assert.equal(v.anchors, 2);
});
test("ANCHOR: penghapusan ekor & penulisan ulang terdeteksi jangkar walau rantai internal 'utuh'; berkas jangkar yang diubah terdeteksi", async () => {
  const w = await makeWorld(); const f = join(dirOf(), "a.jsonl"); const s = farmerFor(w, w.c1); A.createReport(w.d, w.c1, baseInput(s.f.id, { landParcelId: s.land.id })); writeAnchor(w.d.db, f);
  for (const t of q.all<{ name: string }>(w.d.db, "SELECT name FROM sqlite_master WHERE type='trigger' AND tbl_name='audit_logs'")) w.d.db.exec(`DROP TRIGGER ${t.name}`);
  q.run(w.d.db, "DELETE FROM audit_logs WHERE seq = (SELECT MAX(seq) FROM audit_logs)");
  assert.equal(verifyAnchors(w.d.db, f).ok, false, "pemotongan ekor harus terdeteksi jangkar");
  const lines = readFileSync(f, "utf8").trim().split("\n").map((l) => JSON.parse(l)); lines[0].entries = 1; writeFileSync(f, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  assert.ok(verifyAnchors(w.d.db, f).problems.some((p) => /rantai berkas jangkar rusak/.test(p)));
});
test("ANCHOR: menolak menjangkarkan rantai yang sudah rusak", async () => {
  const w = await makeWorld(); const s = farmerFor(w, w.c1); A.createReport(w.d, w.c1, baseInput(s.f.id, { landParcelId: s.land.id }));
  for (const t of q.all<{ name: string }>(w.d.db, "SELECT name FROM sqlite_master WHERE type='trigger' AND tbl_name='audit_logs'")) w.d.db.exec(`DROP TRIGGER ${t.name}`);
  q.run(w.d.db, "UPDATE audit_logs SET action='x' WHERE seq = 1"); assert.throws(() => writeAnchor(w.d.db, join(dirOf(), "a.jsonl")), /rusak/);
});
test("RESTORE-DRILL: backup→restore ke instansi terpisah di disk lulus semua pemeriksaan (proses nyata)", () => {
  const r = spawnSync(process.execPath, [...process.execArgv.filter((a) => !a.startsWith("--test")), "scripts/restore-drill.ts"], { cwd: join(import.meta.dirname, ".."), encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr); assert.match(r.stdout, /LATIHAN LULUS/); assert.ok(!/FAIL/.test(r.stdout));
});
