const { z } = require("zod");
const { Op } = require("sequelize");

const { sequelize, User, RequestFile } = require("../models");
const { ROLES, ROLE_LABELS } = require("../config/constants");
const { isValidNationalCode, toEnglishDigits } = require("../utils/validators");
const { checkPassword } = require("../utils/passwordPolicy");
const { badRequest, notFound, conflict } = require("../utils/httpError");
const tokens = require("../services/authTokens");
const securityLog = require("../services/securityLog");
const { deleteStoredFile } = require("../services/fileService");

const digits = (s) => z.preprocess((v) => (typeof v === "string" ? toEnglishDigits(v.trim()) : v), s);

// فقط این فیلدها توسط مدیر قابل تعیین‌اند (جلوگیری از Mass Assignment؛ zod کلیدهای دیگر را حذف می‌کند)
const userSchema = z
  .object({
    firstName: z.string().trim().min(2, "نام حداقل ۲ کاراکتر").max(100),
    lastName: z.string().trim().min(2, "نام خانوادگی حداقل ۲ کاراکتر").max(100),
    nationalCode: digits(z.string().refine(isValidNationalCode, "کد ملی نامعتبر است")),
    phone: digits(z.string().regex(/^09\d{9}$/, "شماره موبایل باید ۱۱ رقم و با ۰۹ شروع شود")),
    email: z.string().trim().toLowerCase().max(254).email("ایمیل نامعتبر است").optional().nullable(),
    birthDate: digits(z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "قالب تاریخ تولد YYYY-MM-DD (میلادی)")).optional().nullable(),
    role: z.enum(Object.values(ROLES), { errorMap: () => ({ message: "نقش نامعتبر است" }) }),
    password: z.string().max(128).optional(),
  })
  .strip();

const statusSchema = z.object({
  accountStatus: z.enum(["active", "suspended"], { errorMap: () => ({ message: "وضعیت باید active یا suspended باشد" }) }),
  reason: z.string().max(1000).optional(),
});

function parse(schema, body) {
  const r = schema.safeParse(body || {});
  if (!r.success) {
    throw badRequest(
      "اطلاعات ارسالی نامعتبر است",
      r.error.issues.map((i) => ({ field: i.path.join("."), message: i.message })),
    );
  }
  return r.data;
}

function assertPassword(password, user) {
  const error = checkPassword(password, user);
  if (error) throw badRequest(error, [{ field: "password", message: error }]);
}

/** escape کاراکترهای ویژه LIKE تا جستجو فقط متن عادی باشد */
const likeEscape = (s) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

async function findUser(id) {
  const user = await User.findByPk(id);
  if (!user) throw notFound("کاربر یافت نشد");
  return user;
}

async function assertUnique({ nationalCode, phone, email }, exceptId) {
  const or = [];
  if (nationalCode) or.push({ nationalCode });
  if (phone) or.push({ phone });
  if (email) or.push({ email });
  if (!or.length) return;
  const existing = await User.findOne({
    where: { [Op.or]: or, ...(exceptId ? { id: { [Op.ne]: exceptId } } : {}) },
    paranoid: false,
  });
  if (existing) {
    const field =
      existing.nationalCode === nationalCode ? "کد ملی" : existing.phone === phone ? "شماره موبایل" : "ایمیل";
    throw conflict(`کاربری با این ${field} قبلاً ثبت شده است`);
  }
}

exports.roles = (req, res) => {
  res.json({
    success: true,
    roles: Object.values(ROLES).map((value) => ({ value, label: ROLE_LABELS[value] })),
  });
};

exports.list = async (req, res) => {
  const page = Math.min(10000, Math.max(1, parseInt(req.query.page) || 1));
  const pageSize = Math.min(100, Math.max(1, parseInt(req.query.pageSize) || 20));
  const where = {};
  if (req.query.role) where.role = String(req.query.role).split(",").slice(0, 10);
  if (req.query.status) where.accountStatus = String(req.query.status);
  if (req.query.search) {
    const s = `%${likeEscape(toEnglishDigits(String(req.query.search).trim()).slice(0, 100))}%`;
    where[Op.or] = [
      { firstName: { [Op.iLike]: s } },
      { lastName: { [Op.iLike]: s } },
      { fullName: { [Op.iLike]: s } },
      { nationalCode: { [Op.iLike]: s } },
      { phone: { [Op.iLike]: s } },
      { email: { [Op.iLike]: s } },
    ];
  }
  const { rows, count } = await User.findAndCountAll({
    where,
    order: [["id", "DESC"]],
    limit: pageSize,
    offset: (page - 1) * pageSize,
  });
  res.json({
    success: true,
    items: rows.map((u) => u.toPublicJSON()),
    pagination: { page, pageSize, total: count, totalPages: Math.ceil(count / pageSize) },
  });
};

exports.get = async (req, res) => {
  const user = await findUser(req.params.id);
  res.json({ success: true, user: user.toPublicJSON() });
};

exports.create = async (req, res) => {
  const data = parse(userSchema, req.body);
  if (data.password) assertPassword(data.password, data);
  await assertUnique(data);
  const user = await User.create({
    firstName: data.firstName,
    lastName: data.lastName,
    nationalCode: data.nationalCode,
    phone: data.phone,
    email: data.email || null,
    birthDate: data.birthDate || null,
    role: data.role,
    password: data.password || null,
    // رمزی که مدیر تعیین می‌کند موقت است و کاربر باید آن را تغییر دهد
    mustChangePassword: !!data.password,
    authMethod: "phone",
    accountStatus: "active",
    createdById: req.user.id,
  });
  securityLog.record("admin.user.created", { req, userId: user.id, details: { role: user.role } });
  res.status(201).json({ success: true, user: user.toPublicJSON() });
};

exports.update = async (req, res) => {
  const user = await findUser(req.params.id);
  const data = parse(userSchema.omit({ password: true }).partial(), req.body);
  if (user.id === req.user.id && data.role && data.role !== user.role) {
    throw badRequest("نمی‌توانید نقش خودتان را تغییر دهید");
  }
  await assertUnique(data, user.id);
  const previousRole = user.role;
  await user.update(data);
  if (data.role && data.role !== previousRole) {
    // با تغییر نقش، نشست‌های فعلی باطل می‌شوند تا توکن‌ها با نقش جدید صادر شوند
    await tokens.revokeAllSessions(user.id);
    securityLog.record("admin.user.role_changed", { req, userId: user.id, details: { from: previousRole, to: data.role } });
  }
  securityLog.record("admin.user.updated", { req, userId: user.id, details: { fields: Object.keys(data) } });
  res.json({ success: true, user: user.toPublicJSON() });
};

exports.setStatus = async (req, res) => {
  const user = await findUser(req.params.id);
  if (user.id === req.user.id) throw badRequest("نمی‌توانید وضعیت حساب خودتان را تغییر دهید");
  const data = parse(statusSchema, req.body);
  await user.update({
    accountStatus: data.accountStatus,
    accountStatusReason: data.reason || null,
    accountStatusDate: new Date(),
  });
  if (data.accountStatus !== "active") await tokens.revokeAllSessions(user.id);
  securityLog.record("admin.user.status_changed", { req, userId: user.id, details: { status: data.accountStatus } });
  res.json({ success: true, user: user.toPublicJSON() });
};

exports.resetPassword = async (req, res) => {
  const user = await findUser(req.params.id);
  const { password } = parse(z.object({ password: z.string().max(128) }), req.body);
  assertPassword(password, user);
  user.password = password;
  user.mustChangePassword = user.id !== req.user.id;
  await user.save();
  await tokens.revokeAllSessions(user.id);
  securityLog.record("admin.user.password_reset", { req, userId: user.id });
  res.json({ success: true, message: "رمز عبور بازنشانی شد" });
};

exports.remove = async (req, res) => {
  const user = await findUser(req.params.id);
  if (user.id === req.user.id) throw badRequest("نمی‌توانید حساب خودتان را حذف کنید");
  await tokens.revokeAllSessions(user.id);
  await user.destroy(); // حذف نرم (paranoid)
  securityLog.record("admin.user.deleted", { req, userId: user.id });
  res.json({ success: true, message: "کاربر حذف شد" });
};

/**
 * حق فراموش شدن (Right to Erasure)
 * اطلاعات شخصی حساب کاربری به طور دائم ناشناس می‌شود و فایل‌هایی که کاربر آپلود کرده و
 * به هیچ درخواستی پیوست نشده‌اند از دیسک حذف می‌شوند.
 * سوابق درخواست‌های ثبتی و Log های ماده ۴ به دلیل الزام قانونی نگهداری سوابق ثبتی حذف نمی‌شوند.
 */
exports.erase = async (req, res) => {
  const user = await User.findByPk(req.params.id, { paranoid: false });
  if (!user) throw notFound("کاربر یافت نشد");
  if (user.id === req.user.id) throw badRequest("نمی‌توانید حساب خودتان را حذف کنید");
  if (user.erasedAt) throw conflict("اطلاعات این کاربر قبلاً حذف شده است");
  const confirm = parse(z.object({ confirm: z.literal(true, { errorMap: () => ({ message: "برای حذف دائمی confirm باید true باشد" }) }) }), req.body);
  void confirm;

  const orphanFiles = await RequestFile.findAll({ where: { uploadedById: user.id, requestId: null } });
  await sequelize.transaction(async (t) => {
    await tokens.revokeAllSessions(user.id);
    await user.update(
      {
        firstName: "کاربر",
        lastName: "حذف‌شده",
        fullName: "کاربر حذف‌شده",
        nationalCode: null,
        phone: null,
        email: null,
        birthDate: null,
        password: null,
        verificationCode: null,
        verificationCodeExpires: null,
        emailVerificationCode: null,
        emailVerificationCodeExpires: null,
        jobTitle: null,
        companyName: null,
        companyBrandName: null,
        registrationNumber: null,
        economicCode: null,
        headquartersAddress: null,
        landlinePhone: null,
        whatsappNumber: null,
        telegramId: null,
        wechatId: null,
        accountStatus: "erased",
        accountStatusReason: "حذف اطلاعات به درخواست کاربر",
        accountStatusDate: new Date(),
        erasedAt: new Date(),
      },
      { transaction: t, hooks: false, validate: false },
    );
    await RequestFile.destroy({ where: { id: orphanFiles.map((f) => f.id) }, transaction: t });
  });
  await Promise.all(orphanFiles.map(deleteStoredFile));
  if (!user.deletedAt) await user.destroy();

  securityLog.record("admin.user.erased", { req, userId: user.id, details: { deletedFiles: orphanFiles.length } });
  res.json({
    success: true,
    message: "اطلاعات شخصی کاربر به طور دائم حذف شد",
    deletedFiles: orphanFiles.length,
  });
};
