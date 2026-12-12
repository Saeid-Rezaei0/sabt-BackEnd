/**
 * احراز هویت همه مسیرهای غیرعمومی
 * نیازمند هر دو: JWT کوتاه‌عمر (Authorization: Bearer) + توکن نشست (هدر x-session-token یا کوکی)
 * نشست در دیتابیس باید فعال، باطل‌نشده، منقضی‌نشده و متعلق به همان کاربر و همان sid باشد.
 */
const { User } = require("../models");
const tokens = require("../services/authTokens");

const unauthorized = (res, message = "لطفاً وارد شوید") =>
  res.status(401).json({ success: false, message: `دسترسی غیرمجاز: ${message}` });

module.exports = async (req, res, next) => {
  try {
    const header = req.get("authorization") || "";
    const match = /^Bearer\s+([A-Za-z0-9._-]+)$/.exec(header);
    if (!match) return unauthorized(res);

    let claims;
    try {
      claims = tokens.verifyAccess(match[1]);
    } catch (e) {
      return unauthorized(res, e.name === "TokenExpiredError" ? "توکن منقضی شده است" : "توکن نامعتبر است");
    }

    const raw = req.get("x-session-token") || req.cookies?.sessionToken;
    const session = await tokens.findActiveSession(raw, claims);
    if (!session) return unauthorized(res, "نشست باطل شده یا منقضی است");

    const user = await User.findByPk(claims.userId);
    if (!user || user.accountStatus !== "active") return unauthorized(res, "حساب کاربری فعال نیست");

    // به‌روزرسانی زمان فعالیت حداکثر هر یک دقیقه (کاهش نوشتن در دیتابیس)
    if (Date.now() - new Date(session.lastActivityAt).getTime() > 60_000) {
      session.update({ lastActivityAt: new Date() }).catch(() => {});
    }

    req.user = user;
    req.userSession = session;
    next();
  } catch (e) {
    next(e);
  }
};
