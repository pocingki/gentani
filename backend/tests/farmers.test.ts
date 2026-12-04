import { test } from "node:test";
import assert from "node:assert/strict";
import { makeWorld, farmerFor, CONSENTS } from "./helpers";
import { createFarmer, getFarmer, revealNik, searchFarmers, assignCompanion } from "../src/farmers";
import { q } from "../src/db";
import { HttpError } from "../src/http";

const code = (fn: () => unknown) => { try { fn(); } catch (e) { return (e as HttpError).code ?? "ERR"; } return null; };
const NIK = "3201000000000011";

test("registrasi petani: ID unik, NIK terenkripsi & tersamarkan, pendamping otomatis ditugaskan", async () => {
  const w = await makeWorld();
  const f = createFarmer(w.d, w.c1, { consents: CONSENTS(), fullName: "Petani Satu", nik: NIK, provinceName: "Jawa Barat", regencyName: "Bandung", birthDate: "1980-02-02" });
  assert.match(f.nationalFarmerId!, /^IPIT-2026-\d{6}$/);
  assert.equal(f.nikMasked, "3201********0011");
  assert.equal(f.activeCompanion?.id, w.c1.id);
  const raw = q.one<Record<string, string>>(w.d.db, "SELECT * FROM farmers WHERE id = ?", f.id)!;
  assert.ok(!JSON.stringify(raw).includes(NIK), "NIK polos tidak boleh ada di DB");
  assert.notEqual(raw.nik_enc, NIK); assert.equal(raw.nik_hash.length, 64);
  assert.ok(!JSON.stringify(f).includes(NIK));
  const f2 = createFarmer(w.d, w.c1, { consents: CONSENTS(), fullName: "Petani Dua", nik: "3201000000000012", provinceName: "Jawa Barat", regencyName: "Bandung" });
  assert.notEqual(f.nationalFarmerId, f2.nationalFarmerId);
});
test("validasi: NIK harus 16 digit, nama & wilayah wajib", async () => {
  const w = await makeWorld();
  assert.equal(code(() => createFarmer(w.d, w.c1, { consents: CONSENTS(), fullName: "X", nik: "123", provinceName: "", regencyName: "" })), "VALIDATION");
});
test("deteksi duplikat: NIK sama ditolak; nama+tanggal lahir sama butuh konfirmasi", async () => {
  const w = await makeWorld();
  createFarmer(w.d, w.c1, { consents: CONSENTS(), fullName: "Budi Santoso", nik: NIK, provinceName: "Jawa Barat", regencyName: "Bandung", birthDate: "1975-05-05" });
  assert.equal(code(() => createFarmer(w.d, w.c2, { consents: CONSENTS(), fullName: "Lain", nik: NIK, provinceName: "Jawa Barat", regencyName: "Bandung" })), "DUPLICATE_NIK");
  const dup = { consents: CONSENTS(), fullName: "budi santoso", nik: "3201000000000099", provinceName: "Jawa Barat", regencyName: "Bandung", birthDate: "1975-05-05" };
  assert.equal(code(() => createFarmer(w.d, w.c2, dup)), "POSSIBLE_DUPLICATE");
  assert.ok(createFarmer(w.d, w.c2, { ...dup, confirmNotDuplicate: true }).id);
});
test("NIK penuh hanya super_admin + alasan, dan selalu diaudit", async () => {
  const w = await makeWorld(); const { f } = farmerFor(w, w.c1);
  for (const u of [w.pa, w.rv, w.c1]) assert.equal(code(() => revealNik(w.d, u, f.id, "alasan cukup panjang")), "FORBIDDEN");
  assert.equal(code(() => revealNik(w.d, w.sa, f.id, "pendek")), "VALIDATION");
  const r = revealNik(w.d, w.sa, f.id, "verifikasi dokumen kependudukan"); assert.match(r.nik, /^\d{16}$/);
  const a = q.one<{ detail_json: string }>(w.d.db, "SELECT detail_json FROM audit_logs WHERE action = 'farmer.reveal_nik'")!;
  assert.ok(a.detail_json.includes("verifikasi dokumen") && !a.detail_json.includes(r.nik));
});
test("cakupan: pendamping lain & admin provinsi lain tidak melihat petani (404)", async () => {
  const w = await makeWorld(); const { f } = farmerFor(w, w.c1);
  assert.equal(code(() => getFarmer(w.d, w.c2, f.id)), "NOT_FOUND");
  assert.equal(code(() => getFarmer(w.d, w.rv2, f.id)), "NOT_FOUND");
  assert.ok(getFarmer(w.d, w.rv, f.id)); assert.ok(getFarmer(w.d, w.pa, f.id)); assert.ok(getFarmer(w.d, w.sa, f.id));
  assert.equal(searchFarmers(w.d, w.c2, {}).total, 0); assert.equal(searchFarmers(w.d, w.c1, {}).total, 1); assert.equal(searchFarmers(w.d, w.rv2, {}).total, 0);
  assert.equal(searchFarmers(w.d, w.c1, { query: "uji 1" }).total, 1);
});
test("penugasan ulang: hanya admin; satu pendamping aktif; batas Phase 03B tetap", async () => {
  const w = await makeWorld(); const { f } = farmerFor(w, w.c1);
  assert.equal(code(() => assignCompanion(w.d, w.c1, f.id, w.c2.id, "alasan penugasan")), "FORBIDDEN");
  assignCompanion(w.d, w.pa, f.id, w.c2.id, "pindah wilayah kerja");
  assert.equal(getFarmer(w.d, w.c2, f.id).activeCompanion?.id, w.c2.id);
  assert.equal(code(() => getFarmer(w.d, w.c1, f.id)), "NOT_FOUND");
  assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM farmer_assignments WHERE farmer_id = ? AND status = 'active'", f.id)!.n, 1);
});
