#!/usr/bin/env bash

set -euo pipefail

username=${1:-admin}
argon2id_pattern='^\$argon2id\$v=19\$m=[0-9]+,t=[0-9]+,p=[0-9]+\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$'

if [[ ! "$username" =~ ^[A-Za-z0-9._@-]{1,100}$ ]]; then
  printf 'Use 1–100 ASCII letters, numbers, or ._@- for the admin username.\n' >&2
  exit 1
fi

if ! IFS= read -r password_hash || [[ ! "$password_hash" =~ $argon2id_pattern ]]; then
  printf 'Pass an Argon2id PHC password hash followed by a newline on standard input.\n' >&2
  exit 1
fi

auth_sql() {
  MYSQL_PWD="${MYSQL_APP_PASSWORD:?}" mysql --protocol=TCP --host=127.0.0.1 \
    --user=mysql --database=auth_db --batch --skip-column-names "$@"
}

users_table=$(auth_sql --execute="SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'users'")
if [[ "$users_table" != 1 ]]; then
  printf 'Apply the DX-04 Auth migration before seeding the admin.\n' >&2
  exit 1
fi

result=$(auth_sql <<SQL
INSERT INTO users (
  id, username, password_hash, role, status, must_change_password,
  session_version, created_at, updated_at
) VALUES (
  UUID(), '$username', '$password_hash', 'ADMIN', 'ACTIVE', 0,
  1, UTC_TIMESTAMP(6), UTC_TIMESTAMP(6)
)
ON DUPLICATE KEY UPDATE id = id;

SELECT role = 'ADMIN' AND status = 'ACTIVE' AND deleted_at IS NULL
FROM users WHERE username = '$username';
SQL
)

if [[ "$result" != 1 ]]; then
  printf 'Username already belongs to an account that is not an active admin.\n' >&2
  exit 1
fi

printf 'Bootstrap admin is present.\n'
