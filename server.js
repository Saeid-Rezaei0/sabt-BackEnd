require("./config/env");

const http = require("http");
const app = require("./app");
const { sequelize } = require("./models");
const redis = require("./config/redis");
const logger = require("./utils/logger");

const server = http.createServer(app);
const PORT = process.env.PORT || 4000;

// محدودیت زمانی اتصال‌ها (در برابر Slowloris و اتصال‌های معلق)
server.headersTimeout = 20_000;
server.requestTimeout = 120_000; // آپلود فایل تا ۲۰ مگابایت
server.keepAliveTimeout = 5_000;
server.maxHeadersCount = 100;

async function startServer() {
  try {
    await sequelize.authenticate();
    logger.info("postgres connected");
    // داده‌های اولیه (اطلاعات پایه اسناد) پیش از پذیرش درخواست‌ها در کش بارگذاری می‌شود
    await require("./services/baseInfo").load();
    logger.info("base info loaded");
  } catch (err) {
    logger.error("postgres connection failed", { error: err.message });
  }

  if (redis.status !== "ready") {
    await new Promise((resolve) => {
      redis.once("ready", resolve);
      setTimeout(resolve, 5000);
    });
  }

  server.listen(PORT, "0.0.0.0", () => logger.info("server listening", { port: Number(PORT) }));
}

async function shutdown(signal) {
  logger.info("shutting down", { signal });
  server.close(async () => {
    try {
      await sequelize.close();
    } catch (e) {}
    try {
      await redis.quit();
    } catch (e) {}
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

// پس از خطای پیش‌بینی‌نشده، وضعیت فرایند قابل اعتماد نیست: Log و خروج (داکر دوباره اجرا می‌کند)
process.on("uncaughtException", (err) => {
  logger.error("uncaught_exception", { error: err.message, stack: err.stack });
  process.exit(1);
});
process.on("unhandledRejection", (reason) => {
  logger.error("unhandled_rejection", { error: String(reason?.message || reason), stack: reason?.stack });
});

startServer();
