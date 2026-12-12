/**
 * حذف/ماسک داده‌های حساس پیش از ثبت در Log (رمز، کد یکبارمصرف، توکن‌ها)
 */
const SENSITIVE = new Set([
  "otp",
  "code",
  "devotp",
  "devcode",
  "password",
  "currentpassword",
  "newpassword",
  "token",
  "sessiontoken",
  "mfatoken",
  "authorization",
  "cookie",
  "secret",
  "verificationcode",
  "emailverificationcode",
]);

function redact(value, depth = 0) {
  if (value === null || typeof value !== "object" || depth > 8) return value;
  if (value instanceof Date) return value;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = SENSITIVE.has(k.toLowerCase()) ? (v == null ? v : "***") : redact(v, depth + 1);
  }
  return out;
}

/** ماسک شماره موبایل / کد ملی برای Log خوانا: 0912***4567 */
const maskId = (s) => (s && String(s).length > 6 ? `${String(s).slice(0, 4)}***${String(s).slice(-3)}` : s);

module.exports = { redact, maskId };
