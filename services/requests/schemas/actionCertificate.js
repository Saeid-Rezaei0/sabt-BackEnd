/**
 * اقلام اطلاعاتی «سند الزامات درج گواهی اقدام موضوع ماده ۱۰ قانون»
 */
const c = require("./common");
const { z } = c;
const { BASE_INFO } = require("../../../config/constants");

// مرحله یک: مواد ۶ تا ۱۰ و ۱۲
const stage1 = c.stage1Schema(
  {
    isClaimantDeceased: c.bool, // ماده ۶ ردیف ۵: آیا مدعی فوت شده است؟
    claimTrackingCode: c.text(64), // ماده ۶ ردیف ۶: کد رهگیری درج ادعا
    deceased: z.object({ nationalCode: c.nationalCode, deathDate: c.pastDate }).optional(), // ماده ۷
  },
  {
    refine: (v, ctx) => {
      if (v.isClaimantDeceased) {
        if (!v.deceased) {
          ctx.addIssue({ code: "custom", path: ["deceased"], message: "کد ملی متوفی و تاریخ فوت مدعی الزامی است (ماده ۷)" });
        }
        // پانویس ۱: متقاضی وارث (اصیل) یا نماینده قانونی یکی از وراث است
        if (v.applicant.role === "legal_rep") {
          ctx.addIssue({
            code: "custom",
            path: ["applicant", "role"],
            message: "در صورت فوت مدعی، متقاضی باید یکی از وراث (اصیل) یا نماینده قانونی یکی از وراث باشد",
          });
        }
      } else {
        v.deceased = undefined;
      }
    },
  },
);

// مرحله سه: مواد ۱۵ و ۱۶
const stage3 = z.object({
  claimInfoConfirmed: z.literal(true, {
    errorMap: () => ({ message: "اطلاعات ادعای درج‌شده باید مورد تأیید متقاضی باشد (ماده ۱۵)" }),
  }),
  authority: c.enumOf(BASE_INFO.actionAuthorities, "مرجع اقدام"),
  issueDate: c.pastDate, // تاریخ صدور گواهی اقدام
  actionType: c.enumOf(BASE_INFO.actionTypes, "نوع اقدام"),
  certificateUniqueId: c.optText(100), // شناسه یکتا گواهی اقدام (اختیاری)
  certificateFileId: c.fileId, // تصویر گواهی اقدام
});

module.exports = { stage1, stage3 };
