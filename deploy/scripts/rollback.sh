#!/usr/bin/env bash
# ROLLBACK APLIKASI ke rilis sebelumnya (image yang masih ada di host). Pemakaian (root):
#   deploy/scripts/rollback.sh --reason "..." [--to <rilis>] [--yes]
# Data TIDAK dikembalikan otomatis. Migrasi hanya maju & aditif → kode lama tetap jalan di skema lebih baru (dilaporkan unknownInDb).
# Bila data/skema harus dikembalikan: restore backup pra-deploy ke instance terpisah (restore-to-new-host.sh) lalu alihkan — JANGAN db:rollback.
. "$(dirname "$0")/lib.sh"
need docker
TO=""; REASON=""; YES=0
while [[ $# -gt 0 ]]; do case "$1" in --to) TO="${2:-}"; shift 2;; --reason) REASON="${2:-}"; shift 2;; --yes) YES=1; shift;; *) die "Argumen tidak dikenal: $1" usage 2;; esac; done
[[ $EUID -eq 0 ]] || die "Jalankan sebagai root." perm
[[ ${#REASON} -ge 10 ]] || die "--reason wajib (min. 10 karakter)." usage 2
load_env
CUR="$(current_release)"; TO="${TO:-$(previous_release)}"
[[ -n "$TO" ]] || die "Tidak ada rilis sebelumnya tercatat di $STATE_DIR/previous. Sebutkan --to <rilis>." state
[[ "$TO" != "$CUR" ]] || die "$TO sudah aktif." noop 0
for img in "${IPIT_BACKEND_IMAGE:-ipit-backend}:$TO" "${IPIT_FRONTEND_IMAGE:-ipit-frontend}:$TO"; do docker image inspect "$img" >/dev/null 2>&1 || die "Image $img tidak ada di host (sudah dihapus?). Bangun ulang dari commit $TO." image; done
if (( ! YES )); then read -r -p "Rollback $CUR → $TO. Alasan: $REASON. Ketik 'ROLLBACK' untuk lanjut: " ok; [[ "$ok" == ROLLBACK ]] || die "Dibatalkan." abort 1; fi
export IPIT_RELEASE="$TO"
st="$(ipit_cli migrate --status || true)"
if grep -q '"unknownInDb": \[\s*"' <<<"$(tr -d '\n' <<<"$st")"; then log warn rollback "skema DB lebih baru dari rilis $TO (migrasi aditif). Kode lama tetap berjalan; verifikasi fungsi kritis setelah rollback."; fi
log info rollback "mulai: $CUR → $TO ($REASON)"
compose up -d --no-deps backend frontend
wait_ready "$TO" internal 180 || die "Rilis $TO tidak siap setelah rollback — eskalasi (runbook §7), pertimbangkan emergency-stop.sh on." rollback
compose exec -T nginx nginx -s reload >/dev/null 2>&1 || true
wait_ready "$TO" external 120 || log warn rollback "readiness eksternal belum terkonfirmasi"
echo "$TO" > "$STATE_DIR/current"; [[ -n "$CUR" ]] && echo "$CUR" > "$STATE_DIR/previous"
record_release rolled-back "$TO" "dari $CUR: $REASON"
log info rollback "SELESAI: $TO aktif. Catat di log insiden; jalankan preflight.sh."
