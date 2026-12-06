import { test } from "node:test";
import assert from "node:assert/strict";
import { cameraLive } from "../../src/features/ipit/activity/camera";

const stream = (...states: string[]) => ({ getVideoTracks: () => states.map((readyState) => ({ readyState })) });

test("KAMERA: jepret hanya dari track video yang masih hidup (track berhenti = bingkai beku → ditolak)", () => {
  assert.equal(cameraLive(stream("live")), true);
  assert.equal(cameraLive(stream("ended")), false, "Android menghentikan kamera saat aplikasi ke latar belakang");
  assert.equal(cameraLive(stream()), false, "tanpa track video");
  assert.equal(cameraLive(null), false);
  assert.equal(cameraLive(undefined), false);
});
