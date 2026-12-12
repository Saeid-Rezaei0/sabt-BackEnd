/**
 * توکن‌ها و نشست‌ها
 *
 *  Access token (JWT):
 *    - الگوریتم صریح HS256 (هم در امضا و هم در اعتبارسنجی؛ none پذیرفته نمی‌شود)
 *    - claims: sub (کاربر)، sid (نشست)، role، iss، aud، exp (پیش‌فرض ۱۵ دقیقه)، jti
 *  Session / Refresh token:
 *    - رشته تصادفی ۲۵۶ بیتی؛ فقط هش SHA-256 آن در دیتابیس ذخیره می‌شود
 *    - هر بار refresh، توکن جدید صادر و توکن قبلی باطل می‌شود (Rotation)
 *    - استفاده مجدد از توکن باطل‌شده = نشانه سرقت ← همه نشست‌های کاربر باطل می‌شوند
 *    - انقضای مطلق (SESSION_TTL_DAYS) و انقضا در صورت عدم فعالیت (SESSION_IDLE_HOURS)
 *  MFA:
 *    - چالش با کد ۶ رقمی پیامکی در Redis (هش‌شده، حداکثر ۵ تلاش، ۵ دقیقه اعتبار)
 */
const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const { Op } = require("sequelize");

const redis = require("../config/redis");
const { int, list, IS_PROD } = require("../config/env");
const { UserSession } = require("../models");

const ALG = "HS256";
const ISSUER = process.env.JWT_ISSUER || "sabt-asnad-api";
const AUDIENCE = process.env.JWT_AUDIENCE || "sabt-asnad-client";
const ACCESS_TTL_SEC = int(process.env.JWT_ACCESS_TTL_SEC, 15 * 60);
const SESSION_TTL_MS = int(process.env.SESSION_TTL_DAYS, 30) * 864e5;
const SESSION_IDLE_MS = int(process.env.SESSION_IDLE_HOURS, 72) * 36e5;
const REUSE_GRACE_MS = int(process.env.REFRESH_REUSE_GRACE_SEC, 15) * 1000;
const MFA_TTL_SEC = 300;
const MFA_MAX_ATTEMPTS = 5;
const MFA_ROLES = new Set(list(process.env.MFA_ROLES ?? "admin"));

const sha256 = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
const randomToken = () => crypto.randomBytes(32).toString("base64url");

function secret() {
  const s = process.env.JWT_SECRET;
  if (!s) throw new Error("JWT_SECRET تنظیم نشده است");
  return s;
}

const cookieOptions = () => ({
  httpOnly: true,
  secure: IS_PROD,
  sameSite: "strict",
  path: "/api",
  maxAge: SESSION_TTL_MS,
});

// ======================= Access token =======================

function signAccess(user, session) {
  return jwt.sign({ role: user.role, sid: session.id }, secret(), {
    algorithm: ALG,
    expiresIn: ACCESS_TTL_SEC,
    issuer: ISSUER,
    audience: AUDIENCE,
    subject: String(user.id),
    jwtid: crypto.randomUUID(),
  });
}

/** @throws در صورت نامعتبر بودن امضا، الگوریتم، صادرکننده، مخاطب یا انقضا */
function verifyAccess(token) {
  const payload = jwt.verify(token, secret(), {
    algorithms: [ALG],
    issuer: ISSUER,
    audience: AUDIENCE,
    clockTolerance: 5,
  });
  const userId = parseInt(payload.sub, 10);
  if (!userId || !payload.sid) throw new Error("invalid claims");
  return { userId, sessionId: payload.sid, role: payload.role };
}

// ======================= نشست‌ها =======================

const isExpired = (s) =>
  s.isRevoked || s.expiresAt <= new Date() || Date.now() - new Date(s.lastActivityAt).getTime() > SESSION_IDLE_MS;

async function createSession(req, res, user) {
  const raw = randomToken();
  const session = await UserSession.create({
    token: sha256(raw),
    userId: user.id,
    ipAddress: req.ip,
    userAgent: String(req.headers["user-agent"] || "").slice(0, 500) || null,
    expiresAt: new Date(Date.now() + SESSION_TTL_MS),
    isRevoked: false,
    lastActivityAt: new Date(),
  });
  res.cookie("sessionToken", raw, cookieOptions());
  return { token: signAccess(user, session), sessionToken: raw, expiresIn: ACCESS_TTL_SEC, session };
}

/** نشست معتبر متناظر با توکن خام (برای middleware) */
async function findActiveSession(raw, { userId, sessionId }) {
  if (!raw) return null;
  const s = await UserSession.findOne({ where: { token: sha256(raw), id: sessionId, userId } });
  if (!s || isExpired(s)) return null;
  return s;
}

/**
 * چرخش توکن نشست
 * @returns {{ status: "ok", session, sessionToken } | { status: "invalid" } | { status: "reuse", session }}
 */
async function rotateSession(raw) {
  if (!raw) return { status: "invalid" };
  const hash = sha256(raw);
  const session = await UserSession.findOne({ where: { token: hash } });
  if (session) {
    if (isExpired(session)) return { status: "invalid" };
    const next = randomToken();
    await session.update({ previousToken: hash, token: sha256(next), rotatedAt: new Date(), lastActivityAt: new Date() });
    return { status: "ok", session, sessionToken: next };
  }
  const old = await UserSession.findOne({ where: { previousToken: hash } });
  if (!old) return { status: "invalid" };
  // درخواست هم‌زمان مشروع (مثلاً دو تب) در چند ثانیه اول: فقط رد، بدون ابطال
  if (old.rotatedAt && Date.now() - new Date(old.rotatedAt).getTime() < REUSE_GRACE_MS) return { status: "invalid" };
  await revokeAllSessions(old.userId);
  return { status: "reuse", session: old };
}

async function revokeSessionByToken(raw) {
  if (!raw) return null;
  const s = await UserSession.findOne({ where: { token: sha256(raw) } });
  if (s) await s.update({ isRevoked: true });
  return s;
}

function revokeAllSessions(userId, exceptSessionId) {
  const where = { userId, isRevoked: false };
  if (exceptSessionId) where.id = { [Op.ne]: exceptSessionId };
  return UserSession.update({ isRevoked: true }, { where });
}

// ======================= MFA =======================

const requiresMfa = (user) => MFA_ROLES.has(user.role);

async function createMfaChallenge(user) {
  const mfaToken = randomToken();
  const code = String(crypto.randomInt(100000, 1000000));
  await redis.setex(
    `mfa:${sha256(mfaToken)}`,
    MFA_TTL_SEC,
    JSON.stringify({ userId: user.id, codeHash: sha256(`${user.id}:${code}`), attempts: 0 }),
  );
  return { mfaToken, code, expiresInSec: MFA_TTL_SEC };
}

/** @returns {{ ok: true, userId } | { ok: false, reason: "expired"|"invalid"|"locked", userId? }} */
async function verifyMfaChallenge(mfaToken, code) {
  const key = `mfa:${sha256(mfaToken || "")}`;
  const data = JSON.parse((await redis.get(key)) || "null");
  if (!data) return { ok: false, reason: "expired" };
  const a = Buffer.from(sha256(`${data.userId}:${code}`));
  const b = Buffer.from(data.codeHash);
  if (/^\d{6}$/.test(String(code || "")) && crypto.timingSafeEqual(a, b)) {
    await redis.del(key);
    return { ok: true, userId: data.userId };
  }
  data.attempts += 1;
  if (data.attempts >= MFA_MAX_ATTEMPTS) {
    await redis.del(key);
    return { ok: false, reason: "locked", userId: data.userId };
  }
  const ttl = await redis.ttl(key);
  await redis.setex(key, Math.max(ttl, 1), JSON.stringify(data));
  return { ok: false, reason: "invalid", userId: data.userId };
}

module.exports = {
  ACCESS_TTL_SEC,
  cookieOptions,
  signAccess,
  verifyAccess,
  createSession,
  findActiveSession,
  rotateSession,
  revokeSessionByToken,
  revokeAllSessions,
  requiresMfa,
  createMfaChallenge,
  verifyMfaChallenge,
  MFA_ROLES,
};
