import type { DashboardOverview } from "@/features/ipit/dashboard/types";

/**
 * DATA DEMO dashboard. Hanya dipakai saat NEXT_PUBLIC_IPIT_API_URL kosong.
 * Seluruh nama, kode, angka, dan tanggal di sini adalah CONTOH untuk memperlihatkan tata letak;
 * bukan data petani, lahan, atau program yang sesungguhnya. Tanggal dihitung relatif terhadap
 * waktu sekarang agar tidak tampak seperti catatan historis.
 * Sengaja tanpa nominal insentif, tanpa koordinat, dan tanpa luas lahan.
 */
const daysAgo = (now: Date, n: number) => new Date(now.getTime() - n * 86_400_000).toISOString();

export function buildDemoOverview(now: Date = new Date()): DashboardOverview {
  return {
    summary: {
      activeFarmers: 3,
      businessUnits: 2,
      landPlots: 3,
      landAreaHa: null,
      activityReports: 3,
      incentive: { pendingCount: 0, amountIdr: null },
    },
    recentFarmers: [
      {
        id: "demo-f1",
        name: "Petani Contoh A",
        farmerCode: "DEMO-P-001",
        mainCommodity: "Komoditas contoh 1",
        location: "Lokasi contoh 1",
        companionStatus: "aktif",
        latestActivity: "Aktivitas contoh",
      },
      {
        id: "demo-f2",
        name: "Petani Contoh B",
        farmerCode: "DEMO-P-002",
        mainCommodity: "Komoditas contoh 2",
        location: "Lokasi contoh 2",
        companionStatus: "aktif",
        latestActivity: "Aktivitas contoh",
      },
      {
        id: "demo-f3",
        name: "Petani Contoh C",
        farmerCode: "DEMO-P-003",
        mainCommodity: "Komoditas contoh 3",
        location: "Lokasi contoh 3",
        companionStatus: "menunggu",
        latestActivity: null,
      },
    ],
    recentActivities: [
      {
        id: "demo-a1",
        title: "Judul aktivitas contoh 1",
        farmerName: "Petani Contoh A",
        date: daysAgo(now, 1),
        category: "Kategori contoh",
        verification: "terverifikasi",
      },
      {
        id: "demo-a2",
        title: "Judul aktivitas contoh 2",
        farmerName: "Petani Contoh B",
        date: daysAgo(now, 2),
        category: "Kategori contoh",
        verification: "menunggu",
      },
      {
        id: "demo-a3",
        title: "Judul aktivitas contoh 3",
        farmerName: "Petani Contoh A",
        date: daysAgo(now, 4),
        category: "Kategori contoh",
        verification: "perlu-perbaikan",
      },
    ],
    notifications: [
      {
        id: "demo-n1",
        title: "Judul notifikasi contoh 1",
        description: "Deskripsi singkat contoh untuk notifikasi yang belum dibaca.",
        date: daysAgo(now, 0),
        read: false,
      },
      {
        id: "demo-n2",
        title: "Judul notifikasi contoh 2",
        description: "Deskripsi singkat contoh untuk notifikasi yang belum dibaca.",
        date: daysAgo(now, 1),
        read: false,
      },
      {
        id: "demo-n3",
        title: "Judul notifikasi contoh 3",
        description: "Deskripsi singkat contoh untuk notifikasi yang sudah dibaca.",
        date: daysAgo(now, 3),
        read: true,
      },
    ],
    landMap: { configured: false, mappedPlots: 0 },
  };
}
