/**
 * ساخت کاربر مدیر اولیه (idempotent)
 *   node scripts/create-admin.js
 * متغیرها: ADMIN_FIRST_NAME, ADMIN_LAST_NAME, ADMIN_NATIONAL_CODE, ADMIN_PHONE, ADMIN_EMAIL, ADMIN_PASSWORD
 */
require("dotenv").config();
const { Op } = require("sequelize");
const { sequelize, User } = require("../models");
const { isValidNationalCode } = require("../utils/validators");

async function main() {
  const data = {
    firstName: process.env.ADMIN_FIRST_NAME || "مدیر",
    lastName: process.env.ADMIN_LAST_NAME || "سامانه",
    nationalCode: process.env.ADMIN_NATIONAL_CODE,
    phone: process.env.ADMIN_PHONE,
    email: process.env.ADMIN_EMAIL || null,
    password: process.env.ADMIN_PASSWORD,
  };
  if (!data.nationalCode || !data.phone || !data.password) {
    console.log("ℹ️  ADMIN_NATIONAL_CODE / ADMIN_PHONE / ADMIN_PASSWORD تنظیم نشده؛ ساخت مدیر رد شد");
    return;
  }
  if (!isValidNationalCode(data.nationalCode)) throw new Error("ADMIN_NATIONAL_CODE نامعتبر است");

  const existing = await User.findOne({
    where: { [Op.or]: [{ nationalCode: data.nationalCode }, { phone: data.phone }] },
    paranoid: false,
  });
  if (existing) {
    console.log(`ℹ️  کاربر مدیر (${existing.phone}) از قبل وجود دارد`);
    return;
  }
  await User.create({ ...data, role: "admin", accountStatus: "active", authMethod: "phone" });
  console.log(`✅ کاربر مدیر ساخته شد: ${data.phone}`);
}

main()
  .catch((e) => {
    console.error("❌ ساخت مدیر ناموفق:", e.message);
    process.exitCode = 1;
  })
  .finally(() => sequelize.close());
