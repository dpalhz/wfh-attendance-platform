#!/usr/bin/env bash

set -euo pipefail
export LC_ALL=C
shopt -s nullglob

direction=${1:-}
service=${2:-}
services=(auth employee attendance storage)
version_pattern='^[0-9]{4}_[a-z0-9_]+$'

usage() {
  printf 'Usage: migrate.sh up [auth|employee|attendance|storage] or migrate.sh down <service>\n' >&2
  exit 1
}

if [[ $# -gt 2 || ( "$direction" != up && "$direction" != down ) ]]; then
  usage
fi

case "$service" in
  auth|employee|attendance|storage) services=("$service") ;;
  "") [[ "$direction" == up ]] || usage ;;
  *) usage ;;
esac

root_sql() {
  MYSQL_PWD="${MYSQL_ROOT_PASSWORD:?}" mysql --protocol=socket --user=root \
    --batch --skip-column-names --binary-mode "$@"
}

# Keep the named lock on its own connection while other sessions apply SQL files.
coproc MIGRATION_LOCK { root_sql --unbuffered; }
lock_reader=${MIGRATION_LOCK[0]}
lock_writer=${MIGRATION_LOCK[1]}
lock_pid=$MIGRATION_LOCK_PID

release_lock() {
  exec {lock_writer}>&-
  wait "$lock_pid" || true
}
trap release_lock EXIT

printf "SELECT GET_LOCK('attendance_schema_migrations', 15);\n" >&"$lock_writer"
if ! IFS= read -r -t 20 lock_result <&"$lock_reader" || [[ "$lock_result" != 1 ]]; then
  printf 'Could not acquire the migration lock.\n' >&2
  exit 1
fi

checksum() {
  local digest
  digest=$(sha256sum < "$1")
  printf '%s\n' "${digest%% *}"
}

migrate_up() {
  local database=$1 directory=$2 migration version digest applied
  local migrations=("$directory"/*.up.sql)

  if [[ ${#migrations[@]} -eq 0 ]]; then
    printf 'No migrations found for %s.\n' "$database" >&2
    return 1
  fi

  for migration in "${migrations[@]}"; do
    version=${migration##*/}
    version=${version%.up.sql}
    if [[ ! "$version" =~ $version_pattern ]]; then
      printf 'Invalid migration version in %s.\n' "$migration" >&2
      return 1
    fi

    digest=$(checksum "$migration")
    applied=$(root_sql --database="$database" --execute="SELECT checksum FROM _schema_migrations WHERE version = '$version'")
    if [[ -n "$applied" ]]; then
      if [[ "$applied" != "$digest" ]]; then
        printf 'Applied migration %s/%s was changed.\n' "$database" "$version" >&2
        return 1
      fi
      printf '%s/%s already applied.\n' "$database" "$version"
      continue
    fi

    root_sql --database="$database" < "$migration"
    root_sql --database="$database" --execute="INSERT INTO _schema_migrations (version, checksum) VALUES ('$version', '$digest')"
    printf 'Applied %s/%s.\n' "$database" "$version"
  done
}

migrate_down() {
  local database=$1 directory=$2 version applied
  local latest

  latest=$(root_sql --database="$database" --execute="SELECT version, checksum FROM _schema_migrations ORDER BY version DESC LIMIT 1")
  if [[ -z "$latest" ]]; then
    printf 'No migration to roll back for %s.\n' "$database"
    return
  fi

  IFS=$'\t' read -r version applied <<< "$latest"
  if [[ ! "$version" =~ $version_pattern || ! -f "$directory/$version.up.sql" || ! -f "$directory/$version.down.sql" ]]; then
    printf 'Migration or rollback file missing for %s/%s.\n' "$database" "$version" >&2
    return 1
  fi
  if [[ "$(checksum "$directory/$version.up.sql")" != "$applied" ]]; then
    printf 'Applied migration %s/%s was changed.\n' "$database" "$version" >&2
    return 1
  fi

  root_sql --database="$database" < "$directory/$version.down.sql"
  root_sql --database="$database" --execute="DELETE FROM _schema_migrations WHERE version = '$version'"
  printf 'Rolled back %s/%s.\n' "$database" "$version"
}

for service in "${services[@]}"; do
  database="${service}_db"
  directory="/opt/mysql/migrations/$service"

  root_sql --database="$database" <<'SQL'
CREATE TABLE IF NOT EXISTS _schema_migrations (
  version VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  checksum CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  applied_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)
) ENGINE=InnoDB;
SQL

  if [[ "$direction" == up ]]; then
    migrate_up "$database" "$directory"
  else
    migrate_down "$database" "$directory"
  fi
done
