/**
 * مسیرهای احراز هویت
 * مسیرهای عمومی (بدون توکن) به صورت صریح: send-code، verify، login، mfa/verify، refresh-token، logout
 */
const express = require("express");
const { body, oneOf } = require("express-validator");

const auth = require("../middleware/auth");
const ctrl = require("../controllers/authController");
const { limiter } = require("../middleware/rateLimit");
const { int } = require("../config/env");

const router = express.Router();

// ---------- محدودیت نرخ ----------
// هر IP: حداکثر N تلاش ورود در دقیقه
const authPerIp = limiter({
  name: "auth",
  windowSec: 60,
  max: int(process.env.RATE_LIMIT_AUTH_PER_MIN, 15),
  message: "تعداد تلاش‌های ورود زیاد است. یک دقیقه دیگر تلاش کنید",
});
// ارسال کد: محدودیت سخت‌گیرانه برای هر IP و هر شماره/ایمیل در ساعت (ضد Enumeration و هزینه پیامک)
const otpPerIp = limiter({ name: "otp-ip", windowSec: 3600, max: int(process.env.RATE_LIMIT_OTP_PER_IP_HOUR, 20) });
const otpPerId = limiter({
  name: "otp-id",
  windowSec: 3600,
  max: int(process.env.RATE_LIMIT_OTP_PER_ID_HOUR, 5),
  key: (req) => String(req.body?.phone || req.body?.email || "").toLowerCase().slice(0, 100) || null,
  message: "تعداد درخواست کد برای این شماره/ایمیل در یک ساعت گذشته بیش از حد مجاز است",
});
const refreshPerIp = limiter({ name: "refresh", windowSec: 60, max: int(process.env.RATE_LIMIT_REFRESH_PER_MIN, 30) });

// ---------- اعتبارسنجی ----------
const phoneRule = body("phone").isString().matches(/^(\+98|0)?9\d{9}$/).withMessage("شماره موبایل نامعتبر است");
const emailRule = body("email").isString().isLength({ max: 254 }).isEmail().withMessage("ایمیل نامعتبر است");
const phoneOrEmail = oneOf([phoneRule, emailRule], { message: "موبایل یا ایمیل معتبر الزامی است" });

router.post("/send-code", otpPerIp, phoneOrEmail, otpPerId, ctrl.sendCode);

router.post(
  "/verify",
  authPerIp,
  phoneOrEmail,
  body("code").isString().matches(/^\d{6}$/).withMessage("کد تأیید باید ۶ رقم باشد"),
  ctrl.verifyCode,
);

router.post(
  "/login",
  authPerIp,
  oneOf(
    [body("username").isString().isLength({ min: 1, max: 100 }), body("email").isString().isLength({ min: 1, max: 254 })],
    { message: "نام کاربری (موبایل، ایمیل یا کد ملی) الزامی است" },
  ),
  body("password").isString().isLength({ min: 1, max: 128 }).withMessage("رمز عبور الزامی است"),
  ctrl.loginWithPassword,
);

router.post(
  "/mfa/verify",
  authPerIp,
  body("mfaToken").isString().isLength({ min: 20, max: 100 }).withMessage("mfaToken نامعتبر است"),
  body("code").isString().matches(/^\d{6}$/).withMessage("کد تأیید باید ۶ رقم باشد"),
  ctrl.verifyMfa,
);

router.post("/refresh-token", refreshPerIp, ctrl.refreshToken);
router.post("/logout", ctrl.logout);

// ---------- نیازمند ورود ----------
router.get("/me", auth, ctrl.me);
router.post("/logout-all", auth, ctrl.logoutAll);
router.post(
  "/change-password",
  auth,
  authPerIp,
  body("newPassword").isString().isLength({ min: 1, max: 128 }).withMessage("رمز عبور جدید الزامی است"),
  body("currentPassword").optional().isString().isLength({ max: 128 }),
  ctrl.changePassword,
);

module.exports = router;
