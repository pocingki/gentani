#!/usr/bin/env bash
# Sidik jari kunci (BUKAN kunci) — untuk register kustodi dan pencocokan host restore. Pemakaian: deploy/scripts/keys-fingerprint.sh
. "$(dirname "$0")/lib.sh"
need docker; load_env
ipit_cli keys-fingerprint
