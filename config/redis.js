/**
 * اتصال Redis
 *   REDIS_URL=redis://:password@host:6379      (با رمز)
 *   REDIS_URL=rediss://:password@host:6380     (با TLS)
 */
require("./env");
const Redis = require("ioredis");
const logger = require("../utils/logger");

const options = {
  maxRetriesPerRequest: 3,
  enableReadyCheck: true,
  connectTimeout: 10000,
  retryStrategy: (times) => Math.min(times * 500, 5000),
};

const redis = process.env.REDIS_URL
  ? new Redis(process.env.REDIS_URL, options)
  : new Redis({
      host: process.env.REDIS_HOST || "localhost",
      port: Number(process.env.REDIS_PORT || 6379),
      password: process.env.REDIS_PASSWORD || undefined,
      ...options,
    });

redis.on("ready", () => logger.info("redis ready"));
redis.on("error", (err) => logger.warn("redis error", { error: err.message }));

module.exports = redis;
