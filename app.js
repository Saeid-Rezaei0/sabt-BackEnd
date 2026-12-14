require("./config/env");
const crypto = require("crypto");
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const cookieParser = require("cookie-parser");
const multer = require("multer");

const { HttpError } = require("./utils/httpError");
const logger = require("./utils/logger");
const { IS_PROD, IS_DEV, list, int } = require("./config/env");
const { limiter, ipBanGuard } = require("./middleware/rateLimit");
require("./utils/zodFa"); // پیام‌های خطای فارسی برای اعتبارسنجی

const app = express();

// ========== پروکسی ==========
// فقط وقتی پشت reverse proxy (nginx) هستید تنظیم کنید؛ وگرنه X-Forwarded-For قابل جعل است
// و محدودیت نرخ / مسدودسازی IP دور زده می‌شود. مثال: TRUST_PROXY=1  یا  TRUST_PROXY=loopback
if (process.env.TRUST_PROXY) {
  const v = process.env.TRUST_PROXY;
  app.set("trust proxy", /^\d+$/.test(v) ? Number(v) : v);
}
app.disable("x-powered-by");
app.set("etag", false);

// ========== Query string: فقط مقدار ساده (جلوگیری از HTTP Parameter Pollution) ==========
app.set("query parser", (qs) => {
  const out = Object.create(null);
  for (const [k, v] of new URLSearchParams(qs)) {
    if (!(k in out) && k.length <= 50) out[k] = v.slice(0, 200);
  }
  return out;
});

// ========== شناسه درخواست + Log دسترسی ==========
app.use((req, res, next) => {
  const incoming = req.get("x-request-id");
  req.id = incoming && /^[\w-]{8,64}$/.test(incoming) ? incoming : crypto.randomUUID();
  res.setHeader("X-Request-Id", req.id);
  const started = process.hrtime.bigint();
  res.on("finish", () => {
    logger.info("http_access", {
      requestId: req.id,
      ip: req.ip,
      method: req.method,
      path: req.originalUrl.split("?")[0].slice(0, 300),
      status: res.statusCode,
      ms: Number((process.hrtime.bigint() - started) / 1_000_000n),
      userId: req.user?.id,
    });
  });
  next();
});

// ========== هدرهای امنیتی ==========
app.use(
  helmet({
    // API فقط JSON برمی‌گرداند؛ هیچ منبعی اجرا/بارگذاری نمی‌شود
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'none'"],
      },
    },
    strictTransportSecurity: { maxAge: 31536000, includeSubDomains: true, preload: false },
    frameguard: { action: "deny" },
    referrerPolicy: { policy: "no-referrer" },
    crossOriginResourcePolicy: { policy: "same-site" },
  }),
);
app.use((req, res, next) => {
  // پاسخ‌ها حاوی اطلاعات شخصی‌اند و نباید در cache مرورگر/پروکسی بمانند
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  next();
});

// ========== CORS (فقط دامنه‌های مجاز) ==========
const allowedOrigins = new Set(list(process.env.CORS_ORIGIN));
// در محیط توسعه همه پورت‌های localhost / 127.0.0.1 و آدرس‌های شبکه محلی مجازند (علاوه بر CORS_ORIGIN)
const devOrigin =
  /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$/;
if (!IS_PROD) {
  // Chrome (Private Network Access): درخواست از آدرس شبکه محلی به localhost
  app.use((req, res, next) => {
    if (req.method === "OPTIONS" && req.headers["access-control-request-private-network"]) {
      res.setHeader("Access-Control-Allow-Private-Network", "true");
    }
    next();
  });
}
app.use(
  cors({
    origin(origin, cb) {
      if (!origin) return cb(null, true); // درخواست‌های غیرمرورگری (curl، سرور به سرور)
      if (allowedOrigins.has(origin) || (!IS_PROD && devOrigin.test(origin))) {
        return cb(null, true);
      }
      logger.warn("cors_rejected", { origin });
      return cb(null, false);
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    allowedHeaders: ["Authorization", "Content-Type", "X-Session-Token", "X-Request-Id", "Idempotency-Key"],
    exposedHeaders: ["X-Request-Id", "Retry-After", "RateLimit-Limit", "RateLimit-Remaining", "RateLimit-Reset"],
    maxAge: 600,
  }),
);

// ========== مسدودسازی IP و محدودیت نرخ سراسری ==========
app.use(ipBanGuard);
app.use(limiter({ name: "global", windowSec: 60, max: int(process.env.RATE_LIMIT_GLOBAL_PER_MIN, 300) }));

// ========== بدنه درخواست (فقط JSON با حجم محدود) ==========
app.use(express.json({ limit: process.env.JSON_BODY_LIMIT || "1mb", strict: true }));
app.use(cookieParser());

// شناسه‌های عددی مسیرها
app.param("id", (req, res, next, id) => {
  if (!/^\d{1,10}$/.test(id)) return next(new HttpError(400, "شناسه نامعتبر است"));
  next();
});

// ========== Routes ==========
app.get("/health", (req, res) => res.json({ success: true, status: "ok" }));

app.use("/api/auth", require("./routes/auth")); // احراز هویت (OTP موبایل/ایمیل + رمز عبور + MFA)
app.use("/api/admin", require("./routes/admin")); // مدیریت کاربران و تعرفه‌ها (فقط مدیر)
app.use("/api/files", require("./routes/files")); // آپلود/دانلود فایل
app.use("/api/base-info", require("./routes/baseInfo")); // داده‌های اولیه (اطلاعات پایه اسناد)
app.use("/api/simulator", require("./routes/simulator")); // شبیه‌ساز سازمان ثبت
app.use("/api/docs", require("./routes/docs")); // مستندات سامانه

const requestRoutes = require("./routes/requests");
app.use("/api/maps", requestRoutes.maps); // تهیه نقشه ثبتی
app.use("/api/claims", requestRoutes.claims); // درج ادعا
app.use("/api/action-certificates", requestRoutes.actionCertificates); // درج گواهی اقدام
app.use("/api/logs", require("./routes/logs")); // Log ها برای سازمان (ماده ۴) و Log امنیتی

// مستندات تعاملی API؛ سیاست CSP محدودتر Helmet فقط برای صفحه Swagger بازنویسی می‌شود.
const swaggerUi = require("swagger-ui-express");
const openapiSpec = require("./docs/openapi");
app.get("/api-docs.json", (req, res) => res.json(openapiSpec));
app.use("/api-docs", (req, res, next) => {
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'",
  );
  next();
});
app.use(
  "/api-docs",
  swaggerUi.serve,
  swaggerUi.setup(openapiSpec, {
    customSiteTitle: "مستندات API سامانه کارگزاری ثبت اسناد",
    swaggerOptions: { persistAuthorization: true, displayRequestDuration: true, filter: true, docExpansion: "list" },
  }),
);

// ========== Error Handling ==========
app.use((req, res, next) => {
  next(new HttpError(404, "مسیر یافت نشد"));
});

// eslint-disable-next-line no-unused-vars
app.use((error, req, res, next) => {
  let status = error.status || error.statusCode || 500;
  let message = error.message || "خطای داخلی سرور";
  let details = error.details;

  if (error instanceof multer.MulterError) {
    status = 400;
    message = error.code === "LIMIT_FILE_SIZE" ? "حجم فایل بیش از حد مجاز است" : "خطا در آپلود فایل";
  } else if (error.name === "SequelizeValidationError") {
    status = 400;
    message = "اطلاعات نامعتبر است";
    details = error.errors.map((e) => ({ field: e.path, message: e.message }));
  } else if (error.name === "SequelizeUniqueConstraintError") {
    status = 409;
    message = "رکورد تکراری است";
    details = error.errors.map((e) => ({ field: e.path, message: "این مقدار قبلاً ثبت شده است" }));
  } else if (error.type === "entity.parse.failed") {
    status = 400;
    message = "بدنه JSON نامعتبر است";
  } else if (error.type === "entity.too.large") {
    status = 413;
    message = "حجم درخواست بیش از حد مجاز است";
  }

  if (status === 403) {
    require("./services/securityLog").record("access.denied", { req, details: { message } });
  }
  if (status >= 500) {
    // جزئیات فنی فقط در Log سرور؛ کاربر فقط پیام عمومی و شناسه درخواست می‌بیند
    logger.error("unhandled_error", { requestId: req.id, error: error.message, stack: error.stack, name: error.name });
    message = "خطای داخلی سرور";
    details = undefined;
  }

  res.status(status).json({
    success: false,
    message,
    errors: details,
    requestId: status >= 500 ? req.id : undefined,
    stack: IS_DEV && status >= 500 ? error.stack : undefined,
  });
});

module.exports = app;
