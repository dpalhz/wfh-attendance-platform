#!/usr/bin/env bash

# The MySQL image can source init scripts. Keep shell options inside this subshell.
(
  set -euo pipefail

  password=${MYSQL_APP_PASSWORD:?}
  escaped_password=${password//\'/\'\'}

  {
    # Treat backslashes literally and escape only single quotes in passwords.
    printf "SET SESSION sql_mode = 'NO_BACKSLASH_ESCAPES';\n"
    printf "CREATE USER IF NOT EXISTS 'mysql'@'%%' IDENTIFIED BY '%s';\n" "$escaped_password"
    for database in auth_db employee_db attendance_db storage_db; do
      printf 'CREATE DATABASE IF NOT EXISTS `%s` CHARACTER SET utf8mb4;\n' "$database"
      printf "GRANT SELECT, INSERT, UPDATE, DELETE ON \`%s\`.* TO 'mysql'@'%%';\n" "$database"
    done
  } | MYSQL_PWD="${MYSQL_ROOT_PASSWORD:?}" mysql --protocol=socket --user=root --binary-mode
)
