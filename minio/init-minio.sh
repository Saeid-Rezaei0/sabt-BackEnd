#!/bin/sh
set -eu

if [ "${NODE_ENV:-development}" = production ]; then
  if [ "${MINIO_ROOT_USER}" = sabt-minio-admin ] || [ "${MINIO_ROOT_PASSWORD}" = minio-root-change-in-production ]; then
    echo 'Set non-default MinIO root credentials for production'
    exit 1
  fi
  if [ "${MINIO_ACCESS_KEY}" = sabt-app ] || [ "${MINIO_SECRET_KEY}" = sabt-app-secret-change-in-production ]; then
    echo 'Set non-default MinIO application credentials for production'
    exit 1
  fi
fi

attempt=0
until mc alias set local http://minio:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null 2>&1; do
  attempt=$((attempt + 1))
  if [ "$attempt" -ge 60 ]; then
    echo 'MinIO did not become ready'
    exit 1
  fi
  sleep 2
done

mc mb --ignore-existing local/sabt-files
if ! mc admin policy info local sabt-files-policy >/dev/null 2>&1; then
  mc admin policy create local sabt-files-policy /policy.json
fi
if ! mc admin user info local "$MINIO_ACCESS_KEY" >/dev/null 2>&1; then
  mc admin user add local "$MINIO_ACCESS_KEY" "$MINIO_SECRET_KEY"
fi
mc admin policy attach local sabt-files-policy --user "$MINIO_ACCESS_KEY"
