#!/usr/bin/env bash
# PREFLIGHT MODE PRODUKSI untuk staging. Pemakaian (root):
#   deploy/scripts/preflight.sh [--host-only]
# Host & konfigurasi: alat, env tanpa placeholder/rahasia, izin kunci, direktori, volume jangkar terpisah, NTP, validasi statis deploy/.
# Tanpa --host-only: juga `pilot-preflight --verify-files` di image rilis terpasang (FAIL teknis → exit 1; butir MANUAL dibuktikan terpisah).
. "$(dirname "$0")/lib.sh"
HOST_ONLY=0; [[ "${1:-}" == --host-only ]] && HOST_ONLY=1
FAIL=0; WARN=0
pass() { log info preflight "PASS $1"; }
fail() { log error preflight "FAIL $1"; FAIL=$((FAIL + 1)); }
warn() { log warn preflight "WARN $1"; WARN=$((WARN + 1)); }
for t in docker curl openssl jq sha256sum; do command -v "$t" >/dev/null 2>&1 && pass "alat: $t" || fail "alat tidak ada: $t"; done
docker compose version >/dev/null 2>&1 && pass "docker compose v2" || fail "docker compose v2 tidak ada"
load_env
# Env backend: wajib produksi, tanpa rahasia langsung
BE="$IPIT_BACKEND_ENV_FILE"
if [[ ! -f "$BE" ]]; then fail "$BE tidak ada"; else
  grep -Ev '^[[:space:]]*#' "$BE" | grep -Eq '(CONTOH|\.invalid)' && fail "$BE masih berisi placeholder" || pass "env backend tanpa placeholder"
  for k in NIK_ENC_KEY HMAC_KEY DATA_ENC_KEYS OPENAI_API_KEY SEED_ADMIN_PASSWORD SEED_DEMO_PASSWORD; do
    grep -Eq "^${k}=.+" "$BE" && fail "$BE berisi nilai rahasia langsung: $k (pakai Docker secrets / *_FILE)" || true; done
  ev() { grep -E "^$1=" "$BE" | tail -1 | cut -d= -f2-; }
  [[ "$(ev NODE_ENV)" == production ]] && pass "NODE_ENV=production" || fail "NODE_ENV harus production"
  [[ "$(ev AI_PROVIDER)" == none ]] && pass "AI_PROVIDER=none" || fail "AI_PROVIDER harus none sampai validasi live AI lulus"
  [[ "$(ev MFA_REQUIRED)" != false ]] && pass "MFA wajib" || fail "MFA_REQUIRED=false"
  ps="$(ev PILOT_SIGNOFFS_REQUIRED)"; [[ -z "$ps" || "$ps" -ge 2 ]] 2>/dev/null && pass "PILOT_SIGNOFFS_REQUIRED=${ps:-2 (bawaan)}" || fail "PILOT_SIGNOFFS_REQUIRED harus ≥ 2 (server menolak start)"
  grep -Eq '^GOVERNANCE_(REQUIRED_APPROVALS|MFA_REQUIRED)=' "$BE" && warn "$BE masih memuat GOVERNANCE_* (tidak dibaca lagi sejak migrasi 016) — ganti ke MFA_REQUIRED / PILOT_SIGNOFFS_REQUIRED (runbook §12)" || true
  [[ "$(ev TRUST_PROXY)" == true ]] && pass "TRUST_PROXY=true (di balik nginx)" || warn "TRUST_PROXY bukan true: pembatas laju menghitung IP nginx"
  [[ "$(ev CORS_ORIGINS)" == "https://$IPIT_APP_DOMAIN" ]] && pass "CORS_ORIGINS = https://$IPIT_APP_DOMAIN" || fail "CORS_ORIGINS harus tepat https://$IPIT_APP_DOMAIN"
  [[ "$(ev VOLUME_ENCRYPTION_ATTESTED)" == true ]] && pass "atestasi enkripsi volume (bukti S-04 wajib dilampirkan)" || fail "VOLUME_ENCRYPTION_ATTESTED bukan true — buktikan S-04 dahulu (server menolak start)"
  m="$(stat -c %a "$BE")"; [[ "${m: -1}" == 0 ]] && pass "izin $BE = $m" || fail "$BE dapat dibaca semua user ($m)"
fi
# Kunci: ada, tidak kosong, format benar, tidak world-readable, dapat dibaca uid kontainer
for f in nik_enc_key hmac_key data_enc_keys; do
  p="$IPIT_SECRETS_DIR/$f"
  if [[ ! -s "$p" ]]; then fail "kunci $p tidak ada/kosong (generate-secrets.sh)"; continue; fi
  m="$(stat -c %a "$p")"; [[ "${m: -1}" == 0 ]] && pass "izin $f = $m" || fail "$p dapat dibaca semua user ($m)"
  g="$(stat -c %g "$p")"; [[ "$g" == "$IPIT_UID" || "$(stat -c %u "$p")" == "$IPIT_UID" ]] && pass "$f dapat dibaca uid/gid $IPIT_UID" || fail "$p tidak dapat dibaca kontainer (uid/gid $IPIT_UID)"
  if [[ "$f" == data_enc_keys ]]; then grep -Eq '^[A-Za-z0-9_-]{1,32}:[A-Za-z0-9+/]{43}=$' <(tr ',' '\n' < "$p" | tr -d ' ') && pass "format data_enc_keys" || fail "format data_enc_keys (kid:base64-32-byte[,..])"
  else [[ "$(tr -d '\n' < "$p" | base64 -d 2>/dev/null | wc -c)" -ge 32 ]] && pass "format $f" || fail "$f bukan base64 ≥ 32 byte"; fi
done
# Direktori & pemisahan volume
for d in "$IPIT_DATA_ROOT" "$IPIT_BACKUP_ROOT" "$IPIT_ANCHOR_DIR" "$IPIT_ANCHOR_MIRROR_DIR" "$IPIT_ACME_WEBROOT"; do [[ -d "$d" ]] && pass "direktori $d" || fail "direktori $d tidak ada"; done
for d in "$IPIT_DATA_ROOT/data" "$IPIT_DATA_ROOT/files" "$IPIT_DATA_ROOT/run" "$IPIT_BACKUP_ROOT" "$IPIT_ANCHOR_DIR" "$IPIT_ANCHOR_MIRROR_DIR"; do
  [[ -d "$d" && "$(stat -c %u "$d")" == "$IPIT_UID" ]] && pass "$d milik uid $IPIT_UID" || fail "$d harus ada & milik uid $IPIT_UID (chown $IPIT_UID:$IPIT_UID)"; done
dev() { stat -c %d "$1" 2>/dev/null || echo x; }
[[ "$(dev "$IPIT_ANCHOR_DIR")" != "$(dev "$IPIT_DATA_ROOT")" ]] && pass "jangkar di filesystem berbeda dari data" || warn "jangkar & data di filesystem yang SAMA (tidak tahan kehilangan disk)"
[[ "$(dev "$IPIT_ANCHOR_MIRROR_DIR")" != "$(dev "$IPIT_ANCHOR_DIR")" ]] && pass "cermin jangkar di filesystem berbeda" || warn "cermin jangkar di filesystem yang sama dengan jangkar"
[[ -n "${IPIT_BACKUP_REMOTE:-}" ]] && pass "salinan backup luar host dikonfigurasi" || warn "IPIT_BACKUP_REMOTE kosong: tidak ada salinan backup di host lain"
lsblk -no TYPE "$(df -P "$IPIT_DATA_ROOT" | awk 'NR==2{print $1}')" 2>/dev/null | grep -q crypt && pass "volume data di atas perangkat crypt (LUKS)" || warn "tidak terdeteksi LUKS di bawah $IPIT_DATA_ROOT (enkripsi disk penyedia? lampirkan bukti S-04)"
[[ "$(timedatectl show -p NTPSynchronized --value 2>/dev/null)" == yes ]] && pass "jam tersinkron NTP" || warn "NTP tidak terkonfirmasi (TOTP, audit, TTL bergantung pada jam)"
# Validasi statis berkas deploy/ + compose
if command -v node >/dev/null 2>&1; then node "$DEPLOY_DIR/validate-deploy.mjs" >/dev/null && pass "validate-deploy.mjs" || fail "validate-deploy.mjs (jalankan langsung untuk detail)"; else warn "node tidak ada di host: validate-deploy.mjs dilewati (dijalankan di CI/mesin operator)"; fi
IPIT_RELEASE="${IPIT_RELEASE:-preflight}" compose config -q && pass "docker compose config" || fail "docker compose config tidak valid"
# Preflight aplikasi mode produksi (image terpasang)
if (( ! HOST_ONLY )); then
  if [[ -z "${IPIT_RELEASE:-}" ]]; then fail "belum ada rilis terpasang untuk pilot-preflight"
  else
    out="$(ipit_cli pilot-preflight --verify-files --json || true)"
    tf="$(jq -r '[.checks[] | select(.category == "technical" and .status == "FAIL") | .id] | join(",")' <<<"$out" 2>/dev/null || echo PARSE-ERROR)"
    [[ -z "$tf" ]] && pass "pilot-preflight: tanpa FAIL teknis (ready=$(jq -r .ready <<<"$out"))" || fail "pilot-preflight FAIL teknis: $tf"
    ipit_cli migrate --status >/dev/null && pass "tanpa migrasi tertunda" || fail "ada migrasi tertunda"
  fi
fi
log info preflight "ringkasan: FAIL=$FAIL WARN=$WARN"
(( FAIL == 0 ))
