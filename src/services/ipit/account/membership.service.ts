import type { MemberCard, MemberVerification } from "@/features/ipit/account/membership";
import type { ReviewResult } from "@/features/ipit/review/types";
import { ApiError, apiFetch, IPIT_API_URL } from "../api-client";

/**
 * Layanan KTA anggota GENTANI. Setiap akun adalah anggota (dibuat server). Foto KTA hanya dapat dibaca pemiliknya.
 *   GET    {API}/ipit/membership/me?origin=…     → MemberCard (origin = asal halaman ini, untuk tautan QR)
 *   POST   {API}/ipit/membership/me/photo        → multipart 'file' (galeri/kamera, JPG/PNG)
 *   DELETE {API}/ipit/membership/me/photo
 *   GET    {API}/ipit/membership/me/photo        → gambar
 *   GET    {API}/ipit/membership/verify/:token   → MemberVerification (publik)
 */
function fail<T>(e: unknown): ReviewResult<T> {
  if (e instanceof ApiError) {
    if (e.status === 401) return { kind: "unauthenticated" };
    if (e.status === 403) return { kind: "forbidden", message: e.message };
    if ([400, 404, 409, 413, 422, 429, 503].includes(e.status)) return { kind: "rejected", code: e.code ?? "REJECTED", message: e.message };
    return { kind: "error", message: "Terjadi kesalahan pada server. Coba lagi nanti." };
  }
  return { kind: "error", message: "Tidak dapat terhubung ke server. Periksa koneksi Anda lalu coba lagi." };
}

export function createMembershipService(apiUrl: string) {
  const configured = apiUrl !== "";
  async function call<T>(path: string, init: Parameters<typeof apiFetch>[2] = {}): Promise<ReviewResult<T>> {
    if (!configured) return { kind: "unconfigured" };
    try { return { kind: "ok", data: await apiFetch<T>(apiUrl, path, init) }; } catch (e) { return fail<T>(e); }
  }
  return {
    configured,
    myCard: (origin: string) => call<MemberCard>(`/ipit/membership/me?origin=${encodeURIComponent(origin)}`),
    uploadPhoto: (file: Blob, name = "foto-kta.jpg") => { const f = new FormData(); f.set("file", file, name); return call<{ id: string; updatedAt: string }>("/ipit/membership/me/photo", { method: "POST", body: f }); },
    deletePhoto: () => call<{ deleted: true }>("/ipit/membership/me/photo", { method: "DELETE" }),
    verify: (token: string) => call<MemberVerification>(`/ipit/membership/verify/${encodeURIComponent(token)}`, { credentials: "omit" }),
    /** Foto sebagai data URI (dipakai langsung di SVG kartu agar ikut terunduh sebagai PNG). null bila tidak ada. */
    async photoDataUri(): Promise<string | null> {
      if (!configured) return null;
      try {
        const res = await fetch(`${apiUrl}/ipit/membership/me/photo`, { credentials: "include", headers: { "X-IPIT-CSRF": "1" }, cache: "no-store" });
        if (!res.ok) return null;
        return await blobToDataUri(await res.blob());
      } catch { return null; }
    },
  };
}
export function blobToDataUri(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = () => reject(r.error); r.readAsDataURL(b); });
}
export const membershipService = createMembershipService(IPIT_API_URL);
export type MembershipService = ReturnType<typeof createMembershipService>;
