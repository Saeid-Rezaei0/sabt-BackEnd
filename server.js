require("dotenv").config();

const http = require("http");
const app = require("./app");
const { sequelize } = require("./models");
const redis = require("./config/redis");

const server = http.createServer(app);
const PORT = process.env.PORT || 3000;

async function startServer() {
  // ۱. اتصال دیتابیس
  try {
    await sequelize.authenticate();
    console.log("✅ Connected to PostgreSQL");
  } catch (err) {
    console.error("❌ PostgreSQL error:", err.message);
  }

  // ۲. بررسی Redis
  try {
    if (redis.status !== "ready") {
      await new Promise((resolve) => {
        redis.once("ready", resolve);
        setTimeout(resolve, 5000);
      });
    }
    console.log("✅ Redis check done");
  } catch (err) {
    console.warn("⚠️ Redis skipped:", err.message);
  }

  // ۳. راه‌اندازی سرور
  server.listen(PORT, "0.0.0.0", () => {
    console.log(`✅ Server running on http://0.0.0.0:${PORT}`);
  });
}

// ========== Graceful shutdown ==========
async function shutdown(signal) {
  console.log(`\n${signal} received, shutting down...`);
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

process.on("uncaughtException", (err) => {
  console.error("🔥 Uncaught Exception:", err);
});

process.on("unhandledRejection", (reason) => {
  console.error("🔥 Unhandled Rejection:", reason);
});

startServer();
