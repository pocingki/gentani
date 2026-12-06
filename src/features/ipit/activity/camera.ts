export const CAMERA_LOST = "Kamera terputus (mis. aplikasi sempat berpindah ke latar belakang). Buka kamera lagi lalu jepret ulang.";

/** Kamera masih mengalirkan gambar? Track yang berhenti (Android saat browser ke latar belakang) hanya menyisakan bingkai beku. */
export function cameraLive(s: { getVideoTracks(): { readyState: string }[] } | null | undefined): boolean {
  const t = s?.getVideoTracks()[0];
  return !!t && t.readyState === "live";
}
