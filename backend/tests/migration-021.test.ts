// MIGRASI 021: view stored_files mencakup contribution_photos. Hanya view yang berubah; tabel & data tidak disentuh. Data sintetis.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb, migrate, migrateDown } from "../src/db";
import { q } from "../src/db";

test("MIG-021: up menambah sumber contribution_photo; down kembali ke view 016 tanpa menyentuh tabel/data; up lagi idempoten", () => {
  const db = openDb(":memory:"); migrate(db);
  const view = () => q.one<{ sql: string }>(db, "SELECT sql FROM sqlite_master WHERE name = 'stored_files'")!.sql;
  assert.match(view(), /'contribution_photo', id, storage_key, sha256, purged_at FROM contribution_photos/);
  q.run(db, "INSERT INTO users(id,email,name,password_hash,role,created_at) VALUES ('u1','u1@t.id','u1','x','super_admin','2026-01-01')");
  q.run(db, `INSERT INTO contribution_photos(id,source_type,source_id,client_photo_id,file_name,mime,size_bytes,sha256,storage_key,captured_at,capture_lat,capture_lng,uploaded_by,uploaded_at)
    VALUES ('p1','farmer','f1','c1','f.jpg','image/jpeg',10,'${"a".repeat(64)}','contrib/farmer/f1/p1','2026-01-01',-6.9,107.6,'u1','2026-01-01')`);
  assert.deepEqual(q.all<object>(db, "SELECT source, id, storage_key FROM stored_files").map((r) => ({ ...r })), [{ source: "contribution_photo", id: "p1", storage_key: "contrib/farmer/f1/p1" }]);
  assert.deepEqual(migrateDown(db, 2), ["022_member_cards.sql", "021_stored_files_contribution_photos.sql"]);
  assert.doesNotMatch(view(), /contribution_photos/); assert.equal(q.one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM stored_files")!.n, 0);
  assert.equal(q.one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM contribution_photos")!.n, 1, "data foto tetap ada");
  assert.deepEqual(migrate(db), ["021_stored_files_contribution_photos.sql", "022_member_cards.sql"]); assert.deepEqual(migrate(db), []);
  assert.equal(q.one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM stored_files")!.n, 1);
  db.close();
});
