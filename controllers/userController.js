const { z } = require("zod");
const { Op } = require("sequelize");

const { User, UserSession } = require("../models");
const { ROLES, ROLE_LABELS } = require("../config/constants");
const { isValidNationalCode, toEnglishDigits } = require("../utils/validators");
const { badRequest, notFound, conflict } = require("../utils/httpError");

const digits = (s) => z.preprocess((v) => (typeof v === "string" ? toEnglishDigits(v.trim()) : v), s);

const userSchema = z.object({
  firstName: z.string().trim().min(2, "نام حداقل ۲ کاراکتر").max(100),
  lastName: z.string().trim().min(2, "نام خانوادگی حداقل ۲ کاراکتر").max(100),
  nationalCode: digits(z.string().refine(isValidNationalCode, "کد ملی نامعتبر است")),
  phone: digits(z.string().regex(/^09\d{9}$/, "شماره موبایل باید ۱۱ رقم و با ۰۹ شروع شود")),
  email: z.string().trim().toLowerCase().email("ایمیل نامعتبر است").optional().nullable(),
  birthDate: digits(z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "قالب تاریخ تولد YYYY-MM-DD (میلادی)")).optional().nullable(),
  role: z.enum(Object.values(ROLES), { errorMap: () => ({ message: "نقش نامعتبر است" }) }),
  password: z.string().min(8, "رمز عبور حداقل ۸ کاراکتر").max(100).optional(),
});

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
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(req.query.pageSize) || 20));
  const where = {};
  if (req.query.role) where.role = String(req.query.role).split(",");
  if (req.query.status) where.accountStatus = req.query.status;
  if (req.query.search) {
    const s = `%${toEnglishDigits(String(req.query.search).trim())}%`;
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
  await assertUnique(data);
  const user = await User.create({
    ...data,
    email: data.email || null,
    birthDate: data.birthDate || null,
    password: data.password || null,
    // رمزی که مدیر تعیین می‌کند موقت است و کاربر باید آن را تغییر دهد
    mustChangePassword: !!data.password,
    authMethod: "phone",
    accountStatus: "active",
    createdById: req.user.id,
  });
  res.status(201).json({ success: true, user: user.toPublicJSON() });
};

exports.update = async (req, res) => {
  const user = await findUser(req.params.id);
  const data = parse(userSchema.omit({ password: true }).partial(), req.body);
  if (user.id === req.user.id && data.role && data.role !== user.role) {
    throw badRequest("نمی‌توانید نقش خودتان را تغییر دهید");
  }
  await assertUnique(data, user.id);
  await user.update(data);
  if (data.role) {
    // با تغییر نقش، نشست‌های فعلی باطل می‌شوند تا توکن‌ها با نقش جدید صادر شوند
    await UserSession.update({ isRevoked: true }, { where: { userId: user.id } });
  }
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
  if (data.accountStatus !== "active") {
    await UserSession.update({ isRevoked: true }, { where: { userId: user.id } });
  }
  res.json({ success: true, user: user.toPublicJSON() });
};

exports.resetPassword = async (req, res) => {
  const user = await findUser(req.params.id);
  const { password } = parse(z.object({ password: z.string().min(8, "رمز عبور حداقل ۸ کاراکتر").max(100) }), req.body);
  user.password = password;
  user.mustChangePassword = user.id !== req.user.id;
  await user.save();
  await UserSession.update({ isRevoked: true }, { where: { userId: user.id } });
  res.json({ success: true, message: "رمز عبور بازنشانی شد" });
};

exports.remove = async (req, res) => {
  const user = await findUser(req.params.id);
  if (user.id === req.user.id) throw badRequest("نمی‌توانید حساب خودتان را حذف کنید");
  await UserSession.update({ isRevoked: true }, { where: { userId: user.id } });
  await user.destroy(); // حذف نرم (paranoid)
  res.json({ success: true, message: "کاربر حذف شد" });
};
