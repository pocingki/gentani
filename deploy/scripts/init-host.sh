#!/usr/bin/env bash
# Menyiapkan direktori host staging (sekali; idempoten). Pemakaian (root): deploy/scripts/init-host.sh
# TIDAK membuat volume terenkripsi/mount jarak jauh — itu langkah operator (S-04, jangkar di host lain). Skrip hanya membuat direktori & izin.
. "$(dirname "$0")/lib.sh"
[[ $EUID -eq 0 ]] || die "Jalankan sebagai root." perm
load_env
for d in "$IPIT_DATA_ROOT/data" "$IPIT_DATA_ROOT/files" "$IPIT_DATA_ROOT/run" "$IPIT_BACKUP_ROOT" "$IPIT_ANCHOR_DIR"; do install -d -m 0750 -o "$IPIT_UID" -g "$IPIT_UID" "$d"; done
if [[ -d "$IPIT_ANCHOR_MIRROR_DIR" ]]; then chown "$IPIT_UID:$IPIT_UID" "$IPIT_ANCHOR_MIRROR_DIR"; else log warn init "$IPIT_ANCHOR_MIRROR_DIR belum ada — mount lokasi kedua (host lain/WORM) di sana, lalu jalankan ulang."; fi
install -d -m 0755 "$IPIT_ACME_WEBROOT" "$IPIT_TLS_DIR"; install -d -m 0700 "$STATE_DIR"
[[ -f "$IPIT_BACKEND_ENV_FILE" ]] || { install -d -m 0750 "$(dirname "$IPIT_BACKEND_ENV_FILE")"; install -m 0640 "$DEPLOY_DIR/env/backend.staging.env.example" "$IPIT_BACKEND_ENV_FILE"; log warn init "$IPIT_BACKEND_ENV_FILE dibuat dari templat — ISI sebelum deploy."; }
[[ -f "$FRONTEND_BUILD_ENV" ]] || { install -m 0644 "$DEPLOY_DIR/env/frontend.build.env.example" "$FRONTEND_BUILD_ENV"; log warn init "$FRONTEND_BUILD_ENV dibuat dari templat — ISI sebelum deploy."; }
log info init "direktori siap. Berikutnya: generate-secrets.sh → isi env → preflight.sh --host-only → deploy.sh"
