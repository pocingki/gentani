// Menyalin worker MapLibre GL ke public/vendor agar disajikan dari situs sendiri (dibundel Next, worker tidak ikut terbawa).
// Dijalankan otomatis sebelum `next dev` / `next build` (predev/prebuild). Berkas hasil salinan tidak di-commit.
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
const req = createRequire(import.meta.url);
const pkg = req.resolve("maplibre-gl/package.json");
const { version } = JSON.parse(readFileSync(pkg, "utf8"));
const out = join(process.cwd(), "public", "vendor");
mkdirSync(out, { recursive: true });
copyFileSync(join(dirname(pkg), "dist", "maplibre-gl-worker.mjs"), join(out, "maplibre-gl-worker.mjs"));
console.log(`maplibre-gl worker ${version} → public/vendor/maplibre-gl-worker.mjs`);
