#!/usr/bin/env bash
# PEMANTAUAN DASAR staging (systemd timer ipit-monitor tiap 5 menit; --deep tiap jam). Satu baris JSON per pemeriksaan ke journald;
# alarm (severity warn/critical) juga dikirim ke IPIT_ALERT_WEBHOOK_URL bila diisi. Exit 0 = semua OK, 1 = ada warn, 2 = ada critical.
#   deploy/scripts/monitor.sh [--deep]
. "$(dirname "$0")/lib.sh"
need docker; need curl; need jq
DEEP=0; [[ "${1:-}" == --deep ]] && DEEP=1
load_env
HOST="$(hostname -f 2>/dev/null || hostname)"; WORST=0
emit() { # emit <check> <ok|warn|critical> <detail>
  local sev="$2" line
  line="$(jq -cn --arg ts "$(date -u +%Y-%m-%dT%H:%M:%SZ)" --arg host "$HOST" --arg check "$1" --arg sev "$sev" --arg detail "$3" --arg rel "${IPIT_RELEASE:-}" \
    '{ts:$ts,service:"ipit-monitor",host:$host,release:$rel,check:$check,severity:$sev,detail:$detail}')"
  echo "$line"
  case "$sev" in warn) (( WORST < 1 )) && WORST=1;; critical) WORST=2;; esac
  if [[ "$sev" != ok && -n "${IPIT_ALERT_WEBHOOK_URL:-}" ]]; then curl -fsS --max-time 10 -H 'Content-Type: application/json' --data "$line" "$IPIT_ALERT_WEBHOOK_URL" >/dev/null 2>&1 || echo '{"service":"ipit-monitor","check":"webhook","severity":"warn","detail":"gagal mengirim alarm"}'; fi
}
# 1. Readiness API lewat HTTPS publik (DNS + TLS + nginx + backend)
body="$(curl -fsS --max-time 10 "https://$IPIT_API_DOMAIN/ipit/ready" 2>/dev/null || true)"
if [[ -z "$body" ]]; then emit api-ready critical "https://$IPIT_API_DOMAIN/ipit/ready tidak menjawab/503"
else
  [[ "$(jq -r .ready <<<"$body")" == true ]] && emit api-ready ok "release=$(jq -r .release <<<"$body")" || emit api-ready critical "checks=$(jq -c .checks <<<"$body")"
  [[ "$(jq -r .release <<<"$body")" == "${IPIT_RELEASE:-?}" ]] || emit release-drift warn "berjalan $(jq -r .release <<<"$body"), tercatat ${IPIT_RELEASE:-?}"
  [[ "$(jq -r .emergencyStop <<<"$body")" == false ]] && emit emergency-stop ok "nonaktif" || emit emergency-stop warn "EMERGENCY STOP AKTIF — pastikan ada insiden terdaftar"
fi
# 2. Frontend
code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 "https://$IPIT_APP_DOMAIN/ipit/login" || echo 000)"
[[ "$code" == 200 ]] && emit app ok "HTTP 200" || emit app critical "halaman login HTTP $code"
# 3. Sertifikat TLS (sisa hari)
for dom in "$IPIT_APP_DOMAIN" "$IPIT_API_DOMAIN"; do
  end="$(echo | openssl s_client -connect "$dom:443" -servername "$dom" 2>/dev/null | openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2 || true)"
  if [[ -z "$end" ]]; then emit "tls:$dom" critical "sertifikat tidak terbaca"; continue; fi
  days=$(( ( $(date -d "$end" +%s) - $(date +%s) ) / 86400 ))
  (( days >= 21 )) && emit "tls:$dom" ok "$days hari" || emit "tls:$dom" "$( (( days < 7 )) && echo critical || echo warn)" "sertifikat habis dalam $days hari"
done
# 4. Kesehatan kontainer
for svc in backend frontend nginx; do
  st="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$(compose ps -q "$svc" 2>/dev/null | head -1)" 2>/dev/null || echo missing)"
  [[ "$st" == healthy || "$st" == running ]] && emit "container:$svc" ok "$st" || emit "container:$svc" critical "$st"
done
# 5. Disk (data, backup, jangkar)
for p in "$IPIT_DATA_ROOT" "$IPIT_BACKUP_ROOT" "$IPIT_ANCHOR_DIR"; do
  use="$(df -P "$p" 2>/dev/null | awk 'NR==2{gsub("%","",$5); print $5}')"
  [[ -z "$use" ]] && { emit "disk:$p" critical "tidak terbaca"; continue; }
  (( use < 80 )) && emit "disk:$p" ok "${use}%" || emit "disk:$p" "$( (( use >= 90 )) && echo critical || echo warn)" "${use}% terpakai"
done
# 6. Umur backup terbaru yang lolos (target RPO: ≤ 26 jam untuk backup harian)
last="$(find "$IPIT_BACKUP_ROOT" -mindepth 2 -maxdepth 2 -name backup.meta.json -printf '%T@ %h\n' 2>/dev/null | sort -nr | head -1)"
if [[ -z "$last" ]]; then emit backup-age critical "belum ada backup terverifikasi"
else age_h=$(( ( $(date +%s) - ${last%%.*} ) / 3600 )); (( age_h <= 26 )) && emit backup-age ok "${age_h} jam ($(basename "${last#* }"))" || emit backup-age critical "backup terakhir ${age_h} jam lalu"; fi
# 7. Galat server 5 menit terakhir (log JSON backend)
errs="$(compose logs --no-log-prefix --since 5m backend 2>/dev/null | grep -c '"level":"error"' || true)"
(( errs == 0 )) && emit server-errors ok "0 dalam 5 menit" || emit server-errors "$( (( errs >= 20 )) && echo critical || echo warn)" "$errs baris error dalam 5 menit (lihat: compose logs backend)"
# 8. --deep: verifikasi jangkar audit (rantai + cermin + basi) dan integritas cepat
if (( DEEP )); then
  ipit_cli verify-anchor >/dev/null 2>&1 && emit audit-anchor ok "verify-anchor lulus" || emit audit-anchor critical "verify-anchor GAGAL (rantai audit/jangkar/cermin) — SOP-12"
fi
exit "$WORST"
