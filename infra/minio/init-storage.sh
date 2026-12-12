#!/bin/sh

set -eu

if [ "$MINIO_ROOT_USER" = "$STORAGE_S3_ACCESS_KEY" ]; then
  printf 'Set distinct MinIO root and Storage Service access keys.\n' >&2
  exit 1
fi

mc alias set local http://minio:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null
mc mb --ignore-existing local/wfh-attendance
mc anonymous set none local/wfh-attendance

mc admin policy create local wfh-storage /opt/wfh/storage-policy.json
mc admin user add local "$STORAGE_S3_ACCESS_KEY" "$STORAGE_S3_SECRET_KEY"

if ! output=$(mc admin policy attach local wfh-storage --user "$STORAGE_S3_ACCESS_KEY" 2>&1); then
  case "$output" in
    *"Specified policy update has no net effect"*) ;;
    *) printf '%s\n' "$output" >&2; exit 1 ;;
  esac
fi
