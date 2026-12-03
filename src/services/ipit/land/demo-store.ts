import { checkPolygon } from "@/features/ipit/land/geometry";
import { assessOverlap } from "@/features/ipit/land/overlap";
import { afterReview, afterSubmit, canStartSurvey, hasVerifiedGeometry, needsReasonForSurvey, statusAfterDraft, statusAfterStart } from "@/features/ipit/land/rules";
import type {
  GeometryRevision, LandCreateInput, LandListItem, LandMutationResult, LandParcel, LandUpdateInput, OverlapResult,
  PolygonGeometry, ReviewDecision, SurveyDraftServer, SurveySubmitInput,
} from "@/features/ipit/land/types";

/**
 * Data demo lahan — HANYA di memori halaman, hilang saat dimuat ulang. Seluruh nama/ID/lokasi adalah CONTOH berlabel.
 * SENGAJA TANPA koordinat, poligon, atau luas: lahan demo berstatus belum diukur. Geometri hanya muncul bila pengguna
 * sendiri melakukan survei di sesi ini (memakai GPS perangkat mereka), dan tidak dipersistenkan.
 */
const ACTOR = "Pengguna demo";
const day = (now: Date, n: number) => new Date(now.getTime() - n * 86_400_000).toISOString();
const emptySurvey = { surveyedAt: null, surveyor: null, method: null, vertexCount: 0, lowAccuracyVertexCount: 0, meanAccuracyM: null, maxAccuracyM: null, photoCount: 0 } as const;

function seed(now: Date): LandParcel[] {
  const mk = (i: number, o: Partial<LandParcel> & { farmerId: string; farmerName: string; province: string }): LandParcel => {
    const { province, ...rest } = o;
    return {
      id: `demo-l${i}`, landId: `DEMO-L-000${i}`, name: `Lahan contoh ${i}`,
      location: { provinceName: province, regencyName: "Kabupaten Contoh", districtName: "Kecamatan Contoh", villageName: "Desa Contoh", detail: "Deskripsi lokasi contoh (demo)" },
      geometry: null, crs: "EPSG:4326", centroid: null, areaM2: null, geometryRevision: 0, pendingRevision: null,
      usages: ["sawah"], mainUsage: "sawah", commodity: "", tenure: "milik-sendiri", tenureNote: "", hasFormalTitle: null,
      accessConditions: "", notes: "", status: "belum-diukur",
      verification: { status: "belum-diajukan", reviewedBy: null, reviewedAt: null, note: "" },
      survey: { ...emptySurvey }, photos: [],
      createdBy: ACTOR, createdAt: day(now, 20 - i), updatedBy: ACTOR, updatedAt: day(now, 8 - i), version: 1, ...rest,
    };
  };
  return [
    mk(1, { farmerId: "demo-f1", farmerName: "Petani Contoh A", province: "Provinsi Contoh A" }),
    // Petani yang sama memiliki lahan di provinsi berbeda — lahan tidak dibatasi provinsi pendamping/domisili
    mk(2, { farmerId: "demo-f1", farmerName: "Petani Contoh A", province: "Provinsi Contoh B", usages: ["kebun"], mainUsage: "kebun", tenure: "sewa" }),
    mk(3, { farmerId: "demo-f2", farmerName: "Petani Contoh B", province: "Provinsi Contoh A", usages: ["kolam-tambak"], mainUsage: "kolam-tambak", status: "berlangsung" }),
    mk(4, { farmerId: "demo-f3", farmerName: "Petani Contoh C", province: "Provinsi Contoh B", landId: null, usages: ["hortikultura", "pekarangan"], mainUsage: "hortikultura", tenure: "milik-pihak-lain-dikelola", tenureNote: "Contoh: dikelola atas izin pemilik" }),
    mk(5, { farmerId: "demo-f6", farmerName: "Petani Contoh F", province: "Provinsi Contoh B", usages: ["ladang"], mainUsage: "ladang", status: "tidak-aktif" }),
    mk(6, { farmerId: "demo-f4", farmerName: "Petani Contoh D", province: "Provinsi Contoh A", usages: ["padang-ternak"], mainUsage: "padang-ternak", tenure: "bagi-hasil" }),
  ];
}

export const toLandListItem = (p: LandParcel): LandListItem => ({
  id: p.id, landId: p.landId, name: p.name, farmerId: p.farmerId, farmerName: p.farmerName,
  provinceName: p.location.provinceName, regencyName: p.location.regencyName, villageName: p.location.villageName,
  areaM2: p.areaM2, mainUsage: p.mainUsage, status: p.status, verification: p.verification.status, hasGeometry: p.geometry !== null, updatedAt: p.updatedAt,
});

export function createLandDemoStore(now: () => Date = () => new Date()) {
  let parcels = seed(now());
  const history: Record<string, GeometryRevision[]> = {};
  const drafts = new Map<string, SurveyDraftServer>();
  const seenCreate = new Map<string, LandParcel>();
  const seenSubmit = new Map<string, LandParcel>();
  let counter = 100;
  let revCounter = 0;

  const put = (p: LandParcel) => { parcels = parcels.map((x) => (x.id === p.id ? p : x)); return p; };
  const notFound = <T,>(): LandMutationResult<T> => ({ kind: "error", message: "Data demo tidak ditemukan." });

  return {
    all: () => parcels.map(toLandListItem),
    get: (id: string) => parcels.find((p) => p.id === id) ?? null,
    history: (id: string) => (parcels.some((p) => p.id === id) ? history[id] ?? [] : null),

    create(input: LandCreateInput, key: string, ctx?: { farmerName?: string }): LandMutationResult<LandParcel> {
      const prior = seenCreate.get(key);
      if (prior) return { kind: "ok", data: prior, demo: true, persisted: false };
      const t = now().toISOString();
      const p: LandParcel = {
        id: `demo-l${++counter}`, landId: null, // ID Lahan diterbitkan server; tidak dibuat frontend
        farmerId: input.farmerId, farmerName: ctx?.farmerName ?? "Petani (demo)", name: input.name, location: input.location,
        geometry: null, crs: "EPSG:4326", centroid: null, areaM2: null, geometryRevision: 0, pendingRevision: null,
        usages: input.usages, mainUsage: input.mainUsage, commodity: input.commodity, tenure: input.tenure, tenureNote: input.tenureNote,
        hasFormalTitle: input.hasFormalTitle, accessConditions: input.accessConditions, notes: input.notes,
        status: "belum-diukur", verification: { status: "belum-diajukan", reviewedBy: null, reviewedAt: null, note: "" },
        survey: { ...emptySurvey }, photos: [], createdBy: ACTOR, createdAt: t, updatedBy: ACTOR, updatedAt: t, version: 1,
      };
      parcels = [p, ...parcels];
      seenCreate.set(key, p);
      return { kind: "ok", data: p, demo: true, persisted: false };
    },

    update(id: string, input: LandUpdateInput): LandMutationResult<LandParcel> {
      const p = parcels.find((x) => x.id === id);
      if (!p) return notFound();
      if (p.version !== input.expectedVersion) return { kind: "rejected", code: "VERSION_CONFLICT", message: "Data lahan diubah pihak lain sejak Anda membukanya. Muat ulang data terbaru." };
      const c = input.changes;
      const next: LandParcel = {
        ...p, ...(c.name !== undefined && { name: c.name }), ...(c.location && { location: c.location }), ...(c.usages && { usages: c.usages }),
        ...(c.mainUsage !== undefined && { mainUsage: c.mainUsage }), ...(c.commodity !== undefined && { commodity: c.commodity }),
        ...(c.tenure && { tenure: c.tenure }), ...(c.tenureNote !== undefined && { tenureNote: c.tenureNote }),
        ...(c.hasFormalTitle !== undefined && { hasFormalTitle: c.hasFormalTitle }), ...(c.accessConditions !== undefined && { accessConditions: c.accessConditions }),
        ...(c.notes !== undefined && { notes: c.notes }), ...(c.status && { status: c.status }),
        updatedBy: ACTOR, updatedAt: now().toISOString(), version: p.version + 1,
      };
      return { kind: "ok", data: put(next), demo: true, persisted: false };
    },

    startSurvey(id: string): LandMutationResult<LandParcel> {
      const p = parcels.find((x) => x.id === id);
      if (!p) return notFound();
      if (!canStartSurvey(p)) return { kind: "rejected", code: "OTHER", message: "Pengukuran tidak dapat dimulai pada status lahan saat ini." };
      return { kind: "ok", data: put({ ...p, status: statusAfterStart(p), updatedAt: now().toISOString(), version: p.version + 1 }), demo: true, persisted: false };
    },

    saveDraft(id: string, d: SurveyDraftServer): LandMutationResult<SurveyDraftServer> {
      const p = parcels.find((x) => x.id === id);
      if (!p) return notFound();
      drafts.set(id, d);
      put({ ...p, status: statusAfterDraft(p), updatedAt: now().toISOString(), version: p.version + 1 });
      return { kind: "ok", data: d, demo: true, persisted: false };
    },

    submitSurvey(id: string, s: SurveySubmitInput, key: string): LandMutationResult<LandParcel> {
      const prior = seenSubmit.get(key);
      if (prior) return { kind: "ok", data: prior, demo: true, persisted: false };
      const p = parcels.find((x) => x.id === id);
      if (!p) return notFound();
      if (s.baseRevision !== p.geometryRevision)
        return { kind: "rejected", code: "GEOMETRY_CONFLICT", message: "Geometri lahan telah berubah di server.", serverRevision: p.geometryRevision };
      const g = checkPolygon(s.geometry); // validasi ulang di "server": klien tidak dipercaya
      if (!g.valid) return { kind: "invalid", message: g.issues[0]?.message ?? "Geometri tidak valid." };
      if (needsReasonForSurvey(p) && s.reason.trim().length < 5) return { kind: "rejected", code: "REASON_REQUIRED", message: "Alasan survei ulang wajib diisi." };
      const t = now().toISOString();
      const out = afterSubmit(p);
      const rev = p.geometryRevision + 1;
      const lows = s.vertices.filter((v) => v.lowAccuracy).length;
      const acc = s.vertices.map((v) => v.accuracyM).filter((x): x is number => typeof x === "number");
      const survey = {
        surveyedAt: s.surveyedAt, surveyor: { id: "demo-c1", name: ACTOR }, method: s.method, vertexCount: g.vertexCount, lowAccuracyVertexCount: lows,
        meanAccuracyM: acc.length ? acc.reduce((a, b) => a + b, 0) / acc.length : null, maxAccuracyM: acc.length ? Math.max(...acc) : null, photoCount: s.photos.length,
      };
      const revision: GeometryRevision = {
        id: `demo-rev${++revCounter}`, revision: rev, previousGeometry: p.geometry, newGeometry: g.geometry, previousAreaM2: p.areaM2, newAreaM2: g.areaM2,
        changedBy: ACTOR, changedAt: t, reason: s.reason.trim() || "Pengukuran awal", source: "survei-gps", verification: "menunggu",
      };
      history[id] = [revision, ...(history[id] ?? [])];
      const base = { ...p, survey, status: out.status, verification: { ...p.verification, status: out.verification }, updatedAt: t, updatedBy: ACTOR, version: p.version + 1 };
      const next: LandParcel = out.pending
        ? { ...base, pendingRevision: { revision: rev, geometry: g.geometry, areaM2: g.areaM2, centroid: g.centroid, submittedAt: t } }
        : { ...base, geometry: g.geometry, areaM2: g.areaM2, centroid: g.centroid, geometryRevision: rev };
      drafts.delete(id);
      seenSubmit.set(key, next);
      return { kind: "ok", data: put(next), demo: true, persisted: false };
    },

    checkOverlap(id: string, geometry: PolygonGeometry): OverlapResult {
      const items: OverlapResult["items"] = [];
      for (const o of parcels) {
        if (o.id === id || !o.geometry) continue;
        const r = assessOverlap(geometry, o.geometry);
        if (r) items.push({ ...r, parcel: { id: o.id, landId: o.landId, name: o.name } });
      }
      return { items };
    },

    requestVerification(id: string): LandMutationResult<LandParcel> {
      const p = parcels.find((x) => x.id === id);
      if (!p) return notFound();
      if (p.status !== "perlu-perbaikan" || !p.geometry) return { kind: "rejected", code: "OTHER", message: "Hanya lahan berstatus Perlu Perbaikan dengan geometri yang dapat diajukan ulang." };
      return { kind: "ok", data: put({ ...p, status: "menunggu-verifikasi", verification: { ...p.verification, status: "menunggu" }, updatedAt: now().toISOString(), version: p.version + 1 }), demo: true, persisted: false };
    },

    review(id: string, d: ReviewDecision): LandMutationResult<LandParcel> {
      const p = parcels.find((x) => x.id === id);
      if (!p) return notFound();
      if (d.note.trim().length < 5 && d.decision !== "approve") return { kind: "rejected", code: "REASON_REQUIRED", message: "Catatan wajib diisi untuk mengembalikan atau menolak." };
      const t = now().toISOString();
      const out = afterReview(d.decision);
      let next: LandParcel = { ...p, status: out.status, verification: { status: out.verification, reviewedBy: ACTOR, reviewedAt: t, note: d.note.trim() }, updatedAt: t, version: p.version + 1 };
      if (d.decision === "approve" && p.pendingRevision) {
        next = { ...next, geometry: p.pendingRevision.geometry, areaM2: p.pendingRevision.areaM2, centroid: p.pendingRevision.centroid, geometryRevision: p.pendingRevision.revision, pendingRevision: null };
      } else if (d.decision !== "approve" && p.pendingRevision && hasVerifiedGeometry(p)) {
        next = { ...next, status: "terverifikasi", verification: { ...next.verification, status: "terverifikasi" }, pendingRevision: null };
      }
      if (history[id]?.length) history[id] = history[id].map((r, i) => (i === 0 ? { ...r, verification: out.verification } : r));
      return { kind: "ok", data: put(next), demo: true, persisted: false };
    },
  };
}
export type LandDemoStore = ReturnType<typeof createLandDemoStore>;
