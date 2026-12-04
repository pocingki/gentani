#!/usr/bin/env bash
# EMERGENCY STOP (mode hanya-baca) staging. Pemakaian:
#   deploy/scripts/emergency-stop.sh on --reason "..."   |   off --reason "..."   |   status
# Menulis/menghapus berkas penanda di volume run/ (dibaca backend ≤ 2 dtk, tanpa restart) + catatan audit, lalu MEMVERIFIKASI lewat /ipit/ready.
. "$(dirname "$0")/lib.sh"
need docker; need curl; load_env
sub="${1:-status}"; shift || true
case "$sub" in
  status) ipit_cli emergency-stop status; curl -fsS --max-time 10 "https://$IPIT_API_DOMAIN/ipit/ready" | grep -o '"emergencyStop":[a-z]*' || true ;;
  on|off)
    [[ "${1:-}" == --reason && ${#2} -ge 5 ]] || die "Pemakaian: emergency-stop.sh $sub --reason \"alasan (min. 5 karakter)\"" usage 2
    ipit_cli emergency-stop "$sub" --reason "$2"
    want=$([[ "$sub" == on ]] && echo true || echo false)
    for _ in $(seq 1 10); do
      got="$(curl -fsS --max-time 5 "https://$IPIT_API_DOMAIN/ipit/ready" 2>/dev/null | grep -o '"emergencyStop":[a-z]*' | cut -d: -f2 || true)"
      if [[ "$got" == "$want" ]]; then log info emergency "terverifikasi lewat HTTPS: emergencyStop=$got"; exit 0; fi; sleep 1
    done
    die "emergencyStop belum terlihat $want lewat HTTPS dalam 10 dtk — periksa izin berkas $IPIT_DATA_ROOT/run (S-12)." emergency ;;
  *) die "Pemakaian: emergency-stop.sh on|off --reason ... | status" usage 2 ;;
esac
