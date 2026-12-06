#!/usr/bin/env bash
# SALINAN BACKUP LUAR HOST (dipanggil backup.sh; juga manual). Pemakaian (root):
#   deploy/scripts/offsite.sh push <dir-backup>        # unggah → VERIFIKASI isi (bandingkan byte/checksum) → catat status. Exit≠0 bila gagal.
#   deploy/scripts/offsite.sh prune                    # retensi luar host (hanya dipanggil SETELAH push terverifikasi)
#   deploy/scripts/offsite.sh list                     # daftar backup di luar host
#   deploy/scripts/offsite.sh fetch <nama> <dir-kosong> # unduh + cek SHA256SUMS → bahan restore-to-new-host.sh di host TERPISAH
# IPIT_BACKUP_REMOTE (deploy/env/compose.env):
#   rclone:<remote>:<bucket/path>  object storage S3-kompatibel (mis. Biznet Gio NEO Object Storage) lewat image rclone (tanpa pasang paket).
#                                  Kredensial HANYA di berkas IPIT_BACKUP_RCLONE_ENV (bawaan $IPIT_SECRETS_DIR/rclone.env, root 0600), contoh:
#                                    RCLONE_CONFIG_OFFSITE_TYPE=s3  RCLONE_CONFIG_OFFSITE_PROVIDER=Other  RCLONE_CONFIG_OFFSITE_ENDPOINT=https://…
#                                    RCLONE_CONFIG_OFFSITE_ACCESS_KEY_ID=…  RCLONE_CONFIG_OFFSITE_SECRET_ACCESS_KEY=…
#   <path> | [user@]host:<path>    rsync (host lain lewat SSH kunci root; atau path lokal = hanya untuk uji, BUKAN luar host)
# Isi backup sudah terenkripsi aplikasi (DB + berkas bukti); KUNCI TIDAK IKUT — salinan luar host tidak dapat dibaca tanpa kunci kustodian.
# Retensi luar host: IPIT_BACKUP_REMOTE_KEEP_DAYS (bawaan = IPIT_BACKUP_KEEP_DAYS, min 7); 7 terbaru SELALU disisakan.
. "$(dirname "$0")/lib.sh"
need sha256sum
load_env
R="${IPIT_BACKUP_REMOTE:-}"; STATUS="$STATE_DIR/backup-status.json"
NAME_RE='^20[0-9]{6}T[0-9]{6}Z-[A-Za-z0-9._-]{1,60}$'
[[ -n "$R" ]] || die "IPIT_BACKUP_REMOTE kosong — tidak ada tujuan luar host." config 2
MODE=rsync; [[ "$R" == rclone:* ]] && MODE=rclone
RTARGET="${R#rclone:}"

RENV="${IPIT_BACKUP_RCLONE_ENV:-$IPIT_SECRETS_DIR/rclone.env}"
if [[ $MODE == rclone ]]; then # diperiksa di awal (bukan di dalam subshell) agar pesan galatnya utuh
  need docker; [[ -f "$RENV" ]] || die "Berkas kredensial rclone $RENV tidak ada." config 2
  [[ "$(stat -c %a "$RENV")" =~ ^[46]00$ ]] || die "$RENV harus mode 0600/0400 (berisi kredensial)." config 2
fi
rcl() { # rcl <dir-lokal-atau-kosong> <argumen rclone…>  — kredensial lewat --env-file (tidak di argv/log)
  local envf="$RENV" mnt=()
  [[ -n "$1" ]] && mnt=(-v "$1:/w")
  docker run --rm --env-file "$envf" "${mnt[@]}" "${IPIT_RCLONE_IMAGE:-rclone/rclone:1.68.2}" -q "${@:2}"
}
write_status() { # write_status <nama> <ok|failed|disabled> [galat]
  local now; now="$(date -u +%Y-%m-%dT%H:%M:%SZ)"; mkdir -p "$STATE_DIR"
  printf '{"name":%s,"updatedAt":"%s","offsite":{"mode":"%s","target":%s,"status":"%s","verifiedAt":%s,"error":%s}}\n' "$(_json_str "$1")" "$now" "$MODE" \
    "$(_json_str "${R%%:*}:…")" "$2" "$( [[ "$2" == ok ]] && printf '"%s"' "$now" || echo null)" "$(_json_str "${3:-}")" > "$STATUS.tmp"
  mv -f -- "$STATUS.tmp" "$STATUS"
}
remote_names() { # nama backup di luar host (hanya pola nama backup)
  if [[ $MODE == rclone ]]; then rcl "" lsf --dirs-only "$RTARGET" | sed 's#/$##'
  elif [[ "$R" == *:* ]]; then need ssh; ssh -o BatchMode=yes "${R%%:*}" "ls -1 '${R#*:}'"
  else ls -1 "$R"; fi | grep -E "$NAME_RE" | sort -r
}

cmd_push() {
  local dir="${1:-}" name out
  [[ -n "$dir" && -f "$dir/SHA256SUMS" && -f "$dir/manifest.json" ]] || die "Pemakaian: offsite.sh push <dir-backup> (harus berisi manifest.json & SHA256SUMS)" usage 2
  dir="$(cd "$dir" && pwd)"; name="$(basename "$dir")"; [[ "$name" =~ $NAME_RE ]] || die "Nama backup tidak sah: $name" usage 2
  ( cd "$dir" && sha256sum -c --quiet SHA256SUMS ) || { write_status "$name" failed "checksum lokal tidak cocok"; die "Checksum lokal $name tidak cocok — tidak diunggah." checksum; }
  local t0; t0=$(date +%s)
  if [[ $MODE == rclone ]]; then
    out="$(rcl "$dir" copy /w "$RTARGET/$name" --immutable 2>&1)" || { write_status "$name" failed "unggah gagal"; die "Unggah rclone gagal: ${out:0:300}" offsite; }
    # Verifikasi: unduh ulang & bandingkan byte demi byte (tidak bergantung pada hash penyedia/multipart).
    out="$(rcl "$dir" check /w "$RTARGET/$name" --one-way --download 2>&1)" || { write_status "$name" failed "verifikasi isi gagal"; die "Verifikasi luar host GAGAL: ${out:0:300}" verify; }
  else
    need rsync
    rsync -a --partial --chmod=D0700,F0600 "$dir" "$R/" || { write_status "$name" failed "rsync gagal"; die "rsync ke luar host gagal" offsite; }
    out="$(rsync -a --chmod=D0700,F0600 --checksum --dry-run --itemize-changes "$dir" "$R/" 2>&1)" || { write_status "$name" failed "verifikasi gagal"; die "Verifikasi rsync gagal: ${out:0:300}" verify; }
    [[ -z "$out" ]] || { write_status "$name" failed "isi berbeda"; die "Isi luar host BERBEDA setelah salin: ${out:0:300}" verify; }
  fi
  write_status "$name" ok
  log info offsite "OK $name → $MODE ($(( $(date +%s) - t0 )) dtk, terverifikasi)"
}

cmd_prune() {
  need jq
  local keep="${IPIT_BACKUP_REMOTE_KEEP_DAYS:-${IPIT_BACKUP_KEEP_DAYS:-30}}" cutoff n=0 name d
  [[ "$keep" =~ ^[0-9]+$ && "$keep" -ge 7 ]] || die "IPIT_BACKUP_REMOTE_KEEP_DAYS minimal 7" config
  [[ "$(jq -r '.offsite.status' "$STATUS" 2>/dev/null)" == ok ]] || die "Push terakhir belum terverifikasi — pemangkasan luar host DITUNDA." prune 0
  cutoff="$(date -u -d "-$keep days" +%Y%m%dT%H%M%SZ)"
  mapfile -t names < <(remote_names)
  for name in "${names[@]:7}"; do
    [[ "${name%%-*}" < "$cutoff" ]] || continue
    if [[ $MODE == rclone ]]; then rcl "" purge "$RTARGET/$name" || { log warn prune "gagal hapus luar host: $name"; continue; }
    elif [[ "$R" == *:* ]]; then log info prune "rsync via SSH: pemangkasan dilakukan di host tujuan ($name)"; continue
    else d="$R/$name"; rm -rf -- "$d"; fi
    n=$((n + 1)); log info prune "luar host dihapus (> $keep hari): $name"
  done
  log info prune "luar host: ${#names[@]} backup, $n dihapus"
}

cmd_fetch() {
  local name="${1:-}" dest="${2:-}"
  [[ "$name" =~ $NAME_RE && -n "$dest" ]] || die "Pemakaian: offsite.sh fetch <nama-backup> <dir-tujuan-kosong>" usage 2
  mkdir -p "$dest"; dest="$(cd "$dest" && pwd)"
  [[ -z "$(ls -A "$dest")" ]] || die "$dest tidak kosong." target 2
  case "$dest/" in "$IPIT_DATA_ROOT"/*|"$IPIT_BACKUP_ROOT"/*) die "Tujuan unduhan tidak boleh di dalam IPIT_DATA_ROOT/IPIT_BACKUP_ROOT (tidak menyentuh data produksi)." target 2;; esac
  if [[ $MODE == rclone ]]; then rcl "$dest" copy "$RTARGET/$name" /w >/dev/null || die "Unduh gagal" fetch
  else need rsync; rsync -a "$R/$name/" "$dest/" || die "Unduh gagal" fetch; fi
  ( cd "$dest" && sha256sum -c --quiet SHA256SUMS ) || die "Checksum unduhan TIDAK cocok." checksum
  log info fetch "OK $name → $dest (SHA256SUMS cocok). Restore HANYA di host/instance terpisah: restore-to-new-host.sh $dest --release <tag>"
  echo "$dest"
}

case "${1:-}" in
  push) shift; cmd_push "$@";;
  prune) cmd_prune;;
  list) remote_names;;
  fetch) shift; cmd_fetch "$@";;
  *) die "Pemakaian: offsite.sh push|prune|list|fetch" usage 2;;
esac
