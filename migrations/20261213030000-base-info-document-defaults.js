"use strict";

/**
 * داده‌های اولیه پیش‌فرض = «اطلاعات پایه» سه سند الزامات، با عنوان مو به مو مطابق اسناد:
 *  - سند الزامات تهیه نقشه ثبتی
 *  - سند الزامات درج ادعا موضوع ماده (۱۰) قانون الزام به ثبت رسمی معاملات اموال غیرمنقول
 *  - سند الزامات درج گواهی اقدام موضوع ماده (۱۰) قانون الزام به ثبت رسمی معاملات اموال غیرمنقول
 *
 * گزینه‌ها پس از اجرای مایگریشن در جدول BaseInfoItem هستند و مدیر می‌تواند از منوی
 * «داده‌های اولیه» عنوان را ویرایش، گزینه اضافه یا حذف کند.
 * گزینه‌هایی که قبلاً پیش‌فرض بودند ولی در اسناد نیامده‌اند غیرفعال می‌شوند (حذف نمی‌شوند تا پرونده‌های قبلی معتبر بمانند).
 */
const SYSTEM = new Set(["applicantRoles", "sanaStatuses", "representationVerificationMethods", "expertOpinions", "claimTypes", "personTypes", "usufructTypes", "guidanceProviders"]);

const DEFAULTS = {
  // ماده ۶ هر سه سند - سمت متقاضی: اطلاعات پایه (اصیل/ نماینده قانونی شخص حقیقی/ نماینده قانونی شخص حقوقی)
  applicantRoles: [
    ["principal", "اصیل"],
    ["natural_rep", "نماینده قانونی شخص حقیقی"],
    ["legal_rep", "نماینده قانونی شخص حقوقی"],
  ],
  // ماده ۶ هر سه سند - وضعیت ثبت نام متقاضی در سامانه ثنا قوه قضاییه: در سامانه ثنا ثبت نام کرده است/ نکرده است
  sanaStatuses: [
    ["true", "در سامانه ثنا ثبت نام کرده است"],
    ["false", "در سامانه ثنا ثبت نام نکرده است"],
  ],
  // ماده ۸ - نحوه احراز نمایندگی: اطلاعات پایه (بارگذاری سند نمایندگی/ استعلام پایگاه اطلاعات اشخاص حقوقی)
  representationVerificationMethods: [
    ["document_upload", "بارگذاری سند نمایندگی"],
    ["legal_db_inquiry", "استعلام پایگاه اطلاعات اشخاص حقوقی"],
  ],
  // ماده ۱۲ - نظر کارشناس مبنی بر احراز نمایندگی: نمایندگی احراز شد/ احراز نشد
  expertOpinions: [
    ["verified", "نمایندگی احراز شد"],
    ["not_verified", "نمایندگی احراز نشد"],
  ],
  // درج ادعا ماده ۱۶: (زمین/آپارتمان/ویلایی/...) - نقشه ماده ۶: (آپارتمان / زمین / ...)
  propertyTypes: [
    ["land", "زمین"],
    ["apartment", "آپارتمان"],
    ["villa", "ویلایی"],
  ],
  // درج ادعا ماده ۱۶: (مسکونی/تجاری/اداری/کشاورزی/...) - نقشه ماده ۶: (مسکونی / تجاری / ...)
  propertyUsages: [
    ["residential", "مسکونی"],
    ["commercial", "تجاری"],
    ["office", "اداری"],
    ["agricultural", "کشاورزی"],
  ],
  // نقشه ماده ۶ / درج ادعا ماده ۱۸: (عرصه/اعیان/عرصه و اعیان)
  ownershipTypes: [
    ["land", "عرصه"],
    ["building", "اعیان"],
    ["land_and_building", "عرصه و اعیان"],
  ],
  // درج ادعا ماده ۶ - نوع ادعا: (مالکیت عین/ حق ارتفاق/ حق انتفاع/ مالکیت منافع)
  claimTypes: [
    ["ownership", "مالکیت عین"],
    ["easement", "حق ارتفاق"],
    ["usufruct", "حق انتفاع"],
    ["benefits_ownership", "مالکیت منافع"],
  ],
  // درج ادعا ماده ۱۷ - نوع مستند
  documentTypes: [
    ["sale_contract", "مبایعه‌نامه"],
    ["promissory", "قولنامه"],
    ["settlement", "صلح‌نامه"],
    ["endowment", "وقف‌نامه"],
    ["lease_to_own", "قرارداد اجاره به شرط تملیک"],
    ["partition", "تقسیم‌نامه"],
    ["gift", "هبه‌نامه"],
    ["competent_authority_ruling", "رای مرجع ذی‌صلاح"],
    ["farming_lease", "نسق زارعانه"],
    ["attestation", "استشهادیه"],
    ["presale", "مستند پیش‌فروش ساختمان"],
    ["will", "وصیت‌نامه"],
    ["inheritance_certificate", "گواهی حصر وراثت"],
    ["other", "سایر مستندات"],
  ],
  // درج ادعا تبصره ماده ۱۷ و ماده ۲۰ - نوع شخص: حقیقی/حقوقی
  personTypes: [
    ["natural", "حقیقی"],
    ["legal", "حقوقی"],
  ],
  // درج ادعا تبصره ماده ۱۷ - نقش: انتقال‌دهنده حق/ انتقال‌گیرنده حق / شاهد
  documentPartyRoles: [
    ["transferor", "انتقال‌دهنده حق"],
    ["transferee", "انتقال‌گیرنده حق"],
    ["witness", "شاهد"],
  ],
  // درج ادعا تبصره ۲ ماده ۱۸ و ماده ۱۹ - نوع حق ارتفاق: حق عبور/ حق مجرا/ حق شبکه آب/ سایر
  easementTypes: [
    ["passage", "حق عبور"],
    ["conduit", "حق مجرا"],
    ["water_network", "حق شبکه آب"],
    ["other", "سایر"],
  ],
  // درج ادعا ماده ۲۰ - نوع حق انتفاع: عمری/ رقبی/ مطلق
  usufructTypes: [
    ["lifetime", "عمری"],
    ["raqabi", "رقبی"],
    ["absolute", "مطلق"],
  ],
  // درج ادعا تبصره ۲ ماده ۲۳: از طریق کارشناس ثبتی و حقوقی یا ابزارهای هوش مصنوعی
  guidanceProviders: [
    ["expert", "کارشناس ثبتی و حقوقی"],
    ["ai", "ابزارهای هوش مصنوعی"],
  ],
  // گواهی اقدام ماده ۱۶ - مرجع اقدام: (سازمان ثبت/ قوه قضاییه/ هیئت سامان دهی/ هیئت تعیین تکلیف/ ...)
  actionAuthorities: [
    ["registration_org", "سازمان ثبت"],
    ["judiciary", "قوه قضاییه"],
    ["village_organizing_board", "هیئت سامان دهی"],
    ["assignment_board", "هیئت تعیین تکلیف"],
  ],
  // گواهی اقدام ماده ۱۶ - نوع اقدام: (طرح دعوا در مراجع قضایی/ ثبت اولیه/ طرح تقاضا در هیئت سامان دهی/ طرح تقاضا در هیئت تعیین تکلیف/ ...)
  actionTypes: [
    ["court_lawsuit", "طرح دعوا در مراجع قضایی"],
    ["first_registration", "ثبت اولیه"],
    ["village_board_request", "طرح تقاضا در هیئت سامان دهی"],
    ["assignment_board_request", "طرح تقاضا در هیئت تعیین تکلیف"],
  ],
};

// پیش‌فرض‌های قبلی که در اسناد نیامده‌اند
const NOT_IN_DOCUMENTS = [
  ["propertyTypes", "garden"],
  ["propertyTypes", "shop"],
  ["propertyTypes", "other"],
  ["propertyUsages", "industrial"],
  ["propertyUsages", "other"],
  ["actionAuthorities", "other"],
  ["actionTypes", "other"],
];

module.exports = {
  DEFAULTS,
  async up(queryInterface) {
    const now = new Date();
    const rows = [];
    for (const [category, items] of Object.entries(DEFAULTS)) {
      items.forEach(([value, label], i) => rows.push({ category, value, label, sortOrder: (i + 1) * 10, isActive: true, isSystem: SYSTEM.has(category), createdAt: now, updatedAt: now }));
    }
    const params = [];
    const tuples = rows.map((r) => {
      const base = params.length;
      params.push(r.category, r.value, r.label, r.sortOrder, r.isActive, r.isSystem, r.createdAt, r.updatedAt);
      return `(${Array.from({ length: 8 }, (_, k) => `$${base + k + 1}`).join(", ")})`;
    });
    await queryInterface.sequelize.query(
      `INSERT INTO "BaseInfoItem" ("category", "value", "label", "sortOrder", "isActive", "isSystem", "createdAt", "updatedAt")
       VALUES ${tuples.join(",\n")}
       ON CONFLICT ("category", "value") DO UPDATE
         SET "label" = EXCLUDED."label", "sortOrder" = EXCLUDED."sortOrder", "isActive" = TRUE,
             "isSystem" = EXCLUDED."isSystem", "updatedAt" = EXCLUDED."updatedAt"`,
      { bind: params },
    );
    for (const [category, value] of NOT_IN_DOCUMENTS) {
      await queryInterface.sequelize.query(
        `UPDATE "BaseInfoItem" SET "isActive" = FALSE, "updatedAt" = $3 WHERE "category" = $1 AND "value" = $2`,
        { bind: [category, value, now] },
      );
    }
  },
  async down(queryInterface) {
    const now = new Date();
    for (const [category, value] of NOT_IN_DOCUMENTS) {
      await queryInterface.sequelize.query(
        `UPDATE "BaseInfoItem" SET "isActive" = TRUE, "updatedAt" = $3 WHERE "category" = $1 AND "value" = $2`,
        { bind: [category, value, now] },
      );
    }
  },
};
