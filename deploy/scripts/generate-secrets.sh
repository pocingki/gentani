#!/usr/bin/env bash
# Membuat kunci STAGING baru (sekali). TIDAK PERNAH menimpa kunci yang ada: kunci hilang/tertimpa = data terenkripsi & backup tidak terbaca.
# Pemakaian (root):  deploy/scripts/generate-secrets.sh
# Keluaran: berkas di $IPIT_SECRETS_DIR (0440 root:<gid kontainer>), TANPA mencetak kunci. Sidik jari: deploy/scripts/keys-fingerprint.sh
. "$(dirname "$0")/lib.sh"
need openssl
[[ $EUID -eq 0 ]] || die "Jalankan sebagai root (berkas kunci dimiliki root, dapat dibaca grup kontainer)." perm
[[ -f "$COMPOSE_ENV" ]] || die "Isi $COMPOSE_ENV dahulu (IPIT_SECRETS_DIR)." config
IPIT_SECRETS_DIR="$(grep -E '^IPIT_SECRETS_DIR=' "$COMPOSE_ENV" | cut -d= -f2-)"
[[ -n "$IPIT_SECRETS_DIR" && "$IPIT_SECRETS_DIR" == /* ]] || die "IPIT_SECRETS_DIR harus path absolut." config
install -d -m 0750 -o root -g "$IPIT_UID" "$IPIT_SECRETS_DIR"
mk() { # mk <nama> <isi>
  local f="$IPIT_SECRETS_DIR/$1"
  if [[ -e "$f" ]]; then log info secret-exists "$1 sudah ada — TIDAK ditimpa."; return 0; fi
  ( umask 0277; printf '%s\n' "$2" > "$f" ); chown root:"$IPIT_UID" "$f"; chmod 0440 "$f"
  log info secret-created "$1 dibuat (0440 root:$IPIT_UID)."
}
KID="stg$(date -u +%Y%m)a"
mk nik_enc_key "$(openssl rand -base64 32)"
mk hmac_key "$(openssl rand -base64 32)"
mk data_enc_keys "$KID:$(openssl rand -base64 32)"
log info next "Catat sidik jari kunci di register kustodi (DEC-15): deploy/scripts/keys-fingerprint.sh setelah rilis pertama. Salin kunci ke lokasi kustodi TERPISAH dari backup (≥ 2 kustodian)."
