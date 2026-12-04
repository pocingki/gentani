// Keputusan pendaftaran pemuda (keputusan pemilik 2026-12-04) lewat HTTP nyata: cakupan verifikator, setujui/perbaiki/tolak/buka kembali,
// cek status & perbaikan publik (nomor + tanggal lahir), akun otomatis yang diaktifkan sendiri oleh pendaftar, append-only, batas laju.
import { test } from "node:test";
import assert from "node:assert/strict";
import { q } from "../src/db";
import { createUser } from "../src/auth";
import { jpeg, ktpJpeg, makeWorld, PW } from "./helpers";
import { startApi } from "./http-helper";

const BIRTH = "2001-02-03";
async function regForm(nik: string, email: string, over: Record<string, string> = {}) {
  const img = await jpeg(7); const f = new FormData();
  const v: Record<string, string> = { fullName: "Pemuda Sintetis", nik, birthPlace: "Bandung", birthDate: BIRTH, gender: "L", whatsapp: "081234500009", email, provinceId: "32", provinceName: "Jawa Barat", regencyId: "3273", regencyName: "Bandung",
    districtId: "1", districtName: "Cileunyi", villageId: "1", villageName: "Cibiru", address: "Jl. Sintetis 9", postalCode: "40625", education: "s1", institution: "Universitas Contoh", occupation: "mahasiswa", experience: "", motivation: "Membantu petani di desa.", ...over };
  for (const [k, x] of Object.entries(v)) f.set(k, x);
  f.set("profilePhoto", new Blob([new Uint8Array(img)], { type: "image/jpeg" }), "foto.jpg"); f.set("idPhoto", new Blob([new Uint8Array(await ktpJpeg(nik))], { type: "image/jpeg" }), "ktp.jpg");
  return f;
}

test("REG-REVIEW: cakupan verifikator, minta perbaikan → pendaftar memperbaiki → setujui → pendaftar mengaktifkan akun sendiri", async () => {
  const w = await makeWorld(); const api = await startApi(w);
  try {
    await createUser(w.d.db, { email: "pa2@t.id", name: "pa2", password: PW, role: "provincial_admin", province: "Jawa Timur" }, w.clock.t);
    const sub = await api.call("POST", "/ipit/registrations", { form: await regForm("3273010302010001", "pemuda.lama@contoh.invalid") });
    assert.equal(sub.status, 201, JSON.stringify(sub.json)); const number = sub.json.registrationNumber as string;
    const pa = await api.as("pa@t.id"), pa2 = await api.as("pa2@t.id"), rv = await api.as("rv@t.id"), sa = await api.as("sa@t.id");
    // Notifikasi pendaftaran baru ke Super Admin + Admin Provinsi setempat (bukan provinsi lain)
    assert.equal((await api.call("GET", "/ipit/notifications/unread-count", { token: pa })).json.count, 1);
    assert.equal((await api.call("GET", "/ipit/notifications/unread-count", { token: pa2 })).json.count, 0);

    // Cakupan: Admin Provinsi lain tidak melihat; peninjau tidak berhak
    const list = await api.call("GET", "/ipit/registrations?status=menunggu-verifikasi", { token: pa });
    assert.equal(list.status, 200); assert.equal(list.json.total, 1); const id = list.json.items[0].id as string;
    assert.equal((await api.call("GET", "/ipit/registrations", { token: pa2 })).json.total, 0);
    assert.equal((await api.call("GET", `/ipit/registrations/${id}`, { token: pa2 })).status, 404);
    assert.equal((await api.call("GET", `/ipit/registrations/${id}`, { token: rv })).status, 403);
    assert.equal((await api.call("GET", "/ipit/registrations?q=Sintetis", { token: sa })).json.total, 1);

    // Detail: profil terdekripsi untuk verifikator, NIK tetap tersamar; dokumen dapat dibuka (hash diverifikasi); akses diaudit
    const det = await api.call("GET", `/ipit/registrations/${id}`, { token: pa });
    assert.equal(det.status, 200); assert.equal(det.json.profile.email, "pemuda.lama@contoh.invalid"); assert.ok(!JSON.stringify(det.json).includes("3273010302010001"));
    assert.deepEqual(det.json.allowedDecisions, ["approve", "revise", "reject"]);
    const idDoc = det.json.documents.find((x: { docType: string }) => x.docType === "idPhoto");
    const doc = await api.call("GET", `/ipit/registrations/${id}/documents/${idDoc.id}`, { token: pa });
    assert.equal(doc.status, 200); assert.equal(doc.headers.get("content-type"), "image/jpeg"); assert.ok(doc.headers.get("x-content-sha256"));
    assert.ok(q.one(w.d.db, "SELECT 1 FROM audit_logs WHERE action = 'registration.document.read' AND entity_id = ?", id));

    // Validasi keputusan
    assert.equal((await api.call("POST", `/ipit/registrations/${id}/decision`, { token: pa, body: { decision: "revise", note: "pendek", fields: ["email"] } })).status, 422);
    assert.equal((await api.call("POST", `/ipit/registrations/${id}/decision`, { token: pa, body: { decision: "revise", note: "Email tidak aktif, mohon perbaiki.", fields: ["nik"] } })).status, 422);
    assert.equal((await api.call("POST", `/ipit/registrations/${id}/decision`, { token: pa, body: { decision: "revise", note: "Email tidak aktif, mohon perbaiki.", fields: ["email"], expectedStatus: "ditolak" } })).json.code, "STATUS_CHANGED");
    const rev = await api.call("POST", `/ipit/registrations/${id}/decision`, { token: pa, body: { decision: "revise", note: "Email tidak aktif dan foto KTP buram, mohon perbaiki.", fields: ["email", "idPhoto"] } });
    assert.equal(rev.status, 200, JSON.stringify(rev.json)); assert.equal(rev.json.status, "perlu-perbaikan");

    // Pendaftar: cek status (tanggal lahir salah → 404 generik)
    assert.equal((await api.call("POST", "/ipit/registrations/status", { body: { registrationNumber: number, birthDate: "2000-01-01" } })).status, 404);
    const st = await api.call("POST", "/ipit/registrations/status", { body: { registrationNumber: number.toLowerCase(), birthDate: BIRTH } });
    assert.equal(st.status, 200); assert.equal(st.json.status, "perlu-perbaikan"); assert.deepEqual(st.json.revisionFields, ["email", "idPhoto"]);
    assert.match(st.json.publicNote, /foto KTP buram/); assert.ok(!JSON.stringify(st.json).includes("pemuda.lama"), "status publik tanpa kontak");

    // Kirim perbaikan: dokumen wajib, isian divalidasi, isian yang tidak diminta diabaikan
    const fix = (email: string) => { const f = new FormData(); f.set("registrationNumber", number); f.set("birthDate", BIRTH); f.set("value.email", email); f.set("value.fullName", "Nama Diganti Diam-diam");
      return f; };
    const noFile = await api.call("POST", "/ipit/registrations/resubmit", { form: fix("pemuda.baru@contoh.invalid") });
    assert.equal(noFile.status, 422); assert.ok(noFile.json.fieldErrors["file.idPhoto"]);
    const img = await ktpJpeg("3273010302010001");
    const bad = fix("bukan-email"); bad.set("file.idPhoto", new Blob([new Uint8Array(img)], { type: "image/jpeg" }), "ktp2.jpg");
    const badRes = await api.call("POST", "/ipit/registrations/resubmit", { form: bad }); assert.equal(badRes.status, 422); assert.ok(badRes.json.fieldErrors["value.email"]);
    const good = fix("pemuda.baru@contoh.invalid"); good.set("file.idPhoto", new Blob([new Uint8Array(img)], { type: "image/jpeg" }), "ktp2.jpg");
    const ok = await api.call("POST", "/ipit/registrations/resubmit", { form: good });
    assert.equal(ok.status, 200, JSON.stringify(ok.json)); assert.equal(ok.json.status, "menunggu-verifikasi"); assert.equal(ok.json.revisionCount, 1);
    assert.equal((await api.call("POST", "/ipit/registrations/resubmit", { form: good })).json.code, "NOT_REVISABLE");
    const det2 = (await api.call("GET", `/ipit/registrations/${id}`, { token: pa })).json;
    assert.equal(det2.profile.email, "pemuda.baru@contoh.invalid"); assert.equal(det2.fullName, "Pemuda Sintetis", "isian yang tidak diminta tidak berubah");
    assert.equal(det2.documents.filter((x: { docType: string }) => x.docType === "idPhoto").length, 1);
    assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM youth_registration_documents WHERE registration_id = ?", id)!.n, 3, "dokumen lama tetap tersimpan (riwayat)");
    assert.ok(q.one(w.d.db, "SELECT 1 FROM notifications WHERE kind = 'registration.resubmitted' AND user_id = ?", w.pa.id));

    // Setujui → akun pendamping dibuat TERKUNCI (tanpa kata sandi yang diketahui siapa pun); pendaftar mengaktifkan sendiri
    const ap = await api.call("POST", `/ipit/registrations/${id}/decision`, { token: pa, body: { decision: "approve", note: "" } });
    assert.equal(ap.status, 200, JSON.stringify(ap.json));
    assert.deepEqual(ap.json.account, { userId: ap.json.account.userId, email: "pemuda.baru@contoh.invalid", activationPending: true });
    assert.ok(!("temporaryPassword" in ap.json.account), "tidak ada kata sandi yang dikembalikan ke admin");
    const u = q.one<{ role: string; province: string; must_change_password: number; activation_pending: number; name: string }>(w.d.db, "SELECT role, province, must_change_password, activation_pending, name FROM users WHERE email = ?", "pemuda.baru@contoh.invalid")!;
    assert.deepEqual([u.role, u.province, u.must_change_password, u.activation_pending, u.name], ["youth_companion", "Jawa Barat", 0, 1, "Pemuda Sintetis"]);
    assert.equal((await api.call("POST", `/ipit/registrations/${id}/decision`, { token: sa, body: { decision: "reject", note: "Coba tolak setelah disetujui." } })).json.code, "DECISION_NOT_ALLOWED");
    assert.throws(() => q.run(w.d.db, "UPDATE youth_registrations SET status = 'ditolak' WHERE id = ?", id), /final/);
    const hist = (await api.call("GET", `/ipit/registrations/${id}`, { token: sa })).json;
    assert.deepEqual(hist.history.map((h: { action: string }) => h.action), ["revise", "resubmit", "approve"]); assert.equal(hist.accountActivation, "pending");
    const pend = (await api.call("POST", "/ipit/registrations/status", { body: { registrationNumber: number, birthDate: BIRTH } })).json;
    assert.deepEqual([pend.status, pend.accountActivation, pend.loginEmail], ["disetujui", "pending", "pemuda.baru@contoh.invalid"]);
    // Belum aktif: login ditolak dengan pesan generik
    assert.equal((await api.call("POST", "/ipit/auth/token", { body: { email: "pemuda.baru@contoh.invalid", password: "apa-saja-1234" } })).json.code, "INVALID_CREDENTIALS");

    // Aktivasi: tanggal lahir salah → 404 generik; sandi lemah → 422; berhasil sekali; kedua kali ditolak
    const NEWPW = "Sandi-Pemuda-Sendiri-1";
    assert.equal((await api.call("POST", "/ipit/registrations/activate", { body: { registrationNumber: number, birthDate: "1999-01-01", password: NEWPW } })).status, 404);
    const weak = await api.call("POST", "/ipit/registrations/activate", { body: { registrationNumber: number, birthDate: BIRTH, password: "pendek" } });
    assert.equal(weak.status, 422); assert.ok(weak.json.fieldErrors.password);
    const act = await api.call("POST", "/ipit/registrations/activate", { body: { registrationNumber: number, birthDate: BIRTH, password: NEWPW } });
    assert.equal(act.status, 200, JSON.stringify(act.json)); assert.deepEqual(act.json, { activated: true, email: "pemuda.baru@contoh.invalid" });
    assert.ok(!JSON.stringify(q.all(w.d.db, "SELECT detail_json FROM audit_logs")).includes(NEWPW), "kata sandi tidak masuk audit");
    assert.ok(q.one(w.d.db, "SELECT 1 FROM audit_logs WHERE action = 'registration.account_activated' AND entity_id = ?", id));
    assert.equal((await api.call("POST", "/ipit/registrations/activate", { body: { registrationNumber: number, birthDate: BIRTH, password: "Pengambilalihan-123" } })).json.code, "ALREADY_ACTIVATED");
    assert.equal((await api.call("POST", "/ipit/registrations/status", { body: { registrationNumber: number, birthDate: BIRTH } })).json.status, "aktif");
    assert.equal((await api.call("GET", `/ipit/registrations/${id}`, { token: sa })).json.accountActivation, "active");

    const login = await api.call("POST", "/ipit/auth/token", { body: { email: "pemuda.baru@contoh.invalid", password: NEWPW } });
    assert.equal(login.status, 200); assert.ok(!login.json.user.mustChangePassword, "tidak perlu ganti sandi: pemuda membuat sandinya sendiri"); const tok = login.json.token as string;
    assert.equal((await api.call("GET", "/ipit/notifications", { token: tok })).json.items[0].kind, "registration.approved");
    assert.equal((await api.call("GET", "/ipit/dashboard/overview", { token: tok })).status, 200);
    assert.equal((await api.call("GET", "/ipit/applications/me", { token: tok })).json.status, "aktif");

    // Gerbang kata sandi wajib diganti (must_change_password) tetap ditegakkan server
    q.run(w.d.db, "UPDATE users SET must_change_password = 1 WHERE email = ?", "pemuda.baru@contoh.invalid");
    const blocked = await api.call("GET", "/ipit/dashboard/overview", { token: tok }); assert.equal(blocked.status, 403); assert.equal(blocked.json.code, "PASSWORD_CHANGE_REQUIRED");
    assert.equal((await api.call("GET", "/ipit/auth/session", { token: tok })).json.mustChangePassword, true);
    assert.equal((await api.call("POST", "/ipit/auth/password", { token: tok, body: { currentPassword: NEWPW, newPassword: "Sandi-Baru-Pemuda-2" } })).status, 200);
    assert.equal((await api.call("GET", "/ipit/dashboard/overview", { token: tok })).status, 200);
  } finally { await api.close(); }
});

test("REG-REVIEW: tolak final (NIK tidak dapat mendaftar ulang), buka kembali, email bentrok, append-only, batas laju per nomor", async () => {
  const w = await makeWorld(); const api = await startApi(w);
  try {
    const sa = await api.as("sa@t.id");
    const a = await api.call("POST", "/ipit/registrations", { form: await regForm("3273010302010011", "pemuda.a@contoh.invalid") });
    const b = await api.call("POST", "/ipit/registrations", { form: await regForm("3273010302010012", "c1@t.id") });
    assert.equal(a.status, 201); assert.equal(b.status, 201);
    const idOf = (n: string) => q.one<{ id: string }>(w.d.db, "SELECT id FROM youth_registrations WHERE registration_number = ?", n)!.id;
    const ida = idOf(a.json.registrationNumber), idb = idOf(b.json.registrationNumber);

    assert.equal((await api.call("POST", `/ipit/registrations/${ida}/decision`, { token: sa, body: { decision: "reject" } })).status, 422);
    const rj = await api.call("POST", `/ipit/registrations/${ida}/decision`, { token: sa, body: { decision: "reject", note: "Usia di luar ketentuan program." } });
    assert.equal(rj.status, 200); assert.equal(rj.json.status, "ditolak");
    assert.equal((await api.call("POST", "/ipit/registrations", { form: await regForm("3273010302010011", "lain@contoh.invalid") })).json.code, "DUPLICATE_REGISTRATION");
    const pub = await api.call("POST", "/ipit/registrations/status", { body: { registrationNumber: a.json.registrationNumber, birthDate: BIRTH } });
    assert.equal(pub.json.status, "ditolak"); assert.match(pub.json.publicNote, /Usia/);
    assert.equal((await api.call("POST", `/ipit/registrations/${ida}/decision`, { token: sa, body: { decision: "approve" } })).json.code, "DECISION_NOT_ALLOWED");
    const ro = await api.call("POST", `/ipit/registrations/${ida}/decision`, { token: sa, body: { decision: "reopen", note: "Dibuka kembali: tanggal lahir salah ketik.", fields: ["birthDate"] } });
    assert.equal(ro.status, 200); assert.equal(ro.json.status, "perlu-perbaikan");

    // Email pendaftar sudah dipakai akun lain saat dikirim → pemeriksaan otomatis langsung meminta perbaikan email (keputusan sistem)
    const autoRev = q.one<{ status: string; revision_fields_json: string }>(w.d.db, "SELECT status, revision_fields_json FROM youth_registrations WHERE id = ?", idb)!;
    assert.deepEqual([autoRev.status, JSON.parse(autoRev.revision_fields_json)], ["perlu-perbaikan", ["email"]]);
    const hb = (await api.call("GET", `/ipit/registrations/${idb}`, { token: sa })).json;
    assert.deepEqual(hb.history.map((h: { action: string; actorName: string }) => [h.action, h.actorName]), [["revise", "Sistem (pemeriksaan otomatis)"]]);
    assert.equal(hb.check.outcome, "revise"); assert.ok(hb.check.findings.some((f: { code: string }) => f.code === "EMAIL_IN_USE"));
    // Email baru dipakai akun lain SETELAH dikirim → setujui ditolak EMAIL_IN_USE, tidak ada akun dibuat, status tetap
    const c = await api.call("POST", "/ipit/registrations", { form: await regForm("3273010302010013", "pemuda.c@contoh.invalid") });
    const idc = idOf(c.json.registrationNumber);
    await createUser(w.d.db, { email: "pemuda.c@contoh.invalid", name: "Akun Lain", password: PW, role: "youth_companion" }, w.clock.t);
    const em = await api.call("POST", `/ipit/registrations/${idc}/decision`, { token: sa, body: { decision: "approve" } });
    assert.equal(em.json.code, "EMAIL_IN_USE");
    assert.equal(q.one<{ status: string }>(w.d.db, "SELECT status FROM youth_registrations WHERE id = ?", idc)!.status, "menunggu-verifikasi");

    // Riwayat keputusan append-only; status tak dikenal ditolak DB
    assert.throws(() => q.run(w.d.db, "UPDATE youth_registration_decisions SET note = 'ubah'"), /append-only/);
    assert.throws(() => q.run(w.d.db, "DELETE FROM youth_registration_decisions"), /append-only/);
    assert.throws(() => q.run(w.d.db, "UPDATE youth_registrations SET status = 'aktif' WHERE id = ?", idc), /status tidak dikenal/);

    // Tebak tanggal lahir: dibatasi per nomor (10/jam) walau IP berganti tidak diuji di sini
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) statuses.push((await api.call("POST", "/ipit/registrations/status", { body: { registrationNumber: b.json.registrationNumber, birthDate: `1990-01-${String(i + 1).padStart(2, "0")}` } })).status);
    assert.ok(statuses.includes(429), `batas laju: ${statuses}`); assert.ok(!statuses.includes(200));
  } finally { await api.close(); }
});

test("REG-ACTIVATE: atur ulang kata sandi oleh Super Admin menutup aktivasi lewat Cek Status (cegah pengambilalihan); akun nonaktif tidak dapat diaktifkan", async () => {
  const w = await makeWorld(); const api = await startApi(w);
  try {
    const sa = await api.as("sa@t.id");
    const a = await api.call("POST", "/ipit/registrations", { form: await regForm("3273010302010021", "pemuda.x@contoh.invalid") });
    const b = await api.call("POST", "/ipit/registrations", { form: await regForm("3273010302010022", "pemuda.y@contoh.invalid") });
    const idOf = (n: string) => q.one<{ id: string }>(w.d.db, "SELECT id FROM youth_registrations WHERE registration_number = ?", n)!.id;
    // Aktivasi sebelum disetujui → ditolak
    assert.equal((await api.call("POST", "/ipit/registrations/activate", { body: { registrationNumber: a.json.registrationNumber, birthDate: BIRTH, password: "Sandi-Pemuda-X-123" } })).json.code, "NOT_APPROVED");
    const ax = await api.call("POST", `/ipit/registrations/${idOf(a.json.registrationNumber)}/decision`, { token: sa, body: { decision: "approve" } });
    const by = await api.call("POST", `/ipit/registrations/${idOf(b.json.registrationNumber)}/decision`, { token: sa, body: { decision: "approve" } });
    assert.equal(ax.status, 200); assert.equal(by.status, 200);
    // Pemuda X lupa nomor → Super Admin mengatur ulang kata sandi → aktivasi lewat Cek Status tertutup
    assert.equal((await api.call("POST", `/ipit/admin/users/${ax.json.account.userId}/password-reset`, { token: sa, body: { password: "Dari-Admin-12345", reason: "Verifikasi identitas tiket #12" } })).status, 200);
    assert.equal((await api.call("POST", "/ipit/registrations/activate", { body: { registrationNumber: a.json.registrationNumber, birthDate: BIRTH, password: "Pengambilalihan-123" } })).json.code, "ALREADY_ACTIVATED");
    assert.equal((await api.call("POST", "/ipit/auth/token", { body: { email: "pemuda.x@contoh.invalid", password: "Dari-Admin-12345" } })).status, 200);
    // Akun Y dinonaktifkan sebelum diaktifkan → ditolak
    q.run(w.d.db, "UPDATE users SET active = 0 WHERE id = ?", by.json.account.userId);
    assert.equal((await api.call("POST", "/ipit/registrations/activate", { body: { registrationNumber: b.json.registrationNumber, birthDate: BIRTH, password: "Sandi-Pemuda-Y-123" } })).json.code, "ACCOUNT_INACTIVE");
    assert.equal((await api.call("POST", "/ipit/registrations/status", { body: { registrationNumber: b.json.registrationNumber, birthDate: BIRTH } })).json.accountActivation, "inactive");
  } finally { await api.close(); }
});
