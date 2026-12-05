// Pemeriksaan otomatis pendaftaran TANPA AI (keputusan pemilik 2026-12-04): aturan NIK & isian, email bentrok, kualitas foto KTP/profil
// (buram, gelap, silau, resolusi) dihitung di server; foto dikompres sebelum disimpan; batas ukuran unggah.
import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { q } from "../src/db";
import { sniff } from "../src/images";
import { jpeg, ktpJpeg, makeWorld } from "./helpers";
import { startApi, postRegistration, drainChecks } from "./http-helper";
import { decideOutcome, deterministicFindings, imageFindings, parseNik, type CheckFinding } from "../../src/features/ipit/registration-checks";
import { ktpQualityIssues, measureGray, profileQualityIssues } from "../../src/features/ipit/image-quality";

const BIRTH = "2001-02-03";
const NIK = "3273010302010031"; // 327301 | 03-02-01 | 0031 → laki-laki, lahir 3 Feb 2001 — cocok dengan BIRTH

const ktpImage = (o: { blur?: number; dark?: number; png?: boolean; nik?: string } = {}) => ktpJpeg(o.nik ?? NIK, o);
const blob = (b: Buffer, type = "image/jpeg") => new Blob([new Uint8Array(b)], { type });
async function regForm(nik: string, email: string, over: Record<string, string> = {}, files: { idPhoto?: Buffer; idType?: string; profilePhoto?: Buffer } = {}) {
  const f = new FormData();
  const v: Record<string, string> = { fullName: "Pemuda Sintetis", nik, birthPlace: "Bandung", birthDate: BIRTH, gender: "L", whatsapp: "081234500009", email, provinceId: "32", provinceName: "Jawa Barat", regencyId: "3273", regencyName: "Bandung",
    districtId: "1", districtName: "Cileunyi", villageId: "1", villageName: "Cibiru", address: "Jl. Sintetis 9", postalCode: "40625", education: "s1", institution: "Universitas Contoh", occupation: "mahasiswa", experience: "", motivation: "Membantu petani di desa.", ...over };
  for (const [k, x] of Object.entries(v)) f.set(k, x);
  f.set("profilePhoto", blob(files.profilePhoto ?? await jpeg(7)), "foto.jpg");
  f.set("idPhoto", blob(files.idPhoto ?? await ktpImage({ nik }), files.idType ?? "image/jpeg"), files.idType === "image/png" ? "ktp.png" : "ktp.jpg");
  return f;
}
const P = { fullName: "Pemuda Sintetis", birthPlace: "Bandung", birthDate: BIRTH, gender: "L", address: "Jl. Sintetis 9", institution: "Universitas Contoh", motivation: "Membantu petani di desa." };
const codes = (f: CheckFinding[]) => f.filter((x) => x.severity !== "ok").map((x) => `${x.code}:${x.severity}`);
type W = Awaited<ReturnType<typeof makeWorld>>;
const stOf = (w: W, id: string) => ({ ...q.one<{ status: string; revision_fields_json: string | null; public_note: string | null }>(w.d.db, "SELECT status, revision_fields_json, public_note FROM youth_registrations WHERE id = ?", id)! });
const idOf = (w: W, n: string) => q.one<{ id: string }>(w.d.db, "SELECT id FROM youth_registrations WHERE registration_number = ?", n)!.id;
const notified = (w: W, kind: string) => q.all(w.d.db, "SELECT 1 FROM notifications WHERE kind = ? AND user_id = ?", kind, w.pa.id).length;
const NO_AI = /\bAI\b|Anthropic|Claude|kecerdasan/i;

test("aturan NIK, isian & hasil (tanpa foto): struktur NIK, tanggal lahir/jenis kelamin, isian asal, batas 3 putaran", () => {
  assert.deepEqual(parseNik(NIK), { ok: true, provinceCode: "32", regencyCode: "3273", districtCode: "327301", day: 3, month: 2, yy: 1, gender: "L" });
  const f = parseNik("3273014302010031"); assert.ok(f.ok && f.gender === "P" && f.day === 3, "perempuan: tanggal + 40");
  for (const [bad, why] of [["9973010302010031", /provinsi/], ["3200010302010031", /kabupaten/], ["3273013202010031", /Tanggal/], ["3273013013010031", /Bulan/], ["3273010302010000", /urut/], ["32730103020100", /16 digit/]] as const) {
    const r = parseNik(bad); assert.ok(!r.ok && why.test(r.reason), `${bad}: ${JSON.stringify(r)}`);
  }
  assert.deepEqual(codes(deterministicFindings(NIK, P)), []);
  assert.deepEqual(codes(deterministicFindings(NIK, { ...P, birthDate: "2001-03-02", gender: "P" })), ["NIK_BIRTHDATE_MISMATCH:fix", "NIK_GENDER_MISMATCH:fix"]);
  assert.deepEqual(codes(deterministicFindings("9973010302010031", P)), ["NIK_INVALID:hard"]);
  assert.deepEqual(codes(deterministicFindings(NIK, { ...P, fullName: "asdf", motivation: "aaaaaa", address: "-" })), ["TEXT_PLACEHOLDER:fix", "TEXT_PLACEHOLDER:fix", "TEXT_PLACEHOLDER:fix"]);

  const ok = [...deterministicFindings(NIK, P), ...imageFindings("idPhoto", [])];
  assert.equal(decideOutcome(ok, { imageChecked: true, autoRevisions: 0 }).outcome, "pass");
  assert.equal(decideOutcome(ok, { imageChecked: false, autoRevisions: 0 }).outcome, "manual", "foto tidak terperiksa → tidak pernah 'lolos'");
  assert.equal(decideOutcome(deterministicFindings("9973010302010031", P), { imageChecked: true, autoRevisions: 0 }).outcome, "reject");
  const det = deterministicFindings(NIK, { ...P, birthDate: "2001-03-02" });
  assert.equal(decideOutcome(det, { imageChecked: true, autoRevisions: 2 }).outcome, "revise");
  assert.equal(decideOutcome(det, { imageChecked: true, autoRevisions: 3 }).outcome, "reject", "aturan pasti masih dilanggar setelah 3 putaran → tolak");
  const blurry = imageFindings("idPhoto", [{ code: "KTP_BLURRY", severity: "fix", message: "Foto KTP buram." }]);
  assert.deepEqual(decideOutcome(blurry, { imageChecked: true, autoRevisions: 0 }).fields, ["idPhoto"]);
  assert.equal(decideOutcome(blurry, { imageChecked: true, autoRevisions: 3 }).outcome, "manual", "foto masih buram setelah 3 putaran → admin, bukan tolak");
});

test("rumus kualitas foto (murni): rata = pudar, gelap, silau, terlalu kecil, pola tajam = baik", () => {
  const W = 200, H = 120; const px = (fn: (x: number, y: number) => number) => Uint8Array.from({ length: W * H }, (_, i) => fn(i % W, Math.floor(i / W)));
  const m = measureGray(px((x, y) => ((x >> 2) + (y >> 2)) % 2 ? 30 : 220), W, H, 1600, 1010);
  assert.ok(m.sharpness > 1000 && m.contrast > 80, JSON.stringify(m)); assert.deepEqual(ktpQualityIssues(m), []);
  assert.deepEqual(ktpQualityIssues(measureGray(px(() => 128), W, H, 1600, 1010)).map((x) => x.code), ["KTP_LOW_CONTRAST"]);
  assert.deepEqual(ktpQualityIssues(measureGray(px((x, y) => ((x >> 2) + (y >> 2)) % 2 ? 5 : 60), W, H, 1600, 1010)).map((x) => x.code), ["KTP_TOO_DARK"]);
  assert.deepEqual(ktpQualityIssues(measureGray(px((x, y) => x < 80 ? 255 : ((x >> 2) + (y >> 2)) % 2 ? 30 : 200), W, H, 1600, 1010)).map((x) => x.code), ["KTP_GLARE"]);
  assert.deepEqual(ktpQualityIssues({ ...m, width: 400, height: 260 }).map((x) => x.code), ["KTP_TOO_SMALL"]);
  assert.deepEqual(profileQualityIssues({ ...m, brightness: 20 }).map((x) => x.code), ["PROFILE_TOO_DARK"]);
  assert.deepEqual(profileQualityIssues({ ...m, sharpness: 1 }), [], "foto profil: ketajaman tidak dinilai (latar kabur wajar)");
});

test("REG-CHECK: foto KTP jelas → lolos (tetap menunggu admin); foto dikompres ≤1600 px tanpa EXIF; nilai kualitas tampil di admin", async () => {
  const w = await makeWorld(); const api = await startApi(w);
  try {
    const big = await sharp(await ktpImage()).resize({ width: 3000 }).withMetadata({ exif: { IFD0: { Make: "KameraUji" } } }).jpeg({ quality: 80 }).toBuffer();
    assert.ok(big.length < 2 * 1024 * 1024, `contoh ${big.length} B harus < 2 MB`);
    const s = await postRegistration(api, { form: await regForm(NIK, "pemuda.ok@contoh.invalid", {}, { idPhoto: big }) });
    assert.equal(s.status, 201, JSON.stringify(s.json)); const id = idOf(w, s.json.registrationNumber);
    assert.equal(stOf(w, id).status, "menunggu-verifikasi", "lolos TIDAK berarti disetujui");
    assert.equal(notified(w, "registration.submitted"), 1);
    const doc = q.one<{ storage_key: string; mime: string; size_bytes: number }>(w.d.db, "SELECT storage_key, mime, size_bytes FROM youth_registration_documents WHERE registration_id = ? AND doc_type = 'idPhoto'", id)!;
    const stored = (await w.d.store.get(doc.storage_key))!;
    const meta = await sharp(stored).metadata();
    assert.equal(doc.mime, "image/jpeg"); assert.equal(meta.width, 1600); assert.ok(!meta.exif, "metadata EXIF dibuang");
    assert.ok(doc.size_bytes < big.length, `tersimpan ${doc.size_bytes} B < asli ${big.length} B`); assert.equal(doc.size_bytes, stored.length);
    const sa = await api.as("sa@t.id");
    const det = (await api.call("GET", `/ipit/registrations/${id}`, { token: sa })).json;
    assert.equal(det.check.outcome, "pass"); assert.ok(det.check.findings.some((f: { code: string }) => f.code === "KTP_QUALITY_OK"));
    assert.equal(det.check.metrics.idPhoto.width, 1600); assert.ok(det.check.metrics.idPhoto.sharpness > 70);
    assert.ok(!JSON.stringify(det.check).includes(NIK) && !JSON.stringify(det.check).includes("Pemuda Sintetis"), "hasil pemeriksaan tanpa data pribadi");
    assert.equal((await api.call("GET", "/ipit/registrations", { token: sa })).json.items[0].checkOutcome, "pass");
  } finally { await api.close(); }
});

test("REG-CHECK: foto KTP buram → minta unggah ulang otomatis (tanpa menyebut AI) → foto jelas → lolos; KTP gelap juga diminta ulang", async () => {
  const w = await makeWorld(); const api = await startApi(w);
  try {
    const s = await postRegistration(api, { form: await regForm(NIK, "pemuda.rev@contoh.invalid", {}, { idPhoto: await ktpImage({ blur: 6 }) }) }); const id = idOf(w, s.json.registrationNumber);
    const st = stOf(w, id);
    assert.equal(st.status, "perlu-perbaikan"); assert.deepEqual(JSON.parse(st.revision_fields_json!), ["idPhoto"]);
    assert.match(st.public_note!, /Hasil verifikasi/); assert.match(st.public_note!, /buram/); assert.ok(!NO_AI.test(st.public_note!));
    assert.equal(notified(w, "registration.submitted"), 0, "tidak membebani admin");
    assert.deepEqual({ ...q.one(w.d.db, "SELECT action, by_system, actor_id FROM youth_registration_decisions WHERE registration_id = ?", id) }, { action: "revise", by_system: 1, actor_id: null });
    assert.ok(q.one(w.d.db, "SELECT 1 FROM audit_logs WHERE action = 'registration.auto_revise' AND entity_id = ?", id));
    const pub = (await api.call("POST", "/ipit/registrations/status", { body: { registrationNumber: s.json.registrationNumber, birthDate: BIRTH } })).json;
    assert.deepEqual(pub.revisionFields, ["idPhoto"]); assert.ok(!NO_AI.test(JSON.stringify(pub)));
    const f = new FormData(); f.set("registrationNumber", s.json.registrationNumber); f.set("birthDate", BIRTH);
    f.set("file.idPhoto", blob(await ktpImage()), "ktp-baru.jpg");
    const rs = await api.call("POST", "/ipit/registrations/resubmit", { form: f });
    assert.equal(rs.status, 202, JSON.stringify(rs.json)); assert.equal(rs.json.status, "menunggu-verifikasi"); assert.equal(rs.json.checkInProgress, true);
    await drainChecks(api);
    assert.equal(notified(w, "registration.resubmitted"), 1);
    assert.equal(q.all(w.d.db, "SELECT 1 FROM registration_checks WHERE registration_id = ?", id).length, 2);

    const g = await postRegistration(api, { form: await regForm("3273010302010032", "gelap@contoh.invalid", {}, { idPhoto: await ktpImage({ dark: 0.15 }) }) });
    const ig = idOf(w, g.json.registrationNumber);
    assert.equal(stOf(w, ig).status, "perlu-perbaikan"); assert.match(stOf(w, ig).public_note!, /gelap/);
  } finally { await api.close(); }
});

test("REG-CHECK: NIK mustahil → tolak seketika; tanggal lahir ≠ NIK → minta perbaikan; 3 putaran gagal → tolak", async () => {
  const w = await makeWorld(); const api = await startApi(w);
  try {
    const bad = await postRegistration(api, { form: await regForm("9973010302010031", "palsu@contoh.invalid") });
    assert.equal(bad.status, 201); const idb = idOf(w, bad.json.registrationNumber);
    assert.equal(stOf(w, idb).status, "ditolak"); assert.match(stOf(w, idb).public_note!, /provinsi/); assert.ok(!NO_AI.test(stOf(w, idb).public_note!));
    const wrong = "2001-03-04";
    const s = await postRegistration(api, { form: await regForm("3273010302010041", "typo@contoh.invalid", { birthDate: wrong }) });
    const id = idOf(w, s.json.registrationNumber);
    assert.equal(stOf(w, id).status, "perlu-perbaikan"); assert.deepEqual(JSON.parse(stOf(w, id).revision_fields_json!), ["birthDate"]);
    let birth = wrong;
    for (let i = 0; i < 3; i++) {
      const f = new FormData(); const nb = `2001-03-0${5 + i}`;
      f.set("registrationNumber", s.json.registrationNumber); f.set("birthDate", birth); f.set("value.birthDate", nb);
      const rs = await api.call("POST", "/ipit/registrations/resubmit", { form: f }); assert.equal(rs.status, 202, JSON.stringify(rs.json)); birth = nb;
      assert.equal(rs.json.status, "menunggu-verifikasi"); assert.equal(rs.json.checkInProgress, true, "respons bukan hasil final");
      await drainChecks(api);
      assert.equal(stOf(w, id).status, i < 2 ? "perlu-perbaikan" : "ditolak", `putaran ${i + 1}`);
    }
    assert.match(stOf(w, id).public_note!, /3 kali perbaikan/);
  } finally { await api.close(); }
});

test("REG-UPLOAD: batas ukuran 2 MB, KTP harus foto (PDF ditolak), PNG disimpan sebagai JPEG", async () => {
  const w = await makeWorld(); const api = await startApi(w);
  try {
    const pdf = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
    const p = await postRegistration(api, { form: await regForm(NIK, "pdf@contoh.invalid", {}, { idPhoto: pdf, idType: "application/pdf" }) });
    assert.equal(p.status, 422); assert.ok(p.json.fieldErrors.idPhoto);
    const huge = Buffer.concat([await ktpImage(), Buffer.alloc(2 * 1024 * 1024)]);
    const h = await postRegistration(api, { form: await regForm(NIK, "besar@contoh.invalid", {}, { profilePhoto: huge }) });
    assert.equal(h.status, 422); assert.match(h.json.fieldErrors.profilePhoto, /2 MB/);
    assert.equal(q.all(w.d.db, "SELECT 1 FROM youth_registrations").length, 0);
    const png = await postRegistration(api, { form: await regForm(NIK, "png@contoh.invalid", {}, { idPhoto: await ktpImage({ png: true }), idType: "image/png" }) });
    assert.equal(png.status, 201, JSON.stringify(png.json));
    const doc = q.one<{ storage_key: string; mime: string; file_name: string }>(w.d.db, "SELECT storage_key, mime, file_name FROM youth_registration_documents WHERE doc_type = 'idPhoto'")!;
    assert.equal(doc.mime, "image/jpeg"); assert.equal(doc.file_name, "ktp.jpg"); assert.equal(sniff((await w.d.store.get(doc.storage_key))!)!.mime, "image/jpeg");
  } finally { await api.close(); }
});

test("REG-CHECK: periksa ulang oleh admin (cakupan provinsi, hanya status menunggu)", async () => {
  const w = await makeWorld(); const api = await startApi(w);
  try {
    const s = await postRegistration(api, { form: await regForm(NIK, "ulang@contoh.invalid") }); const id = idOf(w, s.json.registrationNumber);
    assert.equal((await api.call("POST", `/ipit/registrations/${id}/recheck`, { token: await api.as("rv@t.id") })).status, 403);
    const r1 = await api.call("POST", `/ipit/registrations/${id}/recheck`, { token: await api.as("pa@t.id") });
    assert.equal(r1.status, 200, JSON.stringify(r1.json)); assert.equal(r1.json.outcome, "pass"); assert.equal(r1.json.trigger, "recheck");
    assert.equal(notified(w, "registration.checked"), 1);
    const sa = await api.as("sa@t.id");
    assert.equal((await api.call("POST", `/ipit/registrations/${id}/decision`, { token: sa, body: { decision: "reject", note: "Ditolak admin untuk uji periksa ulang." } })).status, 200);
    assert.equal((await api.call("POST", `/ipit/registrations/${id}/recheck`, { token: sa })).json.code, "NOT_CHECKABLE");
  } finally { await api.close(); }
});

test("pembaca teks KTP (murni): kata khas, NIK dengan huruf mirip angka, baris berlabel NIK, hasil temuan", async () => {
  const { parseKtpText, ocrFindings } = await import("../../src/features/ipit/ktp-text");
  const t = parseKtpText("PROVINSI JAWA BARAT\nKOTA BANDUNG\nNIK : 3273 O1O3 0201 OO31\nNama : PEMUDA\nTempat/Tgl Lahir : BANDUNG, 03-02-2001\nJenis Kelamin : LAKI-LAKI\nAgama : ISLAM");
  assert.deepEqual(t.nikCandidates, [NIK]); assert.equal(t.nikLine, true);
  assert.ok(["PROVINSI", "KABUPATEN", "NAMA", "TEMPAT", "JENISKELAMIN", "AGAMA"].every((k) => t.keywords.includes(k)), t.keywords.join());
  assert.deepEqual(parseKtpText("SELAMAT DATANG\nBANDUNG 2026"), { keywords: [], nikCandidates: [], nikLine: false });
  const c = (txt: string, nik = NIK) => ocrFindings(nik, parseKtpText(txt)).map((x) => `${x.code}:${x.severity}`);
  assert.deepEqual(c("PROVINSI\nNIK : 3273010302010031\nNama"), ["KTP_NIK_MATCH:ok"]);
  assert.deepEqual(c("PROVINSI\nNIK : 3273010302010032\nNama"), ["KTP_NIK_NEAR:review"], "beda 1 digit = mungkin salah baca → admin");
  assert.deepEqual(c("PROVINSI\nNIK : 3507014412900007\nNama"), ["KTP_NIK_MISMATCH:fix"]);
  assert.deepEqual(c("PROVINSI JAWA BARAT\nNama\nAgama\nPekerjaan"), ["KTP_NIK_UNREADABLE:review"]);
  assert.deepEqual(c("SAWAH DI DESA"), ["KTP_NOT_DETECTED:fix"]);
  assert.deepEqual(ocrFindings(NIK, null).map((x) => x.code), ["KTP_OCR_UNAVAILABLE"]);
});

test("REG-OCR: bukan foto KTP / KTP orang lain → minta unggah ulang; NIK beda 1 digit → admin; KTP miring 90° tetap terbaca; foto KTP dipakai ulang → ditandai ke admin", async () => {
  const w = await makeWorld(); const api = await startApi(w); const sa = await api.as("sa@t.id");
  const submit = async (nik: string, email: string, idPhoto: Buffer) => idOf(w, (await postRegistration(api, { form: await regForm(nik, email, {}, { idPhoto }) })).json.registrationNumber);
  const check = async (id: string) => (await api.call("GET", `/ipit/registrations/${id}`, { token: sa })).json.check;
  try {
    // Foto tajam tetapi bukan KTP
    const notKtp = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1010"><rect width="1600" height="1010" fill="#7a5"/>${Array.from({ length: 8 }, (_, i) => `<text x="80" y="${140 + i * 110}" font-size="60" font-family="Arial" fill="#111">SELAMAT DATANG DI SAWAH KAMI ${i}</text>`).join("")}</svg>`)).jpeg().toBuffer();
    const a = await submit("3273010302010051", "bukan.ktp@contoh.invalid", notKtp);
    assert.equal(stOf(w, a).status, "perlu-perbaikan"); assert.deepEqual(JSON.parse(stOf(w, a).revision_fields_json!), ["idPhoto"]);
    assert.match(stOf(w, a).public_note!, /tidak terlihat seperti KTP/); assert.ok(!NO_AI.test(stOf(w, a).public_note!));

    // KTP milik orang lain (NIK berbeda jauh)
    const b = await submit("3273010302010061", "ktp.lain@contoh.invalid", await ktpJpeg("3507014412900007"));
    assert.equal(stOf(w, b).status, "perlu-perbaikan"); assert.match(stOf(w, b).public_note!, /NIK pada foto KTP tidak sama/);
    assert.ok(!stOf(w, b).public_note!.includes("3507014412900007"), "NIK hasil bacaan tidak ditampilkan");

    // NIK terbaca beda 1 digit → admin
    const c = await submit("3273010302010071", "beda.satu@contoh.invalid", await ktpJpeg("3273010302010074"));
    assert.equal(stOf(w, c).status, "menunggu-verifikasi"); assert.equal((await check(c)).outcome, "manual");

    // KTP difoto miring 90° (tanpa EXIF) → diputar otomatis, NIK cocok
    const rotated = await sharp(await ktpJpeg("3273010302010081")).rotate(90).jpeg().toBuffer();
    const d = await submit("3273010302010081", "miring@contoh.invalid", rotated);
    const cd = await check(d);
    assert.equal(cd.outcome, "pass", JSON.stringify(cd.findings)); assert.deepEqual([cd.ocr.ran, cd.ocr.nikRead, cd.ocr.nikMatch], [true, true, true]);
    assert.ok(cd.ocr.keywords.includes("PROVINSI")); assert.ok(!JSON.stringify(cd).includes("3273010302010081"), "NIK hasil OCR tidak disimpan/ditampilkan");

    // Foto KTP yang sama dipakai pendaftaran lain (dikompres ulang) → ditandai ke admin (di samping NIK tidak sama)
    const reused = await sharp(await ktpJpeg("3273010302010081")).rotate(90).resize({ width: 900 }).jpeg({ quality: 60 }).toBuffer();
    const e = await submit("3273010302010091", "pinjam.ktp@contoh.invalid", reused);
    const ce = await check(e);
    const dup = ce.findings.find((f: { code: string }) => f.code === "KTP_DUPLICATE_IMAGE");
    const regD = q.one<{ registration_number: string }>(w.d.db, "SELECT registration_number FROM youth_registrations WHERE id = ?", d)!.registration_number;
    assert.ok(dup && dup.message.includes(regD), JSON.stringify(ce.findings));
    assert.ok(!stOf(w, e).public_note?.includes(regD), "nomor pendaftaran lain tidak ditampilkan ke pendaftar");
    assert.ok(!(await check(b)).findings.some((f: { code: string }) => f.code === "KTP_DUPLICATE_IMAGE"), "KTP berbeda tidak dianggap sama");
  } finally { await api.close(); }
});

test("REG-ASYNC: respons pendaftaran TIDAK menunggu pemeriksaan otomatis (OCR dapat > 30 dtk); job tersimpan bersama pendaftaran; hasil diterapkan setelah job selesai", async () => {
  const w = await makeWorld(); const api = await startApi(w);
  try {
    // NIK mustahil → hasil pasti "tolak"; tetapi respons dikirim SEBELUM pemeriksaan berjalan (tidak ada worker di uji ini sampai drainChecks).
    const r = await api.call("POST", "/ipit/registrations", { form: await regForm("9973010302010031", "async@contoh.invalid") });
    assert.equal(r.status, 201); assert.match(r.json.registrationNumber, /^REG-2026-[A-Z2-9]{8}$/);
    const id = idOf(w, r.json.registrationNumber);
    assert.equal(stOf(w, id).status, "menunggu-verifikasi", "tersimpan dan menunggu; pemeriksaan belum diterapkan saat respons diterima");
    assert.deepEqual({ ...q.one(w.d.db, "SELECT status, revision, trigger, attempts FROM registration_check_jobs WHERE registration_id = ?", id) }, { status: "pending", revision: 0, trigger: "submit", attempts: 0 });
    const pub = (await api.call("POST", "/ipit/registrations/status", { body: { registrationNumber: r.json.registrationNumber, birthDate: BIRTH } })).json;
    assert.equal(pub.status, "menunggu-verifikasi"); assert.equal(pub.checkInProgress, true, "pendaftar melihat pemeriksaan masih berjalan");
    assert.equal(await drainChecks(api), 1);
    assert.equal(stOf(w, id).status, "ditolak", "hasil pemeriksaan diterapkan setelah selesai");
    assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM registration_checks WHERE registration_id = ? AND applied = 1", id)!.n, 1);
    assert.equal(q.one<{ status: string }>(w.d.db, "SELECT status FROM registration_check_jobs WHERE registration_id = ?", id)!.status, "completed");
    assert.equal(await drainChecks(api), 0, "job selesai tidak diproses ulang");
    // galat validasi tetap ditolak sinkron (422) tanpa membuat job
    const noDoc = await regForm("3273010302010031", "nodoc@contoh.invalid"); noDoc.delete("idPhoto");
    assert.equal((await api.call("POST", "/ipit/registrations", { form: noDoc })).status, 422);
    assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM registration_check_jobs")!.n, 1);
  } finally { await api.close(); }
});
