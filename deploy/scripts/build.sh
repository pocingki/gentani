#!/usr/bin/env bash
# Membangun image backend & frontend untuk commit saat ini TANPA men-deploy (dipakai deploy.sh dan host restore).
#   deploy/scripts/build.sh [--allow-dirty]   → mencetak tag rilis
. "$(dirname "$0")/lib.sh"
need docker; need git
ALLOW_DIRTY=0; for a in "$@"; do case "$a" in --allow-dirty) ALLOW_DIRTY=1;; *) die "Argumen tidak dikenal: $a" usage 2;; esac; done
load_env
DIRTY=""; # --no-optional-locks: skrip berjalan sebagai root; tanpa ini `git status` menulis ulang .git/index milik root sehingga `git pull` berikutnya
# sebagai pengguna biasa gagal ("index file open failed: Permission denied") — kejadian 2026-12-05.
if [[ -n "$(git --no-optional-locks -C "$REPO_DIR" status --porcelain --untracked-files=no)" ]]; then (( ALLOW_DIRTY )) || die "Working tree berubah (belum di-commit). Gunakan commit bersih atau --allow-dirty (dicatat)." dirty; DIRTY="-dirty"; fi
REL="$(git -C "$REPO_DIR" rev-parse --short=12 HEAD)$DIRTY"
[[ -f "$FRONTEND_BUILD_ENV" ]] || die "Berkas $FRONTEND_BUILD_ENV tidak ada (salin dari frontend.build.env.example)." config
! grep -Ev '^[[:space:]]*#' "$FRONTEND_BUILD_ENV" | grep -Eq '(CONTOH|\.invalid)' || die "$FRONTEND_BUILD_ENV masih berisi placeholder." config
BUILD_ARGS=(); while IFS='=' read -r k v; do [[ "$k" =~ ^NEXT_PUBLIC_[A-Z_]+$ ]] && BUILD_ARGS+=(--build-arg "$k=$v"); done < "$FRONTEND_BUILD_ENV"
docker build -f "$DEPLOY_DIR/docker/backend.Dockerfile" --build-arg "IPIT_RELEASE=$REL" -t "${IPIT_BACKEND_IMAGE:-ipit-backend}:$REL" "$REPO_DIR" >&2
docker build -f "$DEPLOY_DIR/docker/frontend.Dockerfile" --build-arg "IPIT_RELEASE=$REL" "${BUILD_ARGS[@]}" -t "${IPIT_FRONTEND_IMAGE:-ipit-frontend}:$REL" "$REPO_DIR" >&2
record_release built "$REL" "$DIRTY"
log info build "image $REL siap"
echo "$REL"
