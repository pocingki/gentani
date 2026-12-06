#!/usr/bin/env bash
# PENGIRIM ALARM ke webhook (dipakai monitor.sh, unit systemd ipit-alert@, dan uji manual). Pemakaian (root):
#   deploy/scripts/alert.sh send <check> <ok|warn|critical> <detail>   # dengan dedup + cooldown; "ok" mengirim PULIH bila sebelumnya alarm
#   deploy/scripts/alert.sh test                                        # kirim alarm uji (tanpa cooldown) → buktikan kanal berfungsi
#   deploy/scripts/alert.sh status                                      # status pengiriman terakhir + alarm yang sedang aktif
# Konfigurasi (deploy/env/compose.env, root 0600 — JANGAN di-commit):
#   IPIT_ALERT_WEBHOOK_URL       URL webhook (rahasia; tidak pernah dicetak/ditulis ke log, dikirim ke curl lewat stdin bukan argv)
#   IPIT_ALERT_FORMAT            generic (bawaan: JSON + "text"/"content" — cocok Slack/Discord/Google Chat/n8n) | telegram
#   IPIT_ALERT_TELEGRAM_CHAT_ID  wajib bila format telegram (URL = https://api.telegram.org/bot<TOKEN>/sendMessage)
#   IPIT_ALERT_COOLDOWN_MIN      jeda kirim ulang alarm yang SAMA & masih aktif (bawaan 60 menit). Perubahan tingkat (warn→critical) selalu dikirim.
# Kegagalan kirim TIDAK menghentikan pemanggil (exit 0 untuk send); dicatat sebagai baris JSON event=alert-delivery.
. "$(dirname "$0")/lib.sh"
need curl
[[ "${IPIT_ALERT_SKIP_ENV:-0}" == 1 ]] || load_env
ALERT_DIR="$STATE_DIR/alerts"; mkdir -p "$ALERT_DIR"
COOLDOWN=$(( ${IPIT_ALERT_COOLDOWN_MIN:-60} * 60 ))
HOSTN="$(hostname -f 2>/dev/null || hostname)"

_key() { local k="${1//[^A-Za-z0-9._-]/_}"; printf '%s' "${k:0:120}"; }
_payload() { # _payload <check> <sev> <detail> <kind: alert|resolved|test>
  local tag text
  case "$4" in resolved) tag="PULIH";; test) tag="UJI";; *) tag="${2^^}";; esac
  text="[IPIT $tag] $HOSTN · $1: $3"
  if [[ "${IPIT_ALERT_FORMAT:-generic}" == telegram ]]; then
    printf '{"chat_id":%s,"text":%s,"disable_web_page_preview":true}' "$(_json_str "${IPIT_ALERT_TELEGRAM_CHAT_ID:-}")" "$(_json_str "$text")"
  else
    printf '{"text":%s,"content":%s,"service":"ipit-monitor","host":%s,"release":%s,"check":%s,"severity":%s,"kind":%s,"detail":%s,"ts":"%s"}' \
      "$(_json_str "$text")" "$(_json_str "$text")" "$(_json_str "$HOSTN")" "$(_json_str "${IPIT_RELEASE:-}")" "$(_json_str "$1")" "$(_json_str "$2")" "$(_json_str "$4")" "$(_json_str "$3")" "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  fi
}
# _deliver <check> <sev> <detail> <kind> → 0 terkirim (HTTP 2xx), 1 gagal, 2 tidak dikonfigurasi. Hasil dicatat (tanpa URL).
_deliver() {
  local code ok=false rc
  if [[ -z "${IPIT_ALERT_WEBHOOK_URL:-}" ]]; then log warn alert-delivery "IPIT_ALERT_WEBHOOK_URL kosong: alarm $1 ($2) hanya tercatat di journal"; return 2; fi
  if [[ "${IPIT_ALERT_FORMAT:-generic}" == telegram && -z "${IPIT_ALERT_TELEGRAM_CHAT_ID:-}" ]]; then log error alert-delivery "format telegram tanpa IPIT_ALERT_TELEGRAM_CHAT_ID"; return 1; fi
  # URL lewat konfigurasi curl di stdin (-K -): tidak terlihat di `ps`/argv, tidak masuk log.
  local u="${IPIT_ALERT_WEBHOOK_URL//\\/\\\\}"; u="${u//\"/\\\"}"
  code="$(printf 'url = "%s"\n' "$u" | curl -sS -o /dev/null -w '%{http_code}' --max-time 10 --retry 2 --retry-delay 2 \
    -H 'Content-Type: application/json' --data-binary "$(_payload "$@")" -K - 2>/dev/null || true)"
  [[ "$code" =~ ^2[0-9][0-9]$ ]] && ok=true
  printf '{"ts":"%s","check":%s,"severity":%s,"kind":%s,"httpCode":"%s","delivered":%s}\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$(_json_str "$1")" "$(_json_str "$2")" "$(_json_str "$4")" "${code:-000}" "$ok" > "$ALERT_DIR/last-delivery.json"
  if [[ "$ok" == true ]]; then log info alert-delivery "terkirim: $1 ($2/$4) HTTP $code"; rc=0; else log error alert-delivery "GAGAL kirim: $1 ($2/$4) HTTP ${code:-000}"; rc=1; fi
  return "$rc"
}

cmd_send() { # dedup: kirim bila baru / tingkat berubah / cooldown lewat; "ok" setelah alarm → PULIH
  local check="$1" sev="$2" detail="${3:-}" f prev_sev="" prev_ts=0 now
  [[ "$sev" =~ ^(ok|warn|critical)$ ]] || die "severity harus ok|warn|critical" usage 2
  f="$ALERT_DIR/$(_key "$check").state"; now=$(date +%s)
  [[ -f "$f" ]] && read -r prev_sev prev_ts < "$f" || true
  if [[ "$sev" == ok ]]; then
    [[ -n "$prev_sev" ]] || return 0
    # PULIH hanya dicatat/dihapus bila notifikasi PULIH terkirim atau webhook memang tidak dikonfigurasi
    local rc=0; _deliver "$check" ok "$detail" resolved || rc=$?
    (( rc == 1 )) || rm -f -- "$f"; return 0
  fi
  if [[ "$prev_sev" == "$sev" ]] && (( now - prev_ts < COOLDOWN )); then
    log info alert-suppressed "$check ($sev) masih aktif; kirim ulang setelah $(( (COOLDOWN - (now - prev_ts)) / 60 )) menit"; return 0
  fi
  local rc=0; _deliver "$check" "$sev" "$detail" alert || rc=$?
  # gagal kirim → status TIDAK diperbarui agar dicoba lagi pada pemeriksaan berikutnya; tak dikonfigurasi → tetap dicatat aktif (tanpa spam log)
  (( rc == 1 )) || printf '%s %s\n' "$sev" "$now" > "$f"
  return 0
}

case "${1:-}" in
  send) shift; [[ $# -ge 2 ]] || die "Pemakaian: alert.sh send <check> <ok|warn|critical> <detail>" usage 2; cmd_send "$@";;
  test) rc=0; _deliver "alert-test" warn "Alarm UJI dari $HOSTN — bila pesan ini diterima, kanal alarm IPIT berfungsi." test || rc=$?
        case $rc in 0) echo "OK: alarm uji terkirim.";; 2) die "IPIT_ALERT_WEBHOOK_URL belum diisi di $COMPOSE_ENV." config 2;; *) die "Alarm uji GAGAL terkirim (lihat baris alert-delivery di atas)." delivery 1;; esac;;
  status) cat "$ALERT_DIR/last-delivery.json" 2>/dev/null || echo '{"delivered":null,"detail":"belum ada pengiriman"}'
          for f in "$ALERT_DIR"/*.state; do [[ -e "$f" ]] && printf 'aktif: %s %s\n' "$(basename "$f" .state)" "$(cut -d' ' -f1 "$f")"; done; true;;
  *) die "Pemakaian: alert.sh send|test|status" usage 2;;
esac
