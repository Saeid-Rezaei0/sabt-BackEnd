#!/bin/sh
set -e

echo "⏳ Running database migrations..."
node node_modules/.bin/sequelize db:migrate --env "${NODE_ENV:-development}"

echo "👤 Ensuring admin user..."
node scripts/create-admin.js

echo "🔐 Applying least-privilege database role..."
node scripts/db-roles.js

echo "🚀 Starting server..."
if [ -n "$DB_APP_USER" ] && [ -n "$DB_APP_PASSWORD" ]; then
  # برنامه با نقش محدود اجرا می‌شود؛ رمز مالک دیتابیس و رمز اولیه مدیر به فرایند سرور داده نمی‌شود
  exec env -u ADMIN_PASSWORD -u DB_PASSWORD_FILE DB_USER="$DB_APP_USER" DB_PASSWORD="$DB_APP_PASSWORD" node server.js
fi
exec env -u ADMIN_PASSWORD node server.js
