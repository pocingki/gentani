import { test } from "node:test";
import assert from "node:assert/strict";
import { ApiError } from "../../src/services/ipit/api-client";
import { isRetryable, writeFail } from "../../src/services/ipit/activity/activity.service";

test("mode darurat server (503 EMERGENCY_STOP): dapat dicoba ulang & pesan server ditampilkan; 5xx lain tetap generik", () => {
  const r = writeFail(new ApiError(503, "Layanan sedang dalam mode darurat (hanya-baca).", undefined, "EMERGENCY_STOP"));
  assert.equal(r.kind, "error"); assert.equal(isRetryable(r), true);
  assert.match((r as { message: string }).message, /mode darurat/);
  const g = writeFail(new ApiError(500, "detail internal", undefined, "INTERNAL"));
  assert.equal(isRetryable(g), true); assert.doesNotMatch((g as { message: string }).message, /detail internal/);
});
