/**
 * سرویس پیامک
 * SMS_PROVIDER=console (پیش‌فرض): پیامک فقط در لاگ سرور چاپ می‌شود.
 * برای اتصال به پنل واقعی (مثلاً sms.ir که پکیج smsir-js آن نصب است)
 * تابع sendViaProvider را تکمیل کنید.
 */
async function sendViaProvider(phone, text) {
  // TODO: اتصال به پنل پیامک واقعی
  throw new Error(`SMS provider "${process.env.SMS_PROVIDER}" پیاده‌سازی نشده است`);
}

async function sendSms(phone, text) {
  const provider = process.env.SMS_PROVIDER || "console";
  if (provider === "console") {
    console.log(`[SMS → ${phone}] ${text}`);
    return;
  }
  await sendViaProvider(phone, text);
}

module.exports = { sendSms };
