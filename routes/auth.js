const express = require("express");
const { body, oneOf } = require("express-validator");
const rateLimit = require("express-rate-limit");

const auth = require("../middleware/auth");
const ctrl = require("../controllers/authController");

const router = express.Router();

// محدودیت تعداد درخواست برای مسیرهای ورود
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.AUTH_RATE_LIMIT || 50),
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "تعداد درخواست‌ها زیاد است. کمی بعد تلاش کنید" },
});

const phoneRule = body("phone").matches(/^(\+98|0)?9\d{9}$/).withMessage("شماره موبایل نامعتبر است");
const emailRule = body("email").isEmail().withMessage("ایمیل نامعتبر است");

router.post(
  "/send-code",
  authLimiter,
  oneOf([phoneRule, emailRule], { message: "موبایل یا ایمیل معتبر الزامی است" }),
  ctrl.sendCode,
);

router.post(
  "/verify",
  authLimiter,
  oneOf([phoneRule, emailRule], { message: "موبایل یا ایمیل معتبر الزامی است" }),
  body("code").matches(/^\d{6}$/).withMessage("کد تأیید باید ۶ رقم باشد"),
  ctrl.verifyCode,
);

router.post(
  "/login",
  authLimiter,
  oneOf(
    [body("username").isString().notEmpty(), body("email").isString().notEmpty()],
    { message: "نام کاربری (موبایل، ایمیل یا کد ملی) الزامی است" },
  ),
  body("password").isString().notEmpty().withMessage("رمز عبور الزامی است"),
  ctrl.loginWithPassword,
);

router.post("/refresh-token", ctrl.refreshToken);
router.post("/logout", ctrl.logout);
router.get("/me", auth, ctrl.me);

router.post(
  "/change-password",
  auth,
  body("newPassword")
    .isString()
    .isLength({ min: 8 })
    .withMessage("رمز عبور جدید باید حداقل ۸ کاراکتر باشد"),
  ctrl.changePassword,
);

module.exports = router;
