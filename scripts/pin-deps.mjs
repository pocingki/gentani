#!/usr/bin/env node
/**
 * Menyematkan ("pin") dependensi `latest` ke versi TERPASANG secara nyata, lalu menghasilkan lockfile.
 * Jalankan HANYA di lingkungan berjaringan, setelah `npm install` + typecheck + lint + test + build lulus dengan versi tersebut:
 *   npm install && npm run typecheck && npm run lint && npm test && npm run build && node scripts/pin-deps.mjs
 * Skrip tidak menebak versi: ia membaca node_modules/<paket>/package.json. Paket yang tidak terpasang membuat skrip berhenti.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
const pkg = JSON.parse(readFileSync("package.json", "utf8")); const changed = [];
for (const section of ["dependencies", "devDependencies"]) for (const [name, range] of Object.entries(pkg[section] ?? {})) {
  if (range !== "latest" && !/^[\^~]/.test(range)) continue;
  const f = `node_modules/${name}/package.json`; if (!existsSync(f)) { console.error(`Paket ${name} belum terpasang; jalankan npm install dahulu.`); process.exit(1); }
  const v = JSON.parse(readFileSync(f, "utf8")).version; pkg[section][name] = v; changed.push(`${name}: ${range} -> ${v}`);
}
writeFileSync("package.json", JSON.stringify(pkg, null, 2) + "\n"); console.log(changed.join("\n") || "Tidak ada yang diubah.");
const r = spawnSync("npm", ["install", "--package-lock-only"], { stdio: "inherit", shell: process.platform === "win32" }); // npm.cmd di Windows
process.exit(r.status ?? 1);
