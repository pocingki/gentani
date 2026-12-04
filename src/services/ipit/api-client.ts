/**
 * API client IPIT.
 *
 * Konfigurasi lewat environment variable:
 *   NEXT_PUBLIC_IPIT_API_URL   — basis URL backend IPIT (WAJIB). Kosong = konfigurasi tidak lengkap: setiap permintaan gagal
 *                                dengan galat UNCONFIGURED yang ditampilkan apa adanya. Tidak ada data pengganti.
 *   NEXT_PUBLIC_REGION_API_URL — basis URL API wilayah. Kosong = isian wilayah manual.
 *
 * Catatan keamanan:
 * - `credentials: "include"` agar sesi berbasis cookie httpOnly dapat dipakai backend.
 * - Proteksi CSRF: backend menolak mutasi berbasis cookie tanpa header kustom `X-IPIT-CSRF: 1`
 *   (header kustom memicu preflight CORS yang hanya lolos untuk origin dalam allowlist).
 * - Jangan pernah mencatat body request (berisi NIK/password) ke console atau log.
 */
export const IPIT_API_URL = (process.env.NEXT_PUBLIC_IPIT_API_URL ?? "").replace(/\/$/, "");
export const REGION_API_URL = (process.env.NEXT_PUBLIC_REGION_API_URL ?? "").replace(/\/$/, "");

/** true bila backend sudah dikonfigurasi. Bila false, UI menampilkan galat konfigurasi (bukan data pengganti). */
export const isApiConfigured = IPIT_API_URL !== "";
export const UNCONFIGURED_MESSAGE = "Server IPIT belum dikonfigurasi pada deployment ini (NEXT_PUBLIC_IPIT_API_URL kosong). Hubungi operator sistem.";
export const hasRegionApi = REGION_API_URL !== "";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public fieldErrors?: Record<string, string>,
    /** Kode galat mesin dari backend (mis. DUPLICATE_NIK), bila ada. Bukan untuk ditampilkan mentah. */
    public code?: string,
    /** Revisi geometri server pada konflik sinkronisasi lahan (409 GEOMETRY_CONFLICT). */
    public serverRevision?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export async function apiFetch<T>(
  base: string,
  path: string,
  init: RequestInit & { json?: unknown } = {},
): Promise<T> {
  if (!base) throw new ApiError(503, UNCONFIGURED_MESSAGE, undefined, "UNCONFIGURED");
  const { json, headers, ...rest } = init;
  const res = await fetch(base + path, {
    credentials: "include",
    ...rest,
    headers: {
      Accept: "application/json",
      "X-IPIT-CSRF": "1",
      ...(json !== undefined ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });

  if (!res.ok) {
    let message = "Terjadi kesalahan. Coba lagi beberapa saat lagi.";
    let fieldErrors: Record<string, string> | undefined;
    let code: string | undefined;
    let serverRevision: number | undefined;
    try {
      const data = await res.json();
      if (typeof data?.message === "string") message = data.message;
      if (data?.fieldErrors && typeof data.fieldErrors === "object") fieldErrors = data.fieldErrors;
      if (typeof data?.code === "string") code = data.code;
      if (typeof data?.serverRevision === "number") serverRevision = data.serverRevision;
    } catch {
      /* body bukan JSON */
    }
    throw new ApiError(res.status, message, fieldErrors, code, serverRevision);
  }
  // 204/tubuh kosong (mis. unggah berkas) bukan galat
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/** Pesan galat untuk ditampilkan: galat konfigurasi diteruskan apa adanya, galat server lain memakai pesan umum. */
export const serverMessage = (err: ApiError, fallback: string) => (err.code === "UNCONFIGURED" ? err.message : fallback);
