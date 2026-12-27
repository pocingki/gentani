// Migrasi 016 (penghapusan sistem Keputusan Pemilik Program): aman bila tabel DEC kosong, DIBATALKAN bila masih berisi data
// (tidak ada data yang hilang diam-diam), dapat dibatalkan (down) dan diterapkan ulang. Data operasional tidak tersentuh.
import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openDb, migrate, migrateDown, MIGRATIONS_DIR } from "../src/db";
import { q } from "./helpers";

const DEC_TABLES = ["owner_decision_records", "decision_proposals", "decision_proposal_closures", "decision_approvals", "governance_approvers"];
const has = (db: ReturnType<typeof openDb>, name: string) => !!q.one(db, "SELECT 1 AS x FROM sqlite_master WHERE name = ?", name);

/** Folder migrasi sampai 015 (tanpa 016) untuk mensimulasikan database produksi sebelum pembaruan. */
function upTo015() {
  const dir = mkdtempSync(join(tmpdir(), "ipit-mig015-"));
  for (const f of readdirSync(MIGRATIONS_DIR).filter((x) => x.endsWith(".sql") && Number(x.slice(0, 3)) < 16)) copyFileSync(join(MIGRATIONS_DIR, f), join(dir, f));
  return dir;
}

test("MIG-016: DB kosong dari DEC → tabel DEC & sumber berkas governance_evidence dihapus; legal hold, MFA, pilot tetap", () => {
  const db = openDb(":memory:"); migrate(db);
  for (const t of DEC_TABLES) assert.equal(has(db, t), false, t);
  for (const t of ["legal_holds", "user_mfa", "pilot_records", "pilot_attachments", "reward_policies", "trg_legal_hold_no_delete"]) assert.equal(has(db, t), true, t);
  const view = q.one<{ sql: string }>(db, "SELECT sql FROM sqlite_master WHERE name = 'stored_files'")!.sql;
  assert.doesNotMatch(view, /governance_evidence|decision_proposals/); assert.match(view, /pilot_evidence/);
  assert.equal(q.one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM stored_files")!.n, 0, "view tetap dapat dibaca");
  db.close();
});

test("MIG-016-GUARD: tabel DEC masih berisi data → migrasi dibatalkan seluruhnya; data & tabel tetap utuh", () => {
  const dir = upTo015(); const db = openDb(":memory:");
  try {
    migrate(db, dir);
    q.run(db, "INSERT INTO owner_decision_records(id,decision_id,status,recorded_by,recorded_at) VALUES ('r1','DEC-05','draft','uji','2026-01-01')");
    copyFileSync(join(MIGRATIONS_DIR, "016_remove_owner_decisions.sql"), join(dir, "016_remove_owner_decisions.sql"));
    assert.throws(() => migrate(db, dir), /CHECK constraint/);
    assert.equal(q.one(db, "SELECT 1 AS x FROM schema_migrations WHERE name = '016_remove_owner_decisions.sql'"), null, "tidak tercatat diterapkan");
    for (const t of DEC_TABLES) assert.equal(has(db, t), true, `${t} tetap ada`);
    assert.equal(q.one<{ id: string }>(db, "SELECT id FROM owner_decision_records")?.id, "r1", "data tidak hilang");
    assert.match(q.one<{ sql: string }>(db, "SELECT sql FROM sqlite_master WHERE name = 'stored_files'")!.sql, /governance_evidence/, "view lama tetap (rollback)");
  } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("MIG-016-DOWN: down membuat ulang skema DEC kosong (dengan trigger); up lagi menghapusnya", () => {
  const db = openDb(":memory:"); migrate(db);
  assert.deepEqual(migrateDown(db, 6), ["022_member_cards.sql", "021_stored_files_contribution_photos.sql", "020_contribution_rewards.sql", "019_field_evidence.sql", "018_ai_settings.sql", "017_registration_check_jobs.sql"]); // migrasi sesudah 016 dibatalkan lebih dulu
  assert.deepEqual(migrateDown(db, 1), ["016_remove_owner_decisions.sql"]);
  for (const t of DEC_TABLES) assert.equal(has(db, t), true, t);
  assert.equal(has(db, "trg_decision_approvals_valid"), true); assert.equal(has(db, "trg_owner_decision_transition"), true);
  assert.match(q.one<{ sql: string }>(db, "SELECT sql FROM sqlite_master WHERE name = 'stored_files'")!.sql, /governance_evidence/);
  assert.deepEqual(migrate(db), ["016_remove_owner_decisions.sql", "017_registration_check_jobs.sql", "018_ai_settings.sql", "019_field_evidence.sql", "020_contribution_rewards.sql", "021_stored_files_contribution_photos.sql", "022_member_cards.sql"]);
  for (const t of DEC_TABLES) assert.equal(has(db, t), false, t);
  db.close();
});
