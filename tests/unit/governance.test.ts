import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { createGovernanceService } from "../../src/services/ipit/governance/governance.service";
import { buildValue, displayStatus, isSafeQrDataUri, errorText, formatValue, proposalActions, quorum, sha256Hex, summarize, type GovernanceMe, type ProposalView, type RegisterItem } from "../../src/features/ipit/governance/types";
import { findNavItem, governanceNav, navVisible, crumbsFor } from "../../src/content/dashboard-nav";

const realFetch = globalThis.fetch;
type Seen = { url: string; init: RequestInit };
function mockFetch(status: number, body: unknown, spy?: (s: Seen) => void, headers: Record<string, string> = { "Content-Type": "application/json" }) {
  globalThis.fetch = (async (url: string, init: RequestInit) => { spy?.({ url: String(url), init }); return new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers }); }) as typeof fetch;
}
test.afterEach(() => { globalThis.fetch = realFetch; });
const API = "https://api.example.test";

const me = (o: Partial<GovernanceMe> = {}): GovernanceMe => ({ userId: "u1", canRead: true, canPropose: false, isApprover: true, requiredApprovals: 2, mfaRequired: true, designations: [{ id: "g1", title: "Approver", decisions: "ALL", grantedAt: "2026-06-01T00:00:00Z" }], ...o });
const prop = (o: Partial<ProposalView> = {}): ProposalView => ({ id: "p1", decisionId: "DEC-10", version: 1, value: { maxActiveFarmers: 25 }, summary: "s", decidedOn: "2026-06-01", evidenceRef: "r", evidenceSha256: "e".repeat(64),
  contentSha256: "c".repeat(64), requiredApprovals: 2, proposedBy: "sa", proposedByName: "SA", proposedAt: "x", state: "open", closedAt: null, closeReason: null, closedBy: null,
  evidence: { available: true, fileName: "a.pdf", mime: "application/pdf", size: 10 }, approvals: [], ...o });
const item = (o: Partial<RegisterItem> = {}): RegisterItem => ({ id: "DEC-01", title: "t", gateB: true, question: "q", valueKind: null, effectiveStatus: "none", problems: [], current: null, openProposal: null, ...o });

test("GOV-FE tanpa URL backend: 'unconfigured', tanpa permintaan jaringan — persetujuan tidak dapat dipalsukan di UI", async () => {
  let called = false; globalThis.fetch = (async () => { called = true; return new Response("{}"); }) as typeof fetch;
  const s = createGovernanceService("");
  for (const r of [await s.me(), await s.register(), await s.decision("DEC-01"), await s.approve("p", "h", { password: "x", otp: "123456" }), await s.mfaStatus(), await s.mfaEnroll("x"), await s.evidence("p")]) assert.equal(r.kind, "unconfigured");
  assert.equal(called, false);
});

test("GOV-FE approve: CSRF + kredensial; badan memuat hash isi yang DIBACA, kata sandi, OTP, konfirmasi; tanpa identitas/peran dari klien", async () => {
  let seen: Seen | null = null; mockFetch(200, { finalized: false }, (s) => { seen = s; });
  const r = await createGovernanceService(API).approve("p 1", "c".repeat(64), { password: "Rahasia-1", otp: "123456" }); assert.equal(r.kind, "ok");
  const { url, init } = seen as unknown as Seen;
  assert.equal(url, `${API}/ipit/governance/proposals/p%201/approve`); assert.equal(init.method, "POST"); assert.equal(init.credentials, "include");
  assert.equal((init.headers as Record<string, string>)["X-IPIT-CSRF"], "1");
  const body = JSON.parse(String(init.body));
  assert.deepEqual(body, { contentSha256: "c".repeat(64), password: "Rahasia-1", otp: "123456", confirmOwnerApproved: true });
  assert.ok(!("approverUserId" in body) && !("role" in body));
});

test("GOV-FE propose: multipart payload + file; hash dokumen TIDAK dikirim klien (dihitung server)", async () => {
  let seen: Seen | null = null; mockFetch(201, { id: "p" }, (s) => { seen = s; });
  const file = new File([new Uint8Array([37, 80, 68, 70])], "sk.pdf", { type: "application/pdf" });
  await createGovernanceService(API).propose("DEC-06", { value: { days: 365 }, summary: "Ringkasan keputusan", decidedOn: "2026-06-01", evidenceRef: "SK-1" }, file);
  const { url, init } = seen as unknown as Seen; assert.equal(url, `${API}/ipit/governance/decisions/DEC-06/proposals`);
  const f = init.body as FormData; assert.ok(f instanceof FormData);
  const payload = JSON.parse(String(f.get("payload"))); assert.deepEqual(payload, { value: { days: 365 }, summary: "Ringkasan keputusan", decidedOn: "2026-06-01", evidenceRef: "SK-1" });
  assert.ok(!("evidenceSha256" in payload)); assert.equal((f.get("file") as File).name, "sk.pdf");
  assert.equal((init.headers as Record<string, string>)["Content-Type"], undefined, "browser menetapkan boundary multipart");
});

test("GOV-FE pemetaan galat: sesi berakhir, tidak ditunjuk, MFA, isi berubah, emergency stop, kunci, server", async () => {
  const s = createGovernanceService(API); const step = { password: "x", otp: "123456" };
  mockFetch(401, { code: "UNAUTHENTICATED", message: "x" }); assert.equal((await s.approve("p", "h", step)).kind, "unauthenticated");
  mockFetch(403, { code: "FORBIDDEN", message: "Tidak berhak" }); assert.deepEqual(await s.register(), { kind: "forbidden", message: "Tidak berhak" });
  for (const [st, code] of [[403, "NOT_DESIGNATED_APPROVER"], [403, "MFA_INVALID"], [403, "MFA_ENROLLMENT_REQUIRED"], [409, "CONTENT_MISMATCH"], [409, "ALREADY_APPROVED"], [429, "MFA_LOCKED"]] as const) {
    mockFetch(st, { code, message: "m" }); const r = await s.approve("p", "h", step); assert.equal(r.kind, "rejected"); assert.equal((r as { code: string }).code, code);
  }
  mockFetch(503, { message: "darurat" }); const e = await s.approve("p", "h", step); assert.equal((e as { code: string }).code, "EMERGENCY_STOP");
  mockFetch(500, { message: "internal detail bocor" }); const x = await s.me(); assert.equal(x.kind, "error"); assert.ok(!JSON.stringify(x).includes("bocor"));
  for (const c of ["NOT_DESIGNATED_APPROVER", "SELF_APPROVAL", "CONTENT_MISMATCH", "MFA_INVALID", "MFA_RECOVERY_HOLD", "EMERGENCY_STOP"]) assert.notEqual(errorText(c, "x"), "x", c);
  assert.equal(errorText("KODE_ASING", "fallback"), "fallback");
});

test("GOV-FE dokumen bukti: diunduh dengan sesi; hash server dari header dibaca; galat integritas dipetakan", async () => {
  const doc = Buffer.from("%PDF-1.4 sintetis"); const h = createHash("sha256").update(doc).digest("hex");
  let seen: Seen | null = null; mockFetch(200, doc.toString("latin1"), (s) => { seen = s; }, { "Content-Type": "application/pdf", "X-Content-SHA256": h, "Content-Disposition": 'inline; filename="sk.pdf"' });
  const r = await createGovernanceService(API).evidence("p1"); assert.equal(r.kind, "ok");
  if (r.kind === "ok") { assert.equal(r.data.serverSha256, h); assert.equal(r.data.fileName, "sk.pdf"); assert.equal(await sha256Hex(await r.data.blob.arrayBuffer()), h); }
  assert.equal((seen as unknown as Seen).init.credentials, "include");
  mockFetch(500, { code: "FILE_INTEGRITY", message: "x" }); assert.equal((await createGovernanceService(API).evidence("p1")).kind, "error");
});

test("GOV-FE MFA: kode dinormalisasi; pemulihan & nonaktif mengirim kata sandi; rahasia tidak disimpan di storage", async () => {
  const bodies: unknown[] = []; mockFetch(200, { ok: true }, (s) => bodies.push(JSON.parse(String(s.init.body))));
  const s = createGovernanceService(API);
  await s.mfaActivate("123 456"); await s.mfaRecover("pw", "ABCDE-12345"); await s.mfaDisable("pw", " 654321 ");
  assert.deepEqual(bodies, [{ code: "123456" }, { password: "pw", recoveryCode: "ABCDE-12345" }, { password: "pw", code: "654321" }]);
  const src = (await import("node:fs")).readFileSync("src/components/dashboard/governance/MfaSettings.tsx", "utf8") + (await import("node:fs")).readFileSync("src/services/ipit/governance/governance.service.ts", "utf8");
  assert.ok(!/localStorage|sessionStorage|indexedDB|console\.log/.test(src), "rahasia/kode tidak disimpan atau dicatat di klien");
});

test("GOV-FE status: pending tidak pernah tampil sebagai approved; invalid tetap invalid; proposal terbuka = 'proposed'", () => {
  assert.equal(displayStatus(item({ effectiveStatus: "none" })), "none");
  assert.equal(displayStatus(item({ effectiveStatus: "none", openProposal: prop() })), "proposed");
  assert.equal(displayStatus(item({ effectiveStatus: "invalid", openProposal: prop() })), "invalid");
  assert.equal(displayStatus(item({ effectiveStatus: "approved", openProposal: prop() })), "approved");
  const sum = summarize([item({ id: "DEC-01", effectiveStatus: "approved" }), item({ id: "DEC-02", openProposal: prop({ approvals: [{ approverUserId: "a", approverName: "A", approverTitle: "T", approvedAt: "x" }] }) }), item({ id: "DEC-13", gateB: false })]);
  assert.equal(sum.approved, 1); assert.deepEqual(sum.gateBOpen, ["DEC-02"]); assert.equal(sum.byStatus.proposed, 1);
  const q1 = quorum(prop({ approvals: [{ approverUserId: "a", approverName: "A", approverTitle: "T", approvedAt: "x" }] })); assert.equal(q1.met, false); assert.equal(q1.remaining, 1); assert.equal(q1.label, "1 dari 2 persetujuan");
});

test("GOV-FE aksi (UX saja): Super Admin tanpa penunjukan, pengusul, di luar cakupan, sudah menyetujui, proposal tertutup → tidak diberi tombol setujui", () => {
  const sa = me({ userId: "sa", canPropose: true, isApprover: false, designations: [] });
  assert.equal(proposalActions(sa, prop()).canApprove, false); assert.equal(proposalActions(sa, prop()).canWithdraw, true);
  assert.equal(proposalActions(me({ userId: "sa" }), prop()).canApprove, false, "pengusul");
  assert.equal(proposalActions(me({ designations: [{ id: "g", title: "t", decisions: ["DEC-06"], grantedAt: "x" }] }), prop()).canApprove, false, "di luar cakupan");
  assert.equal(proposalActions(me(), prop({ approvals: [{ approverUserId: "u1", approverName: "A", approverTitle: "T", approvedAt: "x" }] })).canApprove, false, "sudah menyetujui");
  assert.equal(proposalActions(me(), prop({ state: "approved" })).canApprove, false);
  assert.equal(proposalActions(me(), prop()).canApprove, true);
  assert.equal(proposalActions(null, prop()).canApprove, false);
});

test("GOV-FE nilai keputusan: validasi sama dengan backend; tanpa nilai bawaan", () => {
  assert.deepEqual(buildValue("days", "365"), { value: { days: 365 } }); assert.ok(buildValue("days", "0").error); assert.ok(buildValue("days", "1.5").error);
  assert.deepEqual(buildValue("capacity", "25"), { value: { maxActiveFarmers: 25 } }); assert.ok(buildValue("capacity", "").error);
  assert.deepEqual(buildValue("ai", "none"), { value: { provider: "none" } }); assert.ok(buildValue("ai", "gpt").error);
  assert.ok(buildValue("consentVersion", "draft-0.2").error); assert.deepEqual(buildValue("consentVersion", "v1.0"), { value: { noticeVersion: "v1.0" } });
  assert.deepEqual(buildValue(null, "apa saja"), { value: {} });
  assert.equal(formatValue({}), "— (keputusan tanpa nilai terstruktur)"); assert.equal(formatValue({ days: 30 }), "30 hari");
});

test("GOV-FE menu: Keputusan Pemilik untuk Super Admin & approver yang ditunjuk saja; MFA untuk semua peran; mode demo tanpa menu; halaman ada", () => {
  const items = governanceNav.flatMap((g) => g.items); const kep = items.find((i) => i.label === "Keputusan Pemilik")!; const mfa = items.find((i) => i.label === "Keamanan Akun (MFA)")!;
  assert.equal(navVisible(kep, { ipitRole: "super_admin" }), true);
  assert.equal(navVisible(kep, { ipitRole: "reviewer", governanceApprover: true }), true);
  assert.equal(navVisible(kep, { ipitRole: "reviewer", governanceApprover: false }), false);
  assert.equal(navVisible(kep, { ipitRole: "provincial_admin" }), false);
  assert.equal(navVisible(kep, {}), false, "mode demo / peran tak dikenal");
  assert.equal(navVisible(mfa, { ipitRole: "youth_companion" }), true); assert.equal(navVisible(mfa, {}), false);
  for (const i of items) { assert.ok(existsSync(`src/app/ipit/dashboard${i.href.replace("/ipit/dashboard", "")}/page.tsx`), i.href); assert.equal(findNavItem(i.href)?.item.label, i.label); }
  assert.ok(existsSync("src/app/ipit/dashboard/keputusan/[id]/page.tsx"));
  assert.deepEqual(crumbsFor("/ipit/dashboard/keputusan/DEC-10"), [{ label: "Keputusan Pemilik", href: "/ipit/dashboard/keputusan" }, { label: "DEC-10" }]);
});

test("GOV-FE MFA QR: hanya data URI SVG dari server yang dirender; QR & rahasia hanya di state, dibuang saat aktif/batal; tidak ada endpoint ambil-ulang", async () => {
  const svg = `data:image/svg+xml;base64,${Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>").toString("base64")}`;
  assert.equal(isSafeQrDataUri(svg), true);
  for (const bad of ["https://evil.invalid/qr.svg", "javascript:alert(1)", "data:text/html;base64,PHNjcmlwdD4=", "data:image/svg+xml,<svg onload=alert(1)>", undefined, null, 42, `${svg}"onerror="x`])
    assert.equal(isSafeQrDataUri(bad), false, String(bad));
  const fs = await import("node:fs");
  const ui = fs.readFileSync("src/components/dashboard/governance/MfaSettings.tsx", "utf8");
  assert.match(ui, /isSafeQrDataUri\(secret\.qrCodeDataUri\)/, "QR hanya dirender setelah validasi");
  assert.match(ui, /if \(res\.kind === "ok"\) \{ setSecret\(null\)/, "rahasia & QR dibuang setelah aktivasi");
  assert.match(ui, /onClick=\{\(\) => \{ setSecret\(null\); setReveal\(false\)/, "dibuang saat batal");
  const svc = fs.readFileSync("src/services/ipit/governance/governance.service.ts", "utf8");
  assert.ok(!/mfa\/(qr|secret)/.test(svc) && !/call<[^>]*>\("\/ipit\/auth\/mfa\/enroll"/.test(svc), "tidak ada pemanggilan untuk mengambil ulang QR/rahasia");
});
