/**
 * سرویس پیامک
 * SMS_PROVIDER=console (پیش‌فرض): پیامک فقط در لاگ سرور چاپ می‌شود.
 *   در محیط عملیاتی ارقام (کدهای یکبارمصرف) در لاگ ماسک می‌شوند تا کد در Log باقی نماند.
 * برای اتصال به پنل واقعی تابع sendViaProvider را تکمیل کنید (ارتباط فقط از طریق HTTPS).
 */
const logger = require("../utils/logger");
const { maskId } = require("../utils/redact");

const IS_PROD = process.env.NODE_ENV === "production";

async function sendViaProvider(phone, text) {
  // TODO: اتصال به پنل پیامک واقعی
  throw new Error(`SMS provider "${process.env.SMS_PROVIDER}" پیاده‌سازی نشده است`);
}

async function sendSms(phone, text) {
  const provider = process.env.SMS_PROVIDER || "console";
  if (provider === "console") {
    const shown = IS_PROD ? String(text).replace(/\d{4,}/g, (m) => "*".repeat(m.length)) : text;
    logger.info("sms_console", { to: IS_PROD ? maskId(phone) : phone, text: shown });
    return;
  }
  await sendViaProvider(phone, text);
}

module.exports = { sendSms };
