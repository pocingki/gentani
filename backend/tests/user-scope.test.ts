// Cakupan wilayah akun: akun non-super-admin tanpa provinsi, perubahan peran/cakupan oleh admin. (Dipindah dari governance-approval.test.ts.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeWorld } from "./helpers";
import { startApi } from "./http-helper";
import type { User } from "../src/auth";
import { createFarmer } from "../src/farmers";

test("SEC-SCOPE-NULL: akun non-super-admin tanpa provinsi tidak dapat membuat data di provinsi mana pun; admin tidak dapat mengosongkan provinsi; perubahan cakupan mencabut sesi", async () => {
  const w = await makeWorld(); const api = await startApi(w);
  try {
    const noProv: User = { ...w.pa, province: null };
    assert.throws(() => createFarmer(w.d, noProv, { fullName: "Petani Lintas", nik: "3201000000009999", provinceName: "Papua", regencyName: "Jayapura", birthDate: "1980-01-01", consents: [] } as never), /luar wilayah/);
    const sa = await api.as("sa@t.id");
    const clr = await api.call("PATCH", `/ipit/admin/users/${w.pa.id}`, { token: sa, body: { province: null } }); assert.equal(clr.status, 422, JSON.stringify(clr.json));
    assert.equal((await api.call("PATCH", `/ipit/admin/users/${w.sa.id}`, { token: sa, body: { role: "reviewer" } })).status, 409, "ubah peran sendiri ditolak");
    const t = await api.as("c1@t.id");
    assert.equal((await api.call("PATCH", `/ipit/admin/users/${w.c1.id}`, { token: sa, body: { province: "Jawa Timur" } })).status, 200);
    assert.equal((await api.call("GET", "/ipit/auth/session", { token: t })).status, 401, "sesi lama dicabut saat cakupan berubah");
    assert.equal((await api.call("PATCH", `/ipit/admin/users/${w.c2.id}`, { token: await api.as("pa@t.id"), body: { role: "super_admin" } })).status, 403, "admin provinsi tidak dapat menaikkan hak");
  } finally { await api.close(); }
});
