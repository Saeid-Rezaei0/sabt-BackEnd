/**
 * پیکربندی اتصال PostgreSQL (مشترک بین sequelize-cli و برنامه)
 *
 * SSL/TLS:
 *   DB_SSL=true                       اتصال رمزنگاری‌شده
 *   DB_SSL_CA_FILE=/path/ca.pem       گواهی CA سرور دیتابیس (توصیه‌شده)
 *   DB_SSL_REJECT_UNAUTHORIZED=false  فقط در صورت اجبار (گواهی سرور بررسی نمی‌شود - ناامن)
 */
require("./env");
const fs = require("fs");

function ssl() {
  if (process.env.DB_SSL !== "true") return false;
  return {
    require: true,
    rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED !== "false",
    ca: process.env.DB_SSL_CA_FILE ? fs.readFileSync(process.env.DB_SSL_CA_FILE, "utf8") : undefined,
    minVersion: "TLSv1.2",
  };
}

const base = (pool) => ({
  username: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  host: process.env.DB_HOST || "localhost",
  port: parseInt(process.env.DB_PORT || 5432, 10),
  dialect: "postgres",
  logging: process.env.DB_LOGGING === "true" ? console.log : false,
  pool,
  dialectOptions: {
    ssl: ssl(),
    // جلوگیری از قفل شدن کوئری‌های طولانی (محدودیت مصرف منابع)
    statement_timeout: parseInt(process.env.DB_STATEMENT_TIMEOUT, 10) || 30000,
    idle_in_transaction_session_timeout: parseInt(process.env.DB_IDLE_TX_TIMEOUT, 10) || 60000,
    application_name: "sabt-asnad-api",
  },
  retry: {
    max: 3,
    match: [/SequelizeConnectionError/, /SequelizeConnectionAcquireTimeoutError/],
  },
});

const pool = {
  max: parseInt(process.env.DB_POOL_MAX, 10) || 10,
  min: parseInt(process.env.DB_POOL_MIN, 10) || 2,
  acquire: parseInt(process.env.DB_POOL_ACQUIRE, 10) || 30000,
  idle: parseInt(process.env.DB_POOL_IDLE, 10) || 10000,
};

module.exports = {
  development: base(pool),
  test: base(pool),
  production: base(pool),
};
