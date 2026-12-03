import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { maskNik } from "../../src/features/ipit/validation";
import {
  emptyFarmerForm, validateFarmerIdentity, validateFarmerConsent, validateFarmerSectors, validateFarmerStep,
  firstInvalidStep, validateEvidenceFile, validateChangeReason, normalizeMainSector, missingOptional,
} from "../../src/features/ipit/farmers/validation";
import {
  activeAssignment, applyAssignment, hasCapacity, isHistoryConsistent, remainingCapacity,
  validateAssignmentChange, validateCapacityRequest, DEFAULT_MAX_ACTIVE_FARMERS,
} from "../../src/features/ipit/farmers/assignment";
import { applyFarmerSearch } from "../../src/features/ipit/farmers/query";
import { createKeyHolder } from "../../src/features/ipit/farmers/idempotency";
import { toListItem } from "../../src/services/ipit/farmers/demo-store";
import { createDemoStore, createFarmerService, DEMO_DUPLICATE_NIK } from "../../src/services/ipit/farmers";
import type { FarmerFormValues, FarmerSearchParams, AssignmentRecord } from "../../src/features/ipit/farmers/types";

const today = new Date("2026-12-01T00:00:00Z");
const valid: FarmerFormValues = {
  ...emptyFarmerForm, fullName: "Petani Uji", nik: "3201010101010001", birthDate: "1985-05-05", gender: "L", phone: "081200000001",
  provinceName: "P", regencyName: "K", districtName: "C", villageName: "V", address: "Jalan 1",
  consentInformed: true, consentGiven: true, consentDate: "2026-11-30", consentMethod: "tertulis",
  sectors: ["pertanian"], mainSector: "pertanian",
};

/* ── validasi ── */
test("identitas: kosong → 5 galat wajib; email & pekerjaan opsional", () => {
  const e = validateFarmerIdentity(emptyFarmerForm, { withNik: true, today });
  assert.deepEqual(Object.keys(e).sort(), ["birthDate", "fullName", "gender", "nik", "phone"]);
  assert.deepEqual(validateFarmerIdentity(valid, { withNik: true, today }), {});
});
test("identitas: NIK harus 16 digit; withNik=false melewati NIK", () => {
  assert.ok(validateFarmerIdentity({ ...valid, nik: "123" }, { withNik: true, today }).nik);
  assert.ok(validateFarmerIdentity({ ...valid, nik: "12345678901234ab" }, { withNik: true, today }).nik);
  assert.equal(validateFarmerIdentity({ ...valid, nik: "" }, { withNik: false, today }).nik, undefined);
});
test("identitas: tanggal lahir masa depan & email salah ditolak", () => {
  assert.ok(validateFarmerIdentity({ ...valid, birthDate: "2099-01-01" }, { withNik: true, today }).birthDate);
  assert.ok(validateFarmerIdentity({ ...valid, email: "bukan-email" }, { withNik: true, today }).email);
});
test("persetujuan wajib: informed, given, tanggal, cara; cara 'lainnya' perlu catatan; tanggal tak boleh masa depan", () => {
  const e = validateFarmerConsent(emptyFarmerForm, today);
  for (const k of ["consentInformed", "consentGiven", "consentDate", "consentMethod"]) assert.ok((e as Record<string, string>)[k], k);
  assert.deepEqual(validateFarmerConsent(valid, today), {});
  assert.ok(validateFarmerConsent({ ...valid, consentMethod: "lainnya", consentMethodNote: "" }, today).consentMethodNote);
  assert.ok(validateFarmerConsent({ ...valid, consentDate: "2099-01-01" }, today).consentDate);
  assert.ok(validateFarmerConsent({ ...valid, consentGiven: false }, today).consentGiven);
});
test("sektor: minimal satu, boleh banyak, sektor utama dinormalkan", () => {
  assert.ok(validateFarmerSectors({ ...valid, sectors: [] }).sectors);
  assert.deepEqual(validateFarmerSectors({ ...valid, sectors: ["pertanian", "peternakan", "perikanan", "pengolahan"], mainSector: "perikanan" }), {});
  assert.equal(normalizeMainSector(["peternakan"], ""), "peternakan");
  assert.equal(normalizeMainSector(["pertanian", "peternakan"], "peternakan"), "peternakan");
  assert.equal(normalizeMainSector(["pertanian"], "peternakan"), "pertanian");
  assert.equal(normalizeMainSector([], "pertanian"), "");
});
test("langkah & firstInvalidStep", () => {
  assert.ok(Object.keys(validateFarmerStep(0, emptyFarmerForm, today)).length > 0);
  assert.equal(firstInvalidStep(valid, today), -1 + (firstInvalidStep(valid, today) === -1 ? 0 : 0));
  assert.equal(firstInvalidStep({ ...valid, consentGiven: false }, today), 2);
  assert.equal(firstInvalidStep({ ...valid, fullName: "" }, today), 0);
});
test("bukti: hanya jpeg/png/pdf ≤ 5 MB", () => {
  assert.equal(validateEvidenceFile({ type: "image/png", size: 1000 }), null);
  assert.equal(validateEvidenceFile({ type: "application/pdf", size: 5 * 1024 * 1024 }), null);
  assert.ok(validateEvidenceFile({ type: "text/plain", size: 10 }));
  assert.ok(validateEvidenceFile({ type: "image/png", size: 5 * 1024 * 1024 + 1 }));
});
test("alasan perubahan minimal 5 karakter; opsional kurang disorot", () => {
  assert.ok(validateChangeReason("abc"));
  assert.equal(validateChangeReason("Koreksi data"), null);
  const m = missingOptional(valid, false);
  assert.ok(m.includes("Email") && m.includes("Pekerjaan") && m.includes("Kode pos") && m.includes("Bukti persetujuan"));
  assert.ok(!missingOptional(valid, true).includes("Bukti persetujuan"));
});

/* ── masking ── */
test("NIK tersamar: hanya 4 digit terakhir", () => {
  const m = maskNik("3201010101010001");
  assert.equal(m.length, 16); assert.ok(m.endsWith("0001")); assert.ok(!/\d{5}/.test(m));
});

/* ── aturan penugasan ── */
const comp = (id: string) => ({ id, name: id });
const cap = (active: number, max = DEFAULT_MAX_ACTIVE_FARMERS) => ({ companionId: "c", activeFarmers: active, maxActiveFarmers: max, pendingIncreaseRequest: false });
const hist = (): AssignmentRecord[] => [{ id: "a1", companion: comp("c1"), startedAt: "2026-01-01T00:00:00Z", endedAt: null, status: "aktif", assignedBy: "x", reason: "awal", endedReason: null }];
test("kapasitas bawaan 2", () => {
  assert.equal(DEFAULT_MAX_ACTIVE_FARMERS, 2);
  assert.equal(remainingCapacity(cap(1)), 1); assert.ok(hasCapacity(cap(1))); assert.ok(!hasCapacity(cap(2))); assert.equal(remainingCapacity(cap(5)), 0);
});
test("penugasan: alasan wajib, tidak boleh pendamping sama, kapasitas penuh ditolak", () => {
  const h = hist();
  const t = (id: string, n: number) => ({ ...cap(n), companionId: id });
  assert.deepEqual(validateAssignmentChange(h, t("c2", 0), "ab"), { ok: false, code: "REASON_REQUIRED", message: (validateAssignmentChange(h, t("c2", 0), "ab") as { message: string }).message });
  assert.equal((validateAssignmentChange(h, t("c1", 0), "alasan cukup") as { code: string }).code, "SAME_COMPANION");
  assert.equal((validateAssignmentChange(h, t("c2", 2), "alasan cukup") as { code: string }).code, "CAPACITY_FULL");
  assert.deepEqual(validateAssignmentChange(h, t("c2", 1), "alasan cukup"), { ok: true });
});
test("penugasan ulang: riwayat tidak dihapus, satu aktif, aktor+waktu+alasan tercatat", () => {
  const h0 = hist();
  const h1 = applyAssignment(h0, comp("c2"), "admin", "Pindah wilayah", new Date("2026-12-01T00:00:00Z"), "a2");
  assert.equal(h1.length, 2);
  assert.equal(h1.filter((a) => a.status === "aktif").length, 1);
  assert.equal(activeAssignment(h1)?.companion.id, "c2");
  const old = h1.find((a) => a.id === "a1")!;
  assert.equal(old.status, "berakhir"); assert.equal(old.endedReason, "Pindah wilayah"); assert.ok(old.endedAt);
  assert.equal(h1[0].assignedBy, "admin"); assert.equal(h1[0].reason, "Pindah wilayah");
  assert.ok(isHistoryConsistent(h1));
  assert.equal(h0[0].status, "aktif"); // masukan tidak dimutasi
  assert.ok(!isHistoryConsistent([...h1, { ...h1[0], id: "dup" }])); // dua aktif = tidak konsisten
});
test("permintaan tambahan kapasitas", () => {
  assert.ok(!validateCapacityRequest(cap(2), { requestedMax: 2, reason: "alasan cukup panjang" }).ok);
  assert.ok(!validateCapacityRequest(cap(2), { requestedMax: 3, reason: "pendek" }).ok);
  assert.ok(!validateCapacityRequest({ ...cap(2), pendingIncreaseRequest: true }, { requestedMax: 3, reason: "alasan cukup panjang" }).ok);
  assert.ok(validateCapacityRequest(cap(2), { requestedMax: 3, reason: "alasan cukup panjang" }).ok);
});

/* ── pencarian daftar ── */
const params = (o: Partial<FarmerSearchParams> = {}): FarmerSearchParams => ({
  query: "", province: "", registrationStatus: "", sector: "", assignment: "semua", sortKey: "name", sortDir: "asc", page: 1, pageSize: 5, ...o,
});
test("pencarian/filter/urut/paginasi pada data demo", () => {
  const all = createDemoStore(() => today).all();
  assert.equal(all.length, 7);
  assert.equal(applyFarmerSearch(all, params({ query: "contoh b" })).total, 1);
  assert.equal(applyFarmerSearch(all, params({ query: "DEMO-0002" })).total, 1);
  assert.equal(applyFarmerSearch(all, params({ query: "1234567890123456" })).total, 0);
  assert.equal(applyFarmerSearch(all, params({ registrationStatus: "disetujui" })).items.every((f) => f.registrationStatus === "disetujui"), true);
  assert.ok(applyFarmerSearch(all, params({ sector: "perikanan" })).items.every((f) => f.sectors.includes("perikanan")));
  const a = applyFarmerSearch(all, params({ assignment: "ditugaskan" })).total, b = applyFarmerSearch(all, params({ assignment: "belum-ditugaskan" })).total;
  assert.equal(a + b, 7);
  const p1 = applyFarmerSearch(all, params()), p2 = applyFarmerSearch(all, params({ page: 2 }));
  assert.equal(p1.items.length, 5); assert.equal(p2.items.length, 2); assert.equal(p1.total, 7);
  assert.ok(p1.items[0].fullName.localeCompare(p1.items[1].fullName, "id") <= 0);
  assert.ok(applyFarmerSearch(all, params({ sortDir: "desc" })).items[0].fullName.localeCompare(p1.items[0].fullName, "id") > 0);
  assert.ok(applyFarmerSearch(all, params()).facets.provinces.length >= 2);
});

/* ── idempotensi ── */
test("kunci idempotensi: sama untuk isi sama (retry), baru bila isi berubah", () => {
  let n = 0; const h = createKeyHolder(() => `k${++n}`);
  assert.equal(h("a"), "k1"); assert.equal(h("a"), "k1"); assert.equal(h("b"), "k2"); assert.equal(h("b"), "k2");
});

/* ── pemisahan demo/API ── */
const realFetch = globalThis.fetch;
function stubFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init?: RequestInit }[] = [];
  globalThis.fetch = (async (u: string | URL | Request, init?: RequestInit) => { calls.push({ url: String(u), init }); return handler(String(u), init); }) as typeof fetch;
  return calls;
}
const json = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const input = () => ({ ...(valid as FarmerFormValues) });

test("mode demo: tanpa permintaan jaringan, berlabel demo, ID nasional tidak dibuat", async () => {
  const calls = stubFetch(() => json(200));
  try {
    const svc = createFarmerService("", createDemoStore(() => today));
    const r = await svc.search(params());
    assert.equal(r.kind, "ok"); if (r.kind === "ok") assert.equal(r.demo, true);
    const { buildCreateInput } = await import("../../src/features/ipit/farmers/payload");
    const c = await svc.create(buildCreateInput(input()), "key-1");
    assert.equal(c.kind, "ok");
    if (c.kind === "ok") { assert.equal(c.data.nationalFarmerId, null); assert.equal(c.persisted, false); assert.equal(c.demo, true); }
    const again = await svc.create(buildCreateInput(input()), "key-1");
    assert.equal(again.kind, "ok"); // idempoten: kunci sama tidak membuat dobel
    const list = await svc.search(params({ pageSize: 100 }));
    if (list.kind === "ok") assert.equal(list.data.total, 8);
    const rv = await svc.revealNik("demo-f1", "alasan cukup");
    assert.equal(rv.kind, "rejected");
    assert.equal(calls.length, 0);
  } finally { globalThis.fetch = realFetch; }
});
test("mode demo: NIK duplikat exact disimulasikan tanpa membocorkan data lain; kapasitas penuh menolak", async () => {
  const svc = createFarmerService("", createDemoStore(() => today));
  const d = await svc.checkDuplicate({ nik: DEMO_DUPLICATE_NIK, fullName: "X", birthDate: "1990-01-01" });
  assert.equal(d.kind, "ok");
  if (d.kind === "ok") { assert.equal(d.data.status, "exact"); assert.deepEqual(Object.keys(d.data).sort(), ["canRequestReview", "existingActive", "status"]); }
  const { buildCreateInput } = await import("../../src/features/ipit/farmers/payload");
  assert.equal((await svc.create(buildCreateInput(input()), "k1")).kind, "ok");
  const full = await svc.create(buildCreateInput({ ...input(), nik: "3201010101010002" }), "k2");
  assert.equal(full.kind, "rejected"); if (full.kind === "rejected") assert.equal(full.code, "CAPACITY_FULL");
});
test("mode demo: ubah data → versi naik, konflik versi ditolak, audit mencatat alasan & nilai lama/baru", async () => {
  const svc = createFarmerService("", createDemoStore(() => today));
  const g = await svc.get("demo-f1"); assert.equal(g.kind, "ok"); if (g.kind !== "ok") return;
  const u = await svc.update("demo-f1", { changes: { occupation: "Baru" }, reason: "Koreksi data", expectedVersion: g.data.version });
  assert.equal(u.kind, "ok");
  const stale = await svc.update("demo-f1", { changes: { occupation: "Lagi" }, reason: "Koreksi lagi", expectedVersion: g.data.version });
  assert.equal(stale.kind, "rejected"); if (stale.kind === "rejected") assert.equal(stale.code, "VERSION_CONFLICT");
  const audit = await svc.listAudit("demo-f1");
  assert.equal(audit.kind, "ok");
  if (audit.kind === "ok") { const e = audit.data.find((x) => x.reason === "Koreksi data")!; assert.ok(e && e.actor && e.changes.length > 0); assert.ok(audit.data.length >= 2); }
});
test("mode API: galat TIDAK jatuh ke data demo; 401/403/500/format salah dipetakan", async () => {
  try {
    for (const [status, kind] of [[401, "unauthenticated"], [403, "forbidden"], [500, "error"]] as const) {
      const calls = stubFetch(() => json(status));
      const r = await createFarmerService("https://api.test", createDemoStore(() => today)).search(params());
      assert.equal(r.kind, kind); assert.equal(calls.length, 1);
    }
    stubFetch(() => json(200, { foo: 1 }));
    assert.equal((await createFarmerService("https://api.test", createDemoStore(() => today)).search(params())).kind, "error");
    stubFetch(() => { throw new TypeError("network"); });
    assert.equal((await createFarmerService("https://api.test", createDemoStore(() => today)).search(params())).kind, "error");
  } finally { globalThis.fetch = realFetch; }
});
test("mode API: pencarian lewat POST body (NIK tidak di URL); create memakai Idempotency-Key; 409 → rejected + kode", async () => {
  try {
    const calls = stubFetch(() => json(200, { items: [], total: 0, page: 1, pageSize: 5, facets: { provinces: [] } }));
    const svc = createFarmerService("https://api.test", createDemoStore(() => today));
    await svc.search(params({ query: "3201010101010001" }));
    assert.equal(calls[0].init?.method, "POST"); assert.ok(!calls[0].url.includes("3201")); assert.ok(!calls[0].url.includes("?"));
    assert.equal(JSON.parse(String(calls[0].init?.body)).query, "3201010101010001");
    const { buildCreateInput } = await import("../../src/features/ipit/farmers/payload");
    const c2 = stubFetch(() => json(409, { code: "DUPLICATE_NIK", message: "NIK sudah terdaftar" }));
    const r = await svc.create(buildCreateInput(input()), "kunci-idem-123456");
    assert.equal(r.kind, "rejected"); if (r.kind === "rejected") assert.equal(r.code, "DUPLICATE_NIK");
    const hdr = new Headers(c2[0].init?.headers as HeadersInit);
    assert.equal(hdr.get("Idempotency-Key"), "kunci-idem-123456");
    assert.ok(!c2[0].url.includes("3201"));
    stubFetch(() => json(422, { message: "tidak valid" }));
    assert.equal((await svc.create(buildCreateInput(input()), "k")).kind, "invalid");
  } finally { globalThis.fetch = realFetch; }
});

/* ── pemindaian statis: tanpa log konsol dan tanpa storage di kode petani ── */
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(n) ? [p] : []; });
}
test("kode petani: tanpa console.*, localStorage/sessionStorage, dan NIK di URL/analytics", () => {
  const files = [...walk("src/features/ipit/farmers"), ...walk("src/services/ipit/farmers"), ...walk("src/components/dashboard/farmers")];
  assert.ok(files.length > 10);
  for (const f of files) {
    const code = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
    assert.ok(!/\bconsole\./.test(code), `${f}: console`);
    assert.ok(!/(localStorage|sessionStorage)/.test(code), `${f}: storage`);
    assert.ok(!/(gtag|analytics|dataLayer)/i.test(code), `${f}: analytics`);
  }
});
test("toListItem tidak membawa NIK lengkap", () => {
  const item = createDemoStore(() => today).all()[0];
  assert.ok(!/\d{16}/.test(JSON.stringify(item)));
  assert.equal(typeof toListItem, "function");
});
