import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Image Docker staging/produksi membangun dengan NEXT_OUTPUT=standalone (deploy/docker/frontend.Dockerfile).
  // Build lokal biasa tidak berubah.
  ...(process.env.NEXT_OUTPUT === "standalone" ? { output: "standalone" as const } : {}),
};

export default nextConfig;
