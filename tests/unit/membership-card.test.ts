// KTA GENTANI (opsi B "Modern Bersih"): helper tata letak kartu. Data sintetis.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cardFileName, fitName, initials, joinedDate } from "../../src/features/ipit/account/membership";

test("KTA inisial: dua kata pertama & terakhir; satu kata = dua huruf; kosong = ?", () => {
  assert.equal(initials("Andi Pratama"), "AP");
  assert.equal(initials("siti nur rahmawati"), "SR");
  assert.equal(initials("Budi"), "BU");
  assert.equal(initials("   "), "?");
});

test("KTA nama: pendek satu baris ukuran penuh; panjang dikecilkan; sangat panjang dipecah dua baris seimbang", () => {
  assert.deepEqual(fitName("Andi Pratama", 600), { lines: ["Andi Pratama"], size: 38 });
  const mid = fitName("Muhammad Rizky Ramadhan Saputra", 600); assert.equal(mid.lines.length, 1); assert.ok(mid.size < 38 && mid.size >= 24);
  const long = fitName("Raden Mas Muhammad Rizky Ramadhan Saputra Wijayakusuma", 600);
  assert.equal(long.lines.length, 2); assert.equal(long.lines.join(" "), "Raden Mas Muhammad Rizky Ramadhan Saputra Wijayakusuma");
  for (const l of long.lines) assert.ok(l.length * 0.58 * long.size <= 600 + 1, `baris muat: ${l}`);
});

test("KTA tanggal bergabung WIB & nama berkas aman", () => {
  assert.equal(joinedDate("2026-12-31T18:00:00Z"), "1 Januari 2027");
  assert.equal(cardFileName("GTN-32-26-000123", "depan"), "KTA-GTN-32-26-000123-depan.png");
  assert.equal(cardFileName("GTN/../x", "belakang"), "KTA-GTNx-belakang.png", "tanpa / dan .");
});
