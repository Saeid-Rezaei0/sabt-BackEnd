/**
 * اقلام اطلاعاتی مشترک سه سند الزامات (zod):
 * اطلاعات اولیه متقاضی، نمایندگی (مواد ۸ تا ۱۰)، کارشناس (ماده ۱۲)
 *
 * تاریخ‌ها میلادی و با قالب YYYY-MM-DD دریافت می‌شوند (تبدیل از شمسی با فرانت‌اند است).
 * اعداد فارسی/عربی خودکار به انگلیسی تبدیل می‌شوند.
 */
require("../../../utils/zodFa");
const { z } = require("zod");
const { BASE_INFO, valuesOf } = require("../../../config/constants");
const {
  isValidNationalCode,
  isValidLegalNationalId,
  toEnglishDigits,
} = require("../../../utils/validators");

const digits = (schema) =>
  z.preprocess((v) => (typeof v === "string" ? toEnglishDigits(v.trim()) : v), schema);
// گزینه‌ها از «داده‌های اولیه» زنده خوانده می‌شوند (آرایه در کش درجا به‌روز می‌شود)
const enumOf = (list, label) =>
  z
    .string({ required_error: `${label}: این فیلد الزامی است`, invalid_type_error: `${label} نامعتبر است` })
    .refine((v) => valuesOf(list).includes(v), { message: `${label} نامعتبر است` });

const nationalCode = digits(z.string().refine(isValidNationalCode, "کد ملی نامعتبر است"));
const legalNationalId = digits(
  z.string().refine(isValidLegalNationalId, "شناسه ملی شخص حقوقی نامعتبر است"),
);
const personId = digits(
  z
    .string()
    .refine((v) => isValidNationalCode(v) || isValidLegalNationalId(v), "کد ملی / شناسه ملی نامعتبر است"),
);
const mobile = digits(z.string().regex(/^09\d{9}$/, "شماره همراه باید ۱۱ رقم و با ۰۹ شروع شود"));
const postalCode = digits(z.string().regex(/^\d{10}$/, "کد پستی باید ۱۰ رقم باشد"));
const date = digits(
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "قالب تاریخ باید YYYY-MM-DD (میلادی) باشد")
    .refine((v) => !Number.isNaN(Date.parse(v)), "تاریخ نامعتبر است"),
);
const pastDate = date.refine((v) => new Date(v) <= new Date(), "تاریخ نمی‌تواند در آینده باشد");
const fileId = z.coerce.number().int().positive("شناسه فایل نامعتبر است");
const text = (max = 500) => z.string().trim().min(1, "این فیلد الزامی است").max(max);
const optText = (max = 500) => z.string().trim().max(max).optional();
const bool = z.boolean({
  required_error: "این فیلد الزامی است",
  invalid_type_error: "مقدار باید true/false (بلی/خیر) باشد",
});
const location = z.object({
  lat: z.coerce.number().min(24, "عرض جغرافیایی خارج از محدوده ایران است").max(40.5, "عرض جغرافیایی خارج از محدوده ایران است"),
  lng: z.coerce.number().min(43.5, "طول جغرافیایی خارج از محدوده ایران است").max(64, "طول جغرافیایی خارج از محدوده ایران است"),
});

// ================= اطلاعات اولیه متقاضی =================
// وضعیت ثبت نام در ثنا: یکی از گزینه‌های «داده‌های اولیه» (sanaStatuses).
// برای سازگاری، true/false هم پذیرفته می‌شود. گزینه پیش‌فرض سند «در سامانه ثنا ثبت نام کرده است»
// (مقدار "true") و گزینه‌های افزوده‌شده با معنای «ثبت نام کرده» (true_…) به معنای ثبت‌نام است.
const isSanaRegistered = (v) => v === "true" || String(v).startsWith("true_");
const sanaStatus = z.preprocess(
  (v) => (typeof v === "boolean" ? String(v) : v),
  enumOf(BASE_INFO.sanaStatuses, "وضعیت ثبت نام متقاضی در سامانه ثنا قوه قضاییه"),
);
const applicant = ({ requireBirthDate }) =>
  z
    .object({
      nationalCode, // کد ملی متقاضی
      birthDate: requireBirthDate ? pastDate : pastDate.optional(), // تاریخ تولد (فقط درج ادعا الزامی)
      mobile, // شماره تلفن همراه متقاضی
      sanaRegistered: sanaStatus, // وضعیت ثبت نام متقاضی در سامانه ثنا قوه قضاییه
      role: enumOf(BASE_INFO.applicantRoles, "سمت متقاضی"), // سمت متقاضی
    })
    .transform((a) => ({ ...a, sanaStatus: a.sanaRegistered, sanaRegistered: isSanaRegistered(a.sanaRegistered) }));

// ================= سند نمایندگی (ماده ۹ و ۱۰) =================
const representationDocument = z.object({
  fileId, // تصویر سند (رسمی) نمایندگی
  date: pastDate, // تاریخ تنظیم سند نمایندگی
  officialDocId: optText(50), // شناسه سند رسمی نمایندگی (اختیاری)
  verificationCode: optText(50), // رمز تصدیق (اختیاری)
});

// ماده ۸: نماینده قانونی شخص حقوقی
const legalRepresentation = ({ requireEstablishmentDate }) =>
  z
    .object({
      legalNationalId,
      ...(requireEstablishmentDate ? { establishmentDate: pastDate } : {}), // تاریخ تأسیس - فقط درج ادعا
      verificationMethod: enumOf(BASE_INFO.representationVerificationMethods, "نحوه احراز نمایندگی"),
      document: representationDocument.optional(),
    })
    .superRefine((v, ctx) => {
      if (v.verificationMethod === "document_upload" && !v.document) {
        ctx.addIssue({
          code: "custom",
          path: ["document"],
          message: "در روش «بارگذاری سند نمایندگی» اطلاعات سند نمایندگی الزامی است (ماده ۹)",
        });
      }
      if (v.verificationMethod === "legal_db_inquiry") v.document = undefined;
    });

// ماده ۱۰: نماینده قانونی شخص حقیقی
const naturalRepresentation = ({ requirePrincipalBirthDate }) =>
  z.object({
    principalNationalCode: nationalCode, // کد ملی اصیل
    ...(requirePrincipalBirthDate ? { principalBirthDate: pastDate } : {}), // تاریخ تولد اصیل - فقط درج ادعا
    document: representationDocument,
  });

/** ماده ۱۲: آیا احراز نمایندگی نیاز به کارشناس امور ثبتی و حقوقی دارد؟ */
function needsExpertReview(applicantRole, representation) {
  if (applicantRole === "natural_rep") return true;
  if (applicantRole === "legal_rep") return representation?.verificationMethod === "document_upload";
  return false;
}

/**
 * طرح‌واره مرحله یک: متقاضی + نمایندگی + کارشناس + اقلام اختصاصی خدمت
 * @param {object} shape اقلام اختصاصی خدمت
 * @param {object} opts { claimStyle: تاریخ تولد/تأسیس الزامی (سند ادعا), refine: قواعد شرطی خدمت }
 */
function stage1Schema(shape, { claimStyle = false, refine } = {}) {
  return z
    .object({
      applicant: applicant({ requireBirthDate: claimStyle }),
      representation: z.any().optional(),
      expertNationalCode: nationalCode.optional(),
      ...shape,
    })
    .superRefine((v, ctx) => {
      const role = v.applicant.role;
      let rep;
      if (role === "legal_rep") {
        rep = legalRepresentation({ requireEstablishmentDate: claimStyle }).safeParse(v.representation ?? {});
      } else if (role === "natural_rep") {
        rep = naturalRepresentation({ requirePrincipalBirthDate: claimStyle }).safeParse(v.representation ?? {});
      }
      if (rep && !rep.success) {
        rep.error.issues.forEach((i) => ctx.addIssue({ ...i, path: ["representation", ...i.path] }));
      }
      v.representation = rep?.success ? rep.data : null;

      if (needsExpertReview(role, v.representation)) {
        if (!v.expertNationalCode) {
          ctx.addIssue({
            code: "custom",
            path: ["expertNationalCode"],
            message: "برای احراز نمایندگی با سند، تخصیص کارشناس امور ثبتی و حقوقی الزامی است (ماده ۱۲)",
          });
        }
      } else {
        v.expertNationalCode = undefined;
      }
      if (refine) refine(v, ctx);
    });
}

// ================= ماده ۱۲: نظر کارشناس =================
const expertReview = z.object({
  opinion: enumOf(BASE_INFO.expertOpinions, "نظر کارشناس"),
  notes: optText(2000), // توضیحات کارشناس (اختیاری)
});

module.exports = {
  z,
  digits,
  enumOf,
  nationalCode,
  legalNationalId,
  personId,
  mobile,
  postalCode,
  date,
  pastDate,
  fileId,
  text,
  optText,
  bool,
  location,
  stage1Schema,
  expertReview,
  needsExpertReview,
};
