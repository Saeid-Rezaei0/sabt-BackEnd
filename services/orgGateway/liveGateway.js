/**
 * اتصال واقعی به سازمان ثبت از طریق مرکز ملی تبادل اطلاعات.
 *
 * مشخصات وب‌سرویس‌ها هنوز از سازمان دریافت نشده است. پس از دریافت، هر تابع باید
 * همان ورودی/خروجی mockGateway.js را رعایت کند تا بقیه سامانه بدون تغییر کار کند.
 * (آدرس پایه: ORG_GATEWAY_URL ، توکن: ORG_GATEWAY_TOKEN)
 */
const notImplemented = (name) => async () => {
  throw new Error(`اتصال live برای «${name}» هنوز پیاده‌سازی نشده است (ORG_GATEWAY_MODE=mock را استفاده کنید)`);
};

module.exports = new Proxy(
  {},
  { get: (_, name) => (typeof name === "string" ? notImplemented(name) : undefined) },
);
