const express = require("express");
const path = require("path");
const cors = require("cors");
const helmet = require("helmet");
const cookieParser = require("cookie-parser");
const multer = require("multer");
const { HttpError } = require("./utils/httpError");
require("./utils/zodFa"); // پیام‌های خطای فارسی برای اعتبارسنجی

const app = express();

// ========== Middleware ==========
app.set("trust proxy", 1);
app.use(helmet());
app.use(
  cors({
    origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(",") : true,
    credentials: true,
  }),
);
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, "public")));

// شناسه‌های عددی مسیرها
app.param("id", (req, res, next, id) => {
  if (!/^\d+$/.test(id)) return next(new HttpError(400, "شناسه نامعتبر است"));
  next();
});

// ========== Routes ==========
app.get("/health", (req, res) => res.json({ success: true, status: "ok" }));

app.use("/api/auth", require("./routes/auth")); // احراز هویت (OTP موبایل/ایمیل + رمز عبور)
app.use("/api/admin", require("./routes/admin")); // مدیریت کاربران و تعرفه‌ها (فقط مدیر)
app.use("/api/files", require("./routes/files")); // آپلود/دانلود فایل

const requestRoutes = require("./routes/requests");
app.use("/api/maps", requestRoutes.maps); // تهیه نقشه ثبتی
app.use("/api/claims", requestRoutes.claims); // درج ادعا
app.use("/api/action-certificates", requestRoutes.actionCertificates); // درج گواهی اقدام
app.use("/api/logs", require("./routes/logs")); // Log ها برای سازمان (ماده ۴)

// ========== Error Handling ==========
app.use((req, res, next) => {
  next(new HttpError(404, "مسیر یافت نشد"));
});

// eslint-disable-next-line no-unused-vars
app.use((error, req, res, next) => {
  let status = error.status || 500;
  let message = error.message || "خطای داخلی سرور";
  let details = error.details;

  if (error instanceof multer.MulterError) {
    status = 400;
    message = error.code === "LIMIT_FILE_SIZE" ? "حجم فایل بیش از حد مجاز است" : error.message;
  } else if (error.name === "SequelizeValidationError") {
    status = 400;
    message = "اطلاعات نامعتبر است";
    details = error.errors.map((e) => ({ field: e.path, message: e.message }));
  } else if (error.name === "SequelizeUniqueConstraintError") {
    status = 409;
    message = "رکورد تکراری است";
    details = error.errors.map((e) => ({ field: e.path, message: e.message }));
  } else if (error.type === "entity.parse.failed") {
    status = 400;
    message = "بدنه JSON نامعتبر است";
  }

  if (status >= 500) console.error("🔥", error);

  res.status(status).json({
    success: false,
    message: status >= 500 && process.env.NODE_ENV === "production" ? "خطای داخلی سرور" : message,
    errors: details,
    stack: process.env.NODE_ENV === "development" && status >= 500 ? error.stack : undefined,
  });
});

module.exports = app;
