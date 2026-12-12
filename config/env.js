/**
 * بارگذاری و اعتبارسنجی متغیرهای محیطی (باید قبل از هر ماژول دیگری require شود)
 *
 * مدیریت Secrets:
 *   هر متغیر X را می‌توان به جای مقدار مستقیم با X_FILE داد (مسیر فایل حاوی مقدار).
 *   این همان الگوی Docker secrets / Kubernetes secrets / HashiCorp Vault Agent است و
 *   باعث می‌شود رمزها در متغیرهای محیطی و `docker inspect` دیده نشوند.
 *   مثال: JWT_SECRET_FILE=/run/secrets/jwt_secret
 *
 * در NODE_ENV=production اگر تنظیمات ناامن باشد سرور اجرا نمی‌شود (fail fast).
 */
const fs = require("fs");

if (!global.__SABT_ENV_LOADED__) {
  global.__SABT_ENV_LOADED__ = true;
  // dotenv فقط برای اجرای محلی؛ مقادیر موجود در محیط را بازنویسی نمی‌کند
  try {
    require("dotenv").config({ quiet: true });
  } catch (e) {
    // dotenv اختیاری است
  }

  for (const [key, file] of Object.entries(process.env)) {
    if (!key.endsWith("_FILE") || !file) continue;
    const target = key.slice(0, -5);
    if (process.env[target]) continue;
    try {
      process.env[target] = fs.readFileSync(file, "utf8").trim();
    } catch (e) {
      console.error(`❌ خواندن secret ${target} از ${file} ناموفق بود: ${e.message}`);
      process.exit(1);
    }
  }
}

const IS_PROD = process.env.NODE_ENV === "production";

/** مقادیر پیش‌فرض توسعه که نباید در محیط عملیاتی استفاده شوند */
const KNOWN_DEFAULTS = {
  JWT_SECRET: ["change-me-in-production-please-32chars", "change-me-to-a-long-random-string"],
  DB_PASSWORD: ["sabt_pass_123"],
  DB_APP_PASSWORD: ["sabt_app_pass_123"],
  ADMIN_PASSWORD: ["Admin@12345"],
  MINIO_ACCESS_KEY: ["sabt-app"],
  MINIO_SECRET_KEY: ["sabt-app-secret-change-in-production"],
};

function validateProduction() {
  const errors = [];
  const secret = process.env.JWT_SECRET || "";
  if (secret.length < 32) errors.push("JWT_SECRET باید حداقل ۳۲ کاراکتر تصادفی باشد");
  for (const [key, values] of Object.entries(KNOWN_DEFAULTS)) {
    if (process.env[key] && values.includes(process.env[key])) {
      errors.push(`${key} مقدار پیش‌فرض توسعه دارد و باید تغییر کند`);
    }
  }
  if (!process.env.CORS_ORIGIN) errors.push("CORS_ORIGIN (دامنه‌های مجاز فرانت) باید تنظیم شود");
  if (process.env.FILE_STORAGE_DRIVER !== "minio") errors.push("FILE_STORAGE_DRIVER باید روی minio تنظیم شود");
  if (!process.env.MINIO_ENDPOINT || !process.env.MINIO_ACCESS_KEY || !process.env.MINIO_SECRET_KEY) {
    errors.push("MINIO_ENDPOINT و اعتبارنامه MinIO برای ذخیره فایل‌ها الزامی است");
  }
  if (!/^[0-9a-f]{64}$/i.test(process.env.FILE_ENCRYPTION_KEY || "")) {
    errors.push("FILE_ENCRYPTION_KEY (۶۴ کاراکتر hex = ۲۵۶ بیت) برای رمزنگاری فایل‌ها الزامی است");
  }
  if (process.env.SMS_PROVIDER === "console" || !process.env.SMS_PROVIDER) {
    console.warn("⚠️  SMS_PROVIDER=console در محیط عملیاتی: پیامک‌ها ارسال نمی‌شوند");
  }
  if (process.env.ORG_GATEWAY_MODE !== "live") {
    console.warn("⚠️  ORG_GATEWAY_MODE=mock در محیط عملیاتی");
  }
  if (errors.length) {
    console.error("❌ پیکربندی ناامن برای محیط عملیاتی:\n  - " + errors.join("\n  - "));
    process.exit(1);
  }
}

if (IS_PROD && !global.__SABT_ENV_VALIDATED__ && process.env.SKIP_ENV_VALIDATION !== "true") {
  global.__SABT_ENV_VALIDATED__ = true;
  validateProduction();
}

const list = (v) =>
  String(v || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
const int = (v, d) => (Number.isFinite(parseInt(v, 10)) ? parseInt(v, 10) : d);

module.exports = { IS_PROD, IS_DEV: process.env.NODE_ENV === "development", list, int };
