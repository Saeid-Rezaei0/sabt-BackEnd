const Redis = require("ioredis");

const REDIS_URL = process.env.REDIS_URL;
const REDIS_HOST = process.env.REDIS_HOST || "localhost";
const REDIS_PORT = Number(process.env.REDIS_PORT || 6379);

console.log("REDIS_URL exists:", !!REDIS_URL);
console.log("REDIS_HOST:", REDIS_HOST);
console.log("REDIS_PORT:", REDIS_PORT);

const commonOptions = {
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
  connectTimeout: 10000,
  lazyConnect: false,
  retryStrategy: (times) => {
    if (times > 5) {
      console.error(`❌ Redis retry failed after ${times} attempts`);
      return null;
    }
    return Math.min(times * 500, 3000);
  },
};

const redis = REDIS_URL
  ? new Redis(REDIS_URL, commonOptions)
  : new Redis({ host: REDIS_HOST, port: REDIS_PORT, ...commonOptions });

redis.on("connect", () => console.log("🔄 Redis connecting..."));
redis.on("ready", () => console.log("✅ Redis connected & ready"));
redis.on("error", (err) => console.warn("⚠️ Redis error:", err.message));
redis.on("close", () => console.warn("🔌 Redis connection closed"));

module.exports = redis;
// const Redis = require("ioredis");

// const REDIS_URL = process.env.REDIS_URL;
// const REDIS_HOST = process.env.REDIS_HOST || "localhost";
// const REDIS_PORT = Number(process.env.REDIS_PORT || 6379);

// const commonOptions = {
//   maxRetriesPerRequest: null,
//   enableReadyCheck: false,
//   retryStrategy: (times) => {
//     if (times > 20) {
//       console.error(`❌ Redis retry failed after ${times} attempts, giving up`);
//       return null;
//     }
//     const delay = Math.min(times * 200, 3000);
//     console.log(`🔄 Redis retry attempt ${times}, waiting ${delay}ms`);
//     return delay;
//   },
//   reconnectOnError: (err) => {
//     console.warn("Redis reconnectOnError:", err.message);
//     return true; // تلاش مجدد برای هر خطایی
//   },
// };

// const redis = REDIS_URL
//   ? new Redis(REDIS_URL, commonOptions)
//   : new Redis({ host: REDIS_HOST, port: REDIS_PORT, ...commonOptions });

// redis.on("connect", () => console.log("🔄 Redis connecting..."));
// redis.on("ready", () => console.log("✅ Redis connected & ready"));
// redis.on("error", (err) => console.warn("⚠️ Redis error:", err.message));
// redis.on("close", () => console.warn("🔌 Redis connection closed"));

// module.exports = redis;
