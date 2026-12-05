// Galat server saat mendaftarkan petani: isian yang ada di formulir ditampilkan di isiannya; sisanya (mis. versi teks persetujuan
// tidak cocok — kejadian 2026-12-05) tampil di pesan utama, bukan hanya "Catatan persetujuan belum valid".
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { splitFarmerServerErrors } from "../../src/features/ipit/farmers/server-errors";
import { emptyFarmerForm } from "../../src/features/ipit/farmers/validation";

test("galat consent dipetakan ke isian formulir; galat tanpa isian dimunculkan di pesan utama", () => {
  const r = splitFarmerServerErrors({
    "consent.givenOn": "Tanggal persetujuan diberikan wajib diisi.",
    "consent.method": "tertulis | lisan-direkam | digital | lainnya",
    "consent.noticeVersion": "Versi teks pemberitahuan yang berlaku adalah draft-0.2.",
    fullName: "Nama wajib diisi.",
  }, Object.keys(emptyFarmerForm));
  assert.deepEqual(r.fields, { consentDate: "Tanggal persetujuan diberikan wajib diisi.", consentMethod: "tertulis | lisan-direkam | digital | lainnya", fullName: "Nama wajib diisi." });
  assert.deepEqual(r.extra, ["Versi teks pemberitahuan yang berlaku adalah draft-0.2."]);
  assert.deepEqual(splitFarmerServerErrors(undefined, []), { fields: {}, extra: [] });
});

test("wizard petani memakai pemetaan galat server (pesan utama memuat galat tanpa isian)", () => {
  const src = readFileSync("src/components/dashboard/farmers/FarmerWizard.tsx", "utf8");
  assert.match(src, /splitFarmerServerErrors\(res\.fieldErrors, Object\.keys\(emptyFarmerForm\)\)/);
  assert.match(src, /setSubmitError\(\{ message: \[res\.message, \.\.\.extra\]\.join\(" "\) \}\)/);
});
