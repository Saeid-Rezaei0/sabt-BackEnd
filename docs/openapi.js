/**
 * OpenAPI 3 specification for the HTTP API.
 * Keep routes and response contracts aligned with routes/*.js and docs/API.md.
 */
const ok = (schema = "Success", description = "عملیات با موفقیت انجام شد", example) => ({
  description,
  content: {
    "application/json": {
      schema: { $ref: `#/components/schemas/${schema}` },
      ...(example ? { example } : {}),
    },
  },
});

const body = (schema, description = "بدنه درخواست") => ({
  required: true,
  description,
  content: { "application/json": { schema: { $ref: `#/components/schemas/${schema}` } } },
});

const pathId = {
  name: "id",
  in: "path",
  required: true,
  description: "شناسه عددی رکورد",
  schema: { type: "integer", minimum: 1 },
};

const pageParams = [
  { name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } },
  { name: "pageSize", in: "query", schema: { type: "integer", minimum: 1, maximum: 200, default: 20 } },
];

const errors = {
  400: { $ref: "#/components/responses/BadRequest" },
  401: { $ref: "#/components/responses/Unauthorized" },
  403: { $ref: "#/components/responses/Forbidden" },
  404: { $ref: "#/components/responses/NotFound" },
  409: { $ref: "#/components/responses/Conflict" },
  413: { $ref: "#/components/responses/PayloadTooLarge" },
  422: { $ref: "#/components/responses/ValidationFailed" },
  429: { $ref: "#/components/responses/RateLimited" },
  500: { $ref: "#/components/responses/ServerError" },
};

const operation = ({ summary, tag, description, success = "Success", successCode = "200", requestBody, parameters = [], security = "session", responses = {} }) => ({
  tags: [tag],
  summary,
  ...(description ? { description } : {}),
  ...(security === "none" ? {} : { security: [{ BearerAuth: [], SessionToken: [] }] }),
  ...(parameters.length ? { parameters } : {}),
  ...(requestBody ? { requestBody } : {}),
  responses: {
    [successCode]: typeof success === "string" ? ok(success) : success,
    ...errors,
    ...responses,
  },
});

const servicePaths = (base, type, tag, stageSchema, stageAction, stageSummary) => {
  const path = `${base}/{id}`;
  const common = (summary, opts = {}) => operation({ tag, summary, parameters: [pathId], ...opts });
  return {
    [`${base}/base-info`]: {
      get: operation({ tag, summary: "فهرست اطلاعات پایه و گزینه‌های فرم", description: `گزینه‌های معتبر خدمت ${type}.`, success: "BaseInfo" }),
    },
    [base]: {
      get: operation({ tag, summary: "فهرست پرونده‌ها", description: "فهرست بر اساس سطح دسترسی کاربر جاری؛ دارای جستجو و صفحه‌بندی.", success: "RequestList", parameters: [...pageParams, { name: "search", in: "query", schema: { type: "string" } }, { name: "status", in: "query", schema: { type: "string" } }] }),
      post: operation({ tag, summary: "تشکیل پرونده / ثبت مرحله یک", description: "پرونده را به‌صورت پیش‌نویس ایجاد می‌کند. متقاضی فقط برای کد ملی خودش مجاز است.", success: "RequestEnvelope", successCode: "201", requestBody: body(stageSchema) }),
    },
    [path]: {
      get: common("نمایش جزئیات کامل پرونده", { success: "RequestEnvelope" }),
      put: common("ویرایش اطلاعات مرحله یک", { requestBody: body(stageSchema), success: "RequestEnvelope" }),
    },
    [`${path}/pay`]: { post: common("ثبت پرداخت هزینه خدمت", { requestBody: body("PaymentInput"), success: "PaymentEnvelope" }) },
    [`${path}/submit`]: { post: common("ارسال مرحله یک به بررسی", { success: "SubmitEnvelope", responses: { 402: { $ref: "#/components/responses/PaymentRequired" } } }) },
    [`${path}/expert-review`]: { post: common("ثبت نتیجه احراز نمایندگی", { requestBody: body("ExpertReviewInput"), success: "RequestEnvelope" }) },
    [`${path}/consent/resend`]: { post: common("ارسال مجدد رمز رضایت متقاضی", { success: "ConsentEnvelope", responses: { 429: { $ref: "#/components/responses/RateLimited" } } }) },
    [`${path}/consent/verify`]: { post: common("تأیید رضایت متقاضی با رمز یکبارمصرف", { requestBody: body("ConsentInput"), success: "RequestEnvelope", responses: { 429: { $ref: "#/components/responses/RateLimited" } } }) },
    [`${path}/cancel`]: { post: common("لغو پرونده و ثبت عودت وجه", { requestBody: body("CancelInput"), success: "RequestEnvelope" }) },
    ...(stageAction ? { [`${path}/${stageAction}`]: { post: common(stageSummary, { requestBody: body(stageSchema === "ActionCertificateStage1" ? "ActionCertificateStage3" : stageSchema === "ClaimStage1" ? "ClaimStage3" : "SurveyInput"), success: "RequestEnvelope" }) } } : {}),
  };
};

const map = servicePaths("/api/maps", "نقشه ثبتی", "نقشه ثبتی", "MapStage1");
map["/api/maps/{id}/survey/check-in"] = { post: operation({ tag: "نقشه ثبتی", summary: "ثبت حضور نقشه‌بردار در محل ملک", parameters: [pathId], requestBody: body("CheckInInput"), success: "RequestEnvelope" }) };
map["/api/maps/{id}/survey"] = { post: operation({ tag: "نقشه ثبتی", summary: "ثبت عکس‌ها، فایل نقشه و اطلاعات توصیفی", parameters: [pathId], requestBody: body("SurveyInput"), success: "RequestEnvelope" }) };
map["/api/maps/{id}/applicant-approval"] = { post: operation({ tag: "نقشه ثبتی", summary: "ثبت تأیید یا رد نقشه توسط متقاضی", parameters: [pathId], requestBody: body("ApplicantApprovalInput"), success: "SubmitEnvelope" }) };
map["/api/maps/{id}/final-cost"] = { post: operation({ tag: "نقشه ثبتی", summary: "ثبت هزینه نهایی تهیه نقشه", parameters: [pathId], requestBody: body("FinalCostInput"), success: "RequestEnvelope" }) };
map["/api/maps/{id}/finalize"] = { post: operation({ tag: "نقشه ثبتی", summary: "کنترل نهایی و صدور کد رهگیری نقشه", parameters: [pathId], success: "RequestEnvelope" }) };

const claim = servicePaths("/api/claims", "درج ادعا", "درج ادعا", "ClaimStage1", "stage3", "ثبت مرحله سه و ارسال ادعا به سازمان");
claim["/api/claims/{id}/gov-fee"] = { post: operation({ tag: "درج ادعا", summary: "اعلام پرداخت حقوق دولتی و تکمیل درج ادعا", parameters: [pathId], requestBody: body("GovernmentFeeInput"), success: "RequestEnvelope" }) };
claim["/api/claims/{id}/guidance"] = { post: operation({ tag: "درج ادعا", summary: "ثبت درخواست راهنمایی ثبتی", parameters: [pathId], requestBody: body("GuidanceInput"), success: "RequestEnvelope" }) };

const certificate = servicePaths("/api/action-certificates", "گواهی اقدام", "گواهی اقدام", "ActionCertificateStage1", "certificate", "ثبت اطلاعات گواهی اقدام و صدور کد رهگیری");

const authPaths = {
  "/api/auth/login": { post: operation({ tag: "احراز هویت", summary: "ورود با رمز عبور", security: "none", requestBody: body("LoginInput"), success: "LoginEnvelope" }) },
  "/api/auth/send-code": { post: operation({ tag: "احراز هویت", summary: "درخواست کد یکبارمصرف ورود", security: "none", requestBody: body("SendCodeInput"), success: "OtpEnvelope" }) },
  "/api/auth/verify": { post: operation({ tag: "احراز هویت", summary: "ورود با کد یکبارمصرف", security: "none", requestBody: body("VerifyOtpInput"), success: "LoginEnvelope" }) },
  "/api/auth/mfa/verify": { post: operation({ tag: "احراز هویت", summary: "تأیید مرحله دوم ورود مدیر", security: "none", requestBody: body("MfaInput"), success: "LoginEnvelope" }) },
  "/api/auth/refresh-token": { post: operation({ tag: "احراز هویت", summary: "تمدید access token و چرخش نشست", security: "none", requestBody: body("RefreshInput"), success: "RefreshEnvelope" }) },
  "/api/auth/logout": { post: operation({ tag: "احراز هویت", summary: "خروج از نشست جاری", security: "none", success: "MessageEnvelope" }) },
  "/api/auth/me": { get: operation({ tag: "احراز هویت", summary: "دریافت کاربر جاری", success: "UserEnvelope" }) },
  "/api/auth/logout-all": { post: operation({ tag: "احراز هویت", summary: "خروج از همه نشست‌های کاربر", success: "MessageEnvelope" }) },
  "/api/auth/change-password": { post: operation({ tag: "احراز هویت", summary: "تغییر رمز عبور", requestBody: body("ChangePasswordInput"), success: "UserEnvelope" }) },
};

const adminPaths = {
  "/api/admin/roles": { get: operation({ tag: "مدیریت کاربران و تعرفه", summary: "فهرست نقش‌های قابل تخصیص", success: "RolesEnvelope" }) },
  "/api/admin/users": {
    get: operation({ tag: "مدیریت کاربران و تعرفه", summary: "جستجو و صفحه‌بندی کاربران", parameters: [...pageParams, { name: "search", in: "query", schema: { type: "string" } }, { name: "role", in: "query", schema: { type: "string", description: "نقش یا نقش‌ها با کاما جداشده" } }, { name: "status", in: "query", schema: { type: "string", enum: ["active", "suspended"] } }], success: "UserList" }),
    post: operation({ tag: "مدیریت کاربران و تعرفه", summary: "ایجاد کاربر", requestBody: body("CreateUserInput"), success: "UserEnvelope", successCode: "201" }),
  },
  "/api/admin/users/{id}": {
    get: operation({ tag: "مدیریت کاربران و تعرفه", summary: "نمایش کاربر", parameters: [pathId], success: "UserEnvelope" }),
    patch: operation({ tag: "مدیریت کاربران و تعرفه", summary: "ویرایش کاربر", parameters: [pathId], requestBody: body("UpdateUserInput"), success: "UserEnvelope" }),
    delete: operation({ tag: "مدیریت کاربران و تعرفه", summary: "حذف نرم کاربر", parameters: [pathId], success: "MessageEnvelope" }),
  },
  "/api/admin/users/{id}/status": { patch: operation({ tag: "مدیریت کاربران و تعرفه", summary: "فعال یا تعلیق کردن حساب", parameters: [pathId], requestBody: body("UserStatusInput"), success: "UserEnvelope" }) },
  "/api/admin/users/{id}/reset-password": { post: operation({ tag: "مدیریت کاربران و تعرفه", summary: "بازنشانی رمز کاربر", parameters: [pathId], requestBody: body("ResetPasswordInput"), success: "MessageEnvelope" }) },
  "/api/admin/users/{id}/erase": { post: operation({ tag: "مدیریت کاربران و تعرفه", summary: "حذف دائمی اطلاعات شخصی کاربر", parameters: [pathId], requestBody: body("EraseUserInput"), success: "MessageEnvelope" }) },
  "/api/admin/tariffs": { get: operation({ tag: "مدیریت کاربران و تعرفه", summary: "فهرست تعرفه خدمات", success: "TariffList" }) },
  "/api/admin/tariffs/{serviceType}": { patch: operation({ tag: "مدیریت کاربران و تعرفه", summary: "ویرایش تعرفه خدمت", parameters: [{ name: "serviceType", in: "path", required: true, schema: { type: "string", enum: ["map", "claim", "action_certificate"] } }], requestBody: body("TariffInput"), success: "TariffEnvelope" }) },
};

const peoplePaths = {
  "/api/people": {
    get: operation({ tag: "داده‌های پایه اشخاص", summary: "جستجو و صفحه‌بندی اشخاص", parameters: [...pageParams, { name: "search", in: "query", schema: { type: "string" } }, { name: "personType", in: "query", schema: { type: "string", enum: ["natural", "legal"] } }], success: "PeopleList" }),
    post: operation({ tag: "داده‌های پایه اشخاص", summary: "ثبت شخص", requestBody: body("PersonInput"), success: "PersonEnvelope", successCode: "201" }),
  },
  "/api/people/{id}": {
    get: operation({ tag: "داده‌های پایه اشخاص", summary: "نمایش شخص", parameters: [pathId], success: "PersonEnvelope" }),
    put: operation({ tag: "داده‌های پایه اشخاص", summary: "ویرایش شخص", parameters: [pathId], requestBody: body("PersonInput"), success: "PersonEnvelope" }),
    delete: operation({ tag: "داده‌های پایه اشخاص", summary: "حذف شخص", parameters: [pathId], success: "MessageEnvelope" }),
  },
};

const logParams = [...pageParams, { name: "requestId", in: "query", schema: { type: "integer" } }, { name: "from", in: "query", schema: { type: "string", format: "date-time" } }, { name: "to", in: "query", schema: { type: "string", format: "date-time" } }];
const logsPaths = {
  "/api/logs/exchange": { get: operation({ tag: "گزارش‌ها", summary: "گزارش تبادل داده با سازمان", parameters: [...logParams, { name: "operation", in: "query", schema: { type: "string" } }, { name: "success", in: "query", schema: { type: "boolean" } }], success: "LogList" }) },
  "/api/logs/events": { get: operation({ tag: "گزارش‌ها", summary: "تاریخچه رویدادهای پرونده", parameters: [...logParams, { name: "action", in: "query", schema: { type: "string" } }], success: "LogList" }) },
  "/api/logs/security": { get: operation({ tag: "گزارش‌ها", summary: "رویدادهای امنیتی", parameters: [...logParams, { name: "event", in: "query", schema: { type: "string" } }, { name: "severity", in: "query", schema: { type: "string" } }, { name: "userId", in: "query", schema: { type: "integer" } }, { name: "ip", in: "query", schema: { type: "string" } }], success: "LogList" }) },
  "/api/logs/security/verify": { get: operation({ tag: "گزارش‌ها", summary: "بررسی پیوستگی زنجیره هش Log امنیتی", success: "SecurityVerifyEnvelope" }) },
};

const openapi = {
  openapi: "3.0.3",
  info: {
    title: "API سامانه کارگزاری ثبت اسناد",
    version: "1.0.0",
    description: "مستند تعاملی API بک‌اند. قراردادهای کامل فیلدها و قواعد هر سه خدمت در فایل‌های docs/API.md و docs/REQUEST_LIFECYCLE_FA.md در مخزن پروژه آمده‌اند. تاریخ ورودی با قالب میلادی YYYY-MM-DD و مبالغ به ریال هستند. در development ممکن است `devOtp` یا `code` در پاسخ بیاید.",
  },
  servers: [{ url: "/", description: "همین میزبان و پورت API" }],
  tags: [
    { name: "سلامت", description: "وضعیت اجرا" },
    { name: "احراز هویت", description: "ورود، MFA، OTP و مدیریت نشست" },
    { name: "مدیریت کاربران و تعرفه", description: "فقط مدیر سامانه" },
    { name: "داده‌های پایه اشخاص", description: "اطلاعات اشخاص برای پرکردن فرم‌ها" },
    { name: "فایل‌ها", description: "آپلود و دریافت پیوست‌ها" },
    { name: "نقشه ثبتی", description: "تهیه نقشه ثبتی" },
    { name: "درج ادعا", description: "درج ادعا موضوع ماده ۱۰" },
    { name: "گواهی اقدام", description: "درج گواهی اقدام موضوع ماده ۱۰" },
    { name: "گزارش‌ها", description: "رویدادهای پرونده، تبادل سازمان و امنیت" },
  ],
  paths: {
    "/health": { get: operation({ tag: "سلامت", summary: "سلامت API", security: "none", success: "HealthEnvelope" }) },
    ...authPaths,
    ...adminPaths,
    ...peoplePaths,
    ...logsPaths,
    ...map,
    ...claim,
    ...certificate,
    "/api/files": {
      post: {
        tags: ["فایل‌ها"], summary: "آپلود یک فایل", description: "فایل‌ها روی MinIO (یا در حالت پیکربندی local روی دیسک) ذخیره می‌شوند. برای عکس نقشه‌برداری، مختصات lat/lng یا EXIF لازم است.",
        security: [{ BearerAuth: [], SessionToken: [] }],
        requestBody: { required: true, content: { "multipart/form-data": { schema: { $ref: "#/components/schemas/FileUploadInput" } } } },
        responses: { "201": ok("FileEnvelope", "فایل ذخیره شد؛ شناسه را در فرم خدمت بفرستید."), ...errors },
      },
    },
    "/api/files/{id}": { get: operation({ tag: "فایل‌ها", summary: "دریافت یا نمایش فایل با کنترل دسترسی", parameters: [pathId], success: { description: "محتوای باینری فایل با Content-Type اصلی و Content-Disposition مناسب.", content: { "application/octet-stream": { schema: { type: "string", format: "binary" } } } }, responses: { 200: { description: "محتوای باینری فایل.", content: { "application/octet-stream": { schema: { type: "string", format: "binary" } } } } } }) },
  },
  components: {
    securitySchemes: {
      BearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT", description: "access token با عمر کوتاه" },
      SessionToken: { type: "apiKey", in: "header", name: "x-session-token", description: "توکن نشست؛ پس از refresh باید با مقدار جدید جایگزین شود" },
    },
    responses: {
      BadRequest: { description: "ورودی نامعتبر", content: { "application/json": { schema: { $ref: "#/components/schemas/ErrorEnvelope" }, example: { success: false, message: "اطلاعات ارسالی نامعتبر است", errors: [{ field: "applicant.nationalCode", message: "کد ملی نامعتبر است" }] } } } },
      Unauthorized: { description: "نیاز به ورود یا نشست نامعتبر", content: { "application/json": { schema: { $ref: "#/components/schemas/ErrorEnvelope" }, example: { success: false, message: "توکن یا نشست معتبر نیست" } } } },
      Forbidden: { description: "نقش یا مالکیت اجازه این عملیات را نمی‌دهد", content: { "application/json": { schema: { $ref: "#/components/schemas/ErrorEnvelope" }, example: { success: false, message: "شما اجازه انجام این عملیات را ندارید" } } } },
      NotFound: { description: "رکورد یا مسیر پیدا نشد", content: { "application/json": { schema: { $ref: "#/components/schemas/ErrorEnvelope" }, example: { success: false, message: "پرونده یافت نشد" } } } },
      Conflict: { description: "وضعیت پرونده اجازه عملیات نمی‌دهد یا رکورد تکراری است", content: { "application/json": { schema: { $ref: "#/components/schemas/ErrorEnvelope" }, example: { success: false, message: "عملیات در وضعیت فعلی امکان‌پذیر نیست", errors: { status: "completed", allowed: ["draft"] } } } } },
      PaymentRequired: { description: "پیش از ارسال باید هزینه پرداخت شود", content: { "application/json": { schema: { $ref: "#/components/schemas/ErrorEnvelope" }, example: { success: false, message: "ابتدا هزینه خدمت پرداخت شود (ماده ۱۱)" } } } },
      PayloadTooLarge: { description: "حجم درخواست بیش از حد مجاز", content: { "application/json": { schema: { $ref: "#/components/schemas/ErrorEnvelope" } } } },
      ValidationFailed: { description: "کنترل سازمان پرونده را برای اصلاح بازگرداند؛ وضعیت و خطاها ذخیره شده‌اند", content: { "application/json": { schema: { $ref: "#/components/schemas/ErrorEnvelope" }, example: { success: false, message: "درخواست به دلیل عدم رعایت ملاحظات توسط سازمان بازگشت داده شد", errors: [{ field: "applicant.mobile", message: "شماره تلفن باید در سامانه شاهکار به نام متقاضی ثبت شده باشد" }] } } } },
      RateLimited: { description: "محدودیت نرخ درخواست؛ در صورت وجود Retry-After رعایت شود", content: { "application/json": { schema: { $ref: "#/components/schemas/ErrorEnvelope" }, example: { success: false, message: "تعداد تلاش بیش از حد مجاز است" } } } },
      ServerError: { description: "خطای داخلی؛ جزئیات را با X-Request-Id در لاگ سرور پیگیری کنید", content: { "application/json": { schema: { $ref: "#/components/schemas/ErrorEnvelope" }, example: { success: false, message: "خطای داخلی سرور", requestId: "uuid" } } } },
    },
    schemas: {
      Success: { type: "object", properties: { success: { type: "boolean", example: true }, message: { type: "string" } }, additionalProperties: true },
      ErrorEnvelope: { type: "object", required: ["success", "message"], properties: { success: { type: "boolean", enum: [false] }, message: { type: "string" }, errors: { oneOf: [{ type: "array", items: { $ref: "#/components/schemas/FieldError" } }, { type: "object", additionalProperties: true }] }, requestId: { type: "string" } } },
      FieldError: { type: "object", properties: { field: { type: "string" }, message: { type: "string" } }, required: ["message"] },
      HealthEnvelope: { type: "object", properties: { success: { type: "boolean", example: true }, status: { type: "string", example: "ok" } }, required: ["success", "status"] },
      MessageEnvelope: { allOf: [{ $ref: "#/components/schemas/Success" }, { type: "object", properties: { message: { type: "string" } } }] },
      User: { type: "object", properties: { id: { type: "integer" }, firstName: { type: "string" }, lastName: { type: "string" }, fullName: { type: "string" }, nationalCode: { type: "string" }, phone: { type: "string" }, email: { type: "string", nullable: true }, role: { type: "string", enum: ["admin", "operator", "legal_expert", "surveyor", "applicant", "org_auditor"] }, accountStatus: { type: "string", enum: ["active", "suspended"] }, mustChangePassword: { type: "boolean" } } },
      UserEnvelope: { allOf: [{ $ref: "#/components/schemas/Success" }, { type: "object", properties: { user: { $ref: "#/components/schemas/User" } } }] },
      LoginEnvelope: { allOf: [{ $ref: "#/components/schemas/UserEnvelope" }, { type: "object", properties: { token: { type: "string" }, sessionToken: { type: "string" }, mfaRequired: { type: "boolean" }, mfaToken: { type: "string" }, expiresInSec: { type: "integer" }, devCode: { type: "string", description: "فقط development" } } }] },
      RefreshEnvelope: { allOf: [{ $ref: "#/components/schemas/Success" }, { type: "object", properties: { token: { type: "string" }, sessionToken: { type: "string" } } }] },
      OtpEnvelope: { allOf: [{ $ref: "#/components/schemas/Success" }, { type: "object", properties: { code: { type: "string", description: "فقط development" }, message: { type: "string" } } }] },
      UserList: { allOf: [{ $ref: "#/components/schemas/Success" }, { $ref: "#/components/schemas/Paginated" }] },
      RolesEnvelope: { allOf: [{ $ref: "#/components/schemas/Success" }, { type: "object", properties: { roles: { type: "array", items: { type: "object", properties: { value: { type: "string" }, label: { type: "string" } } } } } }] },
      CreateUserInput: { type: "object", required: ["firstName", "lastName", "nationalCode", "phone", "role"], properties: { firstName: { type: "string", minLength: 2 }, lastName: { type: "string", minLength: 2 }, nationalCode: { type: "string", pattern: "^\\d{10}$" }, phone: { type: "string", pattern: "^09\\d{9}$" }, email: { type: "string", format: "email" }, birthDate: { type: "string", format: "date", description: "YYYY-MM-DD میلادی" }, role: { type: "string", enum: ["admin", "operator", "legal_expert", "surveyor", "applicant", "org_auditor"] }, password: { type: "string", minLength: 8 } } },
      UpdateUserInput: { type: "object", additionalProperties: true, description: "هر زیرمجموعه‌ای از فیلدهای ساخت کاربر به‌جز password" },
      UserStatusInput: { type: "object", required: ["accountStatus"], properties: { accountStatus: { type: "string", enum: ["active", "suspended"] }, reason: { type: "string" } } },
      ResetPasswordInput: { type: "object", required: ["password"], properties: { password: { type: "string", minLength: 8 } } },
      EraseUserInput: { type: "object", required: ["confirm"], properties: { confirm: { type: "boolean", enum: [true] } } },
      LoginInput: { type: "object", required: ["password"], anyOf: [{ required: ["username"] }, { required: ["email"] }], properties: { username: { type: "string", description: "موبایل، ایمیل یا کد ملی" }, email: { type: "string", format: "email" }, password: { type: "string" } } },
      SendCodeInput: { type: "object", anyOf: [{ required: ["phone"] }, { required: ["email"] }], properties: { phone: { type: "string" }, email: { type: "string", format: "email" } }, description: "یکی از phone یا email لازم است" },
      VerifyOtpInput: { type: "object", required: ["code"], anyOf: [{ required: ["phone"] }, { required: ["email"] }], properties: { phone: { type: "string" }, email: { type: "string" }, code: { type: "string", pattern: "^\\d{6}$" } } },
      MfaInput: { type: "object", required: ["mfaToken", "code"], properties: { mfaToken: { type: "string" }, code: { type: "string", pattern: "^\\d{6}$" } } },
      RefreshInput: { type: "object", properties: { sessionToken: { type: "string" } }, description: "sessionToken از body، هدر یا کوکی دریافت می‌شود" },
      ChangePasswordInput: { type: "object", required: ["newPassword"], properties: { currentPassword: { type: "string" }, newPassword: { type: "string", minLength: 8 } } },
      PersonInput: { type: "object", required: ["personType", "fullName", "nationalCode"], properties: { personType: { type: "string", enum: ["natural", "legal"] }, fullName: { type: "string", minLength: 2 }, nationalCode: { type: "string" }, mobile: { type: "string" }, postalCode: { type: "string" }, birthDate: { type: "string", format: "date" }, address: { type: "string" }, notes: { type: "string" } } },
      PersonEnvelope: { allOf: [{ $ref: "#/components/schemas/Success" }, { type: "object", properties: { person: { $ref: "#/components/schemas/PersonInput" } } }] },
      PeopleList: { allOf: [{ $ref: "#/components/schemas/Success" }, { $ref: "#/components/schemas/Paginated" }] },
      Paginated: { type: "object", properties: { items: { type: "array", items: { type: "object", additionalProperties: true } }, pagination: { $ref: "#/components/schemas/Pagination" } } },
      Pagination: { type: "object", properties: { page: { type: "integer" }, pageSize: { type: "integer" }, total: { type: "integer" }, totalPages: { type: "integer" } } },
      FileUploadInput: { type: "object", required: ["file", "kind"], properties: { file: { type: "string", format: "binary" }, kind: { type: "string", enum: ["representation_doc", "survey_photo", "map_file", "claim_document", "action_certificate"] }, lat: { type: "number" }, lng: { type: "number" } } },
      FileEnvelope: { allOf: [{ $ref: "#/components/schemas/Success" }, { type: "object", properties: { file: { type: "object", properties: { id: { type: "integer" }, kind: { type: "string" }, originalName: { type: "string" }, mimeType: { type: "string" }, size: { type: "integer" } } } } }] },
      RequestEnvelope: { allOf: [{ $ref: "#/components/schemas/Success" }, { type: "object", properties: { request: { $ref: "#/components/schemas/ServiceRequest" } } }] },
      ServiceRequest: { type: "object", properties: { id: { type: "integer" }, requestNumber: { type: "string" }, type: { type: "string", enum: ["map", "claim", "action_certificate"] }, status: { type: "string", enum: ["draft", "expert_review", "expert_rejected", "returned", "awaiting_consent", "surveying", "awaiting_applicant_approval", "stage3", "awaiting_gov_fee", "completed", "cancelled"] }, applicantNationalCode: { type: "string" }, stage1: { type: "object", additionalProperties: true }, stage3: { type: "object", additionalProperties: true, nullable: true }, trackingCode: { type: "string", nullable: true }, validationErrors: { type: "array", items: { $ref: "#/components/schemas/FieldError" } } }, additionalProperties: true },
      RequestList: { allOf: [{ $ref: "#/components/schemas/Success" }, { $ref: "#/components/schemas/Paginated" }] },
      BaseInfo: { allOf: [{ $ref: "#/components/schemas/Success" }, { type: "object", additionalProperties: true }] },
      PaymentInput: { type: "object", properties: { reference: { type: "string", description: "شناسه پرداخت آزمایشی/درگاه" } } },
      PaymentEnvelope: { allOf: [{ $ref: "#/components/schemas/Success" }, { type: "object", properties: { request: { $ref: "#/components/schemas/ServiceRequest" }, payment: { type: "object", additionalProperties: true } } }] },
      SubmitEnvelope: { allOf: [{ $ref: "#/components/schemas/RequestEnvelope" }, { type: "object", properties: { next: { type: "string", enum: ["expert_review", "consent", "pay", "completed", "surveying"] }, devOtp: { type: "string", description: "فقط development" } } }] },
      ConsentEnvelope: { allOf: [{ $ref: "#/components/schemas/RequestEnvelope" }, { type: "object", properties: { devOtp: { type: "string", description: "فقط development" } } }] },
      ConsentInput: { type: "object", required: ["otp"], properties: { otp: { type: "string", pattern: "^\\d{4,8}$" } } },
      CancelInput: { type: "object", properties: { reason: { type: "string", maxLength: 1000 } } },
      ExpertReviewInput: { type: "object", required: ["opinion"], properties: { opinion: { type: "string", enum: ["verified", "not_verified"] }, notes: { type: "string" } } },
      ApplicantBase: { type: "object", required: ["nationalCode", "mobile", "sanaRegistered", "role"], properties: { nationalCode: { type: "string" }, birthDate: { type: "string", format: "date", description: "برای درج ادعا الزامی؛ YYYY-MM-DD" }, mobile: { type: "string" }, sanaRegistered: { type: "boolean" }, role: { type: "string", enum: ["principal", "natural_rep", "legal_rep"] } } },
      Representation: { type: "object", description: "با توجه به سمت متقاضی: natural_rep یا legal_rep", additionalProperties: true },
      MapStage1: { type: "object", required: ["applicant", "province", "county", "city", "location", "address", "propertyType", "approximateArea", "usage", "ownershipType", "hasBuildings", "annexCount", "grantAccess", "surveyorNationalCode"], properties: { applicant: { $ref: "#/components/schemas/ApplicantBase" }, representation: { $ref: "#/components/schemas/Representation" }, expertNationalCode: { type: "string" }, province: { type: "string" }, county: { type: "string" }, city: { type: "string" }, location: { $ref: "#/components/schemas/Location" }, address: { type: "string" }, postalCode: { type: "string" }, propertyType: { type: "string" }, approximateArea: { type: "number", exclusiveMinimum: true, minimum: 0 }, usage: { type: "string" }, ownershipType: { type: "string" }, hasBuildings: { type: "boolean" }, annexCount: { type: "integer", minimum: 0 }, grantAccess: { type: "boolean" }, accessList: { type: "array", items: { type: "string" } }, surveyorNationalCode: { type: "string" } } },
      ClaimStage1: { type: "object", required: ["applicant", "postalCode", "informedOfNote5", "mapTrackingCode", "claimType"], properties: { applicant: { $ref: "#/components/schemas/ApplicantBase" }, representation: { $ref: "#/components/schemas/Representation" }, expertNationalCode: { type: "string" }, postalCode: { type: "string" }, informedOfNote5: { type: "boolean" }, mapTrackingCode: { type: "string" }, claimType: { type: "string", enum: ["ownership", "easement", "usufruct", "benefits_ownership"] }, easement: { type: "object", additionalProperties: true } } },
      ActionCertificateStage1: { type: "object", required: ["applicant", "claimTrackingCode", "isClaimantDeceased"], properties: { applicant: { $ref: "#/components/schemas/ApplicantBase" }, representation: { $ref: "#/components/schemas/Representation" }, expertNationalCode: { type: "string" }, claimTrackingCode: { type: "string" }, isClaimantDeceased: { type: "boolean" }, deceased: { type: "object", properties: { nationalCode: { type: "string" }, deathDate: { type: "string", format: "date" } } } } },
      Location: { type: "object", required: ["lat", "lng"], properties: { lat: { type: "number", minimum: 24, maximum: 40.5 }, lng: { type: "number", minimum: 43.5, maximum: 64 } } },
      CheckInInput: { type: "object", required: ["location"], properties: { location: { $ref: "#/components/schemas/Location" } } },
      SurveyInput: { type: "object", required: ["photoFileIds", "mapFileId", "descriptiveInfo"], properties: { photoFileIds: { type: "array", minItems: 4, maxItems: 4, uniqueItems: true, items: { type: "integer" }, description: "چهار عکس دارای موقعیت جغرافیایی" }, mapFileId: { type: "integer" }, descriptiveInfo: { type: "object", minProperties: 1, additionalProperties: true } } },
      ApplicantApprovalInput: { type: "object", required: ["approved"], properties: { approved: { type: "boolean" }, notes: { type: "string" } } },
      FinalCostInput: { type: "object", required: ["finalAmount"], properties: { finalAmount: { type: "integer", minimum: 0 }, reason: { type: "string" } } },
      ClaimStage3: { oneOf: [{ $ref: "#/components/schemas/ClaimOwnershipStage3" }, { $ref: "#/components/schemas/ClaimEasementStage3" }, { $ref: "#/components/schemas/ClaimUsufructStage3" }, { $ref: "#/components/schemas/ClaimBenefitsOwnershipStage3" }], description: "یکی از طرح‌واره‌های مرحله سه را بر اساس claimType انتخاب کنید." },
      ClaimStage3Base: { type: "object", required: ["mapApproved", "property", "documents"], properties: { mapApproved: { type: "boolean", enum: [true], description: "تأیید نقشه توسط متقاضی (ماده ۱۵)" }, property: { $ref: "#/components/schemas/ClaimProperty" }, documents: { type: "array", minItems: 1, items: { $ref: "#/components/schemas/ClaimDocument" } } } },
      ClaimProperty: { type: "object", required: ["propertyType", "usage"], properties: { propertyType: { type: "string" }, usage: { type: "string" }, mainPlate: { type: "string", maxLength: 50 }, subPlate: { type: "string", maxLength: 50 } } },
      ClaimDocument: { type: "object", required: ["docType", "fileId", "parties"], properties: { docType: { type: "string" }, number: { type: "string", maxLength: 100 }, date: { type: "string", format: "date" }, fileId: { type: "integer", minimum: 1 }, parties: { type: "array", minItems: 1, items: { $ref: "#/components/schemas/DocumentParty" } } } },
      DocumentParty: { type: "object", required: ["personType", "name", "role"], properties: { personType: { type: "string" }, name: { type: "string", maxLength: 200 }, nationalId: { type: "string" }, birthOrEstablishmentDate: { type: "string", format: "date" }, fatherName: { type: "string", maxLength: 100 }, role: { type: "string" } } },
      EasementItem: { type: "object", required: ["easementType", "address", "description"], properties: { easementType: { type: "string" }, address: { type: "string", maxLength: 1000 }, description: { type: "string", maxLength: 2000 } } },
      OwnershipStage3: { type: "object", required: ["ownershipType", "othersHaveEasement"], properties: { ownershipType: { type: "string" }, othersHaveEasement: { type: "boolean" }, totalShares: { type: "number", exclusiveMinimum: true, minimum: 0 }, partShares: { type: "number", exclusiveMinimum: true, minimum: 0 }, shareText: { type: "string", maxLength: 1000 }, easements: { type: "array", items: { $ref: "#/components/schemas/EasementItem" } } }, description: "از totalShares و partShares با هم، یا shareText استفاده شود. در صورت وجود حق ارتفاق اشخاص دیگر، easements الزامی است." },
      ClaimEasement: { $ref: "#/components/schemas/EasementItem" },
      UsufructStage3: { type: "object", required: ["transferorPersonType", "transferorId", "transferorName", "startDate", "usufructType"], properties: { transferorPersonType: { type: "string" }, transferorId: { type: "string" }, transferorName: { type: "string", maxLength: 200 }, startDate: { type: "string", format: "date" }, usufructType: { type: "string" }, lifetime: { type: "object", required: ["basisNationalCode", "basisBirthDate"], properties: { basisNationalCode: { type: "string" }, basisBirthDate: { type: "string", format: "date" } } }, raqabi: { type: "object", required: ["startDate", "endDate"], properties: { startDate: { type: "string", format: "date" }, endDate: { type: "string", format: "date" } } } } },
      BenefitsOwnershipStage3: { type: "object", required: ["ownershipType", "transferorPersonType", "transferorId", "transferorName", "startDate", "endDate"], properties: { ownershipType: { type: "string" }, transferorPersonType: { type: "string" }, transferorId: { type: "string" }, transferorName: { type: "string", maxLength: 200 }, startDate: { type: "string", format: "date" }, endDate: { type: "string", format: "date", description: "باید منقضی نشده باشد و فاصله آن با مبدأ بیش از دو سال باشد." } } },
      ClaimOwnershipStage3: { allOf: [{ $ref: "#/components/schemas/ClaimStage3Base" }, { type: "object", required: ["ownership"], properties: { ownership: { $ref: "#/components/schemas/OwnershipStage3" } } }] },
      ClaimEasementStage3: { allOf: [{ $ref: "#/components/schemas/ClaimStage3Base" }, { type: "object", required: ["easement"], properties: { easement: { $ref: "#/components/schemas/ClaimEasement" } } }] },
      ClaimUsufructStage3: { allOf: [{ $ref: "#/components/schemas/ClaimStage3Base" }, { type: "object", required: ["usufruct"], properties: { usufruct: { $ref: "#/components/schemas/UsufructStage3" } } }] },
      ClaimBenefitsOwnershipStage3: { allOf: [{ $ref: "#/components/schemas/ClaimStage3Base" }, { type: "object", required: ["benefitsOwnership"], properties: { benefitsOwnership: { $ref: "#/components/schemas/BenefitsOwnershipStage3" } } }] },
      ActionCertificateStage3: { type: "object", required: ["claimInfoConfirmed", "authority", "issueDate", "actionType", "certificateFileId"], properties: { claimInfoConfirmed: { type: "boolean", enum: [true] }, authority: { type: "string" }, issueDate: { type: "string", format: "date" }, actionType: { type: "string" }, certificateUniqueId: { type: "string" }, certificateFileId: { type: "integer" } } },
      GovernmentFeeInput: { type: "object", required: ["reference"], properties: { reference: { type: "string", minLength: 1, maxLength: 100, description: "شماره فیش واریز به خزانه" } } },
      GuidanceInput: { type: "object", required: ["legalActionType", "process", "requiredDocuments", "providedBy"], properties: { legalActionType: { type: "string", maxLength: 2000 }, process: { type: "string", maxLength: 5000 }, requiredDocuments: { type: "array", minItems: 1, items: { type: "string", maxLength: 500 } }, providedBy: { type: "string", enum: ["expert", "ai"] }, expertNationalCode: { type: "string" }, fee: { type: "integer", minimum: 0, default: 0 } } },
      TariffInput: { type: "object", properties: { orgMaxAmount: { type: "integer", minimum: 0 }, amount: { type: "integer", minimum: 0 }, expertReviewFee: { type: "integer", minimum: 0 }, description: { type: "string", nullable: true }, isActive: { type: "boolean" } } },
      TariffList: { allOf: [{ $ref: "#/components/schemas/Success" }, { type: "object", properties: { items: { type: "array", items: { type: "object", additionalProperties: true } } } }] },
      TariffEnvelope: { allOf: [{ $ref: "#/components/schemas/Success" }, { type: "object", properties: { tariff: { type: "object", additionalProperties: true } } }] },
      PersonListItem: { type: "object", additionalProperties: true },
      LogList: { allOf: [{ $ref: "#/components/schemas/Success" }, { $ref: "#/components/schemas/Paginated" }] },
      SecurityVerifyEnvelope: { allOf: [{ $ref: "#/components/schemas/Success" }, { type: "object", additionalProperties: true }] },
    },
  },
};

module.exports = openapi;
