#!/usr/bin/env bash
# BACKUP TERENKRIPSI + verifikasi + checksum + salinan luar host terverifikasi (offsite.sh) + pemangkasan. Pemakaian (root; systemd timer ipit-backup):
#   deploy/scripts/backup.sh [--label daily]
# Isi backup = DB (VACUUM INTO) + manifest ber-MAC (potret tabel, legal hold aktif, sidik jari kunci) + berkas bukti bila BACKUP_FILES_MODE=inline.
# Mode external (object storage): backup tidak mengunduh berkas; isi berkas dilindungi cermin inkremental (IPIT_FILE_MIRROR). KUNCI TIDAK IKUT.
. "$(dirname "$0")/lib.sh"
need docker; need sha256sum
LABEL="manual"
while [[ $# -gt 0 ]]; do case "$1" in --label) LABEL="${2:-}"; shift 2;; *) die "Argumen tidak dikenal: $1" usage 2;; esac; done
[[ "$LABEL" =~ ^[A-Za-z0-9._-]{1,60}$ ]] || die "--label hanya huruf/angka/._- (maks 60)" usage 2
load_env
NAME="$(date -u +%Y%m%dT%H%M%SZ)-$LABEL"; HOST_DIR="$IPIT_BACKUP_ROOT/$NAME"
t0=$(date +%s)
out="$(ipit_cli backup "/srv/ipit/backups/$NAME")" || die "backup gagal: ${out:0:500}" backup
ver="$(ipit_cli verify-backup "/srv/ipit/backups/$NAME")" || die "verify-backup GAGAL untuk $NAME: ${ver:0:500}" verify
# Backup external (DB + manifest): berkas WAJIB punya cermin independen. Gagal → exit≠0 (alarm), pemangkasan tidak dijalankan.
if grep -q '"filesMode":"external"' <<<"$(tr -d ' \n' <<<"$out")"; then
  if [[ -n "${IPIT_FILE_MIRROR:-}" ]]; then
    mir="$(ipit_cli files-mirror --to "$IPIT_FILE_MIRROR" --execute)" || die "cermin berkas GAGAL ($IPIT_FILE_MIRROR): ${mir:0:600}" mirror
    log info backup "cermin berkas OK: $(tr -d '\n ' <<<"$mir" | grep -o '"counts":{[^}]*}')"
  else
    log warn backup "BACKUP_FILES_MODE=external tanpa IPIT_FILE_MIRROR: isi berkas hanya di penyimpanan utama (tidak independen dari penyedia)."
  fi
fi
# Checksum seluruh berkas (deteksi rusak saat transfer/penyimpanan) + metadata non-rahasia
( cd "$HOST_DIR" && find . -type f ! -name SHA256SUMS -print0 | sort -z | xargs -0 sha256sum > SHA256SUMS )
printf '{"name":"%s","label":"%s","release":"%s","sourceHost":"%s","createdAt":"%s","durationSec":%s,"cli":%s}\n' "$NAME" "$LABEL" "$IPIT_RELEASE" "$(hostname -f 2>/dev/null || hostname)" \
  "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$(( $(date +%s) - t0 ))" "$(tr -d '\n' <<<"$out")" > "$HOST_DIR/backup.meta.json"
chmod 0600 "$HOST_DIR/SHA256SUMS" "$HOST_DIR/backup.meta.json"
log info backup "OK $NAME ($(du -sh "$HOST_DIR" | cut -f1), $(( $(date +%s) - t0 )) dtk)"
( cd "$HOST_DIR" && sha256sum -c --quiet SHA256SUMS ) || die "SHA256SUMS $NAME tidak cocok segera setelah dibuat (disk?)" checksum
# Salinan luar host (RPO lintas host bergantung pada ini): unggah + VERIFIKASI isi + status di $STATE_DIR/backup-status.json (dibaca monitor.sh).
# Gagal → exit≠0 (unit gagal → alarm ipit-alert@), backup lokal TETAP ada dan pemangkasan TIDAK dijalankan.
if [[ -n "${IPIT_BACKUP_REMOTE:-}" ]]; then
  "$DEPLOY_DIR/scripts/offsite.sh" push "$HOST_DIR" || die "salinan luar host GAGAL untuk $NAME (backup lokal tetap ada; pemangkasan ditunda)" offsite
else
  log warn backup "IPIT_BACKUP_REMOTE kosong: backup hanya di host ini (tidak tahan kehilangan host)."
  mkdir -p "$STATE_DIR"
  printf '{"name":"%s","updatedAt":"%s","offsite":{"mode":"none","status":"disabled","verifiedAt":null,"error":"IPIT_BACKUP_REMOTE kosong"}}\n' "$NAME" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$STATE_DIR/backup-status.json"
fi
# Pemangkasan: hapus yang lebih tua dari IPIT_BACKUP_KEEP_DAYS, tetapi SELALU sisakan 7 backup terbaru yang lolos verifikasi.
KEEP="${IPIT_BACKUP_KEEP_DAYS:-30}"; [[ "$KEEP" =~ ^[0-9]+$ && "$KEEP" -ge 7 ]] || die "IPIT_BACKUP_KEEP_DAYS minimal 7" config
mapfile -t all < <(find "$IPIT_BACKUP_ROOT" -mindepth 1 -maxdepth 1 -type d -name '20*Z-*' -exec test -f '{}/manifest.json' ';' -print | sort -r)
for d in "${all[@]:7}"; do
  if [[ -n "$(find "$d" -maxdepth 0 -mtime +"$KEEP")" ]]; then rm -rf -- "$d"; log info prune "dihapus (> $KEEP hari): $(basename "$d")"; fi
done
[[ -n "${IPIT_BACKUP_REMOTE:-}" ]] && { "$DEPLOY_DIR/scripts/offsite.sh" prune || log warn prune "pemangkasan luar host gagal (backup baru sudah aman)"; }
echo "$HOST_DIR"
