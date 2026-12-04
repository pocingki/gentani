#!/usr/bin/env bash
# Sertifikat TLS staging. Pemakaian:
#   deploy/scripts/tls.sh issue    # pertama kali: sertifikat sementara → nginx start → Let's Encrypt (HTTP-01 webroot) → reload
#   deploy/scripts/tls.sh renew    # harian (systemd timer ipit-tls-renew)
#   deploy/scripts/tls.sh status   # masa berlaku sertifikat yang DILAYANI (lewat jaringan)
# Bila IPIT_TLS_EMAIL kosong: sertifikat disediakan operator sendiri di $IPIT_TLS_DIR/live/<domain>/{fullchain,privkey}.pem.
. "$(dirname "$0")/lib.sh"
need docker; need openssl; load_env
cmd="${1:-status}"
live() { echo "$IPIT_TLS_DIR/live/$1"; }
self_signed() { # sertifikat sementara 1 hari HANYA agar nginx dapat start untuk menjawab challenge ACME
  local d; d="$(live "$1")"; mkdir -p "$d"
  openssl req -x509 -nodes -newkey rsa:2048 -days 1 -subj "/CN=$1" -keyout "$d/privkey.pem" -out "$d/fullchain.pem" >/dev/null 2>&1
  touch "$d/.ipit-temporary"
}
case "$cmd" in
  issue)
    mkdir -p "$IPIT_ACME_WEBROOT"
    for dom in "$IPIT_APP_DOMAIN" "$IPIT_API_DOMAIN"; do [[ -s "$(live "$dom")/fullchain.pem" ]] || { log info tls "sertifikat sementara untuk $dom"; self_signed "$dom"; }; done
    [[ -n "${IPIT_RELEASE:-}" ]] || die "Belum ada rilis. Jalankan deploy.sh (ia memanggil tls.sh issue pada deploy pertama)." state
    compose up -d nginx   # nginx butuh backend & frontend hidup (nama upstream di-resolve saat start)
    # tunggu nginx benar-benar melayani dengan sertifikat sementara SEBELUM berkasnya dihapus (bila tidak: nginx gagal start → challenge ACME "connection refused")
    ok=0; for _ in $(seq 1 30); do compose exec -T nginx wget -q -O /dev/null http://127.0.0.1/nginx-health 2>/dev/null && { ok=1; break; }; sleep 2; done
    (( ok )) || die "nginx tidak siap melayani (lihat: docker compose logs nginx)." tls
    if [[ -z "${IPIT_TLS_EMAIL:-}" ]]; then
      for dom in "$IPIT_APP_DOMAIN" "$IPIT_API_DOMAIN"; do [[ ! -e "$(live "$dom")/.ipit-temporary" ]] || die "IPIT_TLS_EMAIL kosong dan sertifikat $dom masih sementara. Pasang sertifikat dari CA Anda di $(live "$dom")/." tls; done
      exit 0
    fi
    for dom in "$IPIT_APP_DOMAIN" "$IPIT_API_DOMAIN"; do
      if [[ -e "$(live "$dom")/.ipit-temporary" ]]; then
        rm -rf "$(live "$dom")" "$IPIT_TLS_DIR/archive/$dom" "$IPIT_TLS_DIR/renewal/$dom.conf"   # nginx tetap memakai salinan di memori sampai reload
        compose --profile tls run --rm certbot certonly --webroot -w /var/www/acme -d "$dom" --email "$IPIT_TLS_EMAIL" --agree-tos --no-eff-email --non-interactive \
          || die "Penerbitan sertifikat $dom gagal. Periksa DNS (A/AAAA → server ini) dan port 80 terbuka." tls
      fi
    done
    compose exec -T nginx nginx -t && compose exec -T nginx nginx -s reload
    log info tls "sertifikat diterbitkan & nginx dimuat ulang" ;;
  renew)
    [[ -n "${IPIT_TLS_EMAIL:-}" ]] || { log info tls "IPIT_TLS_EMAIL kosong: pembaruan dikelola operator."; exit 0; }
    compose --profile tls run --rm certbot renew --webroot -w /var/www/acme --quiet
    compose exec -T nginx nginx -t && compose exec -T nginx nginx -s reload ;;
  status)
    for dom in "$IPIT_APP_DOMAIN" "$IPIT_API_DOMAIN"; do
      end="$(echo | openssl s_client -connect "$dom:443" -servername "$dom" 2>/dev/null | openssl x509 -noout -enddate -issuer 2>/dev/null || true)"
      [[ -n "$end" ]] || { log error tls "$dom: tidak dapat membaca sertifikat lewat jaringan"; continue; }
      printf '%s\n%s\n' "$dom" "$end"
    done ;;
  *) die "Pemakaian: tls.sh issue|renew|status" usage 2 ;;
esac
