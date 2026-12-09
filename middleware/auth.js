const jwt = require("jsonwebtoken");
const { Op } = require("sequelize");
const { User, UserSession } = require("../models");

module.exports = async (req, res, next) => {
  try {
    // ۱. دریافت JWT از هدر Authorization
    const token = req.header("Authorization")?.replace("Bearer ", "");
    if (!token) {
      throw new Error("لطفاً وارد شوید");
    }

    // ۲. اعتبارسنجی JWT
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // ۳. دریافت sessionToken از کوکی یا هدر (اولویت با کوکی)
    const sessionToken =
      req.cookies?.sessionToken || req.headers["x-session-token"];
    if (!sessionToken) {
      throw new Error("نشست معتبر نیست");
    }

    // ۴. بررسی نشست در دیتابیس (موجود، باطل نشده، منقضی نشده)
    const session = await UserSession.findOne({
      where: {
        token: sessionToken,
        userId: decoded.id,
        isRevoked: false,
        expiresAt: { [Op.gt]: new Date() },
      },
    });
    if (!session) {
      throw new Error("نشست باطل شده یا منقضی است");
    }

    // ۵. به‌روزرسانی زمان آخرین فعالیت نشست
    await session.update({ lastActivityAt: new Date() });

    // ۶. دریافت کاربر
    const user = await User.findByPk(decoded.id);
    if (!user) {
      throw new Error("کاربر یافت نشد");
    }
    if (user.accountStatus !== "active") {
      throw new Error("حساب شما فعال نیست");
    }

    req.user = user;
    req.userSession = session;
    next();
  } catch (error) {
    res.status(401).json({
      success: false,
      message: "دسترسی غیرمجاز: " + error.message,
    });
  }
};
