import { test } from "node:test";
import assert from "node:assert/strict";
import { formatHectare, formatIdr, formatNumber, greetingFor, initials } from "../../src/features/ipit/dashboard/format";

test("salam menurut jam", () => {
  assert.equal(greetingFor(5), "Selamat pagi");
  assert.equal(greetingFor(12), "Selamat siang");
  assert.equal(greetingFor(16), "Selamat sore");
  assert.equal(greetingFor(21), "Selamat malam");
  assert.equal(greetingFor(2), "Selamat malam");
});
test("nilai null tampil sebagai tanda strip, bukan 0", () => {
  assert.equal(formatNumber(null), "—");
  assert.equal(formatIdr(null), "—");
  assert.equal(formatHectare(null), "—");
  assert.equal(formatNumber(0), "0");
});
test("inisial", () => {
  assert.equal(initials("Pemuda Pendamping (Demo)"), "PP");
  assert.equal(initials("  "), "?");
});
