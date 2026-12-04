// Pemeriksa kontrak frontend ↔ backend (statis). Mengumpulkan setiap path "/ipit/..." yang dipanggil kode frontend (berkas yang memakai
// apiFetch/fetch) lalu mencocokkannya dengan rute yang didaftarkan backend/src/app.ts. Rute halaman Next (src/app/**/page.tsx) diabaikan.
//   node scripts/contract-gap.mjs [--json]      → exit 1 bila ada path yang tidak dilayani backend.
// Keterbatasan: analisis teks; path yang dirakit sepenuhnya saat runtime tidak terdeteksi. Metode HTTP tidak dicocokkan (hanya path).
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const root = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
const src = join(root, "src");
const pages = walk(join(src, "app")).filter((p) => p.endsWith(`${sep}page.tsx`)).map((p) => "/" + relative(join(src, "app"), p).split(sep).slice(0, -1).join("/"));
const isPage = (n) => pages.some((pg) => new RegExp(`^${pg.replace(/\[[^/]+\]/g, "[^/]+")}$`).test(n.replace(/\{x\}/g, "X")));
const calls = new Map();
for (const f of walk(src).filter((p) => /\.(ts|tsx)$/.test(p) && !p.includes(".test."))) {
  const s = readFileSync(f, "utf8"); if (!s.includes("apiFetch") && !s.includes("fetch(")) continue;
  for (const m of s.matchAll(/[`"'](\/ipit\/[^`"'\s]*)[`"']/g)) {
    const path = m[1].replace(/\$\{[^}]+\}/g, "{x}").split("?")[0].replace(/\/$/, "").replace(/\{x\}[^/]*/g, "{x}").replace(/(?<=[a-z])\{x\}$/, "");
    const method = /method:\s*"(\w+)"/.exec(s.slice(m.index + m[0].length, m.index + m[0].length + 160))?.[1] ?? "GET";
    if (isPage(path)) continue;
    const e = calls.get(path) ?? { methods: new Set(), files: new Set() }; e.methods.add(method); e.files.add(relative(root, f).split(sep).join("/")); calls.set(path, e);
  }
}
const app = readFileSync(join(root, "backend", "src", "app.ts"), "utf8");
const routes = new Set([...app.matchAll(/r\.(?:get|post|patch|put|delete)\("([^"]+)"/g)].map((m) => m[1].replace(/:\w+/g, "{x}")));
const rows = [...calls.entries()].sort().map(([path, e]) => ({ path, served: routes.has(path), methods: [...e.methods], files: [...e.files] }));
const missing = rows.filter((r) => !r.served);
if (process.argv.includes("--json")) console.log(JSON.stringify({ total: rows.length, served: rows.length - missing.length, missing }, null, 2));
else {
  console.log(`Path unik dipanggil frontend: ${rows.length} | dilayani backend: ${rows.length - missing.length} | TIDAK dilayani: ${missing.length}`);
  for (const r of missing) console.log(`  MISSING ${r.methods.join(",").padEnd(10)} ${r.path}   ← ${r.files.join(", ")}`);
}
process.exitCode = missing.length ? 1 : 0;
