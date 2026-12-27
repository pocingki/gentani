// Migrasi 017 (job pemeriksaan pendaftaran tahan crash): idempoten, TANPA backfill (pendaftaran lama tidak dibuatkan job / tidak diperiksa ulang),
// rollback hanya menghapus tabel job — pendaftaran & hasil pemeriksaan tetap; diterapkan ulang dengan bersih.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb, migrate, migrateDown } from "../src/db";
import { q } from "./helpers";

test("MIG-017: idempoten; tanpa backfill untuk pendaftaran lama; down menghapus tabel job saja; up lagi bersih", () => {
  const db = openDb(":memory:"); migrate(db);
  assert.deepEqual(migrateDown(db, 5), ["022_member_cards.sql", "021_stored_files_contribution_photos.sql", "020_contribution_rewards.sql", "019_field_evidence.sql", "018_ai_settings.sql"]); // migrasi sesudah 017 dibatalkan lebih dulu
  assert.deepEqual(migrateDown(db, 1), ["017_registration_check_jobs.sql"]);
  // pendaftaran "lama" (sebelum 017) + satu hasil pemeriksaan
  db.exec(`INSERT INTO youth_registrations(id,registration_number,full_name,nik_enc,nik_hash,nik_masked,email_hash,profile_enc,province,regency,status,consent_notice_version,consent_recorded_at,submitted_at)
    VALUES ('r-lama','REG-2026-LAMA2222','Pendaftar Lama','x','h-lama','3273********0001','e','p','Jawa Barat','Kota Bandung','menunggu-verifikasi','v1','2026-12-01T00:00:00Z','2026-12-01T00:00:00Z')`);
  db.exec(`INSERT INTO registration_checks(id,registration_id,revision,trigger,outcome,applied,findings_json,created_at) VALUES ('c-lama','r-lama',0,'submit','manual',1,'{}','2026-12-01T00:00:00Z')`);
  assert.deepEqual(migrate(db), ["017_registration_check_jobs.sql", "018_ai_settings.sql", "019_field_evidence.sql", "020_contribution_rewards.sql", "021_stored_files_contribution_photos.sql", "022_member_cards.sql"]);
  assert.deepEqual(migrate(db), [], "idempoten: tidak diterapkan dua kali");
  assert.equal(q.one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM registration_check_jobs")!.n, 0, "tanpa backfill: pendaftaran lama tidak dibuatkan job");
  // satu job per (pendaftaran, putaran)
  db.exec("INSERT INTO registration_check_jobs(id,registration_id,revision,trigger,status,next_run_at,created_at) VALUES ('j1','r-lama',1,'resubmit','pending','2026-12-05T00:00:00Z','2026-12-05T00:00:00Z')");
  assert.throws(() => db.exec("INSERT INTO registration_check_jobs(id,registration_id,revision,trigger,status,next_run_at,created_at) VALUES ('j2','r-lama',1,'resubmit','pending','2026-12-05T00:00:00Z','2026-12-05T00:00:00Z')"), /UNIQUE/);
  assert.throws(() => db.exec("INSERT INTO registration_check_jobs(id,registration_id,revision,trigger,status,next_run_at,created_at) VALUES ('j3','r-lama',2,'resubmit','dibuang','2026-12-05T00:00:00Z','2026-12-05T00:00:00Z')"), /CHECK/);
  assert.deepEqual(migrateDown(db, 6), ["022_member_cards.sql", "021_stored_files_contribution_photos.sql", "020_contribution_rewards.sql", "019_field_evidence.sql", "018_ai_settings.sql", "017_registration_check_jobs.sql"]);
  assert.equal(q.one(db, "SELECT 1 AS x FROM sqlite_master WHERE name = 'registration_check_jobs'"), null);
  assert.equal(q.one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM youth_registrations")!.n, 1, "pendaftaran tetap");
  assert.equal(q.one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM registration_checks")!.n, 1, "hasil pemeriksaan tetap");
  assert.deepEqual(migrate(db), ["017_registration_check_jobs.sql", "018_ai_settings.sql", "019_field_evidence.sql", "020_contribution_rewards.sql", "021_stored_files_contribution_photos.sql", "022_member_cards.sql"]);
  db.close();
});
