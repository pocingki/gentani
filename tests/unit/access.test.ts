import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveAccess } from "../../src/features/ipit/dashboard/access";
import type { SessionResult } from "../../src/features/ipit/dashboard/types";

const ok = (accountStatus: string): SessionResult =>
  ({ kind: "ok", user: { name: "X", accountStatus: accountStatus as never, role: "pemuda-pendamping", demo: false } });

test("hanya akun aktif yang diizinkan", () => {
  assert.equal(resolveAccess(ok("aktif")).allowed, true);
});

for (const [status, reason] of [
  ["menunggu-verifikasi", "pending"],
  ["ditangguhkan", "suspended"],
  ["ditolak", "rejected"],
  ["status-aneh", "forbidden"],
  ["", "forbidden"],
] as const) {
  test(`status "${status}" ditolak (${reason})`, () => {
    const d = resolveAccess(ok(status));
    assert.equal(d.allowed, false);
    if (!d.allowed) assert.equal(d.reason, reason);
  });
}

test("tanpa sesi / forbidden / error ditolak", () => {
  for (const s of [
    { kind: "unauthenticated" },
    { kind: "forbidden" },
    { kind: "error", message: "x" },
  ] as SessionResult[]) {
    assert.equal(resolveAccess(s).allowed, false);
  }
});
