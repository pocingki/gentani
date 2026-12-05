import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Pengaman "fitur ada di server tapi tidak ada tombolnya": setiap rute backend yang MENGUBAH data (POST/PATCH/PUT/DELETE)
 * harus dipanggil layanan frontend (src/services) — atau tercatat di daftar API_ONLY di bawah beserta alasannya.
 * Kejadian 2026-12-05: POST /ipit/farmers/:id/verification ada sejak awal, tetapi tidak ada tombolnya,
 * sehingga tidak ada yang bisa menyetujui pendaftaran petani.
 * Pencocokan per segmen: segmen statis wajib sama, parameter (:id) cocok dengan ${…} atau segmen apa pun.
 */
const API_ONLY: Record<string, string> = {
  "POST /ipit/auth/token": "token untuk klien API/uji; UI memakai /ipit/auth/login (cookie).",
  "POST /ipit/farmers/:id/consents": "pencatatan persetujuan ulang/penarikan via API; belum ada alur UI (dilaporkan ke pemilik).",
  "POST /ipit/farmers/:id/lands": "API master lama; UI memakai POST /ipit/land.",
  "POST /ipit/farmers/:id/business-units": "API master lama; UI memakai POST /ipit/business-units.",
  "POST /ipit/land/:id/photos": "unggah foto lahan multipart dirakit di komponen survei.",
  "POST /ipit/commodities/:id/cycles": "API lama; UI memakai /business-units/:id/production-cycles.",
  "POST /ipit/activity-reports/:id/attachments": "unggah multipart dirakit lewat base(id).",
  "POST /ipit/rewards/:id/adjust": "penyesuaian nominal reward — belum ada UI (dilaporkan ke pemilik; reward tetap sesuai konfigurasi).",
  "POST /ipit/reward-policies": "tata kelola kebijakan reward — belum ada UI (dilaporkan ke pemilik).",
  "POST /ipit/reward-policies/:id/approve": "idem.",
  "POST /ipit/reward-policies/:id/retire": "idem.",
  "POST /ipit/reward-rules": "aturan reward — belum ada UI (dilaporkan ke pemilik).",
  "POST /ipit/reward-rules/:id/active": "idem.",
  "POST /ipit/appeals": "banding keputusan — belum ada UI (dilaporkan ke pemilik).",
  "POST /ipit/appeals/:id/start": "idem.",
  "POST /ipit/appeals/:id/resolve": "idem.",
  "POST /ipit/appeals/:id/withdraw": "idem.",
  "POST /ipit/benchmark/datasets": "benchmark AI internal (tanpa AI di operasional).",
  "POST /ipit/benchmark/datasets/:id/freeze": "idem.",
  "POST /ipit/benchmark/datasets/:id/versions": "idem.",
  "POST /ipit/benchmark/datasets/:id/runs": "idem.",
  "POST /ipit/benchmark/items/:id/labels": "idem.",
};

const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
const front = walk("src").filter((p) => /\.(ts|tsx)$/.test(p) && !p.includes(".test.")).map((p) => readFileSync(p, "utf8")).join("\n");
// Semua literal string/template yang memuat segmen path, dinormalisasi: ${...} → {x}
const literals = [...front.matchAll(/[`"'](\$\{[^}]+\}|\/[^`"'\s]*)[^`"'\n]*[`"']/g)].map((m) => m[0].slice(1, -1).replace(/\$\{[^}]+\}/g, "{x}"));

function served(route: string): boolean {
  const segs = route.split("/").filter(Boolean);
  // ekor statis terakhir (mis. "verification", "decision") + segmen statis sebelumnya bila ada
  const statics = segs.filter((s) => !s.startsWith(":"));
  const tail = statics.slice(-2).join("/");
  const last = segs[segs.length - 1]!;
  if (last.startsWith(":")) return literals.some((l) => l.includes(`/${statics[statics.length - 1]}/{x}`) || l.endsWith(`/${statics[statics.length - 1]}/`));
  const parts = tail.split("/");
  return literals.some((l) => {
    const t = l.split("?")[0]!;
    if (parts.length === 2 && segs[segs.length - 2]!.startsWith(":")) return t.includes(`/${parts[1]}`) && (t.includes(`/${parts[0]}/`) || t.startsWith("{x}/"));
    return t.includes(`/${tail}`) || (parts.length === 2 && t.startsWith("{x}/") && t.includes(`/${parts[1]}`));
  });
}

test("setiap rute backend yang mengubah data punya pemanggil di frontend, atau tercatat API_ONLY dengan alasan", () => {
  const app = readFileSync("backend/src/app.ts", "utf8");
  const routes = [...app.matchAll(/r\.(post|patch|put|delete)\("([^"]+)"/g)].map((m) => `${m[1]!.toUpperCase()} ${m[2]}`);
  assert.ok(routes.length > 40);
  const missing = routes.filter((r) => !API_ONLY[r] && !served(r.split(" ")[1]!));
  assert.deepEqual(missing, [], `Rute tanpa UI (tambahkan tombol/layanan, atau catat di API_ONLY beserta alasan):\n${missing.join("\n")}`);
  const stale = Object.keys(API_ONLY).filter((k) => !routes.includes(k));
  assert.deepEqual(stale, [], "API_ONLY memuat rute yang sudah tidak ada");
  assert.ok(served("/ipit/farmers/:id/verification"), "verifikasi petani harus punya pemanggil UI");
});
