// پیام‌های پیش‌فرض فارسی برای zod (یک بار در شروع برنامه بارگذاری می‌شود)
const { z } = require("zod");

z.setErrorMap((issue, ctx) => {
  switch (issue.code) {
    case z.ZodIssueCode.invalid_type:
      if (issue.received === "undefined" || issue.received === "null") return { message: "این فیلد الزامی است" };
      if (issue.received === "nan") return { message: "مقدار عددی نامعتبر است" };
      return { message: `نوع داده نامعتبر است (انتظار: ${issue.expected})` };
    case z.ZodIssueCode.too_small:
      return { message: issue.type === "array" ? `حداقل ${issue.minimum} مورد الزامی است` : `مقدار خیلی کوچک/کوتاه است (حداقل ${issue.minimum})` };
    case z.ZodIssueCode.too_big:
      return { message: `مقدار خیلی بزرگ/طولانی است (حداکثر ${issue.maximum})` };
    case z.ZodIssueCode.invalid_enum_value:
      return { message: `مقدار نامعتبر است. مقادیر مجاز: ${issue.options.join("، ")}` };
    case z.ZodIssueCode.unrecognized_keys:
      return { message: `فیلدهای ناشناخته: ${issue.keys.join("، ")}` };
    default:
      return { message: ctx.defaultError };
  }
});

module.exports = z;
