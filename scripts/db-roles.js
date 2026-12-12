/**
 * اصل حداقل دسترسی در دیتابیس
 *
 * با حساب مالک دیتابیس (DB_USER) اجرا می‌شود و یک نقش محدود برای برنامه می‌سازد:
 *   - فقط SELECT / INSERT / UPDATE / DELETE روی جداول (بدون CREATE / ALTER / DROP / TRUNCATE)
 *   - روی Log ها (ExchangeLog, RequestEvent, SecurityEvent) و Payment فقط SELECT / INSERT
 *   - بدون دسترسی به SequelizeMeta
 * migration ها با حساب مالک و خود برنامه با این نقش اجرا می‌شوند (docker-entrypoint.sh).
 *
 * متغیرها: DB_APP_USER, DB_APP_PASSWORD (در صورت نبود، کاری انجام نمی‌شود)
 */
require("../config/env");
const { Client } = require("pg");
const cfg = require("../config/config")[process.env.NODE_ENV] || require("../config/config").development;

const APPEND_ONLY = ["ExchangeLog", "RequestEvent", "SecurityEvent", "Payment"];

async function main() {
  const appUser = process.env.DB_APP_USER;
  const appPass = process.env.DB_APP_PASSWORD;
  if (!appUser || !appPass) {
    console.log("ℹ️  DB_APP_USER / DB_APP_PASSWORD تنظیم نشده؛ برنامه با حساب مالک دیتابیس اجرا می‌شود");
    return;
  }
  if (!/^[a-z_][a-z0-9_]{2,40}$/.test(appUser)) throw new Error("DB_APP_USER نامعتبر است");
  if (appUser === cfg.username) throw new Error("DB_APP_USER نباید با مالک دیتابیس یکی باشد");

  const client = new Client({
    host: cfg.host,
    port: cfg.port,
    user: cfg.username,
    password: cfg.password,
    database: cfg.database,
    ssl: cfg.dialectOptions.ssl || undefined,
  });
  await client.connect();
  const id = client.escapeIdentifier(appUser);
  const pw = client.escapeLiteral(appPass);
  const db = client.escapeIdentifier(cfg.database);
  try {
    await client.query("BEGIN");
    const { rowCount } = await client.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [appUser]);
    await client.query(
      rowCount
        ? `ALTER ROLE ${id} WITH LOGIN PASSWORD ${pw} NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT`
        : `CREATE ROLE ${id} WITH LOGIN PASSWORD ${pw} NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT`,
    );
    await client.query(`REVOKE CREATE ON SCHEMA public FROM PUBLIC`);
    await client.query(`REVOKE ALL ON DATABASE ${db} FROM PUBLIC`);
    await client.query(`GRANT CONNECT ON DATABASE ${db} TO ${id}`);
    await client.query(`GRANT USAGE ON SCHEMA public TO ${id}`);
    await client.query(`REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${id}`);
    await client.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${id}`);
    await client.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${id}`);
    await client.query(`REVOKE ALL ON "SequelizeMeta" FROM ${id}`);
    for (const t of APPEND_ONLY) {
      await client.query(`REVOKE UPDATE, DELETE, TRUNCATE ON ${client.escapeIdentifier(t)} FROM ${id}`);
    }
    // محدودیت مصرف منابع برای نقش برنامه
    await client.query(`ALTER ROLE ${id} SET statement_timeout = '30s'`);
    await client.query(`ALTER ROLE ${id} CONNECTION LIMIT 50`);
    await client.query("COMMIT");
    console.log(`✅ نقش محدود دیتابیس «${appUser}» آماده است`);
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    await client.end();
  }
}

main().catch((e) => {
  console.error("❌ تنظیم نقش دیتابیس ناموفق:", e.message);
  process.exit(1);
});
