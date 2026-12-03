import { DEFAULT_MAX_ACTIVE_FARMERS } from "@/config/farmers";
import { applyAssignment, hasCapacity, validateAssignmentChange, validateCapacityRequest } from "@/features/ipit/farmers/assignment";
import { completenessPercent } from "@/features/ipit/farmers/completeness";
import { normalizeText } from "@/features/ipit/farmers/query";
import type {
  AssignmentRecord, AuditEntry, CapacityRequestInput, CompanionCapacity, CompanionRef, DuplicateCheckInput,
  DuplicateCheckResult, Farmer, FarmerCreateInput, FarmerListItem, FarmerUpdateInput, MutationResult, ReassignInput,
} from "@/features/ipit/farmers/types";
import { maskNik } from "@/features/ipit/validation";

/**
 * DATA & PERILAKU DEMO modul petani. Hanya dipakai saat NEXT_PUBLIC_IPIT_API_URL kosong.
 *
 * - Semua nama, kode, tanggal adalah CONTOH, bukan data orang sungguhan. Tidak ada NIK pada data demo.
 * - State hanya hidup di MEMORI halaman (hilang saat dimuat ulang). TIDAK memakai localStorage/sessionStorage.
 * - NIK yang diketik pada wizard hanya dipakai untuk pemeriksaan sesaat lalu dibuang; hanya versi tersamar yang disimpan di memori.
 * - Pendaftaran demo TIDAK menerbitkan ID Petani nasional (nationalFarmerId = null) karena ID hanya terbit setelah persetujuan.
 * - Pemeriksaan duplikat demo: kecocokan NIK hanya pada nilai uji khusus DEMO_DUPLICATE_NIK; kemungkinan duplikat dari nama + tanggal lahir.
 *   Ini simulasi untuk memperlihatkan UI, BUKAN pemeriksaan sesungguhnya.
 */
export const DEMO_DUPLICATE_NIK = "9999999999999999";
export const DEMO_COMPANION: CompanionRef = { id: "demo-c1", name: "Pemuda Pendamping (Demo)" };
const OTHER_COMPANION: CompanionRef = { id: "demo-c2", name: "Pendamping Contoh B" };
const ACTOR = "Pengguna demo";

const day = (now: Date, n: number) => new Date(now.getTime() - n * 86_400_000).toISOString();
const dateOnly = (iso: string) => iso.slice(0, 10);

function seed(now: Date): { farmers: Farmer[]; assignments: Record<string, AssignmentRecord[]>; audits: Record<string, AuditEntry[]> } {
  const mk = (i: number, o: Partial<Farmer>): Farmer => ({
    id: `demo-f${i}`,
    nationalFarmerId: null,
    fullName: `Petani Contoh ${String.fromCharCode(64 + i)}`,
    nikMasked: "••••••••••••DEMO",
    birthDate: "1990-01-01",
    gender: i % 2 ? "L" : "P",
    phone: "0800-0000-000" + i,
    email: null,
    occupation: null,
    address: {
      provinceId: "", provinceName: i % 3 === 0 ? "Provinsi Contoh B" : "Provinsi Contoh A",
      regencyId: "", regencyName: "Kabupaten Contoh", districtId: "", districtName: "Kecamatan Contoh",
      villageId: "", villageName: "Desa Contoh", address: "Alamat contoh (demo)", postalCode: "",
    },
    sectors: ["pertanian"], mainSector: "pertanian",
    registeredAt: day(now, 40 - i), registrationSource: "pemuda-pendamping",
    registrationStatus: "disetujui", verificationStatus: "terverifikasi",
    activeCompanion: null,
    consent: {
      informed: true, given: true, consentDate: dateOnly(day(now, 41 - i)), method: "tertulis", methodNote: null,
      textVersion: "draft-0.1", evidence: null, recordedBy: ACTOR, recordedAt: day(now, 41 - i),
    },
    createdAt: day(now, 40 - i), updatedAt: day(now, 10 - i), version: 1, ...o,
  });

  const farmers: Farmer[] = [
    mk(1, { nationalFarmerId: "DEMO-0001", activeCompanion: DEMO_COMPANION, email: "contoh1@example.invalid", sectors: ["pertanian", "peternakan"], mainSector: "pertanian" }),
    mk(2, { nationalFarmerId: "DEMO-0002", activeCompanion: OTHER_COMPANION, sectors: ["perikanan"], mainSector: "perikanan", occupation: "Pekerjaan contoh" }),
    mk(3, { registrationStatus: "dalam-verifikasi", verificationStatus: "belum-diverifikasi", activeCompanion: OTHER_COMPANION, sectors: ["pengolahan"], mainSector: "pengolahan" }),
    mk(4, { registrationStatus: "diajukan", verificationStatus: "belum-diverifikasi", consent: null }),
    mk(5, { registrationStatus: "perlu-perbaikan", verificationStatus: "perlu-perbaikan", activeCompanion: OTHER_COMPANION, sectors: ["peternakan", "pengolahan"], mainSector: "peternakan" }),
    mk(6, { nationalFarmerId: "DEMO-0006", activeCompanion: OTHER_COMPANION, sectors: ["pertanian"] }),
    mk(7, { registrationStatus: "ditolak", verificationStatus: "belum-diverifikasi", sectors: [], mainSector: null }),
  ];
  const assignments: Record<string, AssignmentRecord[]> = {};
  const audits: Record<string, AuditEntry[]> = {};
  for (const f of farmers) {
    assignments[f.id] = f.activeCompanion
      ? [{ id: `${f.id}-a1`, companion: f.activeCompanion, startedAt: f.createdAt, endedAt: null, status: "aktif", assignedBy: ACTOR, reason: "Penugasan awal (contoh)", endedReason: null }]
      : [];
    audits[f.id] = [{ id: `${f.id}-au1`, at: f.createdAt, actor: ACTOR, action: "dibuat", changes: [], reason: null }];
  }
  // Contoh riwayat penugasan ulang agar riwayat terlihat
  assignments["demo-f6"] = [
    { id: "demo-f6-a2", companion: OTHER_COMPANION, startedAt: day(now, 12), endedAt: null, status: "aktif", assignedBy: ACTOR, reason: "Penugasan ulang (contoh)", endedReason: null },
    { id: "demo-f6-a1", companion: DEMO_COMPANION, startedAt: farmers[5].createdAt, endedAt: day(now, 12), status: "berakhir", assignedBy: ACTOR, reason: "Penugasan awal (contoh)", endedReason: "Penugasan ulang (contoh)" },
  ];
  return { farmers, assignments, audits };
}

export function toListItem(f: Farmer): FarmerListItem {
  return {
    id: f.id, nationalFarmerId: f.nationalFarmerId, fullName: f.fullName, nikMasked: f.nikMasked, phone: f.phone,
    mainSector: f.mainSector, sectors: f.sectors, domicileProvince: f.address.provinceName, domicileRegency: f.address.regencyName,
    activeCompanion: f.activeCompanion, registeredAt: f.registeredAt, registrationStatus: f.registrationStatus,
    completeness: completenessPercent(f), updatedAt: f.updatedAt,
  };
}

export type DemoStore = ReturnType<typeof createDemoStore>;

export function createDemoStore(now: () => Date = () => new Date()) {
  const s = seed(now());
  let farmers = s.farmers;
  const assignments = s.assignments;
  const audits = s.audits;
  let maxActive = DEFAULT_MAX_ACTIVE_FARMERS;
  let pendingRequest = false;
  let counter = 100;
  /** Idempotensi demo: kunci → hasil, hanya di memori. */
  const seen = new Map<string, Farmer>();

  const capacityOf = (companionId: string): CompanionCapacity => ({
    companionId,
    activeFarmers: farmers.filter((f) => f.activeCompanion?.id === companionId).length,
    maxActiveFarmers: companionId === DEMO_COMPANION.id ? maxActive : DEFAULT_MAX_ACTIVE_FARMERS,
    pendingIncreaseRequest: companionId === DEMO_COMPANION.id ? pendingRequest : false,
  });

  return {
    all: () => farmers.map(toListItem),
    get: (id: string) => farmers.find((f) => f.id === id) ?? null,
    assignments: (id: string) => assignments[id] ?? null,
    audit: (id: string) => audits[id] ?? null,
    capacity: () => capacityOf(DEMO_COMPANION.id),

    checkDuplicate(input: DuplicateCheckInput): DuplicateCheckResult {
      if (input.nik === DEMO_DUPLICATE_NIK) return { status: "exact", existingActive: true, canRequestReview: true };
      const name = normalizeText(input.fullName);
      const count = farmers.filter((f) => normalizeText(f.fullName) === name && f.birthDate === input.birthDate).length;
      return count > 0 ? { status: "possible", count } : { status: "none" };
    },

    create(input: FarmerCreateInput, idempotencyKey: string): MutationResult<Farmer> {
      const prior = seen.get(idempotencyKey);
      if (prior) return { kind: "ok", data: prior, demo: true, persisted: false };
      if (input.nik === DEMO_DUPLICATE_NIK && !input.duplicateReview)
        return { kind: "rejected", code: "DUPLICATE_NIK", message: "NIK ini sudah terdaftar. Pendaftaran ganda tidak dapat dilanjutkan." };
      if (!hasCapacity(capacityOf(DEMO_COMPANION.id)))
        return { kind: "rejected", code: "CAPACITY_FULL", message: "Kapasitas pendampingan Anda sudah penuh. Ajukan tambahan kapasitas." };
      const t = now().toISOString();
      const id = `demo-f${++counter}`;
      const f: Farmer = {
        id, nationalFarmerId: null, // ID hanya terbit setelah persetujuan; tidak pernah dibuat di frontend
        fullName: input.fullName, nikMasked: maskNik(input.nik), birthDate: input.birthDate, gender: input.gender,
        phone: input.phone, email: input.email, occupation: input.occupation, address: input.address,
        sectors: input.sectors, mainSector: input.mainSector, registeredAt: t, registrationSource: "pemuda-pendamping",
        registrationStatus: "diajukan", verificationStatus: "belum-diverifikasi", activeCompanion: DEMO_COMPANION,
        consent: { ...input.consent, evidence: null, recordedBy: ACTOR, recordedAt: t }, createdAt: t, updatedAt: t, version: 1,
      };
      farmers = [f, ...farmers];
      assignments[id] = applyAssignment([], DEMO_COMPANION, ACTOR, "Penugasan awal saat pendaftaran", now(), `${id}-a1`);
      audits[id] = [{ id: `${id}-au1`, at: t, actor: ACTOR, action: "dibuat", changes: [], reason: null }];
      seen.set(idempotencyKey, f);
      return { kind: "ok", data: f, demo: true, persisted: false };
    },

    update(id: string, input: FarmerUpdateInput): MutationResult<Farmer> {
      const cur = farmers.find((f) => f.id === id);
      if (!cur) return { kind: "error", message: "Data petani tidak ditemukan." };
      if (input.expectedVersion !== cur.version)
        return { kind: "rejected", code: "VERSION_CONFLICT", message: "Data telah diubah pihak lain. Muat ulang halaman lalu coba lagi." };
      if (input.reason.trim().length < 5)
        return { kind: "rejected", code: "REASON_REQUIRED", message: "Alasan perubahan wajib diisi." };
      const c = input.changes;
      const changes: AuditEntry["changes"] = [];
      const note = (field: string, prev: unknown, next: unknown) => {
        if (JSON.stringify(prev) !== JSON.stringify(next)) changes.push({ field, previous: prev == null ? null : String(prev), next: next == null ? null : String(next) });
      };
      note("Nama lengkap", cur.fullName, c.fullName ?? cur.fullName);
      note("Tanggal lahir", cur.birthDate, c.birthDate ?? cur.birthDate);
      note("Jenis kelamin", cur.gender, c.gender ?? cur.gender);
      note("Telepon", cur.phone, c.phone ?? cur.phone);
      note("Email", cur.email, c.email === undefined ? cur.email : c.email);
      note("Pekerjaan", cur.occupation, c.occupation === undefined ? cur.occupation : c.occupation);
      if (c.address) note("Alamat", JSON.stringify(cur.address), JSON.stringify(c.address));
      note("Sektor usaha", cur.sectors.join(", "), (c.sectors ?? cur.sectors).join(", "));
      const t = now().toISOString();
      const next: Farmer = {
        ...cur, ...(c.fullName !== undefined && { fullName: c.fullName }), ...(c.birthDate !== undefined && { birthDate: c.birthDate }),
        ...(c.gender !== undefined && { gender: c.gender }), ...(c.phone !== undefined && { phone: c.phone }),
        ...(c.email !== undefined && { email: c.email }), ...(c.occupation !== undefined && { occupation: c.occupation }),
        ...(c.address && { address: c.address }), ...(c.sectors && { sectors: c.sectors }),
        ...(c.mainSector !== undefined && { mainSector: c.mainSector }), updatedAt: t, version: cur.version + 1,
      };
      farmers = farmers.map((f) => (f.id === id ? next : f));
      audits[id] = [{ id: `${id}-au${(audits[id]?.length ?? 0) + 1}`, at: t, actor: ACTOR, action: "diubah", changes, reason: input.reason.trim() }, ...(audits[id] ?? [])];
      return { kind: "ok", data: next, demo: true, persisted: false };
    },

    reassign(id: string, input: ReassignInput): MutationResult<AssignmentRecord[]> {
      const f = farmers.find((x) => x.id === id);
      if (!f) return { kind: "error", message: "Data petani tidak ditemukan." };
      const target = [DEMO_COMPANION, OTHER_COMPANION].find((c) => c.id === input.toCompanionId);
      if (!target) return { kind: "invalid", message: "Pendamping tujuan tidak dikenali." };
      const v = validateAssignmentChange(assignments[id] ?? [], capacityOf(target.id), input.reason);
      if (!v.ok) return { kind: "rejected", code: v.code, message: v.message };
      assignments[id] = applyAssignment(assignments[id] ?? [], target, ACTOR, input.reason.trim(), now(), `${id}-a${(assignments[id]?.length ?? 0) + 1}`);
      farmers = farmers.map((x) => (x.id === id ? { ...x, activeCompanion: target, updatedAt: now().toISOString(), version: x.version + 1 } : x));
      audits[id] = [{ id: `${id}-au${(audits[id]?.length ?? 0) + 1}`, at: now().toISOString(), actor: ACTOR, action: "penugasan", changes: [{ field: "Pendamping aktif", previous: f.activeCompanion?.name ?? null, next: target.name }], reason: input.reason.trim() }, ...(audits[id] ?? [])];
      return { kind: "ok", data: assignments[id], demo: true, persisted: false };
    },

    requestCapacity(input: CapacityRequestInput): MutationResult<CompanionCapacity> {
      const v = validateCapacityRequest(capacityOf(DEMO_COMPANION.id), input);
      if (!v.ok) return { kind: "invalid", message: v.message };
      pendingRequest = true; // permintaan TIDAK menaikkan batas; hanya server/admin yang memutuskan
      return { kind: "ok", data: capacityOf(DEMO_COMPANION.id), demo: true, persisted: false };
    },
  };
}
