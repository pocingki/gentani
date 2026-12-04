import type { LandStatus, LandVerification } from "@/features/ipit/land/types";

/**
 * Model domain unit usaha (Phase 03D). KONTRAK frontend; backend belum ada.
 *
 * Relasi: Farmer 1—N BusinessUnit; BusinessUnit 1—N BusinessCommodity; BusinessCommodity 1—N ProductionCycle;
 * BusinessUnit N—M LandParcel (lewat BusinessUnitLand; lahan TIDAK diduplikasi, hanya direferensikan).
 * Tidak ada field komoditas tunggal pada unit. Siklus produksi adalah riwayat: tidak dihapus, hanya diubah statusnya.
 * Di luar cakupan (fase berikutnya): laporan aktivitas, panen terperinci, penjualan, keuangan, inventori, insentif.
 */
export type UnitSector = "pertanian" | "peternakan" | "perikanan" | "pengolahan" | "lainnya";
export type OperationalStatus = "aktif" | "belum-beroperasi" | "dihentikan-sementara" | "tidak-aktif";
export type CycleStatus = "perencanaan" | "berjalan" | "selesai" | "gagal" | "dibatalkan";

export type UnitLocation = { provinceName: string; regencyName: string; districtName: string; villageName: string; address: string };
/** Koordinat opsional yang DIKETIK pengguna (bukan hasil survei). Presisi tidak dibulatkan. */
export type UnitCoordinates = { lat: number; lng: number };
export type UnitInfrastructure = { inputs: string; infrastructure: string; equipment: string; conditionNotes: string };

export type BusinessCommodity = {
  id: string;
  businessUnitId: string;
  name: string;
  category: string;
  variety: string;
  productionUnit: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
};

export type ProductionCycle = {
  id: string;
  businessUnitId: string;
  commodityId: string;
  label: string;
  /** yyyy-mm-dd */
  startDate: string;
  estimatedEndDate: string | null;
  actualEndDate: string | null;
  /** Luas atau jumlah unit produksi. */
  quantity: number | null;
  unit: string;
  status: CycleStatus;
  targetProduction: number | null;
  targetUnit: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
};

/** Relasi ke lahan 03C; informasi lahan dibaca dari modul lahan (bukan salinan). `land` null = tidak dapat dibaca. */
export type BusinessUnitLand = {
  id: string;
  businessUnitId: string;
  landParcelId: string;
  relationshipNotes: string;
  createdAt: string;
  land: { landId: string | null; name: string; areaM2: number | null; locationLabel: string; status: LandStatus; verification: LandVerification } | null;
};

export type HistoryKind = "dibuat" | "profil" | "lokasi" | "status" | "sarana" | "lahan" | "komoditas" | "siklus";
export type BusinessHistoryEntry = { id: string; at: string; by: string; kind: HistoryKind; summary: string; reason: string | null };

export type BusinessUnit = {
  id: string;
  farmerId: string;
  farmerName: string;
  /** ID Petani nasional (null bila belum diterbitkan). */
  farmerNationalId: string | null;
  name: string;
  description: string;
  sector: UnitSector;
  businessType: string;
  startYear: number;
  operationalStatus: OperationalStatus;
  location: UnitLocation;
  coordinates: UnitCoordinates | null;
  infrastructure: UnitInfrastructure;
  productionCapacity: number | null;
  productionCapacityUnit: string;
  notes: string;
  lands: BusinessUnitLand[];
  commodities: BusinessCommodity[];
  cycles: ProductionCycle[];
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
  /** Kontrol konkurensi optimistik pada pembaruan profil. */
  version: number;
};

export type BusinessListItem = {
  id: string;
  farmerId: string;
  farmerName: string;
  farmerNationalId: string | null;
  name: string;
  sector: UnitSector;
  mainCommodity: string | null;
  commodityCount: number;
  provinceName: string;
  regencyName: string;
  villageName: string;
  operationalStatus: OperationalStatus;
  updatedAt: string;
};

export type BusinessSortKey = "name" | "sector" | "updatedAt";
export type BusinessSearchParams = {
  query: string;
  sector: UnitSector | "";
  status: OperationalStatus | "";
  province: string;
  regency: string;
  farmerId?: string;
  sortKey: BusinessSortKey;
  sortDir: "asc" | "desc";
  page: number;
  pageSize: number;
};
export type BusinessSearchResult = { items: BusinessListItem[]; total: number; page: number; pageSize: number; facets: { provinces: string[]; regencies: string[] } };

export type BusinessCreateInput = {
  farmerId: string;
  name: string;
  description: string;
  sector: UnitSector;
  businessType: string;
  startYear: number;
  operationalStatus: OperationalStatus;
  location: UnitLocation;
  coordinates: UnitCoordinates | null;
  infrastructure: UnitInfrastructure;
  productionCapacity: number | null;
  productionCapacityUnit: string;
  notes: string;
  /** Relasi lahan opsional; unit tetap dapat dibuat tanpa lahan. */
  landParcelIds: string[];
};
/** Petani pemilik tidak dapat diubah lewat pembaruan. */
export type BusinessUpdateInput = { changes: Partial<Omit<BusinessCreateInput, "farmerId" | "landParcelIds">>; reason: string; expectedVersion: number };

export type CommodityInput = { name: string; category: string; variety: string; productionUnit: string; notes: string };
export type CycleInput = {
  commodityId: string; label: string; startDate: string; estimatedEndDate: string | null; quantity: number | null; unit: string;
  targetProduction: number | null; targetUnit: string; notes: string;
};
export type CycleStatusInput = { status: CycleStatus; actualEndDate: string | null; note: string };

export type BusinessErrorCode =
  | "VERSION_CONFLICT" | "DUPLICATE_NAME" | "FARMER_INVALID" | "LAND_INVALID" | "COMMODITY_INVALID" | "COMMODITY_HAS_CYCLES"
  | "INVALID_TRANSITION" | "UNIT_INACTIVE" | "NOT_FOUND" | "OTHER";

export type BusinessMutationResult<T> =
  | { kind: "ok"; data: T }
  | { kind: "invalid"; message: string; fieldErrors?: Record<string, string> }
  | { kind: "rejected"; code: BusinessErrorCode; message: string }
  | { kind: "unauthenticated" }
  | { kind: "forbidden" }
  | { kind: "error"; message: string };

/** Nilai string formulir (angka diketik sebagai teks, dikonversi saat kirim). */
export type BusinessFormValues = {
  farmerId: string; farmerName: string;
  name: string; description: string; sector: UnitSector | ""; businessType: string; startYear: string; operationalStatus: OperationalStatus | "";
  provinceName: string; regencyName: string; districtName: string; villageName: string; address: string; lat: string; lng: string;
  inputs: string; infrastructure: string; equipment: string; conditionNotes: string; productionCapacity: string; productionCapacityUnit: string; notes: string;
  landParcelIds: string[];
};
