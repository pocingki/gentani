// Penutupan integrasi frontend↔backend: kontrak 03B/03C/03D/Phase 02/dashboard lewat HTTP nyata (server + DB in-memory, data sintetis).
import { test } from "node:test";
import assert from "node:assert/strict";
import { q } from "../src/db";
import { baseInput, CONSENTS, farmerFor, jpeg, ktpJpeg, makeWorld } from "./helpers";
import { startApi, upload } from "./http-helper";
import { processPending } from "../src/ai/queue";

const NIK = "3273010101900001";
const wizardFarmer = (over: Record<string, unknown> = {}) => ({
  fullName: "Sri Sintetis", nik: NIK, birthDate: "1990-01-01", gender: "P", phone: "081234500001", email: "sri.sintetis@contoh.invalid", occupation: "Petani",
  address: { provinceId: "32", provinceName: "Jawa Barat", regencyId: "3273", regencyName: "Bandung", districtId: "327301", districtName: "Cileunyi", villageId: "3273010001", villageName: "Cibiru", address: "Jl. Sintetis 1", postalCode: "40625" },
  sectors: ["pertanian", "peternakan"], mainSector: "pertanian",
  consent: { informed: true, given: true, consentDate: "2026-06-01", method: "tertulis", methodNote: null, textVersion: "draft-0.1" }, ...over,
});
// Persegi ±110 m × 110 m di Bandung (GeoJSON [lng, lat]); luas geodesik ≈ 1,2 ha.
const SQUARE = { type: "Polygon", coordinates: [[[107.6, -6.9], [107.601, -6.9], [107.601, -6.899], [107.6, -6.899], [107.6, -6.9]]] };
const SHIFTED = { type: "Polygon", coordinates: [[[107.6005, -6.9], [107.6015, -6.9], [107.6015, -6.899], [107.6005, -6.899], [107.6005, -6.9]]] };
const landInput = (farmerId: string) => ({ farmerId, name: "Sawah Sintetis", location: { provinceName: "Jawa Barat", regencyName: "Bandung", districtName: "Cileunyi", villageName: "Cibiru", detail: "" },
  usages: ["sawah"], mainUsage: "sawah", commodity: "Padi", tenure: "milik-sendiri", tenureNote: "", hasFormalTitle: null, accessConditions: "", notes: "" });
const survey = (geometry: unknown, baseRevision: number, reason = "") => ({ draftId: `d-${baseRevision}-${reason.length}`, baseRevision, geometry, method: "gps-keliling", surveyedAt: "2026-06-10T07:00:00Z", lowAccuracyAcknowledged: true, reason, photos: [],
  areaM2: 1, centroid: [0, 0], vertices: (geometry as typeof SQUARE).coordinates[0]!.slice(0, 4).map(([lng, lat]) => ({ lng, lat, accuracyM: 4, recordedAt: "2026-06-10T07:00:00Z", lowAccuracy: false })) });
const unitInput = (farmerId: string, over: Record<string, unknown> = {}) => ({ farmerId, name: "Unit Padi Sintetis", description: "", sector: "pertanian", businessType: "Budidaya padi", startYear: 2024, operationalStatus: "aktif",
  location: { provinceName: "Jawa Barat", regencyName: "Bandung", districtName: "Cileunyi", villageName: "Cibiru", address: "Jl. Sintetis 1" }, coordinates: null,
  infrastructure: { inputs: "", infrastructure: "", equipment: "", conditionNotes: "" }, productionCapacity: null, productionCapacityUnit: "", notes: "", landParcelIds: [], ...over });

test("INT-FARMER: wizard 03B tersimpan utuh, email/detail alamat terenkripsi, pencarian POST (NIK via HMAC), cek duplikat tanpa PII, penugasan, kapasitas", async () => {
  const w = await makeWorld(); const api = await startApi(w);
  try {
    const c1 = await api.as("c1@t.id"), c2 = await api.as("c2@t.id"), rv2 = await api.as("rv2@t.id");
    const cr = await api.call("POST", "/ipit/farmers", { token: c1, body: wizardFarmer(), headers: { "Idempotency-Key": "farmer-int-1" } });
    assert.equal(cr.status, 201, JSON.stringify(cr.json)); const f = cr.json;
    assert.deepEqual([f.gender, f.email, f.sectors, f.mainSector, f.address.villageName, f.address.postalCode, f.registrationSource, f.registrationStatus, f.verificationStatus], ["P", "sri.sintetis@contoh.invalid", ["pertanian", "peternakan"], "pertanian", "Cibiru", "40625", "pemuda-pendamping", "diajukan", "belum-diverifikasi"]);
    assert.equal(f.consent.given, true); assert.equal(f.activeCompanion.name, "c1"); assert.ok(!JSON.stringify(f).includes(NIK));
    const raw = q.one<Record<string, string>>(w.d.db, "SELECT email, address_extra FROM farmers WHERE id = ?", f.id)!;
    assert.ok(!raw.email!.includes("sintetis") && !raw.address_extra!.includes("Cibiru"), "email & detail alamat harus terenkripsi di DB");
    // Pencarian: nama, NIK (hanya via POST body), cakupan
    const byName = await api.call("POST", "/ipit/farmers/search", { token: c1, body: { query: "sri", page: 1, pageSize: 10, assignment: "semua", sortKey: "name", sortDir: "asc" } });
    assert.equal(byName.json.total, 1); assert.deepEqual(byName.json.facets.provinces, ["Jawa Barat"]); assert.equal(typeof byName.json.items[0].completeness, "number");
    const byNik = await api.call("POST", "/ipit/farmers/search", { token: c1, body: { query: NIK } });
    assert.equal(byNik.json.total, 1); assert.ok(!JSON.stringify(byNik.json).includes(NIK));
    assert.equal((await api.call("POST", "/ipit/farmers/search", { token: c1, body: { query: "3273010101900009" } })).json.total, 0);
    for (const t of [c2, rv2]) assert.equal((await api.call("POST", "/ipit/farmers/search", { token: t, body: { query: NIK } })).json.total, 0, "di luar cakupan → tidak terlihat");
    const nikAudit = q.all<{ detail_json: string }>(w.d.db, "SELECT detail_json FROM audit_logs WHERE action = 'farmer.search_nik'");
    assert.ok(nikAudit.length >= 1 && nikAudit.every((a) => !a.detail_json.includes(NIK)), "pencarian NIK diaudit tanpa NIK");
    // Cek duplikat
    const exact = await api.call("POST", "/ipit/farmers/duplicate-check", { token: c2, body: { nik: NIK, fullName: "x", birthDate: "2000-01-01" } });
    assert.deepEqual(exact.json, { status: "exact", existingActive: true, canRequestReview: false });
    assert.deepEqual((await api.call("POST", "/ipit/farmers/duplicate-check", { token: c2, body: { nik: "3273010101900002", fullName: "Sri Sintetis", birthDate: "1990-01-01" } })).json, { status: "possible", count: 1 });
    assert.deepEqual((await api.call("POST", "/ipit/farmers/duplicate-check", { token: c2, body: { nik: "3273010101900003", fullName: "Lain", birthDate: "1991-01-01" } })).json, { status: "none" });
    assert.equal((await api.call("POST", "/ipit/farmers/duplicate-check", { token: await api.as("rv@t.id"), body: { nik: NIK } })).status, 403, "reviewer tidak berhak");
    // Duplikat mungkin: ditolak tanpa konfirmasi; diterima dengan duplicateReview + alasan (dicatat audit)
    const dup = wizardFarmer({ nik: "3273010101900002" });
    assert.equal((await api.call("POST", "/ipit/farmers", { token: c1, body: dup })).json.code, "POSSIBLE_DUPLICATE");
    const ok2 = await api.call("POST", "/ipit/farmers", { token: c1, body: { ...dup, duplicateReview: { acknowledged: true, reason: "Orang berbeda, beda nama ibu" } } });
    assert.equal(ok2.status, 201);
    // NIK: hanya super_admin + alasan; respons lain tidak pernah memuat NIK
    assert.equal((await api.call("POST", `/ipit/farmers/${f.id}/reveal-nik`, { token: c1, body: { reason: "perlu verifikasi data" } })).status, 403);
    assert.equal((await api.call("POST", `/ipit/farmers/${f.id}/reveal-nik`, { token: await api.as("sa@t.id"), body: { reason: "verifikasi dokumen resmi" } })).json.nik, NIK);
    // Ubah (alamat bersarang, sektor) dengan versi
    const up = await api.call("PATCH", `/ipit/farmers/${f.id}`, { token: c1, body: { expectedVersion: f.version, reason: "", changes: { sectors: ["pertanian"], mainSector: "pertanian", address: { ...f.address, villageName: "Cinunuk" } } } });
    assert.equal(up.status, 200, JSON.stringify(up.json)); assert.deepEqual(up.json.sectors, ["pertanian"]); assert.equal(up.json.address.villageName, "Cinunuk");
    assert.equal((await api.call("PATCH", `/ipit/farmers/${f.id}`, { token: c1, body: { expectedVersion: f.version, changes: { occupation: "Peternak" } } })).json.code, "VERSION_CONFLICT");
    assert.equal((await api.call("PATCH", `/ipit/farmers/${f.id}`, { token: c1, body: { expectedVersion: up.json.version, changes: { address: { ...up.json.address, provinceName: "Jawa Timur" } } } })).status, 422, "pindah provinsi hanya Super Admin");
    // Penugasan & kapasitas
    const asg = await api.call("GET", `/ipit/farmers/${f.id}/assignments`, { token: c1 });
    assert.equal(asg.json.length, 1); assert.equal(asg.json[0].status, "aktif"); assert.equal(asg.json[0].companion.name, "c1");
    assert.equal((await api.call("GET", "/ipit/companions/me/capacity", { token: c1 })).json.code, "POLICY_NOT_SET");
    assert.equal((await api.call("GET", "/ipit/companions/me/capacity", { token: await api.as("pa@t.id") })).status, 403);
    // Bukti persetujuan: terenkripsi, tanpa URL; jenis dari isi
    const form = (bytes: Buffer, name: string, type: string) => { const fd = new FormData(); fd.set("file", new Blob([new Uint8Array(bytes)], { type }), name); return fd; };
    assert.equal((await api.call("POST", `/ipit/farmers/${f.id}/consent-evidence`, { token: c1, form: form(Buffer.from("bukan gambar"), "x.jpg", "image/jpeg") })).status, 422);
    assert.equal((await api.call("POST", `/ipit/farmers/${f.id}/consent-evidence`, { token: c2, form: form(await jpeg(3), "f.jpg", "image/jpeg") })).status, 404);
    const ev = await api.call("POST", `/ipit/farmers/${f.id}/consent-evidence`, { token: c1, form: form(await jpeg(3), "formulir.jpg", "image/jpeg") });
    assert.equal(ev.status, 204);
    const after = (await api.call("GET", `/ipit/farmers/${f.id}`, { token: c1 })).json;
    assert.equal(after.consent.evidence.fileName, "formulir.jpg"); assert.ok(!JSON.stringify(after).includes("consent/"), "tidak ada kunci/URL penyimpanan");
  } finally { await api.close(); }
});

test("INT-LAND: daftar → cari → ubah (versi) → survei (geometri divalidasi & luas dihitung server) → konflik revisi → tinjauan empat mata → ID lahan → overlap tersamar", async () => {
  const w = await makeWorld(); const api = await startApi(w);
  try {
    const c1 = await api.as("c1@t.id"), c2 = await api.as("c2@t.id"), rv = await api.as("rv@t.id"), rv2 = await api.as("rv2@t.id");
    const s = farmerFor(w, w.c1, 1); const other = farmerFor(w, w.c2, 2);
    const cr = await api.call("POST", "/ipit/land", { token: c1, body: landInput(s.f.id), headers: { "Idempotency-Key": "land-int-1" } });
    assert.equal(cr.status, 201, JSON.stringify(cr.json)); const land = cr.json;
    assert.deepEqual([land.status, land.verification.status, land.landId, land.geometry, land.farmerName], ["belum-diukur", "belum-diajukan", null, null, "Petani Uji 1"]);
    const replay = await api.call("POST", "/ipit/land", { token: c1, body: landInput(s.f.id), headers: { "Idempotency-Key": "land-int-1" } });
    assert.equal(replay.json.id, land.id, "idempoten");
    assert.equal((await api.call("POST", "/ipit/land", { token: c2, body: landInput(s.f.id) })).status, 404, "pendamping lain: petani tidak terlihat");
    assert.equal((await api.call("POST", "/ipit/land", { token: c1, body: { ...landInput(s.f.id), usages: [] } })).status, 422);
    assert.equal((await api.call("GET", `/ipit/land/${land.id}`, { token: rv2 })).status, 404, "reviewer provinsi lain");
    const list = await api.call("POST", "/ipit/land/search", { token: c1, body: { query: "sintetis", farmerId: s.f.id, page: 1, pageSize: 10, sortKey: "name", sortDir: "asc" } });
    assert.equal(list.json.total, 1); assert.equal(list.json.items[0].hasGeometry, false);
    const up = await api.call("PATCH", `/ipit/land/${land.id}`, { token: c1, body: { expectedVersion: land.version, reason: "", changes: { notes: "Catatan baru" } } });
    assert.equal(up.status, 200); assert.equal(up.json.notes, "Catatan baru");
    assert.equal((await api.call("PATCH", `/ipit/land/${land.id}`, { token: c1, body: { expectedVersion: land.version, changes: { notes: "x" } } })).json.code, "VERSION_CONFLICT");
    // Survei
    assert.equal((await api.call("POST", `/ipit/land/${land.id}/survey/start`, { token: c1 })).json.status, "berlangsung");
    const draft = await api.call("PUT", `/ipit/land/${land.id}/survey-draft`, { token: c1, body: { draftId: "dr-1", baseRevision: 0, vertices: survey(SQUARE, 0).vertices, closed: false } });
    assert.equal(draft.status, 200); assert.equal(draft.json.vertices.length, 4);
    const bow = { type: "Polygon", coordinates: [[[107.6, -6.9], [107.601, -6.899], [107.601, -6.9], [107.6, -6.899], [107.6, -6.9]]] };
    const inv = await api.call("POST", `/ipit/land/${land.id}/survey/submit`, { token: c1, body: survey(bow, 0) });
    assert.equal(inv.status, 422); assert.equal(inv.json.code, "INVALID_GEOMETRY");
    const sub = await api.call("POST", `/ipit/land/${land.id}/survey/submit`, { token: c1, body: survey(SQUARE, 0), headers: { "Idempotency-Key": "survey-1" } });
    assert.equal(sub.status, 200, JSON.stringify(sub.json));
    assert.ok(sub.json.areaM2 > 11_000 && sub.json.areaM2 < 13_500, `luas dihitung server (bukan 1 dari klien): ${sub.json.areaM2}`);
    assert.deepEqual([sub.json.status, sub.json.verification.status, sub.json.geometryRevision], ["menunggu-verifikasi", "menunggu", 1]);
    const conflict = await api.call("POST", `/ipit/land/${land.id}/survey/submit`, { token: c1, body: survey(SQUARE, 0, "ukur ulang") });
    assert.equal(conflict.status, 409); assert.equal(conflict.json.code, "GEOMETRY_CONFLICT"); assert.equal(conflict.json.serverRevision, 1);
    // Tinjauan: pendamping tidak berhak; super admin yang mengukur? (di sini c1 mengukur) — reviewer menyetujui
    assert.equal((await api.call("POST", `/ipit/land/${land.id}/review`, { token: c1, body: { decision: "approve", note: "" } })).status, 403);
    assert.equal((await api.call("POST", `/ipit/land/${land.id}/review`, { token: rv, body: { decision: "reject", note: "" } })).json.code, "REASON_REQUIRED");
    const ap = await api.call("POST", `/ipit/land/${land.id}/review`, { token: rv, body: { decision: "approve", note: "Batas sesuai" } });
    const ln = (await api.call("GET", "/ipit/notifications", { token: c1 })).json;
    assert.ok(ln.items.some((n: { link: string; kind: string }) => n.link === `/ipit/dashboard/lahan/${land.id}` && n.kind.startsWith("land.")), JSON.stringify(ln.items));
    assert.equal((await api.call("GET", "/ipit/notifications/unread-count", { token: rv })).json.count, 0, "peninjau tidak menerima notifikasi tindakannya sendiri");
    assert.equal(ap.status, 200); assert.equal(ap.json.status, "terverifikasi"); assert.match(ap.json.landId, /^LHN-2026-\d{6}$/); assert.equal(ap.json.verification.reviewedBy, "rv");
    // Survei ulang atas poligon terverifikasi → revisi tertunda; poligon berlaku tidak ditimpa
    const re = await api.call("POST", `/ipit/land/${land.id}/survey/submit`, { token: c1, body: survey(SHIFTED, 1, "Batas bergeser") });
    assert.equal(re.status, 200); assert.equal(re.json.pendingRevision.revision, 2); assert.deepEqual(re.json.geometry.coordinates[0][0], [107.6, -6.9]);
    const hist = await api.call("GET", `/ipit/land/${land.id}/geometry-history`, { token: c1 });
    assert.deepEqual(hist.json.map((h: { revision: number; verification: string }) => [h.revision, h.verification]), [[2, "menunggu"], [1, "terverifikasi"]]);
    assert.throws(() => q.run(w.d.db, "UPDATE land_geometry_revisions SET new_geometry_json = '{}' WHERE land_id = ?", land.id), /append-only/);
    // Pengukur sendiri tidak boleh memverifikasi (empat mata): super admin mengukur lahan petani lain lalu mencoba menyetujui
    const sa = await api.as("sa@t.id");
    const l2 = (await api.call("POST", "/ipit/land", { token: sa, body: landInput(other.f.id) })).json;
    await api.call("POST", `/ipit/land/${l2.id}/survey/submit`, { token: sa, body: survey(SHIFTED, 0) });
    assert.equal((await api.call("POST", `/ipit/land/${l2.id}/review`, { token: sa, body: { decision: "approve", note: "" } })).json.code, "SELF_REVIEW");
    // Overlap: lahan petani c2 tumpang-tindih; c1 melihat temuan tetapi referensinya tersamar
    const ov = await api.call("POST", `/ipit/land/${land.id}/overlap-check`, { token: c1, body: { geometry: SQUARE } });
    assert.equal(ov.json.items.length, 1); assert.equal(ov.json.items[0].parcel, null);
    const ovSa = await api.call("POST", `/ipit/land/${land.id}/overlap-check`, { token: sa, body: { geometry: SQUARE } });
    assert.equal(ovSa.json.items[0].parcel.id, l2.id);
    // Foto lahan: jenis dari isi, idempoten per metadata.id
    const photo = async (bytes: Buffer, id: string) => { const fd = new FormData(); fd.set("file", new Blob([new Uint8Array(bytes)], { type: "image/jpeg" }), "batas.jpg"); fd.set("metadata", JSON.stringify({ id, category: "batas-1", description: "Batas utara", capturedAt: "2026-06-10T07:00:00Z", location: { lat: -6.9, lng: 107.6, accuracyM: 5 } })); return api.call("POST", `/ipit/land/${land.id}/photos`, { token: c1, form: fd }); };
    assert.equal((await photo(Buffer.from("teks"), "p-0")).status, 422);
    const img = await jpeg(5); assert.equal((await photo(img, "p-1")).status, 204); assert.equal((await photo(img, "p-1")).status, 204);
    assert.equal((await api.call("GET", `/ipit/land/${land.id}`, { token: c1 })).json.photos.length, 1);
    assert.equal((await api.call("POST", "/ipit/land/validate-geometry", { token: c1, body: { geometry: SQUARE } })).json.valid, true);
  } finally { await api.close(); }
});

test("INT-UNIT: unit usaha terkait petani & lahan petani yang sama; komoditas/siklus/transisi; riwayat dari audit; lahan petani lain ditolak", async () => {
  const w = await makeWorld(); const api = await startApi(w);
  try {
    const c1 = await api.as("c1@t.id"), c2 = await api.as("c2@t.id");
    const s = farmerFor(w, w.c1, 1); const other = farmerFor(w, w.c2, 2);
    const land = (await api.call("POST", "/ipit/land", { token: c1, body: landInput(s.f.id) })).json;
    assert.equal((await api.call("POST", "/ipit/business-units", { token: c1, body: unitInput(s.f.id, { landParcelIds: [other.land.id] }) })).json.code, "LAND_INVALID");
    assert.equal((await api.call("POST", "/ipit/business-units", { token: c2, body: unitInput(s.f.id) })).json.code, "FARMER_INVALID");
    const cr = await api.call("POST", "/ipit/business-units", { token: c1, body: unitInput(s.f.id, { landParcelIds: [land.id] }), headers: { "Idempotency-Key": "unit-int-1" } });
    assert.equal(cr.status, 201, JSON.stringify(cr.json)); const u = cr.json;
    assert.equal(u.lands.length, 1); assert.equal(u.lands[0].land.name, "Sawah Sintetis"); assert.equal(u.farmerNationalId, s.f.nationalFarmerId);
    assert.equal((await api.call("POST", "/ipit/business-units", { token: c1, body: unitInput(s.f.id) })).json.code, "DUPLICATE_NAME");
    const com = await api.call("POST", `/ipit/business-units/${u.id}/commodities`, { token: c1, body: { name: "Padi", category: "tanaman-pangan", variety: "Inpari", productionUnit: "kg", notes: "" } });
    assert.equal(com.status, 201, JSON.stringify(com.json)); const cid = com.json.commodities[0].id;
    const cyc = await api.call("POST", `/ipit/business-units/${u.id}/production-cycles`, { token: c1, body: { commodityId: cid, label: "MT 1", startDate: "2026-05-01", estimatedEndDate: null, quantity: null, unit: "", targetProduction: null, targetUnit: "", notes: "" } });
    assert.equal(cyc.status, 201, JSON.stringify(cyc.json)); const cy = cyc.json.cycles[0]; assert.equal(cy.status, "perencanaan");
    assert.equal((await api.call("POST", `/ipit/business-units/${u.id}/production-cycles/${cy.id}/status`, { token: c1, body: { status: "selesai", actualEndDate: "2026-06-01", note: "" } })).json.code, "INVALID_TRANSITION");
    assert.equal((await api.call("POST", `/ipit/business-units/${u.id}/production-cycles/${cy.id}/status`, { token: c1, body: { status: "berjalan", actualEndDate: null, note: "" } })).json.cycles[0].status, "berjalan");
    assert.equal((await api.call("DELETE", `/ipit/business-units/${u.id}/commodities/${cid}`, { token: c1 })).json.code, "COMMODITY_HAS_CYCLES");
    assert.throws(() => q.run(w.d.db, "DELETE FROM production_cycles WHERE id = ?", cy.id), /riwayat/);
    const up = await api.call("PATCH", `/ipit/business-units/${u.id}`, { token: c1, body: { expectedVersion: cyc.json.version + 1, reason: "Status berubah", changes: { operationalStatus: "dihentikan-sementara" } } });
    assert.equal(up.status, 200, JSON.stringify(up.json)); assert.equal(up.json.operationalStatus, "dihentikan-sementara");
    assert.equal((await api.call("PATCH", `/ipit/business-units/${u.id}`, { token: c1, body: { expectedVersion: 1, reason: "Status berubah", changes: { notes: "x" } } })).json.code, "VERSION_CONFLICT");
    assert.equal((await api.call("DELETE", `/ipit/business-units/${u.id}/lands/${land.id}`, { token: c1 })).json.lands.length, 0);
    const hist = await api.call("GET", `/ipit/business-units/${u.id}/history`, { token: c1 });
    assert.deepEqual(hist.json.map((h: { kind: string }) => h.kind), ["lahan", "status", "siklus", "siklus", "komoditas", "dibuat"]);
    assert.equal((await api.call("GET", `/ipit/business-units/${u.id}`, { token: c2 })).status, 404);
    const byF = await api.call("GET", `/ipit/farmers/${s.f.id}/business-units`, { token: c1 });
    assert.deepEqual(byF.json.map((x: { name: string }) => x.name).sort(), ["Unit 1", "Unit Padi Sintetis"]);
    const sr = await api.call("POST", "/ipit/business-units/search", { token: c1, body: { query: "inpari", page: 1, pageSize: 10 } });
    assert.equal(sr.json.total, 0, "pencarian komoditas berdasarkan nama, bukan varietas");
    assert.equal((await api.call("POST", "/ipit/business-units/search", { token: c1, body: { query: "padi", page: 1, pageSize: 10 } })).json.total, 2);
  } finally { await api.close(); }
});

test("INT-REG-DASH: pendaftaran publik (terenkripsi, batas laju, cegah ganda), status lamaran, daftar admin; dashboard dari data nyata dalam cakupan", async () => {
  const w = await makeWorld(); const api = await startApi(w);
  try {
    const img = await jpeg(7);
    const ktps: Record<string, Buffer> = {}; for (const n of ["3273010302010001", ...[0, 1, 2, 3].map((i) => `32730103020100${10 + i}`)]) ktps[n] = await ktpJpeg(n);
    const reg = (nik: string, email = "pemuda.sintetis@contoh.invalid") => { const f = new FormData();
      const v: Record<string, string> = { fullName: "Pemuda Sintetis", nik, birthPlace: "Bandung", birthDate: "2001-02-03", gender: "L", whatsapp: "081234500009", email, provinceId: "32", provinceName: "Jawa Barat", regencyId: "3273", regencyName: "Bandung",
        districtId: "1", districtName: "Cileunyi", villageId: "1", villageName: "Cibiru", address: "Jl. Sintetis 9", postalCode: "40625", education: "s1", institution: "Universitas Contoh", occupation: "mahasiswa", experience: "", motivation: "Membantu petani di desa." };
      for (const [k, x] of Object.entries(v)) f.set(k, x);
      f.set("profilePhoto", new Blob([new Uint8Array(img)], { type: "image/jpeg" }), "foto.jpg"); f.set("idPhoto", new Blob([new Uint8Array(ktps[nik] ?? img)], { type: "image/jpeg" }), "ktp.jpg"); return f; };
    const r1 = await api.call("POST", "/ipit/registrations", { form: reg("3273010302010001") });
    assert.equal(r1.status, 201, JSON.stringify(r1.json)); assert.match(r1.json.registrationNumber, /^REG-2026-[A-Z2-9]{8}$/);
    const row = q.one<Record<string, string>>(w.d.db, "SELECT * FROM youth_registrations")!;
    assert.ok(!JSON.stringify(row).includes("081234500009") && !JSON.stringify(row).includes("pemuda.sintetis") && !JSON.stringify(row).includes("3273010202010001"), "PII terenkripsi");
    assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM stored_files WHERE source = 'registration_document'")!.n, 2);
    assert.equal((await api.call("POST", "/ipit/registrations", { form: reg("3273010302010001", "lain@contoh.invalid") })).json.code, "DUPLICATE_REGISTRATION");
    const noDoc = reg("3273010202010002"); noDoc.delete("idPhoto");
    assert.equal((await api.call("POST", "/ipit/registrations", { form: noDoc })).status, 422);
    const statuses: number[] = []; for (let i = 0; i < 4; i++) statuses.push((await api.call("POST", "/ipit/registrations", { form: reg(`32730103020100${10 + i}`, `p${i}@contoh.invalid`) })).status);
    assert.ok(statuses.includes(429), `batas laju per IP: ${statuses}`);
    assert.equal((await api.call("GET", "/ipit/applications/me", { token: await api.as("c1@t.id") })).status, 404);
    assert.equal((await api.call("GET", "/ipit/applications/me")).status, 401);
    const list = await api.call("GET", "/ipit/registrations", { token: await api.as("sa@t.id") });
    assert.ok(list.json.total >= 1); assert.ok(!JSON.stringify(list.json).includes("081234500009")); // Keputusan pemilik 2026-12-04: Admin Provinsi ikut memverifikasi, hanya pendaftar di provinsinya; pendamping/peninjau tetap ditolak.
    const pal = await api.call("GET", "/ipit/registrations", { token: await api.as("pa@t.id") }); assert.equal(pal.status, 200);
    const paProv = (await api.call("GET", "/ipit/auth/session", { token: await api.as("pa@t.id") })).json.province;
    assert.ok(pal.json.items.every((x: { provinceName: string }) => x.provinceName === paProv));
    assert.equal((await api.call("GET", "/ipit/registrations", { token: await api.as("c1@t.id") })).status, 403);
    // Dashboard
    farmerFor(w, w.c1, 1); farmerFor(w, w.c2, 2);
    const ov = await api.call("GET", "/ipit/dashboard/overview", { token: await api.as("c1@t.id") });
    assert.equal(ov.status, 200); assert.deepEqual([ov.json.summary.activeFarmers, ov.json.summary.businessUnits, ov.json.summary.landPlots, ov.json.summary.landAreaHa], [1, 1, 1, null]);
    assert.deepEqual(ov.json.notifications, []); assert.equal(ov.json.recentFarmers[0].mainCommodity, "Padi");
    assert.equal((await api.call("GET", "/ipit/dashboard/overview", { token: await api.as("pa@t.id") })).json.summary.activeFarmers, 2);
    assert.equal((await api.call("GET", "/ipit/dashboard/overview", { token: await api.as("rv2@t.id") })).json.summary.activeFarmers, 0, "provinsi lain");
    assert.deepEqual((await api.call("GET", "/ipit/notifications/unread-count", { token: await api.as("c1@t.id") })).json, { count: 0 });
    void CONSENTS;
  } finally { await api.close(); }
});

test("INT-AI-NONE: AI_PROVIDER=none → laporan & bukti diterima, masuk antrean manual, tanpa hasil/keyakinan AI, reward tidak disahkan tanpa keputusan manusia", async () => {
  const w = await makeWorld({ provider: null, env: { AI_PROVIDER: "none" } }); const api = await startApi(w);
  try {
    const sa = await api.as("sa@t.id"), c1 = await api.as("c1@t.id"), rv = await api.as("rv@t.id");
    // Tanpa aturan reward aktif: tidak ada entri ledger sama sekali (tidak ada kebijakan → tidak ada reward).
    const s = farmerFor(w, w.c1, 1);
    const mk = async (n: number) => {
      const rep = (await api.call("POST", "/ipit/activity-reports", { token: c1, body: baseInput(s.f.id, { title: `Pendampingan budidaya ${n}` }) })).json;
      const up = await api.call("POST", `/ipit/activity-reports/${rep.id}/attachments`, { token: c1, form: upload(await jpeg(40 + n), "foto.jpg", "image/jpeg", `att-none-00${n}`) });
      assert.equal(up.status, 201, JSON.stringify(up.json));
      const sub = await api.call("POST", `/ipit/activity-reports/${rep.id}/submit`, { token: c1, body: { expectedVersion: up.json.version } });
      assert.equal(sub.status, 200); assert.equal(sub.json.status, "submitted"); return rep.id as string;
    };
    const r1 = await mk(1); await processPending(w.d);
    assert.equal(q.one<{ n: number }>(w.d.db, "SELECT COUNT(*) AS n FROM ai_results")!.n, 0, "tidak ada keluaran AI palsu");
    const det = (await api.call("GET", `/ipit/review/reports/${r1}`, { token: rv })).json;
    assert.equal(det.ai.configured, false); assert.ok(det.ai.unavailableReason); assert.equal(det.ai.results.length, 0);
    assert.ok(!JSON.stringify(det.ai).match(/"confidence":\s*\d/), "tidak ada nilai keyakinan");
    assert.ok((await api.call("GET", "/ipit/review/queue", { token: rv })).json.items.some((x: { id: string }) => x.id === r1), "masuk antrean tinjauan manual");
    assert.equal((await api.call("POST", `/ipit/review/reports/${r1}/decision`, { token: rv, body: { action: "approve", reason: "Tinjauan manual", expectedVersion: det.report.version } })).status, 200);
    assert.equal((await api.call("GET", "/ipit/rewards/ledger", { token: rv })).json.items.length, 0, "tanpa aturan reward → tidak ada reward");
    // Dengan aturan (DEMO) aktif: entri hanya 'pending' setelah keputusan reviewer; tidak pernah disahkan otomatis.
    assert.equal((await api.call("POST", "/ipit/reward-rules", { token: sa, body: { ruleKey: "none-budidaya", activityType: "pendampingan-budidaya", minAttachments: 1, minEvidenceScore: 50, amountIdr: 25000, periodUnit: "week", periodLimit: 3, riskHoldThreshold: 40, requiredReviewerRole: "reviewer", effectiveFrom: "2026-01-01" } })).status, 201);
    const r2 = await mk(2); await processPending(w.d);
    assert.equal((await api.call("GET", "/ipit/rewards/ledger", { token: rv })).json.items.length, 0, "belum ada keputusan reviewer → belum ada entri");
    const d2 = (await api.call("GET", `/ipit/review/reports/${r2}`, { token: rv })).json;
    await api.call("POST", `/ipit/review/reports/${r2}/decision`, { token: rv, body: { action: "approve", reason: "Tinjauan manual", expectedVersion: d2.report.version } });
    const led = (await api.call("GET", "/ipit/rewards/ledger", { token: rv })).json.items;
    assert.ok(led.length <= 1 && led.every((l: { approvalStatus: string }) => l.approvalStatus !== "approved"), JSON.stringify(led));
    void CONSENTS;
  } finally { await api.close(); }
});
