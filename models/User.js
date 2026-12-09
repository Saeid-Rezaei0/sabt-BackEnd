const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");
const bcrypt = require("bcryptjs");
const { ROLES } = require("../config/constants");
const { isValidNationalCode } = require("../utils/validators");

const OTP_TTL_MS = 2 * 60 * 1000; // ۲ دقیقه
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

    // ========== کد تأیید موبایل ==========
    verificationCode: { type: DataTypes.STRING(6), allowNull: true },
    verificationCodeExpires: { type: DataTypes.DATE, allowNull: true },
    isPhoneVerified: { type: DataTypes.BOOLEAN, defaultValue: false },

    // ========== کد تأیید ایمیل ==========
    emailVerificationCode: { type: DataTypes.STRING(6), allowNull: true },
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
          user.password = await bcrypt.hash(user.password, 10);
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

function generateOtp() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

// ========== متدهای استاتیک ==========

User.loginOrRegister = async function (phone) {
  const normalizedPhone = normalizePhone(phone);
  let user = await this.findOne({ where: { phone: normalizedPhone } });

  if (!user) {
    if (!ALLOW_SELF_REGISTER) {
      throw new Error("کاربری با این شماره ثبت نشده است. با مدیر سامانه تماس بگیرید");
    }
    user = await this.create({
      phone: normalizedPhone,
      authMethod: "phone",
    });
  }

  if (user.accountStatus !== "active") {
    throw new Error("حساب شما فعال نیست");
  }

  const code = generateOtp();
  await user.update({
    verificationCode: code,
    verificationCodeExpires: new Date(Date.now() + OTP_TTL_MS),
  });

  return { user, code };
};

User.loginOrRegisterByEmail = async function (email) {
  const normalizedEmail = normalizeEmail(email);
  let user = await this.findOne({ where: { email: normalizedEmail } });

  if (!user) {
    if (!ALLOW_SELF_REGISTER) {
      throw new Error("کاربری با این ایمیل ثبت نشده است. با مدیر سامانه تماس بگیرید");
    }
    user = await this.create({
      email: normalizedEmail,
      phone: null,
      authMethod: "email",
    });
  }

  if (user.accountStatus !== "active") {
    throw new Error("حساب شما فعال نیست");
  }

  const code = generateOtp();
  await user.update({
    emailVerificationCode: code,
    emailVerificationCodeExpires: new Date(Date.now() + OTP_TTL_MS),
  });

  return { user, code };
};

User.verifyCode = async function (phone, code) {
  const user = await this.findOne({ where: { phone: normalizePhone(phone) } });
  if (!user) throw new Error("کاربری با این شماره یافت نشد");

  if (
    !user.verificationCode ||
    user.verificationCode !== code ||
    user.verificationCodeExpires < new Date()
  ) {
    throw new Error("کد تأیید نامعتبر یا منقضی شده است");
  }

  await user.update({
    isPhoneVerified: true,
    verificationCode: null,
    verificationCodeExpires: null,
  });
  return user;
};

User.verifyEmailCode = async function (email, code) {
  const user = await this.findOne({ where: { email: normalizeEmail(email) } });
  if (!user) throw new Error("کاربری با این ایمیل یافت نشد");

  if (
    !user.emailVerificationCode ||
    user.emailVerificationCode !== code ||
    user.emailVerificationCodeExpires < new Date()
  ) {
    throw new Error("کد تأیید نامعتبر یا منقضی شده است");
  }

  await user.update({
    isEmailVerified: true,
    emailVerificationCode: null,
    emailVerificationCodeExpires: null,
  });
  return user;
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
  if (!this.password) return false;
  return await bcrypt.compare(password, this.password);
};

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
