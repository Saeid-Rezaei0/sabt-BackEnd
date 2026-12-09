/** محدودسازی دسترسی بر اساس نقش کاربر (بعد از middleware/auth استفاده شود) */
module.exports =
  (...roles) =>
  (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ success: false, message: "شما به این بخش دسترسی ندارید" });
    }
    next();
  };
