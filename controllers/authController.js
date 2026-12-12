/**
 * احراز هویت
 *  - ورود با رمز (نام کاربری: موبایل / ایمیل / کد ملی) + احراز دومرحله‌ای (MFA) برای نقش‌های حساس
 *  - ورود با کد یکبارمصرف پیامک/ایمیل (برای نقش‌های بدون MFA)
 *  - چرخش توکن نشست، خروج، تغییر رمز
 *
 * دفاع‌ها: قفل حساب پس از ۵ تلاش ناموفق، شمارش تلاش ناموفق هر IP و مسدودسازی موقت،
 * پاسخ یکسان برای کاربر موجود/ناموجود (ضد Enumeration)، زمان پاسخ یکسان (bcrypt ساختگی)،
 * ثبت همه رویدادها در Log امنیتی.
 */
const { validationResult } = require("express-validator");

const { User } = require("../models");
const tokens = require("../services/authTokens");
const securityLog = require("../services/securityLog");
const { sendOtpEmail } = require("../services/emailService");
const { sendSms } = require("../services/smsService");
const rl = require("../middleware/rateLimit");
const { checkPassword } = require("../utils/passwordPolicy");
const { maskId } = require("../utils/redact");
const logger = require("../utils/logger");

// فقط در development کدها در پاسخ برگردانده می‌شوند (برای تست با درگاه mock)
const RETURN_DEV_CODES = process.env.NODE_ENV === "development";

const fail = (res, status, message, extra = {}) => res.status(status).json({ success: false, message, ...extra });

function validationFailed(req, res) {
  const errors = validationResult(req);
  if (errors.isEmpty()) return false;
  res.status(400).json({
    success: false,
    message: "اطلاعات ارسالی نامعتبر است",
    errors: errors.array().map((e) => ({ field: e.path, message: e.msg })),
  });
  return true;
}

const lockedResponse = (res, ttl) => {
  res.setHeader("Retry-After", String(Math.max(ttl, 1)));
  return fail(res, 429, `به دلیل تلاش‌های ناموفق متعدد، حساب موقتاً قفل شده است. ${Math.ceil(ttl / 60)} دقیقه دیگر تلاش کنید`);
};

async function loginSucceeded(req, res, user, method) {
  await rl.clearAccountFailures(`user:${user.id}`);
  await user.update({ lastLoginAt: new Date() });
  const { token, sessionToken, expiresIn } = await tokens.createSession(req, res, user);
  securityLog.record("auth.login.success", { req, userId: user.id, actorId: user.id, details: { method } });
  return res.json({ success: true, token, sessionToken, expiresIn, user: user.toPublicJSON() });
}

/** تلاش ناموفق: شمارش برای حساب و IP + Log */
async function loginFailed(req, user, event, details) {
  await rl.recordAuthFailure(req);
  if (user) await rl.recordAccountFailure(req, `user:${user.id}`, user.id);
  securityLog.record(event, { req, userId: user?.id ?? null, actorId: null, details });
}

// ======================= ورود با رمز =======================
exports.loginWithPassword = async (req, res) => {
  if (validationFailed(req, res)) return;
  const username = String(req.body.username || req.body.email || "").trim().slice(0, 100);
  const password = String(req.body.password || "");

  const user = await User.findByUsername(username);
  if (user) {
    const ttl = await rl.accountLockTtl(`user:${user.id}`);
    if (ttl > 0) return lockedResponse(res, ttl);
  }

  const ok = user ? await user.comparePassword(password) : await User.dummyCompare(password);
  if (!ok || !user) {
    await loginFailed(req, user, "auth.login.failure", { method: "password", username: maskId(username) });
    if (user && (await rl.accountLockTtl(`user:${user.id}`)) > 0) return lockedResponse(res, rl.LOCK_MINUTES * 60);
    return fail(res, 401, "نام کاربری یا رمز عبور اشتباه است");
  }
  if (user.accountStatus !== "active") {
    securityLog.record("auth.login.failure", { req, userId: user.id, actorId: null, details: { reason: "inactive" } });
    return fail(res, 403, "حساب شما فعال نیست");
  }

  // احراز دومرحله‌ای برای نقش‌های حساس
  if (tokens.requiresMfa(user)) {
    if (!user.phone) return fail(res, 403, "برای این حساب شماره موبایل جهت احراز دومرحله‌ای ثبت نشده است");
    const challenge = await tokens.createMfaChallenge(user);
    await sendSms(user.phone, `سامانه کارگزاری ثبت\nکد ورود دومرحله‌ای: ${challenge.code}\nاین کد را در اختیار دیگران قرار ندهید.`);
    securityLog.record("auth.mfa.challenge", { req, userId: user.id, actorId: null });
    return res.json({
      success: true,
      mfaRequired: true,
      mfaToken: challenge.mfaToken,
      expiresInSec: challenge.expiresInSec,
      message: `کد تأیید به شماره ${maskId(user.phone)} پیامک شد`,
      devCode: RETURN_DEV_CODES ? challenge.code : undefined,
    });
  }

  return loginSucceeded(req, res, user, "password");
};

// ======================= مرحله دوم MFA =======================
exports.verifyMfa = async (req, res) => {
  if (validationFailed(req, res)) return;
  const result = await tokens.verifyMfaChallenge(req.body.mfaToken, String(req.body.code));
  if (!result.ok) {
    const user = result.userId ? await User.findByPk(result.userId) : null;
    await loginFailed(req, user, "auth.mfa.failure", { reason: result.reason });
    if (user && (await rl.accountLockTtl(`user:${user.id}`)) > 0) return lockedResponse(res, rl.LOCK_MINUTES * 60);
    const message =
      result.reason === "invalid" ? "کد تأیید اشتباه است" : "کد تأیید منقضی شده یا تعداد تلاش‌ها تمام شده است؛ دوباره وارد شوید";
    return fail(res, 401, message);
  }
  const user = await User.findByPk(result.userId);
  if (!user || user.accountStatus !== "active") return fail(res, 403, "حساب شما فعال نیست");
  return loginSucceeded(req, res, user, "password+mfa");
};

// ======================= ارسال کد یکبارمصرف =======================
const GENERIC_SENT = "اگر حساب فعالی با این مشخصات وجود داشته باشد، کد تأیید ارسال شد";

exports.sendCode = async (req, res) => {
  if (validationFailed(req, res)) return;
  const { email, phone } = req.body;
  const { user, code } = email ? await User.loginOrRegisterByEmail(email) : await User.loginOrRegister(phone);

  // نقش‌های دارای MFA فقط با رمز + کد دومرحله‌ای وارد می‌شوند
  if (user && code && !tokens.requiresMfa(user)) {
    try {
      if (email) await sendOtpEmail(user.email, code);
      else await sendSms(user.phone, `سامانه کارگزاری ثبت\nکد ورود: ${code}\nاین کد را در اختیار دیگران قرار ندهید.`);
    } catch (e) {
      logger.error("otp_delivery_failed", { channel: email ? "email" : "sms", error: e.message });
    }
    securityLog.record("auth.otp.sent", { req, userId: user.id, actorId: null, details: { channel: email ? "email" : "sms" } });
  }
  // پاسخ یکسان برای حساب موجود و ناموجود (ضد Enumeration)
  res.json({
    success: true,
    message: GENERIC_SENT,
    code: RETURN_DEV_CODES && user && !tokens.requiresMfa(user) ? code : undefined,
  });
};

// ======================= ورود با کد یکبارمصرف =======================
exports.verifyCode = async (req, res) => {
  if (validationFailed(req, res)) return;
  const { email, phone, code } = req.body;
  const found = email ? await User.findByEmail(email) : await User.findByPhone(phone);
  if (found) {
    const ttl = await rl.accountLockTtl(`user:${found.id}`);
    if (ttl > 0) return lockedResponse(res, ttl);
    if (tokens.requiresMfa(found)) {
      return fail(res, 403, "ورود این حساب فقط با رمز عبور و کد دومرحله‌ای امکان‌پذیر است");
    }
  }
  try {
    const user = email ? await User.verifyEmailCode(email, code) : await User.verifyCode(phone, code);
    return loginSucceeded(req, res, user, email ? "email_otp" : "sms_otp");
  } catch (e) {
    await loginFailed(req, found, "auth.otp.failure", { channel: email ? "email" : "sms" });
    if (found && (await rl.accountLockTtl(`user:${found.id}`)) > 0) return lockedResponse(res, rl.LOCK_MINUTES * 60);
    return fail(res, 401, "کد تأیید نامعتبر یا منقضی شده است");
  }
};

// ======================= چرخش توکن =======================
exports.refreshToken = async (req, res) => {
  const raw = req.body?.sessionToken || req.get("x-session-token") || req.cookies?.sessionToken;
  const result = await tokens.rotateSession(raw);
  if (result.status === "reuse") {
    securityLog.record("auth.refresh.reuse_detected", {
      req,
      userId: result.session.userId,
      actorId: null,
      details: { sessionId: result.session.id, action: "all_sessions_revoked" },
    });
    await rl.recordAuthFailure(req);
    res.clearCookie("sessionToken", { ...tokens.cookieOptions(), maxAge: undefined });
    return fail(res, 401, "توکن نشست قبلاً استفاده شده است؛ برای امنیت همه نشست‌ها باطل شد. دوباره وارد شوید");
  }
  if (result.status !== "ok") return fail(res, 401, "نشست نامعتبر یا منقضی شده است");

  const user = await User.findByPk(result.session.userId);
  if (!user || user.accountStatus !== "active") {
    await result.session.update({ isRevoked: true });
    return fail(res, 401, "حساب شما فعال نیست");
  }
  res.cookie("sessionToken", result.sessionToken, tokens.cookieOptions());
  res.json({
    success: true,
    token: tokens.signAccess(user, result.session),
    sessionToken: result.sessionToken,
    expiresIn: tokens.ACCESS_TTL_SEC,
  });
};

// ======================= خروج =======================
exports.logout = async (req, res) => {
  const raw = req.get("x-session-token") || req.cookies?.sessionToken || req.body?.sessionToken;
  const session = await tokens.revokeSessionByToken(raw);
  if (session) securityLog.record("auth.logout", { req, userId: session.userId, actorId: session.userId });
  res.clearCookie("sessionToken", { ...tokens.cookieOptions(), maxAge: undefined });
  res.json({ success: true, message: "خروج انجام شد" });
};

/** خروج از همه دستگاه‌ها */
exports.logoutAll = async (req, res) => {
  await tokens.revokeAllSessions(req.user.id);
  securityLog.record("auth.session_revoked", { req, userId: req.user.id, details: { scope: "all" } });
  res.clearCookie("sessionToken", { ...tokens.cookieOptions(), maxAge: undefined });
  res.json({ success: true, message: "از همه دستگاه‌ها خارج شدید" });
};

// ======================= کاربر جاری =======================
exports.me = async (req, res) => {
  res.json({ success: true, user: req.user.toPublicJSON(), mfaEnabled: tokens.requiresMfa(req.user) });
};

// ======================= تغییر رمز =======================
exports.changePassword = async (req, res) => {
  if (validationFailed(req, res)) return;
  const { currentPassword, newPassword } = req.body;
  const user = req.user;

  const ttl = await rl.accountLockTtl(`user:${user.id}`);
  if (ttl > 0) return lockedResponse(res, ttl);

  // کاربری که هنوز رمز ندارد (فقط OTP) بدون رمز فعلی رمز تعیین می‌کند
  if (user.password && !(await user.comparePassword(currentPassword || ""))) {
    await loginFailed(req, user, "auth.login.failure", { method: "change_password" });
    return fail(res, 400, "رمز عبور فعلی اشتباه است");
  }
  const policyError = checkPassword(newPassword, user);
  if (policyError) return fail(res, 400, policyError, { errors: [{ field: "newPassword", message: policyError }] });
  if (user.password && (await user.comparePassword(newPassword))) {
    return fail(res, 400, "رمز عبور جدید باید با رمز فعلی متفاوت باشد");
  }

  user.password = newPassword;
  user.mustChangePassword = false;
  await user.save();
  // باطل کردن سایر نشست‌ها
  await tokens.revokeAllSessions(user.id, req.userSession.id);
  securityLog.record("auth.password_changed", { req, userId: user.id });
  res.json({ success: true, message: "رمز عبور تغییر کرد و سایر نشست‌ها باطل شدند" });
};
