import type { RegionOption } from "@/features/ipit/types";
import { REGION_API_URL, apiFetch, hasRegionApi } from "./api-client";

/**
 * Master data wilayah. Tidak ada daftar wilayah yang ditanam di kode.
 *
 * Bila NEXT_PUBLIC_REGION_API_URL diisi, API diharapkan mengikuti pola:
 *   GET {REGION}/provinces                    → [{ id, name }]
 *   GET {REGION}/regencies?parentId={id}      → [{ id, name }]
 *   GET {REGION}/districts?parentId={id}      → [{ id, name }]
 *   GET {REGION}/villages?parentId={id}       → [{ id, name }]
 * Sesuaikan pemetaan di `list()` bila API wilayah yang dipakai berbeda.
 * Bila kosong, formulir otomatis memakai isian teks manual.
 */
export { hasRegionApi };

type Level = "provinces" | "regencies" | "districts" | "villages";

async function list(level: Level, parentId?: string): Promise<RegionOption[]> {
  if (!hasRegionApi) return [];
  const q = parentId ? `?parentId=${encodeURIComponent(parentId)}` : "";
  const data = await apiFetch<Array<{ id: string | number; name: string }>>(
    REGION_API_URL,
    `/${level}${q}`,
    { credentials: "omit" },
  );
  return data.map((d) => ({ id: String(d.id), name: d.name }));
}

export const getProvinces = () => list("provinces");
export const getRegencies = (provinceId: string) => list("regencies", provinceId);
export const getDistricts = (regencyId: string) => list("districts", regencyId);
export const getVillages = (districtId: string) => list("villages", districtId);
