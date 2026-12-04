// Rencana uji Controlled Pilot (sumber tunggal). Status TIDAK pernah berasal dari rencana ini; status dihitung dari evidence (pilot.ts).
// docs/PILOT-TEST-PLAN.md dibangkitkan dari berkas ini (npm run pilot:plan-doc) dan diperiksa sinkron oleh tes.
import type { Role } from "./auth";

export const PILOT_PLAN_VERSION = "pilot-plan/1 (2026-12-04)";
export type PilotEnv = "staging" | "field" | "local" | "ci";
/** Lingkungan yang dapat menghasilkan PASS. local/ci TIDAK PERNAH (otomatis ≠ bukti pilot). */
export const REAL_ENVS: PilotEnv[] = ["staging", "field"];
export type DiagSection = "android" | "geo" | "camera" | "idb" | "battery";
export type TestReq = {
  envs: PilotEnv[];
  /** Minimal lampiran/rujukan ber-SHA-256 untuk PASS. */
  minEvidence: number;
  /** Perangkat (model + OS) wajib dicatat. */
  device?: boolean;
  /** Aplikasi autentikator + versi wajib dicatat. */
  authenticator?: boolean;
  /** Wajib melampirkan laporan Diagnostik Perangkat (IPIT-DEVICE-DIAGNOSTIC/1) dari Android NYATA (bukan otomasi/webdriver). */
  diagnostic?: DiagSection[];
  /** Peran yang boleh mencatat evidence. */
  roles: Role[];
};
export type TestDef = { id: string; stage: string; title: string; description: string; expected: string; checks: string[]; ref: string; req: TestReq };
export type StageDef = { id: string; n: number; title: string; description: string; prerequisites: string[]; tests: string[]; computed?: "governance-decisions" | "approver-mfa" | "evidence-integrity" | "signoff" };

const OPS: Role[] = ["super_admin", "provincial_admin"];
const FIELD: Role[] = ["super_admin", "provincial_admin", "reviewer", "youth_companion"];
const STG: TestReq = { envs: ["staging"], minEvidence: 1, roles: OPS };
const DEV = (diagnostic?: DiagSection[]): TestReq => ({ envs: ["field", "staging"], minEvidence: 1, device: true, roles: FIELD, ...(diagnostic ? { diagnostic } : {}) });
const RA: TestReq = { envs: ["staging"], minEvidence: 1, device: true, authenticator: true, roles: OPS };
const RB = "docs/STAGING-DEPLOYMENT-RUNBOOK.md", CL = "docs/STAGING-DEPLOYMENT-CHECKLIST.md", AU = "docs/REAL-AUTHENTICATOR-VALIDATION.md", AN = "docs/ANDROID-FIELD-VALIDATION.md", XH = "docs/CROSS-HOST-BACKUP-RESTORE.md";

const T = (id: string, stage: string, title: string, description: string, expected: string, checks: string[], ref: string, req: TestReq): TestDef => ({ id, stage, title, description, expected, checks, ref, req });

export const PILOT_TESTS: TestDef[] = [
  // ---- 1. Infrastruktur
  T("S-01", "infra", "Kebutuhan server", "Server Linux x86_64 staging dengan Docker Engine ≥ 24, Compose v2, NTP, port 80/443 saja.", "Semua alat ada; `deploy/scripts/preflight.sh --host-only` tanpa FAIL alat/NTP.", ["docker version", "docker compose version", "timedatectl (NTP synchronized)", "port terbuka hanya 80/443"], `${CL} S-01`, STG),
  T("S-04", "infra", "Enkripsi disk (atestasi)", "Volume data & backup terenkripsi (LUKS/penyedia).", "Bukti enkripsi untuk IPIT_DATA_ROOT & IPIT_BACKUP_ROOT; baru setelahnya VOLUME_ENCRYPTION_ATTESTED=true.", ["lsblk -f / cryptsetup status / konsol penyedia", "VOLUME_ENCRYPTION_ATTESTED=true hanya setelah bukti"], `${CL} S-04`, STG),
  T("S-05", "infra", "Rahasia & kustodi kunci", "Kunci staging dibuat di host, disimpan ≥ 2 kustodian, tidak di repo/env/image/backup.", "generate-secrets.sh sukses; izin 0440; sidik jari kunci dicatat (bukan kunci).", ["deploy/scripts/generate-secrets.sh", "deploy/scripts/keys-fingerprint.sh", "berita acara kustodi (tanpa nilai kunci)"], `${CL} S-05`, STG),
  T("INF-01", "infra", "Host kedua untuk backup & restore", "Host terpisah (bukan VM/disk yang sama) untuk salinan backup & drill restore lintas host.", "Host target dapat dijangkau dari host sumber (rsync) dan kosong untuk restore.", ["IPIT_BACKUP_REMOTE terisi", "rsync uji berhasil"], XH, STG),
  T("INF-02", "infra", "DNS & domain staging", "Dua host (app & API) satu site, mengarah ke server staging.", "dig A/AAAA kedua domain = IP server; tidak ada placeholder .invalid di env.", ["dig <app>", "dig <api>"], `${RB} §0`, STG),
  T("INF-03", "infra", "Perangkat uji tersedia", "≥ 2 ponsel Android (HP-01 kelas bawah, HP-02 menengah) + aplikasi autentikator.", "Model/OS/browser tercatat; jam otomatis aktif.", ["Laporan Diagnostik Perangkat per ponsel"], `${AN} §0`, { envs: ["field", "staging"], minEvidence: 1, device: true, diagnostic: ["android"], roles: OPS }),
  // ---- 2. Deployment staging
  T("S-02", "staging", "Build & instalasi (Docker)", "Image backend/frontend dibangun dari commit bersih dan dijalankan Compose.", "build.sh sukses dengan tag commit; kontainer healthy.", ["deploy/scripts/build.sh", "docker compose ps (healthy)"], `${CL} S-02`, STG),
  T("S-03", "staging", "Reverse proxy, TLS, CORS (Nginx)", "Nginx + sertifikat valid; HTTP→HTTPS; CORS hanya origin app.", "HTTPS valid; HSTS; origin asing ditolak; host asing ditolak handshake.", ["deploy/scripts/tls.sh status", "curl -I https://<api>/ipit/ready (HSTS)", "curl -H 'Origin: https://asing' (ditolak)"], `${CL} S-03`, STG),
  T("S-06", "staging", "Migrasi, akun, login/sesi, RBAC, CSRF", "Migrasi eksplisit tercatat; akun uji; smoke login/sesi/RBAC/CSRF di staging.", "migrate --status 0 tertunda; login berhasil, logout mencabut sesi; pendamping 403 ke admin; mutasi ber-cookie tanpa header CSRF 403.", ["ipit_cli migrate --status", "login/logout di browser", "RBAC: pendamping → /ipit/dashboard/jejak-audit ditolak", "CSRF: curl mutasi tanpa header → 403"], `${CL} S-06`, STG),
  T("S-07", "staging", "Preflight mode produksi", "Preflight di image terpasang.", "deploy/scripts/preflight.sh tanpa FAIL teknis (ready=false karena keputusan pemilik terbuka = benar).", ["deploy/scripts/preflight.sh"], `${RB} §10`, STG),
  T("S-11", "staging", "Pemantauan dasar", "monitor.sh via timer; alarm ke webhook.", "Baris JSON monitor di journald; alarm uji diterima.", ["systemctl list-timers ipit-*", "deploy/scripts/monitor.sh", "monitor.sh --deep"], `${RB} §9`, STG),
  T("S-12", "staging", "Emergency stop", "Aktifkan/nonaktifkan lewat CLI; diverifikasi lewat HTTPS.", "on → /ipit/ready emergencyStop=true ≤ 10 dtk, mutasi 503; off → pulih; tercatat di audit.", ["deploy/scripts/emergency-stop.sh on --reason …", "emergency-stop.sh off --reason …"], `${RB} §8`, STG),
  T("S-13", "staging", "Rollback", "Deploy N → rollback N-1 → deploy N.", "Rollback memulihkan rilis sebelumnya, readiness OK, tercatat di releases.log.", ["deploy/scripts/rollback.sh --reason …", "/var/lib/ipit-deploy/releases.log"], `${RB} §7`, STG),
  T("S-14", "staging", "Respons insiden (tabletop)", "Latihan skenario insiden (kebocoran kredensial, host hilang).", "Notulen tabletop: peran, langkah, waktu, tindak lanjut.", ["notulen tabletop"], `${CL} S-14`, STG),
  // ---- 4. Approver & MFA (S-15 + pemeriksaan terhitung)
  T("S-15", "approver-mfa", "Persetujuan governance + MFA (data sintetis)", "Dua approver uji ditunjuk, MFA aktif, menyetujui keputusan UJI lewat UI.", "APPROVED & terverifikasi dengan 2 OTP; non-approver 403; penunjukan & keputusan uji dicabut setelahnya.", ["governance:approver-grant (uji)", "UI Keputusan Pemilik", "governance:verify ok", "pencabutan uji"], `${CL} S-15`, STG),
  // ---- 5. Backup & restore
  T("S-08", "backup", "Backup otomatis", "backup.sh harian + pra-deploy; salinan ke host lain.", "verify-backup ok; SHA256SUMS; backup.meta.json; salinan remote ada; umur ≤ 26 jam.", ["deploy/scripts/backup.sh", "systemctl status ipit-backup.timer"], `${RB} §5`, STG),
  T("S-09", "backup", "Restore ke host BERBEDA", "restore-to-new-host.sh di host target terpisah dengan kunci dari kustodian.", "Laporan restore ok: integritas, potret tabel, legal hold, sidik jari kunci cocok; rtoSec & dataAgeAtRestoreSec tercatat; pencarian NIK sintetis berfungsi.", ["deploy/scripts/restore-to-new-host.sh", "restore-reports/*.json"], XH, STG),
  T("S-10", "backup", "Jangkar audit", "Jangkar + cermin di disk/host lain; verify-anchor.", "verify-anchor lulus; cermin di lokasi terpisah.", ["ipit_cli verify-anchor", "monitor.sh --deep"], `${CL} S-10`, STG),
  // ---- 6. Autentikator nyata
  ...([
    ["RA-01", "Enrollment dengan QR", "Mulai pendaftaran MFA di UI staging.", "QR + kunci tersembunyi tampil; respons enroll Cache-Control: no-store."],
    ["RA-02", "Scan QR oleh aplikasi autentikator", "Pindai QR dengan aplikasi #1; kunci manual di aplikasi #2 (ponsel lain).", "Akun 'GENTANI IPIT', 6 digit/30 dtk; kedua aplikasi menampilkan kode sama."],
    ["RA-03", "OTP valid → aktif", "Masukkan kode dari aplikasi.", "MFA aktif; 10 kode pemulihan sekali; QR/kunci tidak dapat diambil lagi (enroll → 409)."],
    ["RA-04", "Approval dengan MFA", "Dua approver menyetujui keputusan uji dengan OTP masing-masing.", "1 dari 2 → Disetujui & terverifikasi."],
    ["RA-05", "OTP salah & penguncian", "OTP salah 1×, lalu 5× berturut-turut.", "Ditolak; 5× → MFA_LOCKED 15 menit (kode benar pun ditolak)."],
    ["RA-06", "OTP replay", "Kode yang sama dipakai dua kali dalam jendela yang sama.", "Pemakaian kedua ditolak; audit possibleReplay."],
    ["RA-07", "Jam perangkat bergeser", "Geser jam ponsel +3 menit.", "Ditolak; jam otomatis → diterima."],
    ["RA-08", "Recovery code", "Pulihkan dengan satu kode pemulihan.", "Faktor dihapus, sesi lain dicabut, kode sama tidak dapat dipakai ulang."],
    ["RA-09", "Recovery hold", "Daftar ulang (QR baru) lalu coba setujui.", "MFA_RECOVERY_HOLD sampai holdUntil; QR lama tidak berlaku."],
    ["RA-10", "Reset MFA resmi", "ipit_cli mfa-reset dengan alasan.", "Sesi dicabut; audit mfa.reset; masa tahan berlaku; ditolak saat emergency stop."],
    ["RA-11", "Session revocation", "Login di 2 perangkat, pemulihan di perangkat A.", "Perangkat B 401 pada aksi berikutnya."],
    ["RA-12", "Non-approver ditolak", "Super Admin tak ditunjuk memanggil approve.", "403 NOT_DESIGNATED_APPROVER."],
    ["RA-13", "Tanpa kebocoran rahasia", "Periksa log backend/nginx & audit selama uji.", "Tidak ada kunci TOTP, otpauth://, data:image, kata sandi, OTP, kode pemulihan; rantai audit utuh."],
  ] as const).map(([id, title, description, expected]) => T(id, "authenticator", title, description, expected, [], `${AU} ${id}`, RA)),
  // ---- 7. Android D1–D15
  T("D1", "android", "Browser & OS", "Tata letak di ponsel nyata (potret & lanskap).", "Tanpa gulir horizontal; target sentuh ≥ 44 px; terbaca tanpa zoom.", ["Diagnostik: env.viewport"], `${AN} D1`, DEV(["android"])),
  T("D2", "android", "Login & sesi", "Login, tutup browser, buka lagi; logout; TTL.", "Sesi sesuai TTL; logout mencabut; draf tetap.", [], `${AN} D2`, DEV()),
  T("D3", "android", "Kamera & unggah", "Foto langsung dari kamera belakang; > 5 MB; dari galeri.", "Kamera langsung; > 5 MB dikompres/ditolak jelas; progres unggah; hash cocok.", ["Diagnostik: camera.freshFromCamera=true"], `${AN} D3`, DEV(["android", "camera"])),
  T("D4", "android", "GPS & izin lokasi", "Izin ditolak / luar ruangan / di bawah atap.", "Pesan & jalur manual saat ditolak; akurasi median tercatat; peringatan akurasi rendah.", ["Diagnostik: geo (sampel GPS NYATA)"], `${AN} D4`, DEV(["android", "geo"])),
  T("D5", "android", "Poligon & luas", "Survei keliling lahan referensi 0,1–1 ha.", "Selisih luas aplikasi vs referensi dicatat (%); titik menyilang ditolak.", ["Diagnostik: geo", "luas referensi"], `${AN} D5`, DEV(["android", "geo"])),
  T("D6", "android", "Draf & autosave (IndexedDB)", "Wizard setengah → kunci layar → tutup tab → restart ponsel.", "Draf pulih utuh; IndexedDB bertahan.", ["Diagnostik: idb.ok, localDrafts sebelum/sesudah"], `${AN} D6`, DEV(["android", "idb"])),
  T("D7", "android", "Seluler lambat", "Sinyal lemah nyata: muat dashboard & kirim laporan.", "Waktu muat & kirim dicatat; tanpa kiriman ganda.", ["Diagnostik: timing, connection"], `${AN} D7`, DEV(["android"])),
  T("D8", "android", "Koneksi putus & pulih (sync)", "Mode pesawat saat kirim → pulih.", "Status menunggu sinkron; terkirim sekali.", ["localDrafts sebelum/sesudah", "ID laporan server"], `${AN} D8`, DEV()),
  T("D9", "android", "Duplicate submission (idempotensi)", "Ketuk Kirim 5×; kirim ulang setelah timeout.", "Satu laporan di server (Idempotency-Key).", ["log backend reqId", "jumlah baris"], `${AN} D9`, DEV()),
  T("D10", "android", "Sinkronisasi & konflik", "Dua ponsel mengubah data yang sama.", "Konflik 409 jelas; tanpa tulis-timpa diam-diam.", [], `${AN} D10`, DEV()),
  T("D11", "android", "Review laporan", "Reviewer di ponsel: antrean → foto → keputusan dengan kode alasan.", "Foto termuat; aksi tercatat di audit.", [], `${AN} D11`, DEV()),
  T("D12", "android", "Koreksi & audit", "Dikembalikan → diperbaiki → kirim ulang.", "Riwayat versi & audit lengkap.", [], `${AN} D12`, DEV()),
  T("D13", "android", "Backup & restore data sesi uji", "Data sesi uji tersedia setelah restore lintas host.", "Laporan & foto sesi uji ada; hash cocok.", ["restore-reports/*.json"], `${AN} D13`, DEV()),
  T("D14", "android", "Emergency stop saat kirim", "Operator mengaktifkan emergency stop saat pendamping mengirim.", "Pesan mode darurat; draf tetap; setelah off terkirim sekali.", ["Diagnostik: localDrafts"], `${AN} D14`, DEV(["android", "idb"])),
  T("D15", "android", "Baterai & data", "1 jam kerja lapangan berkelanjutan.", "Baterai awal/akhir & data seluler tercatat.", ["Diagnostik awal & akhir: battery"], `${AN} D15`, DEV(["android", "battery"])),
  // ---- 8. Alur lapangan (data SINTETIS di staging; tidak mengubah data petani nyata)
  T("F-01", "field", "Registri petani", "Daftarkan petani sintetis + persetujuan (consent) dari ponsel.", "Petani tersimpan; NIK sintetis terenkripsi; pencarian berfungsi; audit tercatat.", [], "docs/REAL-DEVICE-FIELD-TEST-PLAN.md", DEV()),
  T("F-02", "field", "Unit usaha", "Tambah unit usaha untuk petani sintetis.", "Unit tersimpan & terhubung ke petani.", [], "docs/REAL-DEVICE-FIELD-TEST-PLAN.md", DEV()),
  T("F-03", "field", "Pemetaan poligon lahan + foto survei", "Survei GPS lahan + foto survei dari kamera.", "Poligon valid tersimpan; foto survei terunggah dengan hash.", ["Diagnostik: geo, camera"], "docs/REAL-DEVICE-FIELD-TEST-PLAN.md", DEV(["android", "geo", "camera"])),
  T("F-04", "field", "Laporan aktivitas + unggah bukti", "Laporan aktivitas dengan foto bukti.", "Laporan masuk antrean review; lampiran utuh.", [], "docs/REAL-DEVICE-FIELD-TEST-PLAN.md", DEV()),
  T("F-05", "field", "Draf offline → sinkron", "Isi laporan offline, sinkron saat online.", "Draf bertahan (IndexedDB) dan terkirim sekali.", ["Diagnostik: idb"], "docs/REAL-DEVICE-FIELD-TEST-PLAN.md", DEV(["android", "idb"])),
  T("F-06", "field", "Review & koreksi end-to-end", "Reviewer menyetujui/mengembalikan laporan lapangan.", "Status & audit konsisten.", [], "docs/REAL-DEVICE-FIELD-TEST-PLAN.md", DEV()),
  T("F-07", "field", "Reward tetap nonaktif (produksi)", "Periksa ledger reward selama pilot.", "Tidak ada pembayaran produksi; hanya simulasi/estimasi; DEC-01/02/17 belum disetujui → preflight menolak.", ["preflight DATA-REWARD-*"], "docs/CONTROLLED-PILOT-PLAN.md", { envs: ["staging"], minEvidence: 1, roles: OPS }),
  // ---- 10. Kesiapan SOP & operator (prasyarat sign-off)
  T("OPS-01", "signoff", "SOP operasional ditinjau", "SOP insiden, emergency stop, backup/restore, reset MFA, rotasi kunci ditinjau penanggung jawab.", "Daftar SOP + versi + peninjau + tanggal.", [], "docs/PILOT-OPERATIONS-HARDENING.md", { envs: ["staging"], minEvidence: 1, roles: OPS }),
  T("OPS-02", "signoff", "Eskalasi & dukungan", "Kontak eskalasi, jam layanan, kanal laporan galat.", "Matriks eskalasi disetujui.", [], "docs/CONTROLLED-PILOT-PLAN.md", { envs: ["staging"], minEvidence: 1, roles: OPS }),
  T("OPR-01", "signoff", "Pelatihan operator & pendamping", "Operator & pendamping pilot dilatih (alur lapangan, privasi, emergency).", "Daftar hadir + materi + hasil uji pemahaman.", [], "docs/CONTROLLED-PILOT-PLAN.md", { envs: ["field", "staging"], minEvidence: 1, roles: OPS }),
  T("OPR-02", "signoff", "Akun operator hak minimum", "Akun pilot dibuat sesuai peran & wilayah; tanpa akun bersama.", "Ekspor daftar akun (tanpa kata sandi) ditinjau.", [], "docs/CONTROLLED-PILOT-PLAN.md", { envs: ["staging"], minEvidence: 1, roles: OPS }),
];

export const PILOT_STAGES: StageDef[] = [
  { id: "infra", n: 1, title: "Kesiapan infrastruktur", description: "Server, enkripsi disk, kunci, host kedua, DNS, perangkat uji.", prerequisites: [], tests: [] },
  { id: "staging", n: 2, title: "Deployment staging", description: "Docker, Nginx/TLS, migrasi, login/sesi/RBAC/CSRF, preflight, pemantauan, emergency stop, rollback.", prerequisites: ["infra"], tests: [] },
  { id: "governance", n: 3, title: "Kesiapan keputusan governance", description: "DEC-01..18 dihitung dari register governance resmi (proposal + kuorum approver + MFA). Tidak dapat ditandai manual.", prerequisites: [], tests: [], computed: "governance-decisions" },
  { id: "approver-mfa", n: 4, title: "Kesiapan approver & MFA", description: "Approver ditunjuk dengan MFA aktif ≥ kuorum (terhitung) + uji S-15.", prerequisites: ["staging"], tests: [], computed: "approver-mfa" },
  { id: "backup", n: 5, title: "Validasi backup & restore", description: "Backup otomatis, restore ke host berbeda, jangkar audit.", prerequisites: ["staging"], tests: [] },
  { id: "authenticator", n: 6, title: "Validasi autentikator nyata", description: "RA-01..RA-13 dengan aplikasi autentikator di ponsel.", prerequisites: ["staging"], tests: [] },
  { id: "android", n: 7, title: "Validasi perangkat Android", description: "D1–D15 di ponsel Android fisik.", prerequisites: ["staging"], tests: [] },
  { id: "field", n: 8, title: "Validasi alur lapangan", description: "Registri petani, unit usaha, lahan, laporan, sinkron, review — data sintetis di staging.", prerequisites: ["android"], tests: [] },
  { id: "evidence", n: 9, title: "Pengumpulan evidence", description: "Rantai evidence utuh, lampiran utuh, semua uji tahap 1–8 PASS terverifikasi.", prerequisites: [], tests: [], computed: "evidence-integrity" },
  { id: "signoff", n: 10, title: "Penyelesaian pilot & sign-off", description: "SOP & operator siap, lalu sign-off per area oleh penanda tangan berwenang (kata sandi + MFA), berbasis hasil aktual.", prerequisites: ["evidence"], tests: [], computed: "signoff" },
];
for (const s of PILOT_STAGES) s.tests = PILOT_TESTS.filter((t) => t.stage === s.id).map((t) => t.id);

export type SignoffArea = { id: string; title: string; tests: string[]; stages: string[] };
const ids = (re: RegExp) => PILOT_TESTS.filter((t) => re.test(t.id)).map((t) => t.id);
export const SIGNOFF_AREAS: SignoffArea[] = [
  { id: "owner-decisions", title: "Kesiapan keputusan pemilik (DEC-01..18)", tests: [], stages: ["governance"] },
  { id: "staging", title: "Validasi staging (S-01..S-15)", tests: ids(/^S-/), stages: [] },
  { id: "mfa", title: "Validasi MFA (RA-01..RA-13 + approver)", tests: ids(/^RA-/), stages: ["approver-mfa"] },
  { id: "android", title: "Validasi Android & alur lapangan (D1–D15, F-xx)", tests: [...ids(/^D\d/), ...ids(/^F-/)], stages: [] },
  { id: "backup-restore", title: "Validasi backup & restore", tests: ["S-08", "S-09", "S-10", "D13", "INF-01"], stages: [] },
  { id: "sop", title: "Kesiapan SOP operasional", tests: ids(/^OPS-/), stages: [] },
  { id: "operator", title: "Kesiapan operator pilot", tests: ids(/^OPR-/), stages: [] },
];
export const testDef = (id: string) => PILOT_TESTS.find((t) => t.id === id);

/** docs/PILOT-TEST-PLAN.md (dibangkitkan; jangan diedit manual). */
export function pilotPlanMarkdown(): string {
  const esc = (v: string) => v.replace(/\|/g, "\|");
  const req = (r: TestReq) => [`lingkungan: ${r.envs.join("/")}`, `bukti ≥ ${r.minEvidence} (lampiran/rujukan SHA-256)`, r.device ? "perangkat wajib" : "", r.authenticator ? "autentikator + versi wajib" : "", r.diagnostic ? `diagnostik Android nyata: ${r.diagnostic.join(", ")}` : "", `pencatat: ${r.roles.join(", ")}`].filter(Boolean).join("; ");
  const L = [`# Rencana Uji Controlled Pilot (${PILOT_PLAN_VERSION})`, "", "> Dibangkitkan dari `backend/src/pilot-plan.ts` (`npm run pilot:plan-doc`). Jangan diedit manual; tes memeriksa sinkronisasi.",
    "> Status tidak ada di dokumen ini: status dihitung dari evidence di **Dashboard → Uji Lapangan → Pilot Terkendali** / `npm run pilot:status`.", "",
    "Aturan PASS (semua uji): evidence terakhir = PASS, lingkungan nyata (staging/field; local/ci tidak pernah dihitung), syarat bukti di kolom *Syarat* terpenuhi, dan diterima verifikator pihak kedua (super admin / admin provinsi, bukan pencatat).", ""];
  for (const st of PILOT_STAGES) {
    L.push(`## Tahap ${st.n} — ${st.title}`, "", st.description, "", st.prerequisites.length ? `Prasyarat: ${st.prerequisites.map((p) => `tahap ${PILOT_STAGES.find((x) => x.id === p)!.n}`).join(", ")}.` : "Prasyarat: —", "");
    if (st.computed) L.push(`Pemeriksaan terhitung: \`${st.computed}\` (dibaca dari sistem, tidak dapat ditandai manual).`, "");
    if (st.tests.length) {
      L.push("| ID | Uji | Langkah / pemeriksaan | Hasil yang diharapkan | Syarat bukti | Rujukan |", "|---|---|---|---|---|---|");
      for (const id of st.tests) { const t = testDef(id)!; L.push(`| ${t.id} | ${esc(t.title)} | ${esc([t.description, ...t.checks].join("<br>"))} | ${esc(t.expected)} | ${esc(req(t.req))} | ${esc(t.ref)} |`); }
      L.push("");
    }
  }
  L.push("## Area sign-off", "", "| Area | Uji | Tahap terhitung |", "|---|---|---|");
  for (const a of SIGNOFF_AREAS) L.push(`| ${esc(a.title)} | ${a.tests.join(", ") || "—"} | ${a.stages.map((x) => PILOT_STAGES.find((s) => s.id === x)!.n).join(", ") || "—"} |`);
  return L.join("\n") + "\n";
}
