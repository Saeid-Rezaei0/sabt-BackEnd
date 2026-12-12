/**
 * داده‌های اولیه (اشخاص): ثبت یک‌باره اطلاعات کد ملی / تلفن / تاریخ تولد
 * و استفاده در فرم‌ها از طریق فهرست کشویی.
 * نقش‌های مجاز: مدیر، کارمند کارگزاری، کارشناس ثبتی (فقط مشاهده)
 */
const express = require("express");
const { Op } = require("sequelize");

const auth = require("../middleware/auth");
const requireRole = require("../middleware/requireRole");
const { Person } = require("../models");
const { ROLES } = require("../config/constants");
const { badRequest, notFound } = require("../utils/httpError");
const { isValidNationalCode, isValidLegalNationalId, isValidMobile, isValidPostalCode, toEnglishDigits } = require("../utils/validators");

const router = express.Router();
router.use(auth);
const canRead = requireRole(ROLES.ADMIN, ROLES.OPERATOR, ROLES.LEGAL_EXPERT);
const canWrite = requireRole(ROLES.ADMIN, ROLES.OPERATOR);

const escapeLike = (s) => s.replace(/[\\%_]/g, (c) => "\\" + c);
const str = (v, max) => (v == null ? "" : String(v).trim().slice(0, max));

function parseBody(body = {}) {
  const errors = [];
  const personType = body.personType === "legal" ? "legal" : "natural";
  const fullName = str(body.fullName, 150);
  const nationalCode = toEnglishDigits(str(body.nationalCode, 11));
  const mobile = toEnglishDigits(str(body.mobile, 11)) || null;
  const postalCode = toEnglishDigits(str(body.postalCode, 10)) || null;
  const birthDate = body.birthDate ? str(body.birthDate, 10) : null;

  if (fullName.length < 2) errors.push({ field: "fullName", message: personType === "legal" ? "نام شخص حقوقی الزامی است" : "نام و نام خانوادگی الزامی است" });
  if (personType === "natural" ? !isValidNationalCode(nationalCode) : !isValidLegalNationalId(nationalCode))
    errors.push({ field: "nationalCode", message: personType === "legal" ? "شناسه ملی نامعتبر است" : "کد ملی نامعتبر است" });
  if (mobile && !isValidMobile(mobile)) errors.push({ field: "mobile", message: "شماره تلفن همراه نامعتبر است" });
  if (postalCode && !isValidPostalCode(postalCode)) errors.push({ field: "postalCode", message: "کد پستی نامعتبر است" });
  if (birthDate && (!/^\d{4}-\d{2}-\d{2}$/.test(birthDate) || Number.isNaN(new Date(birthDate).getTime()) || new Date(birthDate) > new Date()))
    errors.push({ field: "birthDate", message: "تاریخ نامعتبر است" });
  if (errors.length) throw badRequest("اطلاعات ارسالی نامعتبر است", errors);

  return { personType, fullName, nationalCode, mobile, postalCode, birthDate, address: str(body.address, 1000) || null, notes: str(body.notes, 1000) || null };
}

router.get("/", canRead, async (req, res) => {
  const page = Math.min(10000, Math.max(1, parseInt(req.query.page) || 1));
  const pageSize = Math.min(200, Math.max(1, parseInt(req.query.pageSize) || 20));
  const where = {};
  const search = toEnglishDigits(str(req.query.search, 100));
  if (search) {
    const like = `%${escapeLike(search)}%`;
    where[Op.or] = [{ fullName: { [Op.iLike]: like } }, { nationalCode: { [Op.like]: like } }, { mobile: { [Op.like]: like } }];
  }
  if (["natural", "legal"].includes(req.query.personType)) where.personType = req.query.personType;
  const { rows, count } = await Person.findAndCountAll({ where, order: [["fullName", "ASC"]], limit: pageSize, offset: (page - 1) * pageSize });
  res.json({ success: true, items: rows, pagination: { page, pageSize, total: count, totalPages: Math.ceil(count / pageSize) } });
});

router.get("/:id", canRead, async (req, res) => {
  const person = await Person.findByPk(req.params.id);
  if (!person) throw notFound("شخص یافت نشد");
  res.json({ success: true, person });
});

router.post("/", canWrite, async (req, res) => {
  const person = await Person.create({ ...parseBody(req.body), createdBy: req.user.id });
  res.status(201).json({ success: true, message: "شخص در داده‌های اولیه ثبت شد", person });
});

router.put("/:id", canWrite, async (req, res) => {
  const person = await Person.findByPk(req.params.id);
  if (!person) throw notFound("شخص یافت نشد");
  await person.update(parseBody(req.body));
  res.json({ success: true, message: "اطلاعات شخص ویرایش شد", person });
});

router.delete("/:id", canWrite, async (req, res) => {
  const person = await Person.findByPk(req.params.id);
  if (!person) throw notFound("شخص یافت نشد");
  await person.destroy();
  res.json({ success: true, message: "شخص حذف شد" });
});

module.exports = router;
