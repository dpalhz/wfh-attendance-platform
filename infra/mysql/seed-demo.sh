#!/usr/bin/env bash

set -euo pipefail

: "${MYSQL_APP_PASSWORD:?Set MYSQL_APP_PASSWORD first}"
: "${EMPLOYEE_EMAIL_ENCRYPTION_KEY:?Set EMPLOYEE_EMAIL_ENCRYPTION_KEY first}"
: "${EMPLOYEE_EMAIL_BLIND_INDEX_KEY:?Set EMPLOYEE_EMAIL_BLIND_INDEX_KEY first}"

DEMO_PASSWORD="${DEMO_PASSWORD:-Demo@123456}"
DEMO_DATE="${DEMO_DATE:-$(date -u +%F)}"

export EMPLOYEE_EMAIL_ENCRYPTION_KEY EMPLOYEE_EMAIL_BLIND_INDEX_KEY DEMO_PASSWORD DEMO_DATE

node "$(dirname "$0")/seed-demo.mjs" employee | docker compose exec -T -e MYSQL_PWD="$MYSQL_APP_PASSWORD" mysql mysql --user=mysql --database=employee_db

node "$(dirname "$0")/seed-demo.mjs" attendance | docker compose exec -T -e MYSQL_PWD="$MYSQL_APP_PASSWORD" mysql mysql --user=mysql --database=attendance_db

node "$(dirname "$0")/seed-demo.mjs" auth | docker compose exec -T -e MYSQL_PWD="$MYSQL_APP_PASSWORD" mysql mysql --user=mysql --database=auth_db

printf 'Demo data seeded for %s. Employee password: %s\n' "$DEMO_DATE" "$DEMO_PASSWORD"
