const { validationResult } = require("express-validator");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const { Op } = require("sequelize");

const redis = require("../config/redis");
const { User, UserSession } = require("../models");
const { sendOtpEmail } = require("../services/emailService");

const SESSION_TTL_MS = 45 * 24 * 60 * 60 * 1000; // ۴۵ روز
const JWT_EXPIRES_IN = "45d";
const IS_DEV = process.env.NODE_ENV !== "production";

// ========== ارسال OTP با موبایل (جای پیاده‌سازی واقعی) ==========
async function sendSmsOTP(phone, code) {
  // TODO: اتصال به پنل پیامک
  console.log(`[DEV] SMS OTP for ${phone}: ${code}`);
}

// ========== محدودسازی تلاش ناموفق با Redis ==========
const FAILED_PREFIX = "auth_failed:";
const MAX_ATTEMPTS = 5;
const BLOCK_DURATION = 15 * 60; // ۱۵ دقیقه

async function isBlocked(identifier) {
  const key = `${FAILED_PREFIX}${identifier}:attempts`;
  const blockKey = `${FAILED_PREFIX}${identifier}:blocked`;
  const [attempts, blockedUntil] = await redis.mget(key, blockKey);

  if (blockedUntil && Date.now() < parseInt(blockedUntil)) return true;

  if (attempts && parseInt(attempts) >= MAX_ATTEMPTS) {
    await redis.setex(
      blockKey,
      BLOCK_DURATION,
      Date.now() + BLOCK_DURATION * 1000,
    );
    await redis.del(key);
    return true;
  }
  return false;
}

async function incrementFailedAttempts(identifier) {
  const key = `${FAILED_PREFIX}${identifier}:attempts`;
  const current = await redis.incr(key);
  if (current === 1) await redis.expire(key, BLOCK_DURATION);
}

async function clearFailedAttempts(identifier) {
  await redis.del(
    `${FAILED_PREFIX}${identifier}:attempts`,
    `${FAILED_PREFIX}${identifier}:blocked`,
  );
}

// ========== ساخت نشست + توکن ==========
async function issueSession(req, res, user) {
  const sessionToken = crypto.randomBytes(64).toString("hex");

  await UserSession.create({
    token: sessionToken,
    userId: user.id,
    ipAddress: req.ip,
    userAgent: req.headers["user-agent"] || null,
    expiresAt: new Date(Date.now() + SESSION_TTL_MS),
    isRevoked: false,
    lastActivityAt: new Date(),
  });

  const token = jwt.sign(
    { id: user.id, email: user.email, phone: user.phone, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN },
  );

  await user.update({ lastLoginAt: new Date() });

  res.cookie("sessionToken", sessionToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    maxAge: SESSION_TTL_MS,
    sameSite: "lax",
  });

  return { token, sessionToken };
}

// ========== ارسال کد ==========
exports.sendCode = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, errors: errors.array() });
    }

    const { email, phone } = req.body;
    const identifier = email || phone;

    if (await isBlocked(identifier)) {
      return res.status(429).json({
        success: false,
        message:
          "به دلیل تلاش‌های ناموفق، حساب شما موقتاً مسدود شد. ۱۵ دقیقه صبر کنید.",
      });
    }

    let code;
    if (email) {
      ({ code } = await User.loginOrRegisterByEmail(email));
      try {
        await sendOtpEmail(email, code);
      } catch (mailError) {
        console.error("⚠️ ارسال ایمیل ناموفق بود:", mailError.message);
        if (!IS_DEV) {
          return res
            .status(502)
            .json({ success: false, message: "ارسال ایمیل ناموفق بود" });
        }
      }
    } else {
      ({ code } = await User.loginOrRegister(phone));
      await sendSmsOTP(phone, code);
    }

    res.json({
      success: true,
      message: "کد تأیید ارسال شد",
      // کد فقط در محیط توسعه برگردانده می‌شود
      code: IS_DEV ? code : undefined,
    });
  } catch (error) {
    console.error("SendCode Error:", error.message);
    res.status(400).json({ success: false, message: error.message });
  }
};

// ========== تأیید کد و ورود/ثبت‌نام ==========
exports.verifyCode = async (req, res) => {
  const { email, phone, code } = req.body;
  const identifier = email || phone;

  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, errors: errors.array() });
    }

    if (await isBlocked(identifier)) {
      return res
        .status(429)
        .json({ success: false, message: "حساب شما موقتاً مسدود شد." });
    }

    const user = email
      ? await User.verifyEmailCode(email, code)
      : await User.verifyCode(phone, code);

    if (user.accountStatus !== "active") {
      return res.status(403).json({ success: false, message: "حساب شما فعال نیست" });
    }

    await clearFailedAttempts(identifier);

    const { token, sessionToken } = await issueSession(req, res, user);

    res.json({
      success: true,
      token,
      sessionToken,
      user: user.toPublicJSON(),
    });
  } catch (error) {
    if (identifier) await incrementFailedAttempts(identifier);
    console.error("VerifyCode Error:", error);
    res.status(400).json({ success: false, message: error.message });
  }
};

// ========== ورود با رمز عبور (نام کاربری: موبایل، ایمیل یا کد ملی) ==========
exports.loginWithPassword = async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, errors: errors.array() });
    }

    const { password } = req.body;
    const username = String(req.body.username || req.body.email || "").trim();

    if (await isBlocked(username)) {
      return res
        .status(429)
        .json({ success: false, message: "حساب شما موقتاً مسدود شد." });
    }

    const user = await User.findByUsername(username);
    if (!user || !(await user.comparePassword(password))) {
      await incrementFailedAttempts(username);
      return res
        .status(401)
        .json({ success: false, message: "نام کاربری یا رمز عبور اشتباه است" });
    }

    if (user.accountStatus !== "active") {
      return res
        .status(403)
        .json({ success: false, message: "حساب شما فعال نیست" });
    }

    await clearFailedAttempts(username);

    const { token, sessionToken } = await issueSession(req, res, user);

    res.json({
      success: true,
      token,
      sessionToken,
      user: user.toPublicJSON(),
    });
  } catch (error) {
    console.error("Login Error:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// ========== رفرش توکن ==========
exports.refreshToken = async (req, res) => {
  try {
    const sessionToken = req.body.sessionToken || req.cookies?.sessionToken;
    if (!sessionToken) {
      return res
        .status(400)
        .json({ success: false, message: "sessionToken الزامی است" });
    }

    const session = await UserSession.findOne({
      where: {
        token: sessionToken,
        isRevoked: false,
        expiresAt: { [Op.gt]: new Date() },
      },
    });
    if (!session) {
      return res
        .status(401)
        .json({ success: false, message: "نشست نامعتبر یا منقضی شده" });
    }

    const user = await User.findByPk(session.userId);
    if (!user) {
      return res
        .status(404)
        .json({ success: false, message: "کاربر یافت نشد" });
    }
    if (user.accountStatus !== "active") {
      return res.status(403).json({ success: false, message: "حساب شما فعال نیست" });
    }

    const token = jwt.sign(
      { id: user.id, email: user.email, phone: user.phone, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN },
    );

    await session.update({ lastActivityAt: new Date() });

    res.json({ success: true, token });
  } catch (error) {
    console.error("RefreshToken Error:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// ========== خروج ==========
exports.logout = async (req, res) => {
  try {
    const sessionToken =
      req.cookies?.sessionToken ||
      req.headers["x-session-token"] ||
      req.body.sessionToken;

    if (sessionToken) {
      await UserSession.update(
        { isRevoked: true },
        { where: { token: sessionToken } },
      );
    }

    res.clearCookie("sessionToken");
    res.json({ success: true, message: "خروج انجام شد" });
  } catch (error) {
    console.error("Logout Error:", error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// ========== کاربر جاری ==========
exports.me = async (req, res) => {
  res.json({ success: true, user: req.user.toPublicJSON() });
};

// ========== تغییر رمز عبور ==========
exports.changePassword = async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, errors: errors.array() });
  }
  const { currentPassword, newPassword } = req.body;
  const user = req.user;
  // کاربری که هنوز رمز ندارد (فقط OTP) می‌تواند بدون رمز فعلی رمز تعیین کند
  if (user.password && !(await user.comparePassword(currentPassword || ""))) {
    return res.status(400).json({ success: false, message: "رمز عبور فعلی اشتباه است" });
  }
  user.password = newPassword;
  user.mustChangePassword = false;
  await user.save();

  // باطل کردن سایر نشست‌ها
  await UserSession.update(
    { isRevoked: true },
    { where: { userId: user.id, id: { [Op.ne]: req.userSession.id } } },
  );
  res.json({ success: true, message: "رمز عبور تغییر کرد" });
};
