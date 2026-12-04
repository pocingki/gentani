/**
 * Diagnostik perangkat untuk uji lapangan Android D1–D15 (docs/ANDROID-FIELD-VALIDATION.md).
 * - HANYA membaca kemampuan perangkat & menjalankan uji lokal; TIDAK mengirim apa pun ke server (kecuali GET /ipit/health untuk selisih jam).
 * - Koordinat GPS TIDAK masuk laporan kecuali penguji mencentang izin (untuk uji poligon), dan dibulatkan 5 desimal (~1 m).
 * - TIDAK membuka basis IndexedDB aplikasi yang belum ada (membukanya tanpa skema akan merusak pembuatan skema aplikasi berikutnya).
 * Semua fungsi menerima lingkungan yang dapat disuntik agar dapat diuji tanpa browser.
 */

export const APP_DATABASES = [
  { name: "gentani-ipit-activity", stores: ["drafts"], purpose: "draf laporan aktivitas + foto" },
  { name: "gentani-ipit-land", stores: ["drafts", "queue"], purpose: "draf & antrean sinkron lahan" },
] as const;

export type GeoSample = { ok: true; accuracyM: number; ms: number; lat: number; lon: number; altitudeAccuracyM: number | null; at: string } | { ok: false; code: number | null; message: string; ms: number };
export type AccuracySummary = { n: number; okCount: number; minM: number | null; medianM: number | null; maxM: number | null; firstFixMs: number | null; withinThreshold: number; thresholdM: number };

type NavLike = {
  userAgent?: string; platform?: string; language?: string; onLine?: boolean; webdriver?: boolean; hardwareConcurrency?: number; deviceMemory?: number; maxTouchPoints?: number;
  connection?: { effectiveType?: string; downlink?: number; rtt?: number; saveData?: boolean; type?: string };
  permissions?: { query(d: { name: string }): Promise<{ state: string }> };
  storage?: { estimate?(): Promise<{ usage?: number; quota?: number }>; persisted?(): Promise<boolean>; persist?(): Promise<boolean> };
  mediaDevices?: { enumerateDevices?(): Promise<{ kind: string }[]> };
  geolocation?: unknown; getBattery?: () => Promise<{ level: number; charging: boolean }>;
};
type WinLike = { innerWidth?: number; innerHeight?: number; devicePixelRatio?: number; screen?: { width: number; height: number }; isSecureContext?: boolean };

/** Kemampuan perangkat (D1, D3, D4, D6, D7, D15). Galat per butir dicatat sebagai null, tidak menggagalkan laporan. */
export async function collectEnvironment(nav: NavLike, win: WinLike) {
  const perm = async (name: string) => { try { return nav.permissions ? (await nav.permissions.query({ name })).state : "unsupported"; } catch { return "unsupported"; } };
  const est = await nav.storage?.estimate?.().catch(() => null) ?? null;
  const cams = await nav.mediaDevices?.enumerateDevices?.().then((d) => d.filter((x) => x.kind === "videoinput").length).catch(() => null) ?? null;
  const bat = await nav.getBattery?.().catch(() => null) ?? null;
  return {
    userAgent: nav.userAgent ?? null, platform: nav.platform ?? null, language: nav.language ?? null,
    isAndroid: /Android/i.test(nav.userAgent ?? ""), secureContext: win.isSecureContext ?? null,
    // true = browser dikendalikan otomasi (Playwright/Selenium/WebDriver). Modul pilot MENOLAK laporan seperti ini sebagai bukti perangkat nyata.
    webdriver: nav.webdriver === true,
    viewport: { width: win.innerWidth ?? null, height: win.innerHeight ?? null, dpr: win.devicePixelRatio ?? null, screen: win.screen ? `${win.screen.width}x${win.screen.height}` : null },
    hardware: { cores: nav.hardwareConcurrency ?? null, memoryGb: nav.deviceMemory ?? null, touchPoints: nav.maxTouchPoints ?? null },
    network: { online: nav.onLine ?? null, effectiveType: nav.connection?.effectiveType ?? null, downlinkMbps: nav.connection?.downlink ?? null, rttMs: nav.connection?.rtt ?? null, saveData: nav.connection?.saveData ?? null, type: nav.connection?.type ?? null },
    permissions: { geolocation: await perm("geolocation"), camera: await perm("camera") },
    capabilities: { geolocation: !!nav.geolocation, mediaDevices: !!nav.mediaDevices, videoInputs: cams },
    storage: { usageBytes: est?.usage ?? null, quotaBytes: est?.quota ?? null, persisted: await nav.storage?.persisted?.().catch(() => null) ?? null },
    battery: bat ? { levelPct: Math.round(bat.level * 100), charging: bat.charging } : null,
  };
}

type Idb = { open(name: string, v?: number): IDBOpenDBRequest; deleteDatabase(name: string): IDBOpenDBRequest; databases?(): Promise<{ name?: string; version?: number }[]> };
const req = <T,>(r: IDBRequest<T>) => new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

/** Uji tulis-baca-hapus IndexedDB di basis uji TERPISAH (bukan basis aplikasi), termasuk Blob (foto). D6. */
export async function idbRoundTrip(idb: Idb | null | undefined, payloadBytes = 256 * 1024): Promise<{ ok: boolean; ms: number; detail: string }> {
  const t0 = Date.now(); const name = "gentani-ipit-diagnostik";
  if (!idb) return { ok: false, ms: 0, detail: "IndexedDB tidak tersedia (mode privat/peramban lama?) — draf TIDAK bertahan saat halaman dimuat ulang" };
  try {
    const open = idb.open(name, 1); open.onupgradeneeded = () => { open.result.createObjectStore("t"); };
    const db = await req(open);
    const blob = new Blob([new Uint8Array(payloadBytes)], { type: "image/jpeg" });
    const tx = db.transaction("t", "readwrite"); tx.objectStore("t").put({ blob, at: new Date().toISOString() }, "k");
    await new Promise<void>((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });
    const back = await req(db.transaction("t").objectStore("t").get("k")) as { blob?: Blob } | undefined;
    db.close(); await req(idb.deleteDatabase(name)).catch(() => undefined);
    const ok = !!back?.blob && back.blob.size === payloadBytes;
    return { ok, ms: Date.now() - t0, detail: ok ? `Blob ${Math.round(payloadBytes / 1024)} KB tersimpan & terbaca` : "Blob tidak terbaca utuh" };
  } catch (e) { return { ok: false, ms: Date.now() - t0, detail: `galat: ${(e as Error)?.name ?? "?"}` }; }
}

/** Jumlah draf/antrean lokal aplikasi (D6, D8). Basis yang BELUM ADA tidak dibuka (dilaporkan "belum dibuat"). */
export async function countLocalDrafts(idb: Idb | null | undefined): Promise<Record<string, Record<string, number> | string>> {
  const out: Record<string, Record<string, number> | string> = {};
  if (!idb) { for (const d of APP_DATABASES) out[d.name] = "IndexedDB tidak tersedia"; return out; }
  if (!idb.databases) { for (const d of APP_DATABASES) out[d.name] = "tidak dapat dicek tanpa membuka basis (databases() tidak didukung) — dilewati"; return out; }
  const existing = new Set((await idb.databases().catch(() => [])).map((x) => x.name));
  for (const d of APP_DATABASES) {
    if (!existing.has(d.name)) { out[d.name] = "belum dibuat"; continue; }
    try {
      const db = await req(idb.open(d.name)); const counts: Record<string, number> = {};
      for (const s of d.stores) counts[s] = db.objectStoreNames.contains(s) ? await req(db.transaction(s).objectStore(s).count()) : -1;
      db.close(); out[d.name] = counts;
    } catch (e) { out[d.name] = `galat: ${(e as Error)?.name ?? "?"}`; }
  }
  return out;
}

type Geo = { getCurrentPosition(ok: (p: { coords: { latitude: number; longitude: number; accuracy: number; altitudeAccuracy?: number | null } }) => void, err: (e: { code: number; message: string }) => void, o?: { enableHighAccuracy?: boolean; timeout?: number; maximumAge?: number }): void };
/** n sampel GPS akurasi tinggi berurutan (D4/D5). maximumAge 0 = tidak memakai posisi lama dari cache. */
export async function sampleGeolocation(geo: Geo | null | undefined, n = 5, timeoutMs = 20_000, now: () => number = Date.now): Promise<GeoSample[]> {
  if (!geo) return [{ ok: false, code: null, message: "Geolocation API tidak tersedia", ms: 0 }];
  const out: GeoSample[] = [];
  for (let i = 0; i < n; i++) {
    const t0 = now();
    out.push(await new Promise<GeoSample>((res) => geo.getCurrentPosition(
      (p) => res({ ok: true, accuracyM: p.coords.accuracy, ms: now() - t0, lat: p.coords.latitude, lon: p.coords.longitude, altitudeAccuracyM: p.coords.altitudeAccuracy ?? null, at: new Date().toISOString() }),
      (e) => res({ ok: false, code: e.code, message: e.code === 1 ? "izin lokasi ditolak" : e.code === 2 ? "posisi tidak tersedia" : e.code === 3 ? "waktu habis" : e.message, ms: now() - t0 }),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 })));
    if (!out[out.length - 1]!.ok && (out[out.length - 1] as { code: number | null }).code === 1) break; // izin ditolak: tidak perlu mengulang
  }
  return out;
}
export function summarizeAccuracy(s: GeoSample[], thresholdM = 20): AccuracySummary {
  const ok = s.filter((x): x is Extract<GeoSample, { ok: true }> => x.ok); const acc = ok.map((x) => x.accuracyM).sort((a, b) => a - b);
  const med = acc.length ? (acc.length % 2 ? acc[(acc.length - 1) / 2]! : (acc[acc.length / 2 - 1]! + acc[acc.length / 2]!) / 2) : null;
  return { n: s.length, okCount: ok.length, minM: acc[0] ?? null, medianM: med, maxM: acc.at(-1) ?? null, firstFixMs: ok[0]?.ms ?? null, withinThreshold: acc.filter((a) => a <= thresholdM).length, thresholdM };
}
/** Sampel untuk laporan: koordinat dihapus kecuali diizinkan; bila diizinkan dibulatkan 5 desimal. */
export const redactSamples = (s: GeoSample[], includeCoords: boolean) =>
  s.map((x) => (x.ok ? (includeCoords ? { ...x, lat: Math.round(x.lat * 1e5) / 1e5, lon: Math.round(x.lon * 1e5) / 1e5 } : { ok: true as const, accuracyM: x.accuracyM, ms: x.ms, altitudeAccuracyM: x.altitudeAccuracyM, at: x.at }) : x));

/** Selisih jam perangkat vs server (field `time` dari /ipit/ready). TOTP & stempel audit sensitif terhadap jam; > 30 dtk = peringatan. */
export function clockSkew(serverTime: string | null, localBefore: number, localAfter: number): { skewSec: number | null; ok: boolean | null } {
  const t = serverTime ? Date.parse(serverTime) : NaN; if (!Number.isFinite(t)) return { skewSec: null, ok: null };
  const skew = Math.round(((localBefore + localAfter) / 2 - t) / 1000); return { skewSec: skew, ok: Math.abs(skew) <= 30 };
}

/** Kamera (D3): metadata berkas dari <input capture>. Berkas TIDAK diunggah dan TIDAK disimpan. */
export function describeCapture(f: { name: string; size: number; type: string; lastModified: number } | null, dims: { w: number; h: number } | null, now = Date.now()) {
  if (!f) return null;
  return { type: f.type || "(kosong)", sizeKb: Math.round(f.size / 1024), width: dims?.w ?? null, height: dims?.h ?? null, ageSec: Math.round((now - f.lastModified) / 1000), over5Mb: f.size > 5 * 1024 * 1024, freshFromCamera: now - f.lastModified < 120_000 };
}

export type DiagnosticReport = { kind: "IPIT-DEVICE-DIAGNOSTIC/1"; createdAt: string; deviceLabel: string; testerNote: string; release: string | null; env: unknown; idb: unknown; localDrafts: unknown; geo: { summary: AccuracySummary; samples: unknown[]; coordsIncluded: boolean } | null; camera: unknown; clock: unknown; timing: unknown };
export function buildReport(p: Omit<DiagnosticReport, "kind" | "createdAt">, now = new Date()): DiagnosticReport {
  return { kind: "IPIT-DEVICE-DIAGNOSTIC/1", createdAt: now.toISOString(), ...p, deviceLabel: p.deviceLabel.trim().slice(0, 40), testerNote: p.testerNote.trim().slice(0, 500) };
}
