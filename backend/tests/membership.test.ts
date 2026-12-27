// KTA ANGGOTA GENTANI (keputusan pemilik 2026-12-27): setiap akun = anggota; nomor GTN-PP-YY-NNNNNN permanen; foto dari galeri;
// QR verifikasi publik bertoken acak. Data sintetis.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeWorld, jpeg, q } from "./helpers";
import { startApi } from "./http-helper";
import { createUser } from "../src/auth";
import { openDb, migrate } from "../src/db";
import * as MEM from "../src/membership";
import type { HttpError } from "../src/http";

const err = async (f: () => unknown) => { try { await f(); } catch (e) { return e as HttpError; } return null; };

test("KTA-PROV: kode provinsi Kemendagri dari nama bebas; kosong/tak dikenal = 00", () => {
  assert.equal(MEM.provinceCode("Jawa Barat"), "32");
  assert.equal(MEM.provinceCode("  provinsi JAWA  timur "), "35");
  assert.equal(MEM.provinceCode("DKI Jakarta"), "31");
  assert.equal(MEM.provinceCode("Daerah Istimewa Yogyakarta"), "34");
  assert.equal(MEM.provinceCode("DI Yogyakarta"), "34");
  assert.equal(MEM.provinceCode("Kep. Bangka Belitung"), "19");
  assert.equal(MEM.provinceCode("Kep. Riau"), "21");
  assert.equal(MEM.provinceCode("Kepulauan Bangka Belitung"), "19");
  assert.equal(MEM.provinceCode("NTB"), "52");
  assert.equal(MEM.provinceCode("Papua Barat Daya"), "96");
  assert.equal(MEM.provinceCode(null), "00");
  assert.equal(MEM.provinceCode("Atlantis"), "00");
});

test("KTA-NOMOR: setiap akun baru otomatis anggota; urut nasional; tahun WIB; nomor permanen walau provinsi berubah", async () => {
  const w = await makeWorld();
  const rows = q.all<{ user_id: string; seq: number; member_number: string }>(w.d.db, "SELECT user_id, seq, member_number FROM member_cards ORDER BY seq");
  assert.equal(rows.length, 6, "6 akun fixture = 6 anggota");
  assert.deepEqual(rows.map((r) => r.seq), [1, 2, 3, 4, 5, 6]);
  assert.equal(rows[0]!.member_number, "GTN-00-26-000001", "super admin tanpa provinsi = 00");
  assert.equal(rows[1]!.member_number, "GTN-32-26-000002", "admin provinsi Jawa Barat");
  assert.equal(rows.find((r) => r.user_id === w.rv2.id)!.member_number, "GTN-35-26-000004");
  // 31 Des 2026 18:00 UTC = 1 Jan 2027 01:00 WIB → tahun 27
  const late = await createUser(w.d.db, { email: "late@t.id", name: "Late", password: "Sandi-Uji-12345", role: "youth_companion", province: "Bali" }, new Date("2026-12-31T18:00:00Z"));
  assert.equal(q.one<{ member_number: string }>(w.d.db, "SELECT member_number FROM member_cards WHERE user_id = ?", late.id)!.member_number, "GTN-51-27-000007");
  q.run(w.d.db, "UPDATE users SET province = 'Jawa Timur' WHERE id = ?", w.c1.id);
  assert.equal(MEM.myCard(w.d, w.c1, null).memberNumber, "GTN-32-26-000005", "nomor tidak ikut berubah");
  assert.throws(() => q.run(w.d.db, "UPDATE member_cards SET member_number = 'X' WHERE user_id = ?", w.c1.id), /tidak dapat diubah/);
  assert.throws(() => q.run(w.d.db, "DELETE FROM member_cards WHERE user_id = ?", w.c1.id), /tidak dapat dihapus/);
});

test("KTA-SUSULAN: akun lama tanpa KTA diberi nomor urut tanggal dibuat; idempoten", () => {
  const db = openDb(":memory:"); migrate(db);
  for (const [id, at, prov] of [["b", "2026-02-01T00:00:00Z", "Aceh"], ["a", "2026-01-01T00:00:00Z", null], ["c", "2025-12-31T20:00:00Z", "Bali"]] as const)
    q.run(db, "INSERT INTO users(id,email,name,password_hash,role,province,created_at) VALUES (?,?,?,?,?,?,?)", id, `${id}@t.id`, id, "x", "youth_companion", prov, at);
  assert.equal(MEM.backfillMembers(db, new Date()), 3);
  assert.deepEqual(q.all<{ user_id: string; member_number: string }>(db, "SELECT user_id, member_number FROM member_cards ORDER BY seq").map((r) => [r.user_id, r.member_number]),
    [["c", "GTN-51-26-000001"], ["a", "GTN-00-26-000002"], ["b", "GTN-11-26-000003"]], "c dibuat 1 Jan 2026 03:00 WIB");
  assert.equal(MEM.backfillMembers(db, new Date()), 0);
  db.close();
});

test("KTA-QR & VERIFIKASI: QR berisi tautan token acak; verifikasi publik hanya data kartu; status nonaktif terlihat", async () => {
  const w = await makeWorld({ cfg: { corsOrigins: ["https://app.contoh.invalid"] } });
  const card = MEM.myCard(w.d, w.c1, "https://jahat.invalid");
  assert.match(card.verifyUrl!, /^https:\/\/app\.contoh\.invalid\/ipit\/verifikasi-anggota\?t=[A-Za-z0-9_-]{24}$/, "origin asing diganti origin resmi");
  assert.match(card.qr!.d, /^M\d+,\d+h1v1h-1z/); assert.ok(card.qr!.size >= 29, "QR versi ≥ 3 + zona tenang"); assert.equal(card.regency, null);
  assert.equal(card.roleLabel, "Pemuda Pendamping"); assert.equal(card.status, "aktif"); assert.equal(card.photo, null);
  const token = new URL(card.verifyUrl!).searchParams.get("t")!;
  assert.ok(!card.verifyUrl!.includes(card.memberNumber), "nomor anggota tidak cukup untuk menebak tautan");
  const v = MEM.verifyMember(w.d, token);
  assert.deepEqual(Object.keys(v).sort(), ["joinedAt", "memberNumber", "name", "province", "roleLabel", "status"], "tanpa email/foto");
  q.run(w.d.db, "UPDATE users SET active = 0 WHERE id = ?", w.c1.id);
  assert.equal(MEM.verifyMember(w.d, token).status, "nonaktif");
  assert.equal((await err(() => MEM.verifyMember(w.d, "x".repeat(24))))?.status, 404);
  assert.equal((await err(() => MEM.verifyMember(w.d, "../etc")))?.status, 404);
  const dev = await makeWorld();
  assert.equal(MEM.myCard(dev.d, dev.c1, "http://localhost:3000").verifyUrl?.startsWith("http://localhost:3000/ipit/verifikasi-anggota?t="), true, "dev tanpa CORS_ORIGINS memakai origin klien");
  assert.equal(MEM.myCard(dev.d, dev.c1, "javascript:alert(1)").verifyUrl, null);
  assert.equal(MEM.myCard(dev.d, dev.c1, "http://localhost:3000/jalur").verifyUrl, null, "origin harus tanpa path");
});

test("KTA-FOTO: unggah dari galeri (tanpa metadata kamera); ganti menghapus berkas lama; hanya pemilik; hapus", async () => {
  const w = await makeWorld();
  assert.equal((await err(() => MEM.uploadMemberPhoto(w.d, w.c1, { data: Buffer.from("%PDF-1.4 bukan foto") })))?.status, 422);
  const p1 = await MEM.uploadMemberPhoto(w.d, w.c1, { data: await jpeg(1) });
  const key1 = q.one<{ storage_key: string }>(w.d.db, "SELECT storage_key FROM member_photos WHERE id = ?", p1.id)!.storage_key;
  assert.equal(MEM.myCard(w.d, w.c1, null).photo?.id, p1.id);
  assert.equal((await MEM.memberPhotoFile(w.d, w.c1)).mime, "image/jpeg");
  assert.equal((await err(() => MEM.memberPhotoFile(w.d, w.c2)))?.status, 404, "anggota lain tidak melihat foto c1");
  assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM stored_files WHERE source = 'member_photo'")!.n, 1, "ikut backup/rotasi kunci");
  const p2 = await MEM.uploadMemberPhoto(w.d, w.c1, { data: await jpeg(2) });
  assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM member_photos WHERE user_id = ?", w.c1.id)!.n, 1);
  assert.equal(await w.d.store.get(key1).catch(() => null), null, "berkas lama terhapus");
  assert.equal(MEM.myCard(w.d, w.c1, null).photo?.id, p2.id);
  await MEM.deleteMemberPhoto(w.d, w.c1);
  assert.equal(MEM.myCard(w.d, w.c1, null).photo, null);
  assert.equal((await err(() => MEM.deleteMemberPhoto(w.d, w.c1)))?.status, 404);
});

test("KTA-HTTP: /membership/me butuh sesi; verifikasi publik; unggah foto multipart", async () => {
  const w = await makeWorld(); const api = await startApi(w);
  try {
    assert.equal((await api.call("GET", "/ipit/membership/me")).status, 401);
    const t = await api.as("c1@t.id");
    const me = await api.call("GET", "/ipit/membership/me?origin=" + encodeURIComponent("http://localhost:3000"), { token: t });
    assert.equal(me.status, 200); assert.equal(me.json.memberNumber, "GTN-32-26-000005");
    const tok = new URL(me.json.verifyUrl).searchParams.get("t")!;
    const pub = await api.call("GET", `/ipit/membership/verify/${tok}`);
    assert.equal(pub.status, 200); assert.equal(pub.json.name, "c1"); assert.equal(pub.json.email, undefined);
    const f = new FormData(); f.set("file", new Blob([new Uint8Array(await jpeg(5))], { type: "image/jpeg" }), "galeri.jpg");
    assert.equal((await api.call("POST", "/ipit/membership/me/photo", { token: t, form: f })).status, 201);
    const img = await api.call("GET", "/ipit/membership/me/photo", { token: t });
    assert.equal(img.status, 200); assert.equal(img.headers.get("content-type"), "image/jpeg");
    assert.equal((await api.call("DELETE", "/ipit/membership/me/photo", { token: t })).status, 200);
  } finally { await api.close(); }
});
