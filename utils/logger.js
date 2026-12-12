/**
 * Logger ساخت‌یافته (JSON در هر خط) روی stdout
 * قابل ارسال مستقیم به SIEM / ELK / Loki / Graylog با یک log shipper (Filebeat, Vector, Fluent Bit).
 * داده‌های حساس قبل از نوشتن ماسک می‌شوند.
 */
const { redact } = require("./redact");

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const MIN = LEVELS[process.env.LOG_LEVEL] || LEVELS.info;

function write(level, msg, fields = {}) {
  if (LEVELS[level] < MIN) return;
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    service: "sabt-asnad-api",
    msg,
    ...redact(fields),
  });
  (level === "error" || level === "warn" ? process.stderr : process.stdout).write(line + "\n");
}

module.exports = {
  debug: (m, f) => write("debug", m, f),
  info: (m, f) => write("info", m, f),
  warn: (m, f) => write("warn", m, f),
  error: (m, f) => write("error", m, f),
};
