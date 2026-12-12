/**
 * محدودیت نرخ درخواست و مسدودسازی موقت IP (مبتنی بر Redis؛ بین چند نمونه سرور مشترک است)
 *
 *  - limiter(): پنجره زمانی ثابت با کلید دلخواه (IP، کاربر، شناسه ورود…)
 *  - ipBanGuard: رد همه درخواست‌های IP مسدودشده
 *  - recordAuthFailure(): شمارش تلاش ناموفق ورود هر IP؛ عبور از آستانه ← مسدودسازی موقت IP
 *    (در برابر حمله‌ای که با چرخاندن نام‌های کاربری، قفل حساب را دور می‌زند)
 *
 * اگر Redis در دسترس نباشد، درخواست‌ها رد نمی‌شوند (fail-open) و خطا Log می‌شود.
 */
const redis = require("../config/redis");
const logger = require("../utils/logger");
const { int, list } = require("../config/env");

const IP_BAN_THRESHOLD = int(process.env.IP_BAN_THRESHOLD, 30); // تلاش ناموفق در یک ساعت
const IP_BAN_MINUTES = int(process.env.IP_BAN_MINUTES, 60);
const ALLOWLIST = new Set(list(process.env.IP_ALLOWLIST));

const securityLog = () => require("../services/securityLog"); // بارگذاری تنبل (وابستگی چرخه‌ای)

const tooMany = (res, retryAfterSec, message) => {
  res.setHeader("Retry-After", String(Math.max(1, retryAfterSec)));
  return res.status(429).json({ success: false, message });
};

/** INCR + EXPIRE اتمیک؛ خروجی: [تعداد, ttl ثانیه] */
async function hit(key, windowSec) {
  const [[, count], [, ttl]] = await redis
    .multi()
    .incr(key)
    .ttl(key)
    .exec();
  if (ttl < 0) await redis.expire(key, windowSec);
  return [count, ttl < 0 ? windowSec : ttl];
}

/**
 * @param {object} o
 * @param {string} o.name نام محدودیت
 * @param {number} o.windowSec طول پنجره
 * @param {number} o.max حداکثر درخواست در پنجره
 * @param {(req)=>string|null} [o.key] کلید (پیش‌فرض IP)؛ null = عدم اعمال
 * @param {string} [o.message]
 */
function limiter({ name, windowSec, max, key = (req) => req.ip, message }) {
  return async (req, res, next) => {
    const k = key(req);
    if (!k || !max || ALLOWLIST.has(req.ip)) return next();
    try {
      const [count, ttl] = await hit(`rl:${name}:${k}`, windowSec);
      res.setHeader("RateLimit-Limit", String(max));
      res.setHeader("RateLimit-Remaining", String(Math.max(0, max - count)));
      res.setHeader("RateLimit-Reset", String(ttl));
      if (count > max) {
        if (count === max + 1) {
          securityLog().record("rate_limit.exceeded", { req, details: { limiter: name, max, windowSec } });
        }
        return tooMany(res, ttl, message || "تعداد درخواست‌ها بیش از حد مجاز است. کمی بعد تلاش کنید");
      }
    } catch (e) {
      logger.error("rate_limiter_unavailable", { limiter: name, error: e.message });
    }
    next();
  };
}

/** رد همه درخواست‌های IP مسدودشده */
async function ipBanGuard(req, res, next) {
  if (ALLOWLIST.has(req.ip)) return next();
  try {
    const ttl = await redis.ttl(`ipban:${req.ip}`);
    if (ttl > 0) {
      return tooMany(res, ttl, "به دلیل فعالیت مشکوک، دسترسی از این IP موقتاً مسدود شده است");
    }
  } catch (e) {
    logger.error("ip_ban_check_failed", { error: e.message });
  }
  next();
}

/** ثبت تلاش ناموفق احراز هویت برای IP؛ در صورت عبور از آستانه، IP مسدود می‌شود */
async function recordAuthFailure(req) {
  if (ALLOWLIST.has(req.ip)) return;
  try {
    const [count] = await hit(`authfail:ip:${req.ip}`, 3600);
    if (count === IP_BAN_THRESHOLD) {
      await redis.setex(`ipban:${req.ip}`, IP_BAN_MINUTES * 60, "1");
      securityLog().record("auth.ip_banned", { req, details: { failures: count, minutes: IP_BAN_MINUTES } });
    }
  } catch (e) {
    logger.error("auth_failure_count_failed", { error: e.message });
  }
}

// ---------------- قفل حساب (Account Lockout) ----------------
const LOCK_MAX = int(process.env.ACCOUNT_LOCK_THRESHOLD, 5);
const LOCK_MINUTES = int(process.env.ACCOUNT_LOCK_MINUTES, 15);

async function accountLockTtl(id) {
  try {
    return await redis.ttl(`lock:${id}`);
  } catch (e) {
    return -2;
  }
}

/** @returns {Promise<boolean>} آیا حساب با این تلاش قفل شد */
async function recordAccountFailure(req, id, userId = null) {
  try {
    const [count] = await hit(`acctfail:${id}`, LOCK_MINUTES * 60);
    if (count >= LOCK_MAX) {
      await redis.multi().setex(`lock:${id}`, LOCK_MINUTES * 60, "1").del(`acctfail:${id}`).exec();
      securityLog().record("auth.lockout", { req, userId, details: { minutes: LOCK_MINUTES } });
      return true;
    }
  } catch (e) {
    logger.error("account_failure_count_failed", { error: e.message });
  }
  return false;
}

async function clearAccountFailures(id) {
  try {
    await redis.del(`acctfail:${id}`, `lock:${id}`);
  } catch (e) {
    // ignore
  }
}

module.exports = {
  limiter,
  ipBanGuard,
  recordAuthFailure,
  accountLockTtl,
  recordAccountFailure,
  clearAccountFailures,
  LOCK_MINUTES,
};
