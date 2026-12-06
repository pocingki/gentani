#!/usr/bin/env bash
# PEMBERSIHAN DISK DOCKER yang AMAN. Bawaan = DRY-RUN (hanya menampilkan rencana). Pemakaian (root):
#   deploy/scripts/cleanup.sh            # rencana: image rilis lama, image tanpa tag, cache build di atas batas
#   deploy/scripts/cleanup.sh --apply    # jalankan rencana, catat ruang disk sebelum/sesudah
# DIHAPUS hanya:
#   1. image ${IPIT_BACKEND_IMAGE}/${IPIT_FRONTEND_IMAGE} dengan tag rilis yang BUKAN rilis aktif, BUKAN rilis sebelumnya (rollback),
#      BUKAN dipakai kontainer apa pun, dan di luar IPIT_KEEP_RELEASES rilis terbaru (bawaan 3);
#   2. image tanpa tag (dangling) — sisa build;
#   3. cache build Docker di atas IPIT_BUILD_CACHE_KEEP_GB (bawaan 2 GB; cache terbaru disisakan agar build berikutnya tetap cepat).
# TIDAK PERNAH disentuh: volume, kontainer, jaringan, image pihak ketiga yang bertag (nginx, certbot), data (IPIT_DATA_ROOT, volume
# terenkripsi), backup, jangkar audit. Tidak memakai `docker system prune`. Menolak berjalan bila deploy/build sedang berlangsung.
. "$(dirname "$0")/lib.sh"
need docker
APPLY=0; for a in "$@"; do case "$a" in --apply) APPLY=1;; *) die "Argumen tidak dikenal: $a" usage 2;; esac; done
[[ $EUID -eq 0 ]] || die "Jalankan sebagai root." perm
load_env
KEEP_N="${IPIT_KEEP_RELEASES:-3}"; [[ "$KEEP_N" =~ ^[0-9]+$ && "$KEEP_N" -ge 2 ]] || die "IPIT_KEEP_RELEASES minimal 2" config
CACHE_GB="${IPIT_BUILD_CACHE_KEEP_GB:-2}"; [[ "$CACHE_GB" =~ ^[0-9]+$ ]] || die "IPIT_BUILD_CACHE_KEEP_GB harus angka" config
if pgrep -f 'deploy/scripts/(deploy|build|rollback)\.sh' >/dev/null 2>&1; then die "deploy/build/rollback sedang berjalan — coba lagi nanti." busy 3; fi
BE="${IPIT_BACKEND_IMAGE:-ipit-backend}"; FE="${IPIT_FRONTEND_IMAGE:-ipit-frontend}"
disk() { df -P / | awk 'NR==2{gsub("%","",$5); printf "%s%% terpakai, sisa %.1f GB", $5, $4/1048576}'; }

# Rilis yang dilindungi: aktif, sebelumnya, dipakai kontainer (berjalan/berhenti), dan KEEP_N rilis terbaru (urut waktu buat image backend).
declare -A keep=()
for r in "$(current_release)" "$(previous_release)"; do [[ -n "$r" ]] && keep[$r]="aktif/rollback"; done
while read -r img; do [[ "$img" == "$BE:"* || "$img" == "$FE:"* ]] && keep[${img#*:}]="dipakai kontainer"; done < <(docker ps -a --format '{{.Image}}')
n=0; while read -r tag; do n=$((n + 1)); (( n <= KEEP_N )) && [[ -z "${keep[$tag]:-}" ]] && keep[$tag]="$KEEP_N terbaru"; done \
  < <(docker images "$BE" --format '{{.CreatedAt}}\t{{.Tag}}' | sort -r | cut -f2 | grep -v '^<none>$')
[[ -n "$(current_release)" && -n "${keep[$(current_release)]:-}" ]] || die "Rilis aktif tidak diketahui ($STATE_DIR/current) — dibatalkan demi keamanan." state

rm_imgs=()
for repo in "$BE" "$FE"; do
  while read -r tag; do [[ "$tag" == "<none>" || -n "${keep[$tag]:-}" ]] || rm_imgs+=("$repo:$tag"); done < <(docker images "$repo" --format '{{.Tag}}')
done
dangling="$(docker images -f dangling=true -q | sort -u | wc -l)"
log info cleanup "disk sebelum: $(disk)"
log info cleanup "dilindungi: $(for k in "${!keep[@]}"; do printf '%s(%s) ' "$k" "${keep[$k]}"; done)"
log info cleanup "rencana: ${#rm_imgs[@]} image rilis lama, $dangling image tanpa tag, cache build > ${CACHE_GB} GB"
for i in "${rm_imgs[@]}"; do log info cleanup "  hapus image: $i"; done
docker builder du 2>/dev/null | tail -2 | while read -r l; do log info cleanup "  cache build: $l"; done || true
if (( ! APPLY )); then log info cleanup "DRY-RUN: tidak ada yang dihapus. Jalankan dengan --apply untuk melaksanakan."; exit 0; fi

fail=0
for i in "${rm_imgs[@]}"; do
  # Pemeriksaan ulang tepat sebelum hapus: tidak dipakai kontainer apa pun. `docker rmi` tanpa -f juga menolak image yang dipakai.
  if docker ps -a --format '{{.Image}}' | grep -qxF "$i"; then log warn cleanup "dilewati (dipakai kontainer): $i"; continue; fi
  docker rmi "$i" >/dev/null || { fail=1; log warn cleanup "gagal hapus $i"; }
done
docker image prune -f >/dev/null || fail=1
docker builder prune -f --max-used-space "${CACHE_GB}gb" >/dev/null || fail=1
log info cleanup "disk sesudah: $(disk)"
record_release cleanup "$(current_release)" "hapus ${#rm_imgs[@]} image; cache build ≤ ${CACHE_GB} GB"
exit "$fail"
