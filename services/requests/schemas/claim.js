/**
 * اقلام اطلاعاتی «نسخه دوم (اصلاحی) سند الزامات درج ادعا موضوع ماده ۱۰ قانون»
 */
const c = require("./common");
const { z } = c;
const { BASE_INFO, RULES } = require("../../../config/constants");

const registryDetails = z.object({
  unit: c.text(100), // واحد ثبتی
  section: c.text(100), // بخش ثبتی
  district: c.text(100), // ناحیه ثبتی
  mainPlate: c.text(50), // پلاک اصلی ثبتی
  subPlate: c.text(50), // پلاک فرعی ثبتی
  separatedFrom: c.text(100), // مفروز از
});

// ================= مرحله یک: مواد ۶ تا ۱۰ و ۱۲ =================
const stage1 = c.stage1Schema(
  {
    postalCode: c.postalCode, // ماده ۶ ردیف ۶: کد پستی متقاضی
    // ماده ۶ ردیف ۷: اعلام اطلاع متقاضی از مفاد تبصره ۵ ماده ۱۰ قانون
    informedOfNote5: z.literal(true, {
      errorMap: () => ({ message: "متقاضی باید از مفاد تبصره مذکور مطلع باشد." }),
    }),
    mapTrackingCode: c.text(64), // ماده ۶ ردیف ۸: کد رهگیری نقشه
    claimType: c.enumOf(BASE_INFO.claimTypes, "نوع ادعا"), // ماده ۶ ردیف ۹
    // ماده ۷: در صورتی که نوع ادعا «حق ارتفاق» باشد
    easement: z
      .object({
        isOfficialOwnerOfDominant: c.bool, // آیا مدعی مالک رسمی ملک صاحب حق ارتفاق است؟
        registry: registryDetails.optional(), // تبصره ۱
        dominantClaimTrackingCode: c.optText(64), // تبصره ۲
      })
      .optional(),
  },
  {
    claimStyle: true,
    refine: (v, ctx) => {
      if (v.claimType !== "easement") {
        v.easement = undefined;
        return;
      }
      if (!v.easement) {
        ctx.addIssue({ code: "custom", path: ["easement"], message: "اطلاعات حق ارتفاق الزامی است (ماده ۷)" });
        return;
      }
      if (v.easement.isOfficialOwnerOfDominant) {
        if (!v.easement.registry) {
          ctx.addIssue({
            code: "custom",
            path: ["easement", "registry"],
            message: "مشخصات ثبتی ملک صاحب حق الزامی است (تبصره ۱ ماده ۷)",
          });
        }
        v.easement.dominantClaimTrackingCode = undefined;
      } else {
        if (!v.easement.dominantClaimTrackingCode) {
          ctx.addIssue({
            code: "custom",
            path: ["easement", "dominantClaimTrackingCode"],
            message: "کد رهگیری ثبت ادعای مالکیت عین یا منافع یا حق انتفاع ملک صاحب حق الزامی است (تبصره ۲ ماده ۷)",
          });
        }
        v.easement.registry = undefined;
      }
    },
  },
);

// ================= مرحله سه =================

// تبصره ماده ۱۷: اصحاب هر مستند
const documentParty = z.object({
  personType: c.enumOf(BASE_INFO.personTypes, "نوع شخص"),
  name: c.text(200), // نام (و نام خانوادگی)
  nationalId: c.personId.optional(), // شماره یا شناسه ملی (اختیاری)
  birthOrEstablishmentDate: c.pastDate.optional(), // تاریخ تولد / تأسیس (اختیاری)
  fatherName: c.optText(100), // نام پدر (اختیاری)
  role: c.enumOf(BASE_INFO.documentPartyRoles, "نقش"),
});

// ماده ۱۷: مستندات ادعا
const claimDocument = z.object({
  docType: c.enumOf(BASE_INFO.documentTypes, "نوع مستند"),
  number: c.optText(100), // شماره سند (اختیاری)
  date: c.pastDate.optional(), // تاریخ تنظیم سند (اختیاری)
  fileId: c.fileId, // تصویر سند
  parties: z.array(documentParty).min(1, "اطلاعات اصحاب مستند الزامی است"),
});

const easementItem = z.object({
  easementType: c.enumOf(BASE_INFO.easementTypes, "نوع حق ارتفاق"),
  address: c.text(1000), // آدرس ملک صاحب حق / آدرس ملک مجاور
  description: c.text(2000), // شرح ارتفاق
});

// ماده ۱۸: مالکیت عین
const ownership = z
  .object({
    ownershipType: c.enumOf(BASE_INFO.ownershipTypes, "نوع مالکیت مورد ادعا"),
    othersHaveEasement: c.bool, // آیا املاک دیگر حق ارتفاقی روی این ملک دارند؟
    totalShares: z.coerce.number().positive().optional(), // تعداد سهم کل
    partShares: z.coerce.number().positive().optional(), // تعداد سهم جزء
    shareText: c.optText(1000), // متن سهم (تبصره ۱)
    easements: z.array(easementItem).optional(), // تبصره ۲
  })
  .superRefine((v, ctx) => {
    const hasTotal = v.totalShares != null;
    const hasPart = v.partShares != null;
    if (hasTotal !== hasPart) {
      ctx.addIssue({
        code: "custom",
        path: [hasTotal ? "partShares" : "totalShares"],
        message: hasTotal ? "در صورتی که «تعداد سهم کل» اخذ شده باشد، این قلم اطلاعاتی اجباری است." : "در صورتی که «تعداد سهم جزء» اخذ شده باشد، این قلم اطلاعاتی اجباری است.",
      });
    }
    if (hasTotal && hasPart) {
      if (v.partShares > v.totalShares) {
        ctx.addIssue({ code: "custom", path: ["partShares"], message: "سهم جزء نمی‌تواند بیشتر از سهم کل باشد" });
      }
      if (v.shareText) {
        ctx.addIssue({
          code: "custom",
          path: ["shareText"],
          message: "در صورتی که «تعداد سهم کل» و «تعداد سهم جزء» اخذ شده باشد، این قلم اطلاعاتی نباید ارسال شود.",
        });
      }
    }
    if (!hasTotal && !hasPart && !v.shareText) {
      ctx.addIssue({
        code: "custom",
        path: ["shareText"],
        message: "تبصره ۱- در صورتی که «تعداد سهم کل» و «تعداد سهم جزء» اخذ نشده باشد، باید قلم اطلاعاتی متن سهم به سازمان ارسال شود.",
      });
    }
    if (v.othersHaveEasement) {
      if (!(v.easements && v.easements.length)) {
        ctx.addIssue({
          code: "custom",
          path: ["easements"],
          message: "اطلاعات هر حق ارتفاق (نوع، آدرس ملک صاحب حق، شرح) الزامی است (تبصره ۲ ماده ۱۸)",
        });
      }
    } else {
      v.easements = [];
    }
  });

// ماده ۱۹: حق ارتفاق
const easement = easementItem;

// ماده ۲۰: حق انتفاع
const usufruct = z
  .object({
    transferorPersonType: c.enumOf(BASE_INFO.personTypes, "نوع شخص انتقال‌دهنده حق"),
    transferorId: c.personId, // کد یا شناسه ملی انتقال‌دهنده حق
    transferorName: c.text(200),
    startDate: c.date, // مبدأ زمانی ایجاد حق
    usufructType: c.enumOf(BASE_INFO.usufructTypes, "نوع حق انتفاع"),
    lifetime: z.object({ basisNationalCode: c.nationalCode, basisBirthDate: c.pastDate }).optional(), // تبصره ۱
    raqabi: z.object({ startDate: c.date, endDate: c.date }).optional(), // تبصره ۲
  })
  .superRefine((v, ctx) => {
    if (v.usufructType === "lifetime") {
      if (!v.lifetime) {
        ctx.addIssue({ code: "custom", path: ["lifetime"], message: "کد ملی و تاریخ تولد شخص مبنای عمری الزامی است (تبصره ۱ ماده ۲۰)" });
      }
    } else v.lifetime = undefined;
    if (v.usufructType === "raqabi") {
      if (!v.raqabi) {
        ctx.addIssue({ code: "custom", path: ["raqabi"], message: "مبدأ و انقضای زمانی حق انتفاع الزامی است (تبصره ۲ ماده ۲۰)" });
      } else {
        if (new Date(v.raqabi.endDate) <= new Date()) {
          ctx.addIssue({ code: "custom", path: ["raqabi", "endDate"], message: "تاریخ نباید منقضی شده باشد." });
        }
        if (new Date(v.raqabi.endDate) <= new Date(v.raqabi.startDate)) {
          ctx.addIssue({ code: "custom", path: ["raqabi", "endDate"], message: "تاریخ انقضا باید بعد از مبدأ باشد" });
        }
      }
    } else v.raqabi = undefined;
  });

// ماده ۲۱: مالکیت منافع
const benefitsOwnership = z
  .object({
    ownershipType: c.enumOf(BASE_INFO.ownershipTypes, "نوع مالکیت منافع مورد ادعا"),
    transferorPersonType: c.enumOf(BASE_INFO.personTypes, "نوع شخص انتقال‌دهنده مالکیت منافع"),
    transferorId: c.personId,
    transferorName: c.text(200),
    startDate: c.date, // مبدأ زمانی ایجاد مالکیت منافع
    endDate: c.date, // انقضای زمانی مالکیت منافع
  })
  .superRefine((v, ctx) => {
    const minEnd = new Date(v.startDate);
    minEnd.setFullYear(minEnd.getFullYear() + RULES.BENEFITS_MIN_YEARS);
    if (new Date(v.endDate) <= minEnd) {
      ctx.addIssue({ code: "custom", path: ["endDate"], message: "فاصله بین انقضا و مبدأ زمانی مالکیت باید بیش از دو سال باشد و تاریخ نباید منقضی شده باشد." });
    }
    if (new Date(v.endDate) <= new Date()) {
      ctx.addIssue({ code: "custom", path: ["endDate"], message: "فاصله بین انقضا و مبدأ زمانی مالکیت باید بیش از دو سال باشد و تاریخ نباید منقضی شده باشد." });
    }
  });

/** مرحله سه (مواد ۱۵ تا ۲۱) بسته به نوع ادعا */
const stage3 = (claimType) =>
  z.object({
    // ماده ۱۵: آیا نقشه مورد تأیید متقاضی است؟
    mapApproved: z.literal(true, { errorMap: () => ({ message: "نقشه باید مورد تأیید متقاضی باشد." }) }),
    // ماده ۱۶
    property: z.object({
      propertyType: c.enumOf(BASE_INFO.propertyTypes, "نوع ملک"),
      usage: c.enumOf(BASE_INFO.propertyUsages, "کاربری ملک"),
      mainPlate: c.optText(50), // پلاک ثبتی اصلی (اختیاری)
      subPlate: c.optText(50), // پلاک ثبتی فرعی (اختیاری)
    }),
    // ماده ۱۷
    documents: z.array(claimDocument).min(1, "حداقل یک مستند ادعا الزامی است"),
    // مواد ۱۸ تا ۲۱: فقط بخش مربوط به نوع ادعا الزامی است و بخش‌های دیگر نادیده گرفته می‌شوند
    ...{
      ownership: { ownership },
      easement: { easement },
      usufruct: { usufruct },
      benefits_ownership: { benefitsOwnership },
    }[claimType],
  });

// تبصره ماده ۲۲: واریز حقوق دولتی
const govFee = z.object({ reference: c.text(100) });

// ماده ۲۳: راهنمایی ثبتی
const guidance = z.object({
  legalActionType: c.text(2000), // انتخاب نوع اقدام قانونی لازم به منظور اخذ سند رسمی مالکیت
  process: c.text(5000), // فرآیند انجام این اقدام
  requiredDocuments: z.array(c.text(500)).min(1, "مدارک لازم الزامی است"),
  providedBy: c.enumOf(BASE_INFO.guidanceProviders, "ارائه‌دهنده راهنمایی"), // تبصره ۲
  expertNationalCode: c.nationalCode.optional(),
  fee: z.coerce.number().int().min(0).default(0), // تبصره ۱: هزینه توافقی
});

module.exports = { stage1, stage3, govFee, guidance };
