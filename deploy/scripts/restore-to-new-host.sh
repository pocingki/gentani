#!/usr/bin/env bash
# RESTORE KE HOST/INSTANCE BARU (lintas host) + verifikasi + pengukuran RTO/umur data. Pemakaian (root, di HOST TARGET):
#   deploy/scripts/restore-to-new-host.sh <dir-backup-yang-sudah-disalin> --release <tag-image> [--source-host <nama>]
#       [--target-s3] [--files-from dir:/srv/ipit/backups/<cermin>|s3mirror|s3] [--files-in-place]
#   Backup ipit-backup/3 (external) tidak memuat isi berkas: wajib --files-from (cermin) atau --files-in-place (bucket utama masih utuh).
#   --target-s3: berkas dipulihkan ke bucket S3_* host ini (STORAGE_DRIVER=s3), bukan ke IPIT_DATA_ROOT/files. Objek yang sudah ada TIDAK ditimpa.
# Prasyarat host target: repo checkout + deploy/env/*.env terisi, image <tag> dibangun (build.sh), KUNCI YANG SAMA dipasang kustodian
# di IPIT_SECRETS_DIR (bukan disalin bersama backup), IPIT_DATA_ROOT KOSONG, jangkar/cermin dapat dibaca.
# Hasil: laporan JSON di $IPIT_BACKUP_ROOT/restore-reports/. Exit 0 hanya bila SEMUA pemeriksaan lulus.
. "$(dirname "$0")/lib.sh"
need docker; need sha256sum; need jq
SRC="${1:-}"; shift || true; REL_ARG=""; SRC_HOST=""
FILES_ARGS=()
while [[ $# -gt 0 ]]; do case "$1" in --release) REL_ARG="${2:-}"; shift 2;; --source-host) SRC_HOST="${2:-}"; shift 2;;
  --target-s3) FILES_ARGS+=(--target s3); shift;; --files-from) FILES_ARGS+=(--files-from "${2:-}"); shift 2;; --files-in-place) FILES_ARGS+=(--files-in-place); shift;;
  *) die "Argumen tidak dikenal: $1" usage 2;; esac; done
[[ $EUID -eq 0 ]] || die "Jalankan sebagai root." perm
[[ -n "$SRC" && -f "$SRC/manifest.json" ]] || die "Pemakaian: restore-to-new-host.sh <dir-backup> --release <tag>  (dir harus berisi manifest.json)" usage 2
[[ -n "$REL_ARG" ]] || die "--release <tag-image> wajib (bangun dengan deploy/scripts/build.sh di host ini)." usage 2
if jq -e '.format == "ipit-backup/3"' "$SRC/manifest.json" >/dev/null 2>&1 && ! printf '%s\n' "${FILES_ARGS[@]}" | grep -qE '^--files-(from|in-place)$'; then
  die "Backup $(basename "$SRC") berformat ipit-backup/3 (tanpa isi berkas): tambahkan --files-from <cermin> atau --files-in-place." usage 2
fi
IPIT_RELEASE_OVERRIDE="$REL_ARG" load_env
T_START=$(date +%s); STARTED="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
docker image inspect "${IPIT_BACKEND_IMAGE:-ipit-backend}:$IPIT_RELEASE" >/dev/null 2>&1 || die "Image backend $IPIT_RELEASE tidak ada di host ini." image

# 1. Integritas transfer (SHA256SUMS dibuat backup.sh di host sumber)
if [[ -f "$SRC/SHA256SUMS" ]]; then ( cd "$SRC" && sha256sum -c --quiet SHA256SUMS ) || die "Checksum transfer TIDAK cocok — salin ulang backup." checksum
else log warn restore "SHA256SUMS tidak ada (backup manual?) — integritas transfer hanya dari manifest ber-MAC."; fi

# 2. Target harus kosong: restore TIDAK PERNAH menimpa data
[[ ! -e "$IPIT_DATA_ROOT/data/ipit.sqlite" ]] || die "$IPIT_DATA_ROOT/data/ipit.sqlite sudah ada. Restore hanya ke instance KOSONG (pakai host/volume baru)." target
if [[ -d "$IPIT_DATA_ROOT/files" && -n "$(ls -A "$IPIT_DATA_ROOT/files" 2>/dev/null)" ]]; then die "$IPIT_DATA_ROOT/files tidak kosong." target; fi
compose stop backend >/dev/null 2>&1 || true
install -d -o "$IPIT_UID" -g "$IPIT_UID" -m 0750 "$IPIT_DATA_ROOT/data" "$IPIT_DATA_ROOT/files" "$IPIT_DATA_ROOT/run"

# 3. Tempatkan backup di volume backup (terlihat oleh kontainer sebagai /srv/ipit/backups)
NAME="$(basename "$SRC")"; case "$(cd "$SRC" && pwd)" in "$IPIT_BACKUP_ROOT"/*) ;; *) cp -a "$SRC" "$IPIT_BACKUP_ROOT/$NAME";; esac
chown -R "$IPIT_UID:$IPIT_UID" "$IPIT_BACKUP_ROOT/$NAME"

# 4. Restore + pemeriksaan (CLI: verifikasi MAC/hash/dekripsi, integritas, kepala audit, potret tabel, legal hold, sidik jari kunci, jangkar)
set +e
R_RESTORE="$(ipit_cli restore "/srv/ipit/backups/$NAME" /srv/ipit/data/ipit.sqlite /srv/ipit/files "${FILES_ARGS[@]}")"; C_RESTORE=$?
R_ANCHOR="$(ipit_cli verify-anchor --restore)"; C_ANCHOR=$?
R_HOLDS="$(ipit_cli legal-hold-list)"; C_HOLDS=$?
R_PREFLIGHT="$(ipit_cli pilot-preflight --verify-files --json)"; C_PREFLIGHT=$?
set -e
T_DATA=$(date +%s)
# 5. Layanan hidup di host target
C_READY=1; if (( C_RESTORE == 0 )); then compose up -d --no-deps backend frontend && wait_ready "$IPIT_RELEASE" internal 180 && C_READY=0; fi
T_READY=$(date +%s)
TECH_FAIL="$(jq '[.checks[] | select(.category == "technical" and .status == "FAIL")] | length' <<<"$R_PREFLIGHT" 2>/dev/null || echo 1)"
BK_CREATED="$(jq -r '.createdAt' "$SRC/manifest.json")"
SRC_HOST="${SRC_HOST:-$(jq -r '.sourceHost // ""' "$SRC/backup.meta.json" 2>/dev/null || true)}"
for v in R_RESTORE R_ANCHOR R_HOLDS; do jq -e . >/dev/null 2>&1 <<<"${!v}" || printf -v "$v" 'null'; done
mkdir -p "$IPIT_BACKUP_ROOT/restore-reports"; REPORT="$IPIT_BACKUP_ROOT/restore-reports/$(date -u +%Y%m%dT%H%M%SZ)-$NAME.json"
OK=$(( C_RESTORE == 0 && C_ANCHOR == 0 && C_HOLDS == 0 && C_READY == 0 && TECH_FAIL == 0 ? 1 : 0 ))
{
  printf '{"kind":"RESTORE LINTAS HOST","ok":%s,"backup":"%s","backupCreatedAt":"%s","sourceHost":%s,"targetHost":%s,"release":"%s",' \
    "$([[ $OK == 1 ]] && echo true || echo false)" "$NAME" "$BK_CREATED" "$(_json_str "$SRC_HOST")" "$(_json_str "$(hostname -f 2>/dev/null || hostname)")" "$IPIT_RELEASE"
  printf '"startedAt":"%s","finishedAt":"%s","restoreDataSec":%s,"rtoSec":%s,' "$STARTED" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$(( T_DATA - T_START ))" "$(( T_READY - T_START ))"
  printf '"dataAgeAtRestoreSec":%s,' "$(( T_START - $(date -u -d "$BK_CREATED" +%s 2>/dev/null || echo "$T_START") ))"
  printf '"exit":{"restore":%s,"verifyAnchor":%s,"legalHoldList":%s,"ready":%s,"preflightTechnicalFail":%s},' "$C_RESTORE" "$C_ANCHOR" "$C_HOLDS" "$C_READY" "$TECH_FAIL"
  printf '"restore":%s,"anchors":%s,"legalHolds":%s}\n' "${R_RESTORE:-null}" "${R_ANCHOR:-null}" "${R_HOLDS:-null}"
} > "$REPORT"
chmod 0600 "$REPORT"
log info restore "laporan: $REPORT (RTO $(( T_READY - T_START )) dtk, ok=$OK)"
(( OK == 1 )) || die "RESTORE LINTAS HOST TIDAK LULUS — lihat $REPORT" restore
