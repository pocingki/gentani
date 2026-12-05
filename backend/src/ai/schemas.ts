// Skema keluaran terstruktur untuk 4 agen AI + validator JSON-Schema subset (tanpa dependensi).
// Skema yang sama dikirim ke provider (structured outputs strict) dan dipakai memvalidasi keluarannya.
export type JsonSchema = { type: "object"; properties: Record<string, JsonSchema>; required: string[]; additionalProperties: false } | { type: "array"; items: JsonSchema; maxItems?: number } | { type: "string"; maxLength?: number; enum?: string[] } | { type: "number"; minimum?: number; maximum?: number };
const str = (maxLength = 400): JsonSchema => ({ type: "string", maxLength });
const en = (...v: string[]): JsonSchema => ({ type: "string", enum: v });
const arr = (items: JsonSchema, maxItems = 12): JsonSchema => ({ type: "array", items, maxItems });
const num01: JsonSchema = { type: "number", minimum: 0, maximum: 1 };
const obj = (p: Record<string, JsonSchema>): JsonSchema => ({ type: "object", properties: p, required: Object.keys(p), additionalProperties: false });

export const PROMPT_VERSIONS = { report: "field-activity/2.0.0", photo: "photo-evidence/1.0.0", consistency: "evidence-consistency/1.0.0", reward: "reward-advisor/1.0.0", farmer: "farmer-data/1.0.0", progress: "farmer-progress/1.0.0" } as const;
/** Kategori aktivitas (Agen Aktivitas Lapangan). */
export const ACTIVITY_CATEGORIES = ["penanaman", "pemupukan", "perawatan", "panen", "pemasaran", "pelatihan-penyuluhan", "lainnya"] as const;

export const SCHEMAS = {
  report: obj({ summary: str(600), category: en(...ACTIVITY_CATEGORIES), activityTypeInferred: str(80), commodities: arr(str(80)), inputsMentioned: arr(str(120)), quantitiesMentioned: arr(str(120)), companionClaims: arr(str(300)), missingInformation: arr(str(200)), anomalies: arr(str(300)), confidence: num01 }),
  photo: obj({ visibleObjects: arr(str(120), 20), aiInterpretation: str(600), companionClaim: str(400), unknown: arr(str(200)), activityTypeFit: en("sesuai", "sebagian", "tidak-sesuai", "tidak-dapat-dinilai"), quality: en("baik", "cukup", "buruk"), qualityNotes: arr(str(200)), concerns: arr(str(200)), confidence: num01 }),
  consistency: obj({ consistency: en("konsisten", "sebagian", "tidak-konsisten", "tidak-dapat-dinilai"), issues: arr(obj({ field: str(60), note: str(300) })), confidence: num01 }),
  reward: obj({ recommendation: en("layak-ditinjau", "perlu-dokumentasi-tambahan", "perlu-pemeriksaan-lanjutan", "tidak-dapat-dinilai"), rationale: arr(str(300)), missingEvidence: arr(str(200)), confidence: num01 }),
  farmer: obj({ summary: str(500), completeness: en("lengkap", "sebagian", "kurang"), missingFields: arr(obj({ field: str(60), note: str(300) })), inconsistencies: arr(obj({ field: str(60), note: str(300) })), duplicateRisk: en("rendah", "sedang", "tinggi", "tidak-dapat-dinilai"), recommendations: arr(str(300)), confidence: num01 }),
  progress: obj({ summary: str(800), trend: en("membaik", "stabil", "menurun", "belum-cukup-data"), highlights: arr(str(300)), attention: arr(str(300)), confidence: num01 }),
} as const satisfies Record<string, JsonSchema>;
export type AiKind = keyof typeof SCHEMAS;

/** Mengembalikan daftar pelanggaran (kosong = valid). Menolak properti ekstra/hilang dan tipe salah. */
export function validateAgainst(schema: JsonSchema, v: unknown, path = "$"): string[] {
  const err: string[] = [];
  switch (schema.type) {
    case "object": {
      if (typeof v !== "object" || v === null || Array.isArray(v)) return [`${path}: harus objek`];
      const o = v as Record<string, unknown>;
      for (const k of schema.required) if (!(k in o)) err.push(`${path}.${k}: wajib`);
      for (const k of Object.keys(o)) if (!(k in schema.properties)) err.push(`${path}.${k}: properti tidak dikenal`);
      for (const [k, s] of Object.entries(schema.properties)) if (k in o) err.push(...validateAgainst(s, o[k], `${path}.${k}`));
      return err;
    }
    case "array": {
      if (!Array.isArray(v)) return [`${path}: harus larik`];
      if (schema.maxItems !== undefined && v.length > schema.maxItems) err.push(`${path}: maksimal ${schema.maxItems} item`);
      v.forEach((x, i) => err.push(...validateAgainst(schema.items, x, `${path}[${i}]`)));
      return err;
    }
    case "string":
      if (typeof v !== "string") return [`${path}: harus string`];
      if (schema.enum && !schema.enum.includes(v)) err.push(`${path}: nilai di luar enum`);
      if (schema.maxLength !== undefined && v.length > schema.maxLength) err.push(`${path}: melebihi ${schema.maxLength} karakter`);
      return err;
    case "number":
      if (typeof v !== "number" || !Number.isFinite(v)) return [`${path}: harus angka`];
      if (schema.minimum !== undefined && v < schema.minimum) err.push(`${path}: < ${schema.minimum}`);
      if (schema.maximum !== undefined && v > schema.maximum) err.push(`${path}: > ${schema.maximum}`);
      return err;
  }
}
