#!/usr/bin/env bash
# One-time local setup: dependencies, secrets, MySQL and MinIO, migrations and the admin account.
# Safe to rerun: existing secrets, .env, data and admin password are kept.
set -euo pipefail
cd "$(dirname "$0")/../.."

step() { printf '\n\033[1m==> %s\033[0m\n' "$*"; }
fail() { printf 'Setup stopped: %s\n' "$*" >&2; exit 1; }

step "Checking tools"
for tool in node pnpm docker openssl; do
  command -v "$tool" >/dev/null || fail "install $tool first (see README, Local setup)."
done
docker compose version >/dev/null 2>&1 || fail "install Docker Compose v2."
docker info >/dev/null 2>&1 || fail "start Docker, then run this again."

step "Installing dependencies"
pnpm install --frozen-lockfile

step "Generating local secrets in .secrets/ and .env"
(
  umask 077
  mkdir -p .secrets
  if [[ ! -f .secrets/auth-jwt.pem ]]; then
    openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 \
      -out .secrets/auth-jwt.pem 2>/dev/null
  fi
  bash infra/grpc/generate-local-credentials.sh .secrets/grpc >/dev/null 2>&1
  if [[ ! -f .env ]]; then
    while IFS= read -r line; do
      case "$line" in
        EMPLOYEE_EMAIL_*_KEY=) printf '%s%s\n' "$line" "$(openssl rand -hex 32)" ;;
        *_PASSWORD=|*_SECRET_KEY=) printf '%s%s\n' "$line" "$(openssl rand -hex 24)" ;;
        *) printf '%s\n' "$line" ;;
      esac
    done < .env.example > .env
    printf 'Created .env with generated passwords and keys.\n'
  else
    printf 'Kept the existing .env.\n'
  fi
)

set -a
. ./.env
set +a
compose=(docker compose -f compose.yaml -f compose.local.yaml)

step "Starting MySQL and MinIO"
"${compose[@]}" up -d --build --wait mysql minio
"${compose[@]}" run --rm minio-init

step "Applying migrations"
pnpm db:migrate

step "Checking the admin account"
admin_count=$("${compose[@]}" exec -T mysql bash -c \
  'MYSQL_PWD="$MYSQL_APP_PASSWORD" mysql --protocol=TCP --host=127.0.0.1 --user=mysql \
     --database=auth_db --batch --skip-column-names \
     --execute="SELECT COUNT(*) FROM users WHERE username = '\''admin'\''"')
if [[ "$admin_count" == 1 ]]; then
  printf 'The admin account already exists; its password is unchanged.\n'
else
  admin_password=${WFH_ADMIN_PASSWORD:-}
  if [[ -z "$admin_password" && -t 0 ]]; then
    while :; do
      printf 'Choose the admin password (12-128 characters): '
      IFS= read -rs admin_password
      printf '\n'
      (( ${#admin_password} >= 12 && ${#admin_password} <= 128 )) && break
      printf 'Use 12 to 128 characters.\n'
    done
  fi
  if [[ -z "$admin_password" ]]; then
    printf 'No terminal to ask for a password. Rerun in a terminal, or set WFH_ADMIN_PASSWORD.\n'
  else
    printf '%s' "$admin_password" |
      node -e 'const { readFileSync } = require("node:fs");
        const { hash } = require("./apps/auth-service/node_modules/@node-rs/argon2");
        hash(readFileSync(0, "utf8")).then(console.log).catch(() => {
          console.error("Could not hash the admin password.");
          process.exitCode = 1;
        });' |
      "${compose[@]}" exec -T mysql bash /opt/mysql/seed-admin.sh admin
  fi
  unset admin_password
fi

step "Done"
printf 'Start the backend:  pnpm start:local\nStart the web app:  pnpm dev   (in a second terminal)\nThen open http://127.0.0.1:5173 and sign in as admin.\n'
