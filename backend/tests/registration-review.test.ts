// Keputusan pendaftaran pemuda (keputusan pemilik 2026-12-04) lewat HTTP nyata: cakupan verifikator, setujui/perbaiki/tolak/buka kembali,
// cek status & perbaikan publik (nomor + tanggal lahir), akun otomatis dengan kata sandi sementara yang wajib diganti, append-only, batas laju.
import { test } from "node:test";
import assert from "node:assert/strict";
import { q } from "../src/db";
import { createUser } from "../src/auth";
import { jpeg, makeWorld, PW } from "./helpers";
import { startApi } from "./http-helper";

const BIRTH = "2001-02-03";
async function regForm(nik: string, email: string, over: Record<string, string> = {}) {
  const img = await jpeg(7); const f = new FormData();
  const v: Record<string, string> = { fullName: "Pemuda Sintetis", nik, birthPlace: "Bandung", birthDate: BIRTH, gender: "L", whatsapp: "081234500009", email, provinceId: "32", provinceName: "Jawa Barat", regencyId: "3273", regencyName: "Bandung",
    districtId: "1", districtName: "Cileunyi", villageId: "1", villageName: "Cibiru", address: "Jl. Sintetis 9", postalCode: "40625", education: "s1", institution: "Universitas Contoh", occupation: "mahasiswa", experience: "", motivation: "Membantu petani di desa.", ...over };
  for (const [k, x] of Object.entries(v)) f.set(k, x);
  f.set("profilePhoto", new Blob([new Uint8Array(img)], { type: "image/jpeg" }), "foto.jpg"); f.set("idPhoto", new Blob([new Uint8Array(img)], { type: "image/jpeg" }), "ktp.jpg");
  return f;
}

test("REG-REVIEW: cakupan verifikator, minta perbaikan → pendaftar memperbaiki → setujui → akun wajib ganti sandi", async () => {
  const w = await makeWorld(); const api = await startApi(w);
  try {
    await createUser(w.d.db, { email: "pa2@t.id", name: "pa2", password: PW, role: "provincial_admin", province: "Jawa Timur" }, w.clock.t);
    const sub = await api.call("POST", "/ipit/registrations", { form: await regForm("3273010202010001", "pemuda.lama@contoh.invalid") });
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
    assert.equal(det.status, 200); assert.equal(det.json.profile.email, "pemuda.lama@contoh.invalid"); assert.ok(!JSON.stringify(det.json).includes("3273010202010001"));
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
    const img = await jpeg(9);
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

    // Setujui → akun pendamping dibuat dengan kata sandi sementara (dikembalikan sekali, tidak dicatat)
    const ap = await api.call("POST", `/ipit/registrations/${id}/decision`, { token: pa, body: { decision: "approve", note: "" } });
    assert.equal(ap.status, 200, JSON.stringify(ap.json)); const temp = ap.json.account.temporaryPassword as string;
    assert.equal(ap.json.account.email, "pemuda.baru@contoh.invalid"); assert.ok(temp.length >= 16);
    const u = q.one<{ role: string; province: string; must_change_password: number; name: string }>(w.d.db, "SELECT role, province, must_change_password, name FROM users WHERE email = ?", "pemuda.baru@contoh.invalid")!;
    assert.deepEqual([u.role, u.province, u.must_change_password, u.name], ["youth_companion", "Jawa Barat", 1, "Pemuda Sintetis"]);
    assert.ok(!JSON.stringify(q.all(w.d.db, "SELECT detail_json FROM audit_logs")).includes(temp), "kata sandi sementara tidak masuk audit");
    assert.equal((await api.call("POST", `/ipit/registrations/${id}/decision`, { token: sa, body: { decision: "reject", note: "Coba tolak setelah disetujui." } })).json.code, "DECISION_NOT_ALLOWED");
    assert.throws(() => q.run(w.d.db, "UPDATE youth_registrations SET status = 'ditolak' WHERE id = ?", id), /final/);
    assert.equal((await api.call("POST", "/ipit/registrations/status", { body: { registrationNumber: number, birthDate: BIRTH } })).json.status, "aktif");
    const hist = (await api.call("GET", `/ipit/registrations/${id}`, { token: sa })).json.history.map((h: { action: string }) => h.action);
    assert.deepEqual(hist, ["revise", "resubmit", "approve"]);

    // Akun baru: hanya sesi/ganti sandi sampai kata sandi sementara diganti
    const login = await api.call("POST", "/ipit/auth/token", { body: { email: "pemuda.baru@contoh.invalid", password: temp } });
    assert.equal(login.status, 200); assert.equal(login.json.user.mustChangePassword, true); const tok = login.json.token as string;
    const blocked = await api.call("GET", "/ipit/dashboard/overview", { token: tok }); assert.equal(blocked.status, 403); assert.equal(blocked.json.code, "PASSWORD_CHANGE_REQUIRED");
    assert.equal((await api.call("GET", "/ipit/notifications", { token: tok })).json.items[0].kind, "registration.approved");
    assert.equal((await api.call("POST", "/ipit/auth/password", { token: tok, body: { currentPassword: temp, newPassword: "Sandi-Baru-Pemuda-1" } })).status, 200);
    assert.equal((await api.call("GET", "/ipit/auth/session", { token: tok })).json.mustChangePassword, false);
    assert.equal((await api.call("GET", "/ipit/dashboard/overview", { token: tok })).status, 200);
    assert.equal((await api.call("GET", "/ipit/applications/me", { token: tok })).json.status, "aktif");
  } finally { await api.close(); }
});

test("REG-REVIEW: tolak final (NIK tidak dapat mendaftar ulang), buka kembali, email bentrok, append-only, batas laju per nomor", async () => {
  const w = await makeWorld(); const api = await startApi(w);
  try {
    const sa = await api.as("sa@t.id");
    const a = await api.call("POST", "/ipit/registrations", { form: await regForm("3273010202010011", "pemuda.a@contoh.invalid") });
    const b = await api.call("POST", "/ipit/registrations", { form: await regForm("3273010202010012", "c1@t.id") });
    assert.equal(a.status, 201); assert.equal(b.status, 201);
    const idOf = (n: string) => q.one<{ id: string }>(w.d.db, "SELECT id FROM youth_registrations WHERE registration_number = ?", n)!.id;
    const ida = idOf(a.json.registrationNumber), idb = idOf(b.json.registrationNumber);

    assert.equal((await api.call("POST", `/ipit/registrations/${ida}/decision`, { token: sa, body: { decision: "reject" } })).status, 422);
    const rj = await api.call("POST", `/ipit/registrations/${ida}/decision`, { token: sa, body: { decision: "reject", note: "Usia di luar ketentuan program." } });
    assert.equal(rj.status, 200); assert.equal(rj.json.status, "ditolak");
    assert.equal((await api.call("POST", "/ipit/registrations", { form: await regForm("3273010202010011", "lain@contoh.invalid") })).json.code, "DUPLICATE_REGISTRATION");
    const pub = await api.call("POST", "/ipit/registrations/status", { body: { registrationNumber: a.json.registrationNumber, birthDate: BIRTH } });
    assert.equal(pub.json.status, "ditolak"); assert.match(pub.json.publicNote, /Usia/);
    assert.equal((await api.call("POST", `/ipit/registrations/${ida}/decision`, { token: sa, body: { decision: "approve" } })).json.code, "DECISION_NOT_ALLOWED");
    const ro = await api.call("POST", `/ipit/registrations/${ida}/decision`, { token: sa, body: { decision: "reopen", note: "Dibuka kembali: tanggal lahir salah ketik.", fields: ["birthDate"] } });
    assert.equal(ro.status, 200); assert.equal(ro.json.status, "perlu-perbaikan");

    // Email pendaftar sudah dipakai akun lain → tidak ada akun dibuat, status tetap
    const em = await api.call("POST", `/ipit/registrations/${idb}/decision`, { token: sa, body: { decision: "approve" } });
    assert.equal(em.json.code, "EMAIL_IN_USE");
    assert.equal(q.one<{ status: string }>(w.d.db, "SELECT status FROM youth_registrations WHERE id = ?", idb)!.status, "menunggu-verifikasi");

    // Riwayat keputusan append-only; status tak dikenal ditolak DB
    assert.throws(() => q.run(w.d.db, "UPDATE youth_registration_decisions SET note = 'ubah'"), /append-only/);
    assert.throws(() => q.run(w.d.db, "DELETE FROM youth_registration_decisions"), /append-only/);
    assert.throws(() => q.run(w.d.db, "UPDATE youth_registrations SET status = 'aktif' WHERE id = ?", idb), /status tidak dikenal/);

    // Tebak tanggal lahir: dibatasi per nomor (10/jam) walau IP berganti tidak diuji di sini
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) statuses.push((await api.call("POST", "/ipit/registrations/status", { body: { registrationNumber: b.json.registrationNumber, birthDate: `1990-01-${String(i + 1).padStart(2, "0")}` } })).status);
    assert.ok(statuses.includes(429), `batas laju: ${statuses}`); assert.ok(!statuses.includes(200));
  } finally { await api.close(); }
});
