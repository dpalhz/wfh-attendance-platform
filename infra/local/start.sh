#!/usr/bin/env bash
# Starts the app with the local .env and secrets.
#   start.sh         gateway, the four gRPC services and the web app
#   start.sh backend gateway and the four gRPC services only
set -euo pipefail
mode=${1:-all}
[[ "$mode" == all || "$mode" == backend ]] || {
  printf 'Usage: %s [all|backend]\n' "$0" >&2
  exit 2
}
cd "$(dirname "$0")/../.."

[[ -f .env && -f .secrets/auth-jwt.pem ]] || {
  printf 'Run pnpm setup:local first.\n' >&2
  exit 1
}

set -a
. ./.env
set +a
export MYSQL_HOST=127.0.0.1
export MYSQL_PORT="${MYSQL_HOST_PORT:-3306}"
export AUTH_JWT_PRIVATE_KEY_FILE="${AUTH_JWT_PRIVATE_KEY_FILE:-$PWD/.secrets/auth-jwt.pem}"
export INTERNAL_GRPC_TLS_DIR="${INTERNAL_GRPC_TLS_DIR:-$PWD/.secrets/grpc}"
export INTERNAL_IDENTITY_PRIVATE_KEY_FILE="${INTERNAL_IDENTITY_PRIVATE_KEY_FILE:-$PWD/.secrets/grpc/identity-signing.key}"
export INTERNAL_IDENTITY_PUBLIC_KEY_FILE="${INTERNAL_IDENTITY_PUBLIC_KEY_FILE:-$PWD/.secrets/grpc/identity-signing.pub}"

# Local certificates last 30 days: renew the generated set when any expires within a day.
if [[ "$INTERNAL_GRPC_TLS_DIR" == "$PWD/.secrets/grpc" ]]; then
  for name in ca gateway auth employee attendance storage; do
    if ! openssl x509 -checkend 86400 -noout -in ".secrets/grpc/$name.crt" >/dev/null 2>&1; then
      printf 'Renewing the local gRPC certificates.\n'
      rm -rf .secrets/grpc
      bash infra/grpc/generate-local-credentials.sh .secrets/grpc >/dev/null 2>&1
      break
    fi
  done
fi

if docker info >/dev/null 2>&1; then
  docker compose -f compose.yaml -f compose.local.yaml up -d --wait mysql minio >/dev/null
else
  printf 'Docker is not running: start it so MySQL and MinIO are available.\n' >&2
  exit 1
fi

if [[ "$mode" == backend ]]; then
  exec pnpm start:backend
fi
printf 'Starting the backend and the web app. Open http://127.0.0.1:5173 once both are up.\n'
exec pnpm exec turbo run start dev
