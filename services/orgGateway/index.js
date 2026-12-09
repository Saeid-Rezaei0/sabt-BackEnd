/**
 * درگاه تبادل داده با سازمان ثبت اسناد و املاک کشور
 * (ماده ۲: تبادل داده‌ها از طریق مرکز ملی تبادل اطلاعات)
 *
 * ORG_GATEWAY_MODE=mock  → شبیه‌ساز داخلی (پیش‌فرض) برای توسعه و تست
 * ORG_GATEWAY_MODE=live  → اتصال واقعی (پس از دریافت مستندات وب‌سرویس مرکز ملی تبادل اطلاعات)
 *
 * تمام فراخوانی‌ها در جدول ExchangeLog ثبت می‌شوند (ماده ۴).
 */
const { ExchangeLog } = require("../../models");
const mock = require("./mockGateway");
const live = require("./liveGateway");

const MODE = process.env.ORG_GATEWAY_MODE === "live" ? "live" : "mock";
const impl = MODE === "live" ? live : mock;

const SENSITIVE_KEYS = ["otp", "password", "code"];

function mask(obj) {
  if (!obj || typeof obj !== "object") return obj;
  if (Array.isArray(obj)) return obj.map(mask);
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    out[k] = SENSITIVE_KEYS.includes(k) ? "***" : mask(v);
  }
  return out;
}

/**
 * @param {string} operation نام عملیات
 * @param {object} ctx { requestId, actorId }
 * @param {object} body داده ارسالی
 */
async function call(operation, ctx, body) {
  if (typeof impl[operation] !== "function") {
    throw new Error(`عملیات ${operation} در درگاه ${MODE} تعریف نشده است`);
  }
  const started = Date.now();
  let response;
  let error;
  try {
    response = await impl[operation](body, ctx);
    return response;
  } catch (e) {
    error = e;
    throw e;
  } finally {
    ExchangeLog.create({
      operation,
      requestId: ctx?.requestId || null,
      actorId: ctx?.actorId || null,
      gatewayMode: MODE,
      requestBody: mask(body),
      responseBody: mask(response),
      success: !error,
      errorMessage: error?.message || null,
      durationMs: Date.now() - started,
    }).catch((e) => console.error("ExchangeLog write failed:", e.message));
  }
}

module.exports = { call, MODE };
