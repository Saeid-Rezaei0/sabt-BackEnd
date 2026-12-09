/**
 * اقلام اطلاعاتی «سند الزامات تهیه نقشه ثبتی»
 */
const c = require("./common");
const { z } = c;
const { BASE_INFO, RULES } = require("../../../config/constants");

// مرحله یک: مواد ۶، ۷، ۸، ۹، ۱۰، ۱۲ و ۱۳
const stage1 = c.stage1Schema(
  {
    // اطلاعات مکانی ملک (ماده ۶ ردیف ۵ تا ۱۱)
    province: c.text(100), // استان
    county: c.text(100), // شهرستان
    city: c.text(100), // شهر/روستا
    location: c.location, // مختصات جغرافیایی یک نقطه از ملک
    address: c.text(1000), // نشانی ملک
    postalCode: c.postalCode.optional(), // کدپستی (اختیاری)
    // اطلاعات ملک (ماده ۶ ردیف ۱۲ تا ۱۷)
    propertyType: c.enumOf(BASE_INFO.propertyTypes, "نوع ملک"),
    approximateArea: z.coerce.number().positive("مساحت تقریبی باید بزرگ‌تر از صفر باشد"),
    usage: c.enumOf(BASE_INFO.propertyUsages, "کاربری ملک"),
    ownershipType: c.enumOf(BASE_INFO.ownershipTypes, "نوع مالکیت"),
    hasBuildings: c.bool, // آیا ملک اعیانی دارد؟
    annexCount: z.coerce.number().int().min(0, "تعداد منضمات نمی‌تواند منفی باشد"), // پارکینگ، انباری و…
    // درخواست اعطای دسترسی اشخاص دیگر به نقشه (ماده ۶ ردیف ۱۸ و ماده ۷)
    grantAccess: c.bool,
    accessList: z.array(c.personId).max(50).optional(),
    // ماده ۱۳: تخصیص کارشناس نقشه‌بردار
    surveyorNationalCode: c.nationalCode,
  },
  {
    refine: (v, ctx) => {
      if (v.grantAccess && !(v.accessList && v.accessList.length)) {
        ctx.addIssue({
          code: "custom",
          path: ["accessList"],
          message: "لیست کد ملی/شناسه ملی اشخاصی که به نقشه دسترسی دارند الزامی است (ماده ۷)",
        });
      }
      v.accessList = v.grantAccess ? [...new Set(v.accessList || [])] : [];
    },
  },
);

// تبصره ماده ۱۶: احراز حضور نقشه‌بردار در محل
const checkIn = z.object({ location: c.location });

// ماده ۱۷: عکس‌ها، نقشه و اطلاعات توصیفی
const survey = z.object({
  photoFileIds: z
    .array(c.fileId)
    .length(RULES.SURVEY_PHOTO_COUNT, "چهار عکس از چهار نقطه در اضلاع مختلف ملک الزامی است")
    .refine((a) => new Set(a).size === a.length, "عکس‌ها نباید تکراری باشند"),
  mapFileId: c.fileId, // نقشه (فرمت موجود در سامانه مانا)
  // جدول اطلاعات توصیفی ملک (بر اساس استانداردهای سامانه مانا)
  descriptiveInfo: z
    .record(z.any())
    .refine((o) => Object.keys(o).length > 0, "اطلاعات توصیفی نقشه الزامی است"),
});

// ماده ۱۷ ردیف ۶: آیا نقشه مورد تأیید متقاضی است؟
const applicantApproval = z.object({
  approved: c.bool,
  notes: c.optText(2000),
});

// ماده ۱۸: هزینه نهایی تهیه نقشه
const finalCost = z.object({
  finalAmount: z.coerce.number().int().min(0, "مبلغ نمی‌تواند منفی باشد"),
  reason: c.optText(1000),
});

module.exports = { stage1, checkIn, survey, applicantApproval, finalCost };
