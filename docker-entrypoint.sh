#!/bin/sh
set -e

echo "⏳ Running database migrations..."
npx sequelize-cli db:migrate --env "${NODE_ENV:-development}"

echo "👤 Ensuring admin user..."
node scripts/create-admin.js

echo "🚀 Starting server..."
exec node server.js
