/**
 * ثبت رویدادهای امنیتی
 *  - در جدول SecurityEvent (append-only با زنجیره هش SHA-256 → تشخیص دستکاری/حذف)
 *  - هم‌زمان به صورت JSON روی stdout برای ارسال به SIEM
 *
 * هر رویداد: زمان، IP، هویت کاربر، endpoint، شناسه درخواست و جزئیات (بدون داده حساس).
 */
const crypto = require("crypto");
const { sequelize, SecurityEvent } = require("../models");
const logger = require("../utils/logger");
const { redact } = require("../utils/redact");

const GENESIS = "0".repeat(64);
const CHAIN_LOCK = 734001; // کلید advisory lock برای سریال کردن زنجیره

const SEVERITY = {
  "auth.login.success": "info",
  "auth.login.failure": "warn",
  "auth.otp.sent": "info",
  "auth.otp.failure": "warn",
  "auth.mfa.challenge": "info",
  "auth.mfa.failure": "warn",
  "auth.lockout": "high",
  "auth.ip_banned": "high",
  "auth.refresh.reuse_detected": "critical",
  "auth.logout": "info",
  "auth.password_changed": "info",
  "auth.session_revoked": "info",
  "access.denied": "warn",
  "rate_limit.exceeded": "warn",
  "admin.user.created": "info",
  "admin.user.updated": "info",
  "admin.user.role_changed": "high",
  "admin.user.status_changed": "high",
  "admin.user.password_reset": "high",
  "admin.user.deleted": "high",
  "admin.user.erased": "high",
  "admin.tariff.updated": "info",
  "file.download": "info",
};

/** JSON با کلیدهای مرتب در همه سطوح (JSONB ترتیب کلیدها را حفظ نمی‌کند) */
function stable(v) {
  if (v === null || typeof v !== "object") return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  return `{${Object.keys(v)
    .sort()
    .filter((k) => v[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${stable(v[k])}`)
    .join(",")}}`;
}
const canonical = stable;

function computeHash(prevHash, row) {
  return crypto
    .createHash("sha256")
    .update(
      prevHash +
        canonical({
          event: row.event,
          severity: row.severity,
          userId: row.userId ?? null,
          actorId: row.actorId ?? null,
          ip: row.ip ?? null,
          path: row.path ?? null,
          requestId: row.requestId ?? null,
          details: row.details ?? null,
          createdAt: new Date(row.createdAt).toISOString(),
        }),
    )
    .digest("hex");
}

function fromRequest(req) {
  if (!req) return {};
  return {
    ip: req.ip || null,
    userAgent: String(req.headers?.["user-agent"] || "").slice(0, 300) || null,
    method: req.method,
    path: String(req.originalUrl || req.url || "").split("?")[0].slice(0, 300),
    requestId: req.id || null,
    actorId: req.user?.id ?? null,
  };
}

/**
 * @param {string} event نام رویداد (مثلاً auth.login.failure)
 * @param {object} opts { req, userId, actorId, details, severity }
 * هرگز throw نمی‌کند؛ خطای ثبت Log نباید پاسخ را خراب کند.
 */
async function record(event, { req, userId = null, actorId, details = null, severity } = {}) {
  const base = fromRequest(req);
  const row = {
    event,
    severity: severity || SEVERITY[event] || "info",
    userId,
    actorId: actorId !== undefined ? actorId : base.actorId,
    ip: base.ip,
    userAgent: base.userAgent,
    method: base.method,
    path: base.path,
    requestId: base.requestId,
    // رفت‌وبرگشت JSON تا مقدار هش‌شده دقیقاً همان چیزی باشد که در JSONB ذخیره می‌شود
    details: details ? JSON.parse(JSON.stringify(redact(details))) : null,
  };
  (row.severity === "info" ? logger.info : logger.warn)("security_event", { ...row, userAgent: undefined });

  try {
    await sequelize.transaction(async (t) => {
      await sequelize.query(`SELECT pg_advisory_xact_lock(${CHAIN_LOCK})`, { transaction: t });
      const last = await SecurityEvent.findOne({ order: [["id", "DESC"]], attributes: ["hash"], transaction: t });
      const prevHash = last?.hash || GENESIS;
      const createdAt = new Date();
      const hash = computeHash(prevHash, { ...row, createdAt });
      await SecurityEvent.create({ ...row, prevHash, hash, createdAt }, { transaction: t });
    });
  } catch (e) {
    logger.error("security_event_write_failed", { event, error: e.message });
  }
}

/** بررسی یکپارچگی زنجیره: اولین ردیف دستکاری‌شده یا گسستگی را برمی‌گرداند */
async function verifyChain({ batch = 1000 } = {}) {
  let prev = GENESIS;
  let lastId = 0;
  let checked = 0;
  for (;;) {
    const rows = await SecurityEvent.findAll({
      where: { id: { [require("sequelize").Op.gt]: lastId } },
      order: [["id", "ASC"]],
      limit: batch,
      raw: true,
    });
    if (!rows.length) break;
    for (const r of rows) {
      if (r.prevHash !== prev) return { valid: false, checked, brokenAtId: r.id, reason: "prevHash mismatch (حذف یا جابه‌جایی ردیف)" };
      if (computeHash(prev, r) !== r.hash) return { valid: false, checked, brokenAtId: r.id, reason: "hash mismatch (تغییر محتوا)" };
      prev = r.hash;
      lastId = r.id;
      checked++;
    }
  }
  return { valid: true, checked };
}

module.exports = { record, verifyChain };
