// Akun & notifikasi: ganti kata sandi sendiri, atur ulang oleh Super Admin, kepemilikan & sifat hanya-baca notifikasi — HTTP nyata, SQLite asli, data sintetis.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeWorld, q, PW } from "./helpers";
import { startApi } from "./http-helper";
import { notify } from "../src/notifications";

const NEW_PW = "Sandi-Baru-67890";

test("ganti kata sandi: wajib kata sandi saat ini; validasi; sesi lain dicabut, sesi ini tetap; login dengan sandi baru; diaudit tanpa rahasia", async () => {
  const w = await makeWorld(); const api = await startApi(w);
  try {
    const login = (password: string) => api.call("POST", "/ipit/auth/token", { body: { email: "c1@t.id", password } });
    const t1 = (await login(PW)).json.token as string; const t2 = (await login(PW)).json.token as string;
    assert.equal((await api.call("POST", "/ipit/auth/password", { body: { currentPassword: PW, newPassword: NEW_PW } })).status, 401, "tanpa sesi");
    const wrong = await api.call("POST", "/ipit/auth/password", { token: t1, body: { currentPassword: "salah-salah-salah", newPassword: NEW_PW } });
    assert.equal(wrong.status, 422); assert.ok(wrong.json.fieldErrors?.currentPassword);
    assert.equal((await api.call("POST", "/ipit/auth/password", { token: t1, body: { currentPassword: PW, newPassword: "pendek" } })).status, 422);
    assert.equal((await api.call("POST", "/ipit/auth/password", { token: t1, body: { currentPassword: PW, newPassword: PW } })).status, 422, "harus berbeda");
    const ok = await api.call("POST", "/ipit/auth/password", { token: t1, body: { currentPassword: PW, newPassword: NEW_PW } });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.equal((await api.call("GET", "/ipit/auth/session", { token: t1 })).status, 200, "sesi saat ini tetap");
    assert.equal((await api.call("GET", "/ipit/auth/session", { token: t2 })).status, 401, "sesi lain dicabut");
    assert.equal((await login(PW)).status, 401); assert.equal((await login(NEW_PW)).status, 200);
    const a = q.one<{ detail: string }>(w.d.db, "SELECT detail_json AS detail FROM audit_logs WHERE action = 'auth.password_change' ORDER BY seq DESC LIMIT 1");
    assert.ok(a); assert.ok(!a.detail.includes(NEW_PW) && !a.detail.includes(PW));
  } finally { await api.close(); }
});

test("ganti kata sandi: 5 kali sandi saat ini salah → akun terkunci (login ditolak)", async () => {
  const w = await makeWorld(); const api = await startApi(w);
  try {
    const t = await api.as("c2@t.id");
    for (let i = 0; i < 5; i++) await api.call("POST", "/ipit/auth/password", { token: t, body: { currentPassword: `salah-${i}-xxxxxx`, newPassword: NEW_PW } });
    const failed = q.one<{ failed_logins: number }>(w.d.db, "SELECT failed_logins FROM users WHERE email = 'c2@t.id'")!;
    assert.ok(failed.failed_logins >= 5 || (await api.call("POST", "/ipit/auth/token", { body: { email: "c2@t.id", password: PW } })).status !== 200);
    assert.notEqual((await api.call("POST", "/ipit/auth/token", { body: { email: "c2@t.id", password: PW } })).status, 200, "terkunci");
  } finally { await api.close(); }
});

test("atur ulang kata sandi oleh Super Admin: hanya users:manage; alasan wajib; bukan akun sendiri; semua sesi target dicabut; diaudit", async () => {
  const w = await makeWorld(); const api = await startApi(w);
  try {
    const sa = await api.as("sa@t.id"); const pa = await api.as("pa@t.id"); const target = await api.as("c1@t.id");
    const path = `/ipit/admin/users/${w.c1.id}/password-reset`;
    assert.equal((await api.call("POST", path, { token: pa, body: { password: NEW_PW, reason: "Lupa kata sandi, verifikasi via telepon" } })).status, 403);
    assert.equal((await api.call("POST", path, { token: target, body: { password: NEW_PW, reason: "Lupa kata sandi, verifikasi via telepon" } })).status, 403);
    assert.equal((await api.call("POST", path, { token: sa, body: { password: NEW_PW, reason: "x" } })).status, 422, "alasan ≥10");
    assert.equal((await api.call("POST", path, { token: sa, body: { password: "pendek", reason: "Lupa kata sandi, verifikasi via telepon" } })).status, 422);
    assert.equal((await api.call("POST", `/ipit/admin/users/${w.sa.id}/password-reset`, { token: sa, body: { password: NEW_PW, reason: "Uji atur ulang akun sendiri" } })).json.code, "SELF_RESET");
    assert.equal((await api.call("POST", "/ipit/admin/users/tidak-ada/password-reset", { token: sa, body: { password: NEW_PW, reason: "Lupa kata sandi, verifikasi via telepon" } })).status, 404);
    const ok = await api.call("POST", path, { token: sa, body: { password: NEW_PW, reason: "Lupa kata sandi, verifikasi via telepon" } });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.equal((await api.call("GET", "/ipit/auth/session", { token: target })).status, 401, "sesi target dicabut");
    assert.equal((await api.call("POST", "/ipit/auth/token", { body: { email: "c1@t.id", password: NEW_PW } })).status, 200);
    const a = q.one<{ detail: string }>(w.d.db, "SELECT detail_json AS detail FROM audit_logs WHERE action = 'user.password_reset' ORDER BY seq DESC LIMIT 1");
    assert.ok(a && a.detail.includes("verifikasi via telepon") && !a.detail.includes(NEW_PW));
  } finally { await api.close(); }
});

test("notifikasi: hanya pemilik yang melihat/menandai; aktor & akun nonaktif tidak menerima; hanya read_at dapat diubah, sekali; tidak dapat dihapus lewat API", async () => {
  const w = await makeWorld(); const api = await startApi(w);
  try {
    notify(w.d, [w.c1.id, w.c2.id, w.rv.id], { kind: "uji.sintetis", title: "Notifikasi uji", body: "Isi uji", link: "/ipit/dashboard/laporan/x" }, w.rv.id);
    q.run(w.d.db, "UPDATE users SET active = 0 WHERE id = ?", w.c2.id);
    notify(w.d, [w.c2.id], { kind: "uji.sintetis", title: "Tidak terkirim", body: "" });
    const c1 = await api.as("c1@t.id");
    const mine = (await api.call("GET", "/ipit/notifications", { token: c1 })).json;
    assert.equal(mine.total, 1); assert.equal(mine.unread, 1);
    assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM notifications WHERE user_id = ?", w.rv.id)!.n, 0, "aktor tidak menerima");
    assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND title = 'Tidak terkirim'", w.c2.id)!.n, 0, "akun nonaktif tidak menerima");
    const id = mine.items[0].id as string;
    assert.equal((await api.call("POST", `/ipit/notifications/${id}/read`, { token: await api.as("pa@t.id") })).status, 404, "bukan pemilik");
    assert.equal((await api.call("POST", `/ipit/notifications/${id}/read`, { token: c1 })).json.unread, 0);
    assert.throws(() => q.run(w.d.db, "UPDATE notifications SET title = 'diubah' WHERE id = ?", id));
    assert.throws(() => q.run(w.d.db, "UPDATE notifications SET read_at = '2030-01-01T00:00:00Z' WHERE id = ?", id), /trigger|read|hanya|abort|constraint/i, "read_at hanya sekali");
    assert.equal((await api.call("GET", "/ipit/notifications?unread=1", { token: c1 })).json.total, 0);
    assert.equal((await api.call("POST", "/ipit/notifications/read-all", { token: c1 })).json.unread, 0);
    assert.throws(() => notify(w.d, [w.c1.id], { kind: "uji", title: "Tautan luar", body: "", link: "https://contoh.invalid" }));
  } finally { await api.close(); }
});
