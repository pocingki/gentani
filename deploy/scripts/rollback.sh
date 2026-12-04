#!/usr/bin/env bash
# ROLLBACK APLIKASI ke rilis sebelumnya (image yang masih ada di host). Pemakaian (root):
#   deploy/scripts/rollback.sh --reason "..." [--to <rilis>] [--yes] [--allow-schema-016]
# Data TIDAK dikembalikan otomatis. Migrasi hanya maju & aditif → kode lama tetap jalan di skema lebih baru (dilaporkan unknownInDb).
# PENGECUALIAN: migrasi 016_remove_owner_decisions MENGHAPUS tabel DEC; rilis sebelum 016 memerlukannya (pilot, preflight, governance).
#   Rollback ke rilis tersebut: dengan rilis AKTIF jalankan dulu `ipit_cli rollback --yes-delete-data` (016.down membuat ulang tabel DEC
#   KOSONG; data operasional tidak disentuh), lalu skrip ini. Tanpa itu skrip berhenti (--allow-schema-016 untuk memaksa).
# Bila data/skema harus dikembalikan: restore backup pra-deploy ke instance terpisah (restore-to-new-host.sh) lalu alihkan — JANGAN db:rollback.
. "$(dirname "$0")/lib.sh"
need docker
TO=""; REASON=""; YES=0; ALLOW016=0
while [[ $# -gt 0 ]]; do case "$1" in --to) TO="${2:-}"; shift 2;; --reason) REASON="${2:-}"; shift 2;; --yes) YES=1; shift;; --allow-schema-016) ALLOW016=1; shift;; *) die "Argumen tidak dikenal: $1" usage 2;; esac; done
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
if grep -q '016_remove_owner_decisions' <<<"$(tr -d '\n' <<<"$st" | grep -o '"unknownInDb": \[[^]]*\]')" && (( ! ALLOW016 )); then
  die "Rilis $TO dibuat sebelum migrasi 016 (tabel DEC dihapus). Dengan rilis aktif $CUR jalankan dulu: ipit_cli rollback --yes-delete-data (016.down membuat ulang tabel DEC kosong), lalu ulangi rollback.sh." schema 2
fi
if grep -q '"unknownInDb": \[\s*"' <<<"$(tr -d '\n' <<<"$st")"; then log warn rollback "skema DB lebih baru dari rilis $TO (migrasi aditif). Kode lama tetap berjalan; verifikasi fungsi kritis setelah rollback."; fi
log info rollback "mulai: $CUR → $TO ($REASON)"
compose up -d --no-deps backend frontend
wait_ready "$TO" internal 180 || die "Rilis $TO tidak siap setelah rollback — eskalasi (runbook §7), pertimbangkan emergency-stop.sh on." rollback
compose exec -T nginx nginx -s reload >/dev/null 2>&1 || true
wait_ready "$TO" external 120 || log warn rollback "readiness eksternal belum terkonfirmasi"
echo "$TO" > "$STATE_DIR/current"; [[ -n "$CUR" ]] && echo "$CUR" > "$STATE_DIR/previous"
record_release rolled-back "$TO" "dari $CUR: $REASON"
log info rollback "SELESAI: $TO aktif. Catat di log insiden; jalankan preflight.sh."
