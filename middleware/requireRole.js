/** محدودسازی دسترسی بر اساس نقش کاربر (بعد از middleware/auth استفاده شود). پیش‌فرض: رد */
const { forbidden } = require("../utils/httpError");

module.exports =
  (...roles) =>
  (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return next(forbidden("شما به این بخش دسترسی ندارید"));
    }
    next();
  };
