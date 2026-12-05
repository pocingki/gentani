import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createAdminService } from "../../src/services/ipit/admin/admin.service";
import { createRegistrationStatusService } from "../../src/services/ipit/registration-status.service";
import { createSessionService } from "../../src/services/ipit/dashboard/session.service";
import { ALLOWED_DECISIONS, REVISABLE_FIELDS, isRevisableField } from "../../src/features/ipit/registration-review";
import { crumbsFor, navFor } from "../../src/content/dashboard-nav";

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
type Call = { method: string; url: string; body: unknown };
function stub(status: number, body: unknown, calls: Call[] = []) {
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ method: init?.method ?? "GET", url: String(url), body: init?.body });
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  return calls;
}

test("aturan keputusan: transisi sah, NIK & persetujuan tidak dapat diminta diperbaiki", () => {
  assert.deepEqual(ALLOWED_DECISIONS["menunggu-verifikasi"], ["approve", "revise", "reject"]);
  assert.deepEqual(ALLOWED_DECISIONS.ditolak, ["reopen"]);
  assert.deepEqual(ALLOWED_DECISIONS.disetujui, []);
  for (const f of ["nik", "consentData", "provinceId"]) assert.equal(isRevisableField(f), false, f);
  assert.ok(REVISABLE_FIELDS.includes("email") && REVISABLE_FIELDS.includes("idPhoto"));
});

test("admin: daftar dengan filter, detail, keputusan dikirim ke endpoint kontrak", async () => {
  const calls = stub(200, { items: [], total: 0, page: 1, pageSize: 20 });
  const svc = createAdminService("https://api.test");
  await svc.registrations(2, { status: "perlu-perbaikan", q: " Sri " });
  assert.equal(calls[0]!.url, "https://api.test/ipit/registrations?page=2&pageSize=20&status=perlu-perbaikan&q=Sri");
  stub(200, { id: "r1", status: "disetujui", account: { userId: "u1", email: "a@b.id", activationPending: true } }, calls);
  const r = await svc.decide("r 1", { decision: "approve", note: "", expectedStatus: "menunggu-verifikasi" });
  assert.equal(r.kind, "ok"); if (r.kind === "ok") assert.equal(r.data.account?.activationPending, true);
  assert.equal(calls[1]!.method, "POST"); assert.equal(calls[1]!.url, "https://api.test/ipit/registrations/r%201/decision");
  assert.deepEqual(JSON.parse(String(calls[1]!.body)), { decision: "approve", note: "", expectedStatus: "menunggu-verifikasi" });
  stub(409, { code: "EMAIL_IN_USE", message: "Email pendaftar sudah dipakai akun lain." });
  const c = await svc.decide("r1", { decision: "approve", note: "" });
  assert.equal(c.kind, "rejected"); if (c.kind === "rejected") assert.equal(c.code, "EMAIL_IN_USE");
  assert.equal(svc.documentUrl("r1", "d/1"), "https://api.test/ipit/registrations/r1/documents/d%2F1");
  const c4 = stub(200, { id: "c1", status: "queued", outcome: null, findings: [] });
  const rc = await svc.recheck("r 1");
  assert.equal(rc.kind, "ok"); assert.equal(c4[0]!.method, "POST"); assert.equal(c4[0]!.url, "https://api.test/ipit/registrations/r%201/recheck");
  stub(409, { code: "CHECK_RUNNING", message: "Pemeriksaan otomatis sedang berjalan." });
  const busy = await svc.recheck("r1"); assert.equal(busy.kind, "rejected"); if (busy.kind === "rejected") assert.equal(busy.code, "CHECK_RUNNING");
});

test("pendaftar: cek status (404 generik), kirim perbaikan multipart value.*/file.*, aktivasi akun", async () => {
  const svc = createRegistrationStatusService("https://api.test");
  stub(404, { code: "NOT_FOUND", message: "Nomor pendaftaran atau tanggal lahir tidak cocok." });
  const nf = await svc.lookup("REG-2026-AAAA2222", "2001-02-03");
  assert.equal(nf.kind, "not-found");
  const calls = stub(200, { registrationNumber: "REG-2026-AAAA2222", applicantName: "A", submittedAt: null, status: "perlu-perbaikan", revisionFields: ["email"] });
  const ok = await svc.lookup(" REG-2026-AAAA2222 ", "2001-02-03");
  assert.equal(ok.kind, "found"); assert.deepEqual(JSON.parse(String(calls[0]!.body)), { registrationNumber: "REG-2026-AAAA2222", birthDate: "2001-02-03" });
  const c2 = stub(202, { registrationNumber: "REG-2026-AAAA2222", status: "menunggu-verifikasi", revisionCount: 1, checkInProgress: true });
  const file = new File([new Uint8Array([1, 2, 3])], "ktp.jpg", { type: "image/jpeg" });
  const res = await svc.resubmit("REG-2026-AAAA2222", "2001-02-03", { email: "baru@contoh.invalid" }, { idPhoto: file }, { requestKey: "uji-kunci-0000000001" });
  assert.deepEqual(res, { kind: "ok", revisionCount: 1, status: "menunggu-verifikasi", checkInProgress: true }, "202: tersimpan, pemeriksaan masih berjalan (bukan hasil final)");
  const form = c2[0]!.body as FormData;
  assert.equal(form.get("value.email"), "baru@contoh.invalid"); assert.ok(form.get("file.idPhoto") instanceof File); assert.equal(form.get("registrationNumber"), "REG-2026-AAAA2222");
  stub(422, { code: "VALIDATION", message: "Perbaikan belum valid.", fieldErrors: { "value.email": "Format email tidak valid." } });
  const inv = await svc.resubmit("REG-2026-AAAA2222", "2001-02-03", { email: "x" }, {}, { requestKey: "uji-kunci-0000000002" });
  assert.equal(inv.kind, "invalid"); if (inv.kind === "invalid") assert.equal(inv.fieldErrors["value.email"], "Format email tidak valid.");
  // Aktivasi akun: sandi dikirim sekali ke endpoint kontrak; sudah aktif → rejected dengan kode server
  const c3 = stub(200, { activated: true, email: "a@b.id" });
  assert.deepEqual(await svc.activate("REG-2026-AAAA2222", "2001-02-03", "Sandi-Sendiri-123"), { kind: "ok", email: "a@b.id" });
  assert.equal(c3[0]!.url, "https://api.test/ipit/registrations/activate");
  assert.deepEqual(JSON.parse(String(c3[0]!.body)), { registrationNumber: "REG-2026-AAAA2222", birthDate: "2001-02-03", password: "Sandi-Sendiri-123" });
  stub(409, { code: "ALREADY_ACTIVATED", message: "Akun sudah aktif." });
  const again = await svc.activate("REG-2026-AAAA2222", "2001-02-03", "Sandi-Sendiri-123");
  assert.equal(again.kind, "rejected"); if (again.kind === "rejected") assert.equal(again.code, "ALREADY_ACTIVATED");
  assert.equal((await createRegistrationStatusService("").lookup("REG-2026-AAAA2222", "2001-02-03")).kind, "error");
});

test("sesi: mustChangePassword diteruskan; menu Pendaftaran tampil untuk Admin Provinsi", async () => {
  stub(200, { name: "P", email: "p@t.id", accountStatus: "aktif", role: "pemuda-pendamping", ipitRole: "youth_companion", mustChangePassword: true });
  const s = await createSessionService("https://api.test").getSession();
  assert.equal(s.kind, "ok"); if (s.kind === "ok") assert.equal(s.user.mustChangePassword, true);
  const labels = (role: "provincial_admin" | "reviewer") => navFor(role).flatMap((g) => g.items).map((i) => i.label);
  assert.ok(labels("provincial_admin").includes("Pendaftaran Pemuda"));
  assert.ok(!labels("reviewer").includes("Pendaftaran Pemuda"));
  assert.deepEqual(crumbsFor("/ipit/dashboard/pendaftaran/abc").map((c) => c.label), ["Pendaftaran Pemuda", "Detail"]);
});
