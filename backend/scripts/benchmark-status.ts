/** Menilai KESIAPAN dataset benchmark. Tidak menghitung akurasi apa pun. Pemakaian: tsx scripts/benchmark-status.ts [berkas.json] [--min 30] */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
const a = process.argv.slice(2); const mi = a.indexOf("--min"); const MIN = mi >= 0 ? Number(a[mi + 1]) : 30; const file = resolve(a.find((x, i) => !x.startsWith("--") && i !== mi + 1) ?? join(import.meta.dirname, "../eval/benchmark.template.json"));
type S = { sampleId: string; category: string; labelSource: string | null; expectedClassification: string | null; expectedRiskCategory: string | null; humanReviewedOutcome: string | null; reviewerId: string | null };
const ds = JSON.parse(readFileSync(file, "utf8")) as { categories: string[]; samples: S[] };
const done = (s: S) => s.labelSource === "human" && !!s.reviewerId && !!s.humanReviewedOutcome && (!!s.expectedClassification || !!s.expectedRiskCategory);
console.log(`Dataset: ${file}\nAmbang kesiapan per kategori (diatur oleh skrip ini, BUKAN standar statistik): ${MIN} sampel berlabel manusia\n`);
let ready = true;
for (const c of ds.categories) { const all = ds.samples.filter((s) => s.category === c); const h = all.filter(done).length; if (h < MIN) ready = false; console.log(`${h >= MIN ? "OK   " : "BELUM"}  ${c.padEnd(28)} total=${all.length}  berlabel-manusia=${h}`); }
console.log(`\nSTATUS BENCHMARK: ${ready ? "READY untuk dihitung (tetap laporkan N dan interval ketidakpastian)" : "NOT READY — belum ada cukup sampel berlabel manusia. Tidak ada metrik yang dihitung atau boleh dikutip."}`);
process.exitCode = ready ? 0 : 3;
