// اعتبارسنجی شناسه‌های ایرانی و توابع تاریخ

/** اعتبارسنجی کد ملی ۱۰ رقمی (الگوریتم رقم کنترل) */
function isValidNationalCode(code) {
  if (typeof code !== "string" || !/^\d{10}$/.test(code)) return false;
  if (/^(\d)\1{9}$/.test(code)) return false;
  const check = Number(code[9]);
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(code[i]) * (10 - i);
  const r = sum % 11;
  return r < 2 ? check === r : check === 11 - r;
}

/** اعتبارسنجی شناسه ملی ۱۱ رقمی اشخاص حقوقی */
function isValidLegalNationalId(id) {
  if (typeof id !== "string" || !/^\d{11}$/.test(id)) return false;
  if (/^(\d)\1{10}$/.test(id)) return false;
  const coefficients = [29, 27, 23, 19, 17, 29, 27, 23, 19, 17];
  const d = Number(id[9]) + 2;
  let sum = 0;
  for (let i = 0; i < 10; i++) sum += (Number(id[i]) + d) * coefficients[i];
  let r = sum % 11;
  if (r === 10) r = 0;
  return r === Number(id[10]);
}

function isValidMobile(phone) {
  return typeof phone === "string" && /^09\d{9}$/.test(phone);
}

function isValidPostalCode(code) {
  return typeof code === "string" && /^\d{10}$/.test(code);
}

/** سن کامل بر حسب سال */
function ageInYears(birthDate, at = new Date()) {
  const b = new Date(birthDate);
  let age = at.getFullYear() - b.getFullYear();
  const m = at.getMonth() - b.getMonth();
  if (m < 0 || (m === 0 && at.getDate() < b.getDate())) age--;
  return age;
}

function addMonths(date, months) {
  const d = new Date(date);
  d.setMonth(d.getMonth() + months);
  return d;
}

function addYears(date, years) {
  const d = new Date(date);
  d.setFullYear(d.getFullYear() + years);
  return d;
}

/** فاصله دو نقطه جغرافیایی (متر) - فرمول haversine */
function distanceMeters(a, b) {
  const R = 6371000;
  const toRad = (x) => (x * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** تبدیل اعداد فارسی/عربی به انگلیسی */
function toEnglishDigits(str) {
  if (typeof str !== "string") return str;
  return str
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632));
}

module.exports = {
  isValidNationalCode,
  isValidLegalNationalId,
  isValidMobile,
  isValidPostalCode,
  ageInYears,
  addMonths,
  addYears,
  distanceMeters,
  toEnglishDigits,
};
