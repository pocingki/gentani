#!/usr/bin/env bash
# DEPLOY STAGING (bukan produksi). Pemakaian (root, dari checkout repo di server staging):
#   deploy/scripts/deploy.sh [--allow-dirty] [--allow-during-emergency] [--skip-backup-first-deploy]
# Alur: preflight host → build image bertag rilis (git sha) → backup pra-deploy (rilis lama) → migrasi eksplisit (image baru)
#       → ganti kontainer → tunggu /ipit/ready (internal + HTTPS eksternal, release harus cocok) → smoke → catat rilis.
# Gagal setelah kontainer diganti → ROLLBACK otomatis ke rilis sebelumnya (data tidak dipulihkan otomatis; lihat rollback.sh).
. "$(dirname "$0")/lib.sh"
need docker; need git; need curl
ALLOW_DIRTY=0; ALLOW_EMERGENCY=0
for a in "$@"; do case "$a" in --allow-dirty) ALLOW_DIRTY=1;; --allow-during-emergency) ALLOW_EMERGENCY=1;; *) die "Argumen tidak dikenal: $a" usage 2;; esac; done
[[ $EUID -eq 0 ]] || die "Jalankan sebagai root (Docker, /var/lib/ipit-deploy)." perm
load_env
PREV="$(current_release)"

# 1. Preflight host & konfigurasi (tanpa pilot-preflight: image baru belum ada)
"$DEPLOY_DIR/scripts/preflight.sh" --host-only || die "Preflight host gagal — perbaiki dahulu." preflight

# 2-3. Build image bertag commit (build.sh menolak working tree kotor kecuali --allow-dirty)
if emergency_active && (( ! ALLOW_EMERGENCY )); then die "Emergency stop AKTIF. Deploy ditolak kecuali --allow-during-emergency (perbaikan insiden)." emergency 3; fi
BARGS=(); (( ALLOW_DIRTY )) && BARGS+=(--allow-dirty)
REL="$("$DEPLOY_DIR/scripts/build.sh" "${BARGS[@]}")" || die "Build image gagal." build
[[ "$REL" != "$PREV" ]] || die "Rilis $REL sudah terpasang. Tidak ada yang di-deploy." noop 0
log info deploy "mulai: ${PREV:-(kosong)} → $REL"

# 4. Backup pra-deploy dengan rilis LAMA (titik pemulihan data bila rilis baru harus dibatalkan)
if [[ -n "$PREV" && -f "$IPIT_DATA_ROOT/data/ipit.sqlite" ]]; then
  IPIT_RELEASE_OVERRIDE="$PREV" "$DEPLOY_DIR/scripts/backup.sh" --label "pre-deploy-$REL" || die "Backup pra-deploy gagal — deploy dibatalkan (tidak ada yang diubah)." backup
else log info deploy "deploy pertama: belum ada data untuk dibackup"; fi

# 5. Migrasi eksplisit dengan image BARU (sebelum kontainer baru menerima trafik)
export IPIT_RELEASE="$REL"
MIG_FLAGS=(); (( ALLOW_EMERGENCY )) && MIG_FLAGS+=(--allow-during-emergency)
ipit_cli migrate "${MIG_FLAGS[@]}" || die "Migrasi gagal — kontainer lama tetap berjalan. Periksa log; pulihkan dari backup pra-deploy bila skema rusak." migrate

# 6. Ganti kontainer (backend & frontend bersamaan), lalu nginx
rollback_now() { log error deploy "$1 — rollback otomatis ke ${PREV:-(tidak ada)}"; record_release failed "$REL" "$1"
  if [[ -n "$PREV" ]]; then "$DEPLOY_DIR/scripts/rollback.sh" --to "$PREV" --reason "otomatis: deploy $REL gagal ($1)" --yes || log error rollback "rollback otomatis GAGAL — tangani manual (docs/STAGING-DEPLOYMENT-RUNBOOK.md §7)"; fi
  exit 1; }
compose up -d --no-deps --remove-orphans backend frontend || rollback_now "compose up gagal"
wait_ready "$REL" internal 180 || rollback_now "backend tidak siap"
# sertifikat belum ada ATAU masih sementara (deploy pertama yang terputus) → terbitkan; rilis baru diteruskan karena belum dicatat sebagai "current"
need_tls=0; for dom in "$IPIT_API_DOMAIN" "$IPIT_APP_DOMAIN"; do
  [[ -s "$IPIT_TLS_DIR/live/$dom/fullchain.pem" && ! -e "$IPIT_TLS_DIR/live/$dom/.ipit-temporary" ]] || need_tls=1; done
if (( need_tls )); then
  IPIT_RELEASE_OVERRIDE="$REL" "$DEPLOY_DIR/scripts/tls.sh" issue || rollback_now "TLS gagal"; fi
compose up -d nginx || rollback_now "nginx gagal"
compose exec -T nginx nginx -t >/dev/null 2>&1 || rollback_now "konfigurasi nginx tidak valid"
compose exec -T nginx nginx -s reload

# 7. Verifikasi eksternal (DNS + TLS + proxy) & smoke
wait_ready "$REL" external 120 || rollback_now "readiness HTTPS eksternal gagal"
# Dicoba ulang: tepat setelah nginx reload, koneksi pertama bisa gagal sesaat (curl exit 55/56). Dengan set -e, curl yang gagal
# dulu menghentikan skrip SETELAH rilis aktif tetapi SEBELUM dicatat (2026-12-05) — kini galat curl tidak menghentikan skrip.
code=000; for _ in 1 2 3 4 5; do code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 "https://$IPIT_APP_DOMAIN/ipit/login" || true)"; [[ "$code" == 200 ]] && break; sleep 3; done
[[ "$code" == 200 ]] || rollback_now "halaman login frontend $code"
hsts=0; for _ in 1 2 3 4 5; do if curl -sSI --max-time 15 "https://$IPIT_API_DOMAIN/ipit/health" 2>/dev/null | grep -qi '^strict-transport-security:'; then hsts=1; break; fi; sleep 3; done
[[ "$hsts" == 1 ]] || rollback_now "HSTS tidak ada di API"

# 8. Catat
mkdir -p "$STATE_DIR"; [[ -n "$PREV" ]] && echo "$PREV" > "$STATE_DIR/previous"; echo "$REL" > "$STATE_DIR/current"
record_release deployed "$REL" "dari ${PREV:-(kosong)}"
log info deploy "SELESAI: $REL aktif. Lanjutkan: deploy/scripts/preflight.sh (pilot-preflight produksi) & checklist S-xx."
