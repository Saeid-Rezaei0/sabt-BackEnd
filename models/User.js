const crypto = require("crypto");
const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");
const bcrypt = require("bcryptjs");
const { ROLES } = require("../config/constants");
const { isValidNationalCode } = require("../utils/validators");

const OTP_TTL_MS = 2 * 60 * 1000; // ۲ دقیقه
// هزینه bcrypt (هر واحد = دو برابر زمان). ۱۲ ≈ ۲۰۰ تا ۳۰۰ میلی‌ثانیه
const BCRYPT_ROUNDS = Math.max(10, parseInt(process.env.BCRYPT_ROUNDS, 10) || 12);
// هش ساختگی برای مقایسه وقتی کاربر وجود ندارد (یکسان‌سازی زمان پاسخ - جلوگیری از کشف نام کاربری)
const DUMMY_HASH = bcrypt.hashSync("dummy-password-for-timing", BCRYPT_ROUNDS);
// کاربران توسط مدیر ساخته می‌شوند؛ ثبت‌نام خودکار با OTP فقط در صورت فعال بودن این متغیر
const ALLOW_SELF_REGISTER = process.env.ALLOW_SELF_REGISTER === "true";

const User = sequelize.define(
  "User",
  {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true,
    },

    phone: {
      type: DataTypes.STRING(11),
      allowNull: true,
      unique: true,
      validate: { is: /^09\d{9}$/ },
    },
    email: {
      type: DataTypes.STRING,
      allowNull: true,
      unique: true,
      validate: { isEmail: true },
    },
    password: {
      type: DataTypes.STRING,
      allowNull: true,
    },

    // ========== کد تأیید موبایل (هش SHA-256، نه مقدار خام) ==========
    verificationCode: { type: DataTypes.STRING(64), allowNull: true },
    verificationCodeExpires: { type: DataTypes.DATE, allowNull: true },
    isPhoneVerified: { type: DataTypes.BOOLEAN, defaultValue: false },

    // ========== کد تأیید ایمیل ==========
    emailVerificationCode: { type: DataTypes.STRING(64), allowNull: true },
    emailVerificationCodeExpires: { type: DataTypes.DATE, allowNull: true },
    isEmailVerified: { type: DataTypes.BOOLEAN, defaultValue: false },

    // ========== اطلاعات شخصی ==========
    firstName: { type: DataTypes.STRING(100), allowNull: true },
    lastName: { type: DataTypes.STRING(100), allowNull: true },
    fullName: { type: DataTypes.STRING, allowNull: true },
    nationalCode: {
      type: DataTypes.STRING(10),
      allowNull: true,
      unique: true,
      validate: {
        isNationalCode(value) {
          if (value && !isValidNationalCode(value)) {
            throw new Error("کد ملی نامعتبر است");
          }
        },
      },
    },
    birthDate: { type: DataTypes.DATEONLY, allowNull: true },

    // ========== نقش و دسترسی ==========
    role: {
      type: DataTypes.STRING(30),
      allowNull: false,
      defaultValue: ROLES.APPLICANT,
      validate: { isIn: [Object.values(ROLES)] },
    },
    mustChangePassword: { type: DataTypes.BOOLEAN, defaultValue: false },
    lastLoginAt: { type: DataTypes.DATE, allowNull: true },
    createdById: { type: DataTypes.INTEGER, allowNull: true },

    // ========== اطلاعات شغلی/شرکتی ==========
    jobTitle: { type: DataTypes.STRING, allowNull: true },
    companyName: { type: DataTypes.STRING, allowNull: true },
    companyBrandName: { type: DataTypes.STRING, allowNull: true },
    registrationNumber: { type: DataTypes.STRING, allowNull: true },
    economicCode: { type: DataTypes.STRING, allowNull: true },
    businessType: { type: DataTypes.STRING, allowNull: true },
    headquartersAddress: { type: DataTypes.TEXT, allowNull: true },
    landlinePhone: { type: DataTypes.STRING(20), allowNull: true },
    whatsappNumber: { type: DataTypes.STRING(15), allowNull: true },
    telegramId: { type: DataTypes.STRING, allowNull: true },
    wechatId: { type: DataTypes.STRING, allowNull: true },

    // ========== وضعیت احراز هویت (KYC) ==========
    verificationStatus: {
      type: DataTypes.STRING,
      defaultValue: "pending",
    },

    // ========== وضعیت حساب ==========
    accountStatus: {
      type: DataTypes.STRING,
      defaultValue: "active",
    },
    accountStatusReason: { type: DataTypes.TEXT, allowNull: true },
    accountStatusDate: { type: DataTypes.DATE, allowNull: true },
    // حق فراموش شدن: زمان ناشناس‌سازی اطلاعات شخصی
    erasedAt: { type: DataTypes.DATE, allowNull: true },

    // ========== روش احراز هویت ==========
    authMethod: {
      type: DataTypes.ENUM("phone", "email"),
      defaultValue: "phone",
    },
  },
  {
    timestamps: true,
    freezeTableName: true,
    tableName: "User",
    paranoid: true,
    hooks: {
      beforeSave: async (user) => {
        if (user.changed("firstName") || user.changed("lastName")) {
          const name = [user.firstName, user.lastName].filter(Boolean).join(" ");
          if (name) user.fullName = name;
        }
        if (user.changed("password") && user.password) {
          user.password = await bcrypt.hash(user.password, BCRYPT_ROUNDS);
        }
      },
    },
  },
);

// ========== Helpers ==========

function normalizePhone(phone) {
  return phone.replace(/^\+98/, "0").replace(/\D/g, "");
}

function normalizeEmail(email) {
  return email.toLowerCase().trim();
}

/** کد ۶ رقمی با مولد تصادفی امن رمزنگاری */
function generateOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

/** کد یکبارمصرف به صورت هش ذخیره می‌شود (وابسته به شناسه کاربر) */
const hashOtp = (userId, code) =>
  crypto.createHmac("sha256", process.env.JWT_SECRET || "otp").update(`${userId}:${code}`).digest("hex");

function otpMatches(userId, code, stored) {
  if (!stored || !/^\d{6}$/.test(String(code || ""))) return false;
  const a = Buffer.from(hashOtp(userId, code));
  const b = Buffer.from(stored);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ========== متدهای استاتیک ==========

/**
 * صدور کد یکبارمصرف ورود. برای جلوگیری از کشف حساب‌ها (Enumeration)،
 * اگر کاربر وجود نداشته باشد یا فعال نباشد خطا برنمی‌گردد و { user: null } برمی‌گردد؛
 * کنترلر در هر حال پاسخ یکسان می‌دهد.
 */
async function issueOtp(model, where, createData, codeField, expiresField) {
  let user = await model.findOne({ where });
  if (!user) {
    if (!ALLOW_SELF_REGISTER) return { user: null, code: null };
    user = await model.create(createData);
  }
  if (user.accountStatus !== "active") return { user: null, code: null };
  const code = generateOtp();
  await user.update({
    [codeField]: hashOtp(user.id, code),
    [expiresField]: new Date(Date.now() + OTP_TTL_MS),
  });
  return { user, code };
}

User.loginOrRegister = function (phone) {
  const p = normalizePhone(phone);
  return issueOtp(this, { phone: p }, { phone: p, authMethod: "phone" }, "verificationCode", "verificationCodeExpires");
};

User.loginOrRegisterByEmail = function (email) {
  const e = normalizeEmail(email);
  return issueOtp(this, { email: e }, { email: e, phone: null, authMethod: "email" }, "emailVerificationCode", "emailVerificationCodeExpires");
};

async function consumeOtp(user, code, codeField, expiresField, verifiedField) {
  const ok =
    user &&
    user.accountStatus === "active" &&
    user[expiresField] &&
    user[expiresField] > new Date() &&
    otpMatches(user.id, code, user[codeField]);
  if (!ok) throw new Error("کد تأیید نامعتبر یا منقضی شده است");
  // کد فقط یک بار قابل استفاده است
  await user.update({ [verifiedField]: true, [codeField]: null, [expiresField]: null });
  return user;
}

User.verifyCode = async function (phone, code) {
  const user = await this.findOne({ where: { phone: normalizePhone(phone) } });
  return consumeOtp(user, code, "verificationCode", "verificationCodeExpires", "isPhoneVerified");
};

User.verifyEmailCode = async function (email, code) {
  const user = await this.findOne({ where: { email: normalizeEmail(email) } });
  return consumeOtp(user, code, "emailVerificationCode", "emailVerificationCodeExpires", "isEmailVerified");
};

User.findByPhone = async function (phone) {
  return await this.findOne({ where: { phone: normalizePhone(phone) } });
};

User.findByEmail = async function (email) {
  return await this.findOne({ where: { email: normalizeEmail(email) } });
};

/** یافتن کاربر با موبایل، ایمیل یا کد ملی (برای ورود با رمز عبور) */
User.findByUsername = async function (username) {
  const value = String(username || "").trim();
  if (value.includes("@")) return this.findByEmail(value);
  if (/^(\+98|0)?9\d{9}$/.test(value)) return this.findByPhone(value);
  if (/^\d{10}$/.test(value)) return this.findOne({ where: { nationalCode: value } });
  return null;
};

User.normalizePhone = normalizePhone;

// ========== متدهای نمونه ==========

User.prototype.comparePassword = async function (password) {
  if (!this.password) {
    await bcrypt.compare(String(password || ""), DUMMY_HASH); // زمان پاسخ یکسان
    return false;
  }
  return await bcrypt.compare(String(password || ""), this.password);
};

/** مقایسه ساختگی وقتی کاربر یافت نشد (زمان پاسخ با حالت وجود کاربر یکسان می‌شود) */
User.dummyCompare = (password) => bcrypt.compare(String(password || ""), DUMMY_HASH);

User.prototype.setPassword = async function (password) {
  this.password = password;
  await this.save();
  return this;
};

User.prototype.toPublicJSON = function () {
  return {
    id: this.id,
    email: this.email,
    phone: this.phone,
    firstName: this.firstName,
    lastName: this.lastName,
    fullName: this.fullName,
    nationalCode: this.nationalCode,
    birthDate: this.birthDate,
    role: this.role,
    accountStatus: this.accountStatus,
    mustChangePassword: this.mustChangePassword,
    isEmailVerified: this.isEmailVerified,
    isPhoneVerified: this.isPhoneVerified,
    lastLoginAt: this.lastLoginAt,
    createdAt: this.createdAt,
  };
};

// ========== ارتباطات ==========
User.associate = function (models) {
  if (models.UserSession) {
    User.hasMany(models.UserSession, { foreignKey: "userId", as: "sessions" });
  }
};

module.exports = User;
