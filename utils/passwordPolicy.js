/**
 * سیاست رمز عبور (بر اساس NIST SP 800-63B):
 * طول کافی مهم‌تر از قواعد ترکیب کاراکتر است؛ رمزهای رایج، تکراری، ترتیبی و
 * رمزهای شامل اطلاعات هویتی کاربر رد می‌شوند.
 */
const { int } = require("../config/env");

const MIN = int(process.env.PASSWORD_MIN_LENGTH, 8);
const MAX = 128;

const COMMON = new Set([
  "password", "password1", "password123", "p@ssw0rd", "passw0rd", "qwerty123", "qwertyuiop",
  "12345678", "123456789", "1234567890", "11111111", "00000000", "123123123", "abc12345",
  "admin123", "admin@123", "administrator", "iloveyou", "welcome1", "letmein123",
  "1q2w3e4r", "1qaz2wsx", "zaq12wsx", "asdfghjk", "asdf1234", "football", "baseball",
  "sunshine", "princess", "dragon123", "monkey123", "changeme", "default123",
  "09123456789", "0912345678", "iran1234", "tehran123",
]);

function isSequential(p) {
  const s = p.toLowerCase();
  let asc = 1;
  let desc = 1;
  for (let i = 1; i < s.length; i++) {
    const d = s.charCodeAt(i) - s.charCodeAt(i - 1);
    asc = d === 1 ? asc + 1 : 1;
    desc = d === -1 ? desc + 1 : 1;
    if (asc >= 6 || desc >= 6) return true;
  }
  return false;
}

/**
 * @returns {string|null} پیام خطا یا null در صورت قابل قبول بودن
 */
function checkPassword(password, user = {}) {
  const p = String(password ?? "");
  if (p.length < MIN) return `رمز عبور باید حداقل ${MIN} کاراکتر باشد`;
  if (p.length > MAX) return `رمز عبور حداکثر ${MAX} کاراکتر است`;
  if (/^(.)\1+$/.test(p)) return "رمز عبور نباید از یک کاراکتر تکراری تشکیل شده باشد";
  if (COMMON.has(p.toLowerCase())) return "این رمز عبور بسیار رایج است؛ رمز دیگری انتخاب کنید";
  if (isSequential(p) && p.length <= 10) return "رمز عبور نباید دنباله‌ای ساده (مثل 12345678) باشد";
  const lower = p.toLowerCase();
  const identifiers = [user.phone, user.nationalCode, user.email && String(user.email).split("@")[0]]
    .filter((x) => x && String(x).length >= 4)
    .map((x) => String(x).toLowerCase());
  if (identifiers.some((id) => lower.includes(id))) {
    return "رمز عبور نباید شامل شماره موبایل، کد ملی یا ایمیل شما باشد";
  }
  return null;
}

module.exports = { checkPassword, PASSWORD_MIN_LENGTH: MIN };
