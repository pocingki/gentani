#!/usr/bin/env bash
# Pustaka bersama skrip operasi STAGING. Di-source oleh skrip lain; tidak dijalankan langsung.
# Prinsip: gagal-cepat, tanpa nilai rahasia di keluaran, setiap langkah dicatat sebagai baris JSON (journald/berkas log).
set -Eeuo pipefail
umask 077

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REPO_DIR="$(cd "$DEPLOY_DIR/.." && pwd)"
COMPOSE_FILE="$DEPLOY_DIR/docker-compose.staging.yml"
COMPOSE_ENV="${IPIT_COMPOSE_ENV:-$DEPLOY_DIR/env/compose.env}"
FRONTEND_BUILD_ENV="${IPIT_FRONTEND_BUILD_ENV:-$DEPLOY_DIR/env/frontend.build.env}"
STATE_DIR="${IPIT_STATE_DIR:-/var/lib/ipit-deploy}"
IPIT_UID="${IPIT_UID:-1000}"

_json_str() { local s=${1//\\/\\\\}; s=${s//\"/\\\"}; s=${s//$'\n'/\\n}; s=${s//$'\r'/}; s=${s//$'\t'/ }; printf '"%s"' "$s"; }
log() { # log <level> <event> <pesan>
  printf '{"ts":"%s","level":"%s","service":"ipit-ops","script":"%s","event":"%s","msg":%s}\n' \
    "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$1" "$(basename "$0")" "$2" "$(_json_str "${3:-}")" >&2
}
die() { log error "${2:-abort}" "$1"; exit "${3:-1}"; }
need() { command -v "$1" >/dev/null 2>&1 || die "Perintah '$1' tidak ditemukan. Pasang dahulu (lihat docs/STAGING-DEPLOYMENT-RUNBOOK.md §1)." missing-tool; }

# Memuat deploy/env/compose.env dan menolak placeholder (domain CONTOH.invalid dsb.) — tidak ada nilai yang dikarang.
load_env() {
  [[ -f "$COMPOSE_ENV" ]] || die "Berkas $COMPOSE_ENV tidak ada. Salin dari deploy/env/compose.env.example lalu isi." config
  if grep -Ev '^[[:space:]]*#' "$COMPOSE_ENV" | grep -Eq '(CONTOH|\.invalid)'; then die "$COMPOSE_ENV masih berisi placeholder (CONTOH/.invalid). Isi domain & path staging yang SEBENARNYA." config; fi
  set -a; # shellcheck disable=SC1090
  . "$COMPOSE_ENV"; set +a
  local v; for v in IPIT_APP_DOMAIN IPIT_API_DOMAIN IPIT_BACKEND_ENV_FILE IPIT_SECRETS_DIR IPIT_DATA_ROOT IPIT_BACKUP_ROOT IPIT_ANCHOR_DIR IPIT_ANCHOR_MIRROR_DIR IPIT_TLS_DIR IPIT_ACME_WEBROOT; do
    [[ -n "${!v:-}" ]] || die "$v kosong di $COMPOSE_ENV" config
  done
  export IPIT_RELEASE="${IPIT_RELEASE_OVERRIDE:-$(current_release)}"
}
compose() { docker compose --env-file "$COMPOSE_ENV" -f "$COMPOSE_FILE" "$@"; }
# CLI pemeliharaan backend di kontainer sekali-pakai (volume & secrets sama dengan backend). IPIT_OPERATOR dicatat di audit.
ipit_cli() {
  [[ -n "${IPIT_RELEASE:-}" ]] || die "IPIT_RELEASE kosong (belum ada rilis terpasang?)." state
  compose --profile ops run --rm -T -e "IPIT_OPERATOR=${IPIT_OPERATOR:-${SUDO_USER:-$(id -un)}}" ops "$@"
}
current_release() { cat "$STATE_DIR/current" 2>/dev/null || true; }
previous_release() { cat "$STATE_DIR/previous" 2>/dev/null || true; }
record_release() { # record_release <event> <release> [detail]
  mkdir -p "$STATE_DIR"
  printf '{"ts":"%s","event":"%s","release":"%s","operator":"%s","detail":%s}\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$1" "$2" "${SUDO_USER:-$(id -un)}" "$(_json_str "${3:-}")" >> "$STATE_DIR/releases.log"
}
emergency_active() { [[ -e "$IPIT_DATA_ROOT/run/EMERGENCY_STOP" ]]; }

# Menunggu /ipit/ready (lewat nginx + TLS bila $2=external, selain itu langsung di kontainer). Memastikan release = yang diharapkan.
wait_ready() { # wait_ready <release> [external] [timeout-detik]
  local want="$1" mode="${2:-internal}" timeout="${3:-120}" t=0 body=""
  while (( t < timeout )); do
    if [[ "$mode" == external ]]; then body="$(curl -fsS --max-time 10 "https://$IPIT_API_DOMAIN/ipit/ready" 2>/dev/null || true)"
    else body="$(compose exec -T backend node -e "fetch('http://127.0.0.1:4000/ipit/ready').then(r=>r.text()).then(t=>console.log(t)).catch(()=>{})" 2>/dev/null || true)"; fi
    if [[ "$body" == *'"ready":true'* && "$body" == *"\"release\":\"$want\""* ]]; then log info ready "siap ($mode): $want"; return 0; fi
    sleep 3; t=$((t + 3))
  done
  log error ready "tidak siap dalam ${timeout}s ($mode). Respons terakhir: ${body:0:300}"; return 1
}
