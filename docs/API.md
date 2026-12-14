# مستند API سامانه کارگزاری ثبت اسناد — راهنمای تیم فرانت‌اند

نسخه: ۱.۰ — ۱۴۰۵/۰۹/۱۸ (2026-12-09)

این مستند همه endpoint های بک‌اند، قالب داده‌ها، وضعیت‌ها و جریان هر سه خدمت را توضیح می‌دهد:

نسخه تعاملی همین API در `/api-docs` و سند OpenAPI در `/api-docs.json` در دسترس است. در Swagger از دکمه **Authorize** برای `Bearer token` و `x-session-token` استفاده کنید؛ هر دو برای endpointهای محافظت‌شده لازم‌اند.

| خدمت | مسیر پایه | پیشوند شماره درخواست |
|---|---|---|
| تهیه نقشه ثبتی | `/api/maps` | `MAP-2026-000001` |
| درج ادعا موضوع ماده ۱۰ قانون | `/api/claims` | `CLM-2026-000002` |
| درج گواهی اقدام موضوع ماده ۱۰ قانون | `/api/action-certificates` | `ACT-2026-000003` |

> شماره درخواست (`requestNumber`) شماره داخلی کارگزاری است. **کد رهگیری** (`trackingCode`) را سازمان ثبت در پایان کار صادر می‌کند.

---

## فهرست

1. [اطلاعات پایه و محیط توسعه](#۱-اطلاعات-پایه-و-محیط-توسعه)
2. [قراردادهای عمومی](#۲-قراردادهای-عمومی)
3. [احراز هویت `/api/auth`](#۳-احراز-هویت-apiauth)
4. [نقش‌ها و دسترسی‌ها](#۴-نقشها-و-دسترسیها)
5. [مدیریت کاربران و تعرفه‌ها `/api/admin`](#۵-مدیریت-کاربران-و-تعرفهها-apiadmin)
6. [فایل‌ها `/api/files`](#۶-فایلها-apifiles)
7. [بخش مشترک هر سه خدمت](#۷-بخش-مشترک-هر-سه-خدمت)
8. [خدمت تهیه نقشه ثبتی `/api/maps`](#۸-خدمت-تهیه-نقشه-ثبتی-apimaps)
9. [خدمت درج ادعا `/api/claims`](#۹-خدمت-درج-ادعا-apiclaims)
10. [خدمت درج گواهی اقدام `/api/action-certificates`](#۱۰-خدمت-درج-گواهی-اقدام-apiaction-certificates)
11. [Log ها `/api/logs`](#۱۱-logها-apilogs)
12. [مقادیر ثابت (enum ها)](#۱۲-مقادیر-ثابت-enumها)
13. [داده‌های تست در محیط توسعه](#۱۳-دادههای-تست-در-محیط-توسعه)
14. [چک‌لیست صفحات پیشنهادی فرانت](#۱۴-چکلیست-صفحات-پیشنهادی-فرانت)

---

## ۱. اطلاعات پایه و محیط توسعه

| مورد | مقدار |
|---|---|
| آدرس API (داکر) | `http://localhost:4010` |
| بررسی سلامت | `GET /health` → `{ "success": true, "status": "ok" }` |
| مدیر پیش‌فرض | نام کاربری `09120000000` یا کد ملی `1234567891`، رمز `Admin@12345` |
| CORS | در توسعه همه دامنه‌ها مجازند (`credentials: true`). در عملیات با `CORS_ORIGIN` محدود می‌شود |
| حداکثر حجم بدنه JSON | ۱ مگابایت |
| حداکثر حجم فایل | ۲۰ مگابایت (`MAX_FILE_MB`) |

در محیط توسعه (`NODE_ENV=development`):
- کد OTP ورود در پاسخ `send-code` با کلید `code` برمی‌گردد.
- رمز یکبارمصرف رضایت متقاضی در پاسخ `submit` و `consent/resend` با کلید `devOtp` برمی‌گردد.
- پیامک‌ها واقعاً ارسال نمی‌شوند و در لاگ سرور چاپ می‌شوند (`docker compose logs -f backend`).

در محیط عملیاتی این کلیدها وجود ندارند؛ فرانت نباید به آن‌ها وابسته باشد و فقط در حالت توسعه می‌تواند آن‌ها را برای راحتی تست نمایش دهد.

---

## ۲. قراردادهای عمومی

### ۲-۱. هدرهای درخواست

همه endpoint ها به جز `send-code`، `verify`، `login`، `refresh-token`، `logout` و `/health` نیاز به **هر دو** مورد دارند:

```http
Authorization: Bearer <token>
x-session-token: <sessionToken>
Content-Type: application/json
```

- `sessionToken` به صورت کوکی httpOnly هم ست می‌شود. اگر فرانت با `credentials: "include"` درخواست بفرستد، کوکی کافی است؛ ولی ارسال هدر `x-session-token` مطمئن‌تر است (مثلاً وقتی دامنه فرانت و API متفاوت است).
- هدر `Authorization` همیشه لازم است، حتی اگر کوکی وجود داشته باشد.

### ۲-۲. قالب پاسخ موفق

```json
{ "success": true, "...": "..." }
```

عملیات روی درخواست‌ها همیشه شیء کامل و به‌روز درخواست را در کلید `request` برمی‌گردانند. بعد از هر عملیات، state فرانت را با همین شیء جایگزین کنید.

### ۲-۳. قالب خطا

```json
{
  "success": false,
  "message": "اطلاعات ارسالی نامعتبر است",
  "errors": [
    { "field": "applicant.nationalCode", "message": "کد ملی نامعتبر است" },
    { "field": "representation.document.fileId", "message": "این فیلد الزامی است" }
  ]
}
```

- `field` مسیر نقطه‌ای فیلد در بدنه ارسالی است (مثل `documents.0.parties.1.name`). از آن برای نمایش خطا زیر همان input استفاده کنید.
- همه پیام‌ها فارسی و قابل نمایش مستقیم به کاربر هستند.
- `errors` ممکن است وجود نداشته باشد؛ در آن صورت `message` را نمایش دهید.

**استثنا — مسیرهای `/api/auth`:** خطاهای اعتبارسنجی این مسیرها قالب کتابخانه express-validator را دارند:

```json
{ "success": false, "errors": [{ "type": "field", "msg": "کد تأیید باید ۶ رقم باشد", "path": "code", "location": "body" }] }
```

### ۲-۴. کدهای وضعیت HTTP

| کد | معنی | رفتار پیشنهادی فرانت |
|---|---|---|
| 200 / 201 | موفق | — |
| 400 | داده نامعتبر | نمایش `errors` کنار فیلدها |
| 401 | وارد نشده / توکن یا نشست نامعتبر | تلاش با `refresh-token`؛ در صورت شکست، هدایت به صفحه ورود |
| 402 | هزینه پرداخت نشده | نمایش مبلغ `dueAmount` و دکمه پرداخت |
| 403 | دسترسی ندارد | پیام خطا |
| 404 | یافت نشد | — |
| 409 | عملیات در وضعیت فعلی مجاز نیست / رکورد تکراری | دریافت مجدد درخواست و به‌روزرسانی صفحه |
| 422 | **بازگشت توسط سازمان ثبت** (ملاحظات رعایت نشده) | نمایش فهرست `errors`؛ درخواست در دیتابیس ذخیره شده و وضعیتش عوض شده است، پس دوباره `GET` کنید |
| 429 | تلاش زیاد | پیام «کمی بعد تلاش کنید» |
| 500 | خطای سرور | پیام عمومی |

در خطای 409 به دلیل وضعیت، `errors` به شکل `{ "status": "<وضعیت فعلی>", "allowed": [ ... ] }` است.

### ۲-۵. تاریخ، عدد، مبلغ

- **همه تاریخ‌های ورودی میلادی و با قالب `YYYY-MM-DD` هستند.** تبدیل شمسی ↔ میلادی کاملاً با فرانت است (مثلاً با `dayjs` + `jalaliday` یا `date-fns-jalali`).
- تاریخ‌های خروجی سرور (`createdAt`، `completedAt` و…) ISO 8601 با منطقه زمانی UTC هستند.
- ارقام فارسی و عربی در کد ملی، موبایل، کد پستی و تاریخ خودکار به انگلیسی تبدیل می‌شوند؛ ولی بهتر است فرانت خودش هم تبدیل کند.
- **همه مبالغ به ریال و عدد صحیح (number)** هستند.
- مقادیر بلی/خیر باید `true`/`false` واقعی (boolean) باشند، نه رشته.

### ۲-۶. اعتبارسنجی‌هایی که بهتر است در فرانت هم انجام شود

| فیلد | قاعده |
|---|---|
| کد ملی | ۱۰ رقم + الگوریتم رقم کنترل |
| شناسه ملی شخص حقوقی | ۱۱ رقم + الگوریتم رقم کنترل |
| موبایل | `^09\d{9}$` |
| کد پستی | ۱۰ رقم |
| مختصات | داخل ایران: lat بین ۲۴ و ۴۰٫۵، lng بین ۴۳٫۵ و ۶۴ |
| تاریخ‌های گذشته | تاریخ تولد، تاریخ سند، تاریخ فوت و… نباید در آینده باشند |

الگوریتم کد ملی (برای استفاده در فرانت):

```js
function isValidNationalCode(code) {
  if (!/^\d{10}$/.test(code) || /^(\d)\1{9}$/.test(code)) return false;
  const check = +code[9];
  const sum = [...code.slice(0, 9)].reduce((s, d, i) => s + +d * (10 - i), 0) % 11;
  return sum < 2 ? check === sum : check === 11 - sum;
}
```

### ۲-۷. صفحه‌بندی

فهرست‌ها پارامترهای `page` (از ۱) و `pageSize` را می‌گیرند و این را برمی‌گردانند:

```json
{ "items": [ ... ], "pagination": { "page": 1, "pageSize": 20, "total": 57, "totalPages": 3 } }
```

---

## ۳. احراز هویت `/api/auth`

> **تغییرات امنیتی (۱۴۰۵/۰۹/۱۸) — مهم برای فرانت:**
> - `token` (JWT) فقط **۱۵ دقیقه** اعتبار دارد (`expiresIn` ثانیه). روی `401` با `POST /refresh-token` تمدید کنید.
> - `refresh-token` هر بار **`sessionToken` جدید** برمی‌گرداند؛ حتماً جایگزین قبلی کنید. ارسال `sessionToken` قدیمی = ابطال همه نشست‌ها (نشانه سرقت). اگر چند درخواست هم‌زمان 401 گرفتند، فقط یک refresh انجام دهید (صف/قفل).
> - **ورود دومرحله‌ای مدیر:** پاسخ `login` برای مدیر `{ mfaRequired: true, mfaToken, expiresInSec }` است (در development `devCode` هم دارد). سپس `POST /api/auth/mfa/verify` با `{ mfaToken, code }` → همان پاسخ ورود. مدیر با OTP بدون رمز وارد نمی‌شود.
> - `send-code` همیشه پاسخ یکسان می‌دهد (حتی برای شماره ثبت‌نشده) و فقط برای حساب واقعی کد می‌فرستد.
> - پس از ۵ تلاش ناموفق حساب ۱۵ دقیقه قفل می‌شود (`429` + هدر `Retry-After`). تلاش‌های ناموفق زیاد از یک IP آن را ۶۰ دقیقه مسدود می‌کند.
> - `POST /api/auth/logout-all`: خروج از همه دستگاه‌ها.
> - رمز عبور: حداقل ۸ کاراکتر، رمزهای رایج/ترتیبی/شامل موبایل یا کد ملی رد می‌شوند.
> - فایل‌ها: محتوای واقعی فایل (magic bytes) بررسی می‌شود؛ پسوند باید با محتوا یکی باشد.
> - مدیر: `POST /api/admin/users/:id/erase` با `{ "confirm": true }` (حذف دائمی اطلاعات شخصی).
> - ناظر/مدیر: `GET /api/logs/security` (فیلتر `event, severity, userId, ip, from, to`) و `GET /api/logs/security/verify` (بررسی دستکاری Log).
> - هر پاسخ هدر `X-Request-Id` دارد؛ در گزارش خطاها آن را ذکر کنید. CORS فقط برای دامنه‌های `CORS_ORIGIN` (در توسعه: localhost).

ثبت‌نام آزاد بسته است: فقط کاربرانی که مدیر ساخته وارد می‌شوند. دو روش ورود وجود دارد:
- **رمز عبور** (اگر مدیر برای کاربر رمز گذاشته باشد)
- **OTP** با موبایل یا ایمیل

### `POST /api/auth/login` — ورود با رمز

```json
{ "username": "09120000000", "password": "Admin@12345" }
```

`username` می‌تواند موبایل، ایمیل یا کد ملی باشد.

پاسخ:

```json
{
  "success": true,
  "token": "eyJhbGciOi...",
  "sessionToken": "9f1c...e2",
  "user": {
    "id": 1, "firstName": "مدیر", "lastName": "سامانه", "fullName": "مدیر سامانه",
    "nationalCode": "1234567891", "phone": "09120000000", "email": null, "birthDate": null,
    "role": "admin", "accountStatus": "active", "mustChangePassword": false,
    "isEmailVerified": false, "isPhoneVerified": true,
    "lastLoginAt": "2026-12-09T08:00:00.000Z", "createdAt": "2026-12-09T07:00:00.000Z"
  }
}
```

خطاها: `401` نام کاربری یا رمز اشتباه، `403` حساب فعال نیست، `429` بعد از ۵ تلاش ناموفق (۱۵ دقیقه مسدود).

> **مهم:** اگر `user.mustChangePassword === true` بود (رمز موقتی که مدیر تعیین کرده)، کاربر را قبل از هر کاری به صفحه تغییر رمز هدایت کنید.

### `POST /api/auth/send-code` — ارسال OTP

```json
{ "phone": "09121234567" }
```
یا
```json
{ "email": "user@example.com" }
```

پاسخ: `{ "success": true, "message": "کد تأیید ارسال شد", "code": "123456" }` (کلید `code` فقط در توسعه).
اگر کاربری با این موبایل/ایمیل وجود نداشته باشد → `400`.

### `POST /api/auth/verify` — ورود با OTP

```json
{ "phone": "09121234567", "code": "123456" }
```

پاسخ مثل `login`: `token`، `sessionToken`، `user`.

### `POST /api/auth/refresh-token`

```json
{ "sessionToken": "9f1c...e2" }
```
پاسخ: `{ "success": true, "token": "<JWT جدید>" }`. اعتبار JWT و نشست ۴۵ روز است.

### `POST /api/auth/logout`

بدون بدنه (نشست از کوکی یا هدر `x-session-token` خوانده می‌شود). پاسخ: `{ "success": true, "message": "خروج انجام شد" }`.

### `GET /api/auth/me`

پاسخ: `{ "success": true, "user": { ... } }`

### `POST /api/auth/change-password`

```json
{ "currentPassword": "TempPass123", "newPassword": "NewStrongPass1" }
```

- `newPassword` حداقل ۸ کاراکتر.
- کاربری که هنوز رمز ندارد (فقط با OTP وارد شده) `currentPassword` نمی‌فرستد.
- بعد از موفقیت، `mustChangePassword` برابر `false` می‌شود و **سایر نشست‌های کاربر** باطل می‌شوند (نشست فعلی می‌ماند).

### نکات نشست

- با تغییر نقش، غیرفعال‌سازی، حذف یا بازنشانی رمز توسط مدیر، همه نشست‌های آن کاربر باطل می‌شوند و درخواست بعدی `401` می‌گیرد.
- نقش کاربر (`role`) در JWT هم هست، ولی منبع معتبر `user.role` در پاسخ `me` است.

---

## ۴. نقش‌ها و دسترسی‌ها

| نقش | `role` | کار اصلی |
|---|---|---|
| مدیر سامانه | `admin` | همه‌چیز |
| کارمند کارگزاری | `operator` | ثبت و پیگیری درخواست برای هر متقاضی، تعیین هزینه نهایی نقشه، راهنمایی ثبتی |
| کارشناس امور ثبتی و حقوقی | `legal_expert` | احراز نمایندگی درخواست‌هایی که به او تخصیص یافته (ماده ۱۲)؛ راهنمایی ثبتی ادعا |
| کارشناس نقشه‌بردار | `surveyor` | ثبت حضور در محل، عکس‌ها، نقشه و اطلاعات توصیفی درخواست‌های نقشه‌ای که به او تخصیص یافته |
| متقاضی | `applicant` | فقط درخواست‌هایی که کد ملی متقاضی آن، کد ملی خودش باشد |
| ناظر سازمان ثبت | `org_auditor` | مشاهده همه درخواست‌ها و Log ها (فقط خواندنی) |

### ماتریس دسترسی endpoint های خدمات

| عملیات | admin | operator | applicant | legal_expert | surveyor | org_auditor |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| فهرست و جزئیات | همه | همه | مال خودش | تخصیص‌یافته به او | تخصیص‌یافته به او | همه |
| ثبت/ویرایش مرحله یک، پرداخت، ارسال، رضایت، لغو | ✓ | ✓ | ✓ (مال خودش) | — | — | — |
| نظر کارشناس (`expert-review`) | ✓ | — | — | ✓ (تخصیص‌یافته) | — | — |
| نقشه: `check-in` و `survey` | ✓ | — | — | — | ✓ (تخصیص‌یافته) | — |
| نقشه: تأیید متقاضی و `finalize` | ✓ | ✓ | ✓ | — | — | — |
| نقشه: هزینه نهایی | ✓ | ✓ | — | — | — | — |
| ادعا: مرحله سه و حقوق دولتی | ✓ | ✓ | ✓ | — | — | — |
| ادعا: راهنمایی ثبتی | ✓ | ✓ | — | ✓ | — | — |
| گواهی اقدام: مرحله سه | ✓ | ✓ | ✓ | — | — | — |
| `/api/admin/*` | ✓ | — | — | — | — | — |
| `/api/logs/*` | ✓ | — | — | — | — | ✓ |

- متقاضی (`applicant`) فقط می‌تواند برای **کد ملی خودش** درخواست بسازد. اگر مدیر کد ملی را در پروفایل او ثبت نکرده باشد، ثبت درخواست `403` می‌گیرد.
- کارشناس امور ثبتی و نقشه‌بردار باید **قبلاً به عنوان کاربر با همان نقش** ساخته شده باشند، چون با کد ملی‌شان تخصیص داده می‌شوند.

---

## ۵. مدیریت کاربران و تعرفه‌ها `/api/admin`

همه مسیرها فقط برای `admin`.

### `GET /api/admin/roles`

```json
{ "success": true, "roles": [ { "value": "admin", "label": "مدیر سامانه" }, ... ] }
```

### `GET /api/admin/users`

پارامترها: `search` (نام، نام خانوادگی، کد ملی، موبایل، ایمیل)، `role` (چند مقدار با کاما: `legal_expert,surveyor`)، `status` (`active` / `suspended`)، `page`، `pageSize` (حداکثر ۱۰۰).

پاسخ: `{ items: [user...], pagination }`

> برای dropdown انتخاب کارشناس در فرم‌های درخواست، فرانت **مدیر** می‌تواند از `?role=legal_expert` یا `?role=surveyor` استفاده کند. برای سایر نقش‌ها endpoint فهرست کارشناسان وجود ندارد و کاربر کد ملی کارشناس را وارد می‌کند.

### `POST /api/admin/users` — ساخت کاربر

```json
{
  "firstName": "علی",
  "lastName": "رضایی",
  "nationalCode": "0012345679",
  "phone": "09121234567",
  "email": "ali@example.com",
  "birthDate": "1990-05-20",
  "role": "operator",
  "password": "TempPass123"
}
```

| فیلد | الزامی | توضیح |
|---|:-:|---|
| `firstName`, `lastName` | ✓ | حداقل ۲ کاراکتر |
| `nationalCode` | ✓ | یکتا و معتبر |
| `phone` | ✓ | یکتا، `09xxxxxxxxx` |
| `email` | | یکتا |
| `birthDate` | | میلادی |
| `role` | ✓ | یکی از نقش‌ها |
| `password` | | حداقل ۸ کاراکتر. اگر داده شود موقتی است (`mustChangePassword=true`). بدون رمز، کاربر فقط با OTP وارد می‌شود |

پاسخ `201`: `{ "success": true, "user": { ... } }`. تکراری بودن کد ملی/موبایل/ایمیل → `409`.

### سایر مسیرها

| متد | مسیر | بدنه | توضیح |
|---|---|---|---|
| GET | `/users/:id` | — | جزئیات کاربر |
| PATCH | `/users/:id` | هر زیرمجموعه از فیلدهای ساخت به جز `password` | ویرایش. مدیر نمی‌تواند نقش خودش را عوض کند |
| PATCH | `/users/:id/status` | `{ "accountStatus": "active" \| "suspended", "reason": "..." }` | فعال/غیرفعال |
| POST | `/users/:id/reset-password` | `{ "password": "NewTemp123" }` | بازنشانی رمز (موقت) |
| DELETE | `/users/:id` | — | حذف نرم |

### تعرفه‌ها (ماده ۱۱ هر سه سند)

`GET /api/admin/tariffs`

```json
{
  "success": true,
  "items": [
    {
      "id": 1, "serviceType": "action_certificate", "serviceLabel": "درج گواهی اقدام ...",
      "orgMaxAmount": 5000000, "amount": 5000000, "expertReviewFee": 1000000,
      "description": null, "isActive": true
    }
  ]
}
```

`PATCH /api/admin/tariffs/:serviceType` (`map` | `claim` | `action_certificate`)

```json
{ "orgMaxAmount": 5000000, "amount": 4500000, "expertReviewFee": 1000000, "description": "...", "isActive": true }
```

- `orgMaxAmount`: سقف تعرفه سازمان. `amount` (هزینه خدمت کارگزاری) نباید از آن بیشتر باشد → `400`.
- `expertReviewFee`: هزینه بررسی سند نمایندگی توسط کارشناس؛ فقط وقتی احراز با کارشناس لازم است به درخواست اضافه می‌شود و در لغو **عودت داده نمی‌شود**.
- تعرفه در لحظه ثبت/ویرایش مرحله یک روی درخواست ثبت می‌شود.

### اطلاعات پایه `/api/base-info`

«اطلاعات پایه: لیستی از گزینه‌ها که باید کارگزاری از سازمان به عنوان مقادیر ممکن به عنوان یک قلم اطلاعاتی دریافت نماید.» این بخش فقط همین فهرست‌ها را نگه می‌دارد (اطلاعات اشخاص در آن ثبت نمی‌شود). مقادیر پیش‌فرض مو به مو از سه سند الزامات با مایگریشن `20261213030000-base-info-document-defaults` در جدول `BaseInfoItem` درج می‌شود. فرم‌های سه خدمت گزینه‌ها را فقط از همین فهرست می‌خوانند.

| متد | مسیر | دسترسی | توضیح |
|---|---|---|---|
| GET | `/api/base-info` | همه کاربران واردشده | گروه‌ها، گزینه‌ها، ارجاع هر گروه به سند (`refs`)؛ مدیر و کارمند، گزینه‌های حذف‌شده را هم می‌بینند |
| POST | `/api/base-info/items` | مدیر، کارمند کارگزاری | `{category, label}` → `201 {message, item}`. گزینه جدید `sanaStatuses` به معنای «ثبت نام نکرده» است |
| PUT | `/api/base-info/items/:id` | مدیر، کارمند کارگزاری | `{label?, sortOrder?, isActive?}` — ویرایش عنوان یا بازگردانی گزینه حذف‌شده |
| DELETE | `/api/base-info/items/:id` | مدیر، کارمند کارگزاری | گزینه افزوده‌شده حذف کامل؛ گزینه پیش‌فرض سند غیرفعال و قابل بازگردانی |

- هر فهرست باید حداقل یک گزینه فعال داشته باشد (وگرنه `400`).
- `applicant.sanaRegistered` مقدار یکی از گزینه‌های `sanaStatuses` است (`"true"`/`"false"` یا مقدار گزینه افزوده؛ `true`/`false` بولی هم پذیرفته می‌شود). سازمان فقط گزینه‌های با معنای «ثبت نام کرده» را می‌پذیرد؛ مقدار انتخابی در `stage1.applicantSanaStatus` ذخیره می‌شود.

### ثبت و ارسال یکجا، جلوگیری از ثبت تکراری

- `POST /api/<service>?submit=1` (و `PUT /api/<service>/:id?submit=1`): درخواست ثبت/ذخیره و همان لحظه به سازمان ارسال می‌شود. بدنه می‌تواند `payment: {confirmed, reference}` داشته باشد (ماده ۱۱). پاسخ: `{outcome, orgErrors, message, request, devOtp?, duplicate?}` که `outcome` یکی از `consent` (ارسال رمز رضایت)، `expert_review` (ارجاع به کارشناس)، `returned` (بازگشت با علت در `orgErrors`)، `payment_required` است. **درخواست در همه حالت‌ها ثبت می‌شود** و علت بازگشت همان لحظه برمی‌گردد.
- هدر `Idempotency-Key` (۸ تا ۶۴ نویسه `A-Za-z0-9_-`): ارسال دوباره همان فرم، درخواست تکراری نمی‌سازد؛ همان درخواست با `200` و `duplicate: true` برمی‌گردد (درخواست جدید `201`).

### شبیه‌ساز سازمان ثبت `/api/simulator`

| متد | مسیر | دسترسی | توضیح |
|---|---|---|---|
| GET | `/api/simulator` | مدیر، کارمند، کارشناس ثبتی، نقشه‌بردار | `{mode, kinds:[{kind, title, input, effect, hint, envValues, rules}]}` |
| POST | `/api/simulator/rules` | مدیر | `{kind, value}` → `201` — از این پس استعلام این مقدار پاسخ منفی می‌گیرد |
| POST | `/api/simulator/rules/bulk` | مدیر | `{value, kinds?}` — یک کد ملی را یکجا به همه سناریوهای کد ملی (یا `kinds` انتخابی) اضافه می‌کند → `{message, added, skipped}` |
| POST | `/api/simulator/rules/bulk-remove` | مدیر | `{value}` — یک مقدار (کد ملی / موبایل / کد پستی) را از همه سناریوها حذف می‌کند (پاسخ مثبت) → `{message, removed}` |

> در حالت شبیه‌سازی، پاسخ `?submit=1` با نتیجه `returned` فیلد `simulationRules: [{kind, title, value}]` هم دارد: سناریوهای منفی شبیه‌ساز که روی مقادیر همین درخواست اثر گذاشته‌اند. کد رهگیری نقشه آزمایشی: `MAP-<کد ملی متقاضی>`.
| DELETE | `/api/simulator/rules/:id` | مدیر | حذف سناریو |

سناریوها: `sana_unregistered`، `deceased`، `underage`، `shahkar_mismatch`، `not_legal_rep`، `not_heir`، `postal_mismatch`، `not_registry_owner`.

### مستندات داخل سامانه `/api/docs`

`GET /api/docs` فهرست، `GET /api/docs/guide` و `GET /api/docs/api` متن Markdown همین مستندات (نیاز به ورود).

---
## ۶. فایل‌ها `/api/files`

روش کار: **اول فایل را آپلود کنید، شناسه آن (`file.id`) را بگیرید، بعد شناسه را در بدنه JSON عملیات بفرستید.**

### `POST /api/files` — آپلود

`multipart/form-data` با فیلدهای:

| فیلد | الزامی | توضیح |
|---|:-:|---|
| `file` | ✓ | یک فایل |
| `kind` | ✓ | نوع فایل (جدول زیر) |
| `lat`, `lng` | برای `survey_photo` بدون EXIF | مختصات GPS گوشی هنگام عکاسی |

| `kind` | کاربرد | فرمت‌های مجاز |
|---|---|---|
| `representation_doc` | تصویر سند نمایندگی (هر سه خدمت) | JPG, PNG, WEBP, PDF |
| `survey_photo` | عکس اضلاع ملک (نقشه) | JPG, PNG, WEBP — **باید موقعیت جغرافیایی داشته باشد** |
| `map_file` | فایل نقشه (فرمت سامانه مانا) | DWG, DXF, GeoJSON, KML, KMZ, ZIP (Shapefile), PDF, تصویر |
| `claim_document` | تصویر مستندات ادعا | JPG, PNG, WEBP, PDF |
| `action_certificate` | تصویر گواهی اقدام | JPG, PNG, WEBP, PDF |

نوع `org_certificate` (گواهی درج ادعا) را فقط سازمان می‌سازد و قابل آپلود نیست.

**عکس‌های نقشه‌برداری:** سرور ابتدا مختصات را از EXIF عکس می‌خواند. اگر عکس EXIF نداشت (مثلاً مرورگر هنگام فشرده‌سازی حذفش کرده)، فرانت باید `lat` و `lng` را از `navigator.geolocation` بگیرد و همراه فایل بفرستد. بدون مختصات → `400`.
> نکته: اگر عکس را در فرانت resize/compress می‌کنید، EXIF از بین می‌رود؛ پس حتماً `lat`/`lng` را بفرستید.

نمونه:

```js
const fd = new FormData();
fd.append("file", fileInput.files[0]);
fd.append("kind", "survey_photo");
fd.append("lat", pos.coords.latitude);
fd.append("lng", pos.coords.longitude);
const res = await fetch(`${API}/api/files`, {
  method: "POST",
  headers: { Authorization: `Bearer ${token}`, "x-session-token": sessionToken }, // Content-Type را دستی ست نکنید
  body: fd,
});
```

پاسخ `201`:

```json
{
  "success": true,
  "file": {
    "id": 42, "requestId": null, "kind": "survey_photo",
    "originalName": "north.jpg", "mimeType": "image/jpeg", "size": 183422,
    "metadata": { "lat": 35.7, "lng": 51.4, "geoSource": "client" },
    "createdAt": "2026-12-09T09:10:00.000Z",
    "url": "/api/files/42"
  }
}
```

قواعد پیوست:
- هر فایل فقط به **یک** درخواست پیوست می‌شود. بعد از پیوست، `requestId` پر می‌شود.
- فایل باید توسط کاربر فعلی (یا سازنده درخواست) آپلود شده باشد. عکس‌ها و فایل نقشه باید توسط خود نقشه‌بردار آپلود شوند.
- نوع فایل (`kind`) باید با فیلدی که در آن استفاده می‌شود یکی باشد.

### `GET /api/files/:id` — دانلود/نمایش

نیاز به هدرهای احراز هویت دارد، پس **با `<img src>` یا `<a href>` مستقیم کار نمی‌کند**. فایل را با `fetch` بگیرید و `blob` را نمایش دهید:

```js
const r = await fetch(`${API}/api/files/${id}`, { headers: authHeaders });
const url = URL.createObjectURL(await r.blob());
```

دسترسی: آپلودکننده، admin / operator / org_auditor، هر کسی که درخواست مربوط را می‌بیند، و برای `map_file` نقشه تکمیل‌شده: مالک نقشه و اشخاص موجود در `accessList` نقشه.

---

## ۷. بخش مشترک هر سه خدمت

هر سه خدمت این مسیرها را با پیشوند خودشان دارند (`/api/maps`، `/api/claims`، `/api/action-certificates`):

| متد | مسیر | نقش | توضیح |
|---|---|---|---|
| GET | `/base-info` | همه | اطلاعات پایه (گزینه‌های dropdown ها) و وضعیت‌ها |
| GET | `/` | همه | فهرست (بر اساس نقش فیلتر می‌شود) |
| GET | `/:id` | مرتبط | جزئیات کامل |
| POST | `/` | admin, operator, applicant | **مرحله یک**: ساخت درخواست |
| PUT | `/:id` | ″ | ویرایش مرحله یک (فقط `draft` یا `returned`) — **بدنه کامل**، مثل POST |
| POST | `/:id/pay` | ″ | پرداخت مبلغ قابل پرداخت |
| POST | `/:id/submit` | ″ | ارسال به کارشناس یا سازمان (**مرحله دو**) |
| POST | `/:id/expert-review` | legal_expert (تخصیص‌یافته), admin | نظر کارشناس درباره نمایندگی |
| POST | `/:id/consent/resend` | admin, operator, applicant | ارسال مجدد پیامک رضایت |
| POST | `/:id/consent/verify` | ″ | ثبت رمز یکبارمصرف متقاضی |
| POST | `/:id/cancel` | ″ | لغو + عودت وجه |

### ۷-۱. `GET /base-info`

```json
{
  "success": true,
  "service": { "type": "claim", "label": "درج ادعا موضوع ماده ۱۰ قانون ..." },
  "statuses": [ { "value": "draft", "label": "پیش‌نویس (مرحله یک)" }, ... ],
  "applicantRoles": [ { "value": "principal", "label": "اصیل" }, ... ],
  "representationVerificationMethods": [ ... ],
  "expertOpinions": [ ... ],
  "propertyTypes": [ ... ], "propertyUsages": [ ... ], "ownershipTypes": [ ... ],
  "claimTypes": [ ... ], "easementTypes": [ ... ], "usufructTypes": [ ... ],
  "personTypes": [ ... ], "documentTypes": [ ... ], "documentPartyRoles": [ ... ],
  "guidanceProviders": [ ... ],
  "actionAuthorities": [ ... ], "actionTypes": [ ... ]
}
```

**همه dropdown ها را از این endpoint پر کنید و مقادیر را در فرانت hard-code نکنید.** طبق اسناد الزامات این فهرست‌ها باید از سازمان دریافت شوند و ممکن است تغییر کنند. فهرست کامل فعلی در [بخش ۱۲](#۱۲-مقادیر-ثابت-enumها) آمده است.

### ۷-۲. `GET /` — فهرست

پارامترها:
- `status`: یک یا چند وضعیت با کاما (`draft,returned`)
- `search`: شماره درخواست، کد ملی، موبایل، کد رهگیری، کد رهگیری ادعا یا نقشه
- `page`، `pageSize` (پیش‌فرض ۲۰، حداکثر ۱۰۰)

مرتب‌سازی: جدیدترین اول. در آیتم‌های فهرست کلیدهای حجیم `orgData`، `stage3` و `survey` حذف شده‌اند.

### ۷-۳. شیء درخواست (`request`)

```jsonc
{
  "id": 12,
  "requestNumber": "CLM-2026-000012",
  "type": "claim",                         // map | claim | action_certificate
  "serviceLabel": "درج ادعا ...",
  "status": "stage3",
  "statusLabel": "درج اطلاعات مرحله سه",

  // متقاضی
  "applicantUserId": 7,                    // اگر کاربری با این کد ملی وجود داشته باشد
  "applicantNationalCode": "0012345679",
  "applicantMobile": "09121234567",
  "applicantSanaRegistered": true,
  "applicantRole": "principal",            // principal | natural_rep | legal_rep
  "representation": null,                  // اطلاعات نمایندگی (بخش ۷-۵)
  "needsExpertReview": false,              // آیا احراز نمایندگی با کارشناس لازم است

  // داده‌های مراحل
  "stage1": { ... },                       // اقلام مرحله یک (اختصاصی هر خدمت) + applicantBirthDate + expertNationalCode
  "stage3": { ... },                       // اقلام مرحله سه (ادعا و گواهی اقدام)
  "survey": { ... },                       // فقط نقشه: نتیجه نقشه‌برداری
  "guidance": { ... },                     // فقط ادعا: راهنمایی ثبتی
  "orgData": { ... },                      // داده‌هایی که سازمان برگردانده (نقشه/ادعای مرتبط، حقوق دولتی، گواهی)
  "validationErrors": [ { "field": "...", "message": "..." } ],   // آخرین ملاحظات رعایت‌نشده (یا null)

  // کارشناسان
  "expertUserId": 3,
  "expertReview": { "expertNationalCode": "...", "opinion": "verified", "notes": "...", "reviewedAt": "...", "reviewedById": 3 },
  "surveyorUserId": 5,                     // فقط نقشه

  // کدهای رهگیری
  "mapTrackingCode": "MAP20261209...",     // ادعا: نقشه مرتبط
  "claimTrackingCode": "CLM20261209...",   // گواهی اقدام: ادعای مرتبط
  "trackingCode": "ACT2026120912345678",   // کد رهگیری صادرشده توسط سازمان (پس از تکمیل)
  "orgRequestId": "ORG-12-...",

  // مالی (ریال)
  "feeAmount": 5000000,                    // هزینه خدمت
  "expertFeeAmount": 1000000,              // هزینه بررسی کارشناس (اگر لازم باشد)
  "paidAmount": 6000000,
  "refundedAmount": 0,
  "dueAmount": 0,                          // مبلغ قابل پرداخت فعلی ← دکمه پرداخت را بر اساس این نشان دهید

  // زمان‌ها
  "submittedAt": "...", "consentAt": "...", "completedAt": null,
  "cancelledAt": null, "cancelReason": null,
  "createdById": 2, "createdAt": "...", "updatedAt": "...",

  // فقط در GET /:id
  "files":    [ { "id": 42, "kind": "representation_doc", "url": "/api/files/42", ... } ],
  "payments": [ { "id": 9, "type": "charge", "amount": 6000000, "status": "succeeded", "reference": "...", "description": "...", "createdAt": "..." } ],
  "events":   [ { "id": 1, "action": "created", "fromStatus": null, "toStatus": "draft", "note": null, "payload": null, "createdAt": "...", "actor": { "id": 2, "fullName": "...", "role": "operator" } } ],
  "expert":   { "id": 3, "fullName": "...", "nationalCode": "...", "phone": "...", "role": "legal_expert" },
  "surveyor": { ... },
  "createdBy": { ... },
  "applicantUser": { ... }
}
```

نوع پرداخت‌ها (`payments[].type`): `charge` (هزینه خدمت)، `extra_charge` (مابه‌التفاوت)، `guidance_fee` (هزینه راهنمایی ثبتی)، `refund` (عودت وجه).

### ۷-۴. اطلاعات اولیه متقاضی (در بدنه مرحله یک هر سه خدمت)

```jsonc
"applicant": {
  "nationalCode": "0012345679",   // کد ملی متقاضی
  "birthDate": "1990-05-20",      // تاریخ تولد — فقط در «درج ادعا» الزامی است؛ در بقیه اختیاری
  "mobile": "09121234567",        // باید در شاهکار به نام متقاضی باشد
  "sanaRegistered": true,         // آیا در سامانه ثنا ثبت‌نام کرده؟
  "role": "principal"             // سمت: principal | natural_rep | legal_rep
}
```

### ۷-۵. نمایندگی (`representation`) — مواد ۸ تا ۱۰

**اگر `role = principal`:** `representation` را نفرستید (یا `null`).

**اگر `role = legal_rep` (نماینده قانونی شخص حقوقی):**

```jsonc
"representation": {
  "legalNationalId": "10101010103",          // شناسه ملی شخص حقوقی (۱۱ رقم)
  "establishmentDate": "2010-01-01",         // تاریخ تأسیس — فقط در «درج ادعا» و الزامی
  "verificationMethod": "document_upload",   // document_upload | legal_db_inquiry
  "document": {                              // فقط وقتی verificationMethod = document_upload (الزامی)
    "fileId": 12,                            // فایل با kind = representation_doc
    "date": "2026-05-01",                    // تاریخ تنظیم سند نمایندگی
    "officialDocId": "اختیاری",              // شناسه سند رسمی نمایندگی
    "verificationCode": "اختیاری"            // رمز تصدیق
  }
}
```

**اگر `role = natural_rep` (نماینده قانونی شخص حقیقی):**

```jsonc
"representation": {
  "principalNationalCode": "0067749828",     // کد ملی اصیل
  "principalBirthDate": "1985-03-10",        // تاریخ تولد اصیل — فقط در «درج ادعا» و الزامی
  "document": { "fileId": 12, "date": "2026-05-01", "officialDocId": "...", "verificationCode": "..." }
}
```

### ۷-۶. کارشناس امور ثبتی و حقوقی (ماده ۱۲)

وقتی احراز نمایندگی با سند است، یعنی:
- `role = natural_rep`، یا
- `role = legal_rep` و `verificationMethod = document_upload`

فیلد `expertNationalCode` (کد ملی کارشناس) در ریشه بدنه **الزامی** است. کارشناس باید کاربر فعال با نقش `legal_expert` باشد، وگرنه `400`. در غیر این حالت‌ها این فیلد نادیده گرفته می‌شود.

فرانت می‌تواند با `needsExpertReview` (در پاسخ) یا همین قاعده، فیلد را نمایش/پنهان کند.

### ۷-۷. چرخه مشترک مرحله یک و دو

```
 [draft] ──(PUT ویرایش)──┐
    │                    │
    │ pay (اگر dueAmount > 0)
    ▼
  submit ──┬── نیاز به کارشناس و هنوز احراز نشده ──► [expert_review]
           │                                            ├─ verified ─────► [draft]  (دوباره submit)
           │                                            └─ not_verified ─► [expert_rejected] + عودت وجه (پایان)
           │
           ├── ملاحظات سازمان رعایت نشده ──► [returned]  (پاسخ 422 + validationErrors) ── PUT ──► [draft]
           │
           └── همه ملاحظات رعایت شده ──► [awaiting_consent]  پیامک رضایت + رمز یکبارمصرف به متقاضی
                                               │ consent/verify { otp }
                                               ▼
                         نقشه: [surveying]     ادعا و گواهی اقدام: [stage3]

 هر وضعیت غیرنهایی ── cancel ──► [cancelled] + عودت وجه
```

### ۷-۸. `POST /:id/pay`

بدنه اختیاری: `{ "reference": "شماره پیگیری بانک" }`

> **درگاه پرداخت هنوز شبیه‌سازی است:** این endpoint بلافاصله کل `dueAmount` را پرداخت‌شده ثبت می‌کند. بعد از اتصال درگاه بانکی، این endpoint به «شروع پرداخت + callback» تغییر می‌کند و مستند به‌روز می‌شود.

پاسخ:

```json
{ "success": true, "request": { ... "dueAmount": 0 }, "payment": { "id": 9, "type": "charge", "amount": 6000000, "status": "succeeded", "reference": "MOCK-..." } }
```

اگر مبلغی برای پرداخت نباشد → `409`.

### ۷-۹. `POST /:id/submit`

بدون بدنه. حالت‌های پاسخ:

| حالت | HTTP | پاسخ |
|---|---|---|
| پرداخت نشده | 402 | `message` شامل مبلغ |
| نیاز به کارشناس | 200 | `next: "expert_review"`، وضعیت `expert_review` |
| ملاحظات رعایت نشده | 422 | `errors: [{field, message}]`؛ وضعیت درخواست `returned` شده |
| موفق | 200 | `next: "consent"`، وضعیت `awaiting_consent`، `devOtp` (فقط توسعه) |

```json
{
  "success": true,
  "request": { "status": "awaiting_consent", ... },
  "next": "consent",
  "message": "ملاحظات رعایت شده است. پیامک رضایت و رمز یکبارمصرف برای متقاضی ارسال شد",
  "devOtp": "483920"
}
```

ملاحظات مشترکی که سازمان کنترل می‌کند (پیام‌ها در `errors` برمی‌گردند):
- متقاضی بالای ۱۸ سال و در قید حیات باشد
- (ادعا) تاریخ تولد متقاضی/اصیل با ثبت احوال یکی باشد
- موبایل در شاهکار به نام متقاضی باشد
- متقاضی در ثنا ثبت‌نام کرده باشد
- نماینده حقوقی در پایگاه اشخاص حقوقی ثبت شده باشد (روش `legal_db_inquiry`)
- اصیلِ نماینده حقیقی در قید حیات باشد
- نمایندگی توسط کارشناس احراز شده باشد
- به علاوه ملاحظات اختصاصی هر خدمت (بخش‌های ۸ تا ۱۰)

**UX پیشنهادی:** در حالت `returned`، فیلد `validationErrors` درخواست را بالای فرم مرحله یک نشان دهید و فرم را برای اصلاح باز کنید.

### ۷-۱۰. `POST /:id/expert-review`

```json
{ "opinion": "verified", "notes": "سند نمایندگی معتبر است" }
```
`opinion`: `verified` | `not_verified`. فقط در وضعیت `expert_review`.
- `verified` → وضعیت `draft`؛ متقاضی/کارمند دوباره `submit` می‌کند.
- `not_verified` → وضعیت `expert_rejected` (پایان) و عودت وجه به جز هزینه کارشناس.

کارشناس در فهرست (`GET /`) فقط درخواست‌های تخصیص‌یافته به خودش را می‌بیند؛ برای کارتابل از `?status=expert_review` استفاده کنید.

### ۷-۱۱. رضایت متقاضی

`POST /:id/consent/resend` → `{ request, devOtp }`. رمز ۵ دقیقه اعتبار دارد؛ برای دکمه «ارسال مجدد» تایمر ۵ دقیقه‌ای بگذارید.

`POST /:id/consent/verify`

```json
{ "otp": "483920" }
```

رمز اشتباه یا منقضی → `400`. موفق → وضعیت بعدی (`surveying` برای نقشه، `stage3` برای ادعا و گواهی اقدام) و پاسخ شامل `request` کامل.

### ۷-۱۲. `POST /:id/cancel`

```json
{ "reason": "انصراف متقاضی" }
```

در وضعیت‌های نهایی (`completed`، `cancelled`، `expert_rejected`) → `409`. وجه پرداختی به جز هزینه کارشناسی (اگر کارشناس نظر داده باشد) خودکار عودت می‌شود و در `payments` با نوع `refund` دیده می‌شود.

---

## ۸. خدمت تهیه نقشه ثبتی `/api/maps`

### ۸-۱. جریان

```
[draft] → pay → submit → (expert_review) → [awaiting_consent] → consent/verify
   → [surveying]
        ├─ نقشه‌بردار: survey/check-in   (احراز حضور در محل با GPS)
        └─ نقشه‌بردار: survey            (۴ عکس + فایل نقشه + اطلاعات توصیفی)
   → [awaiting_applicant_approval]
        ├─ applicant-approval { approved: false } ──► [surveying] (اصلاح توسط نقشه‌بردار)
        └─ applicant-approval { approved: true }
              ├─ dueAmount = 0 ──► ارسال خودکار به سازمان ──► [completed] + trackingCode
              └─ dueAmount > 0 ──► next: "pay" ──► pay ──► finalize ──► [completed]

 کارمند در surveying / awaiting_applicant_approval می‌تواند final-cost را تعیین کند (ماده ۱۸)
```

### ۸-۲. مرحله یک — `POST /api/maps`

```jsonc
{
  "applicant": { "nationalCode": "0012345679", "mobile": "09121234567", "sanaRegistered": true, "role": "principal" },
  // "representation": {...}, "expertNationalCode": "..."   ← طبق بخش ۷-۵ و ۷-۶

  // اطلاعات مکانی ملک
  "province": "تهران",
  "county": "تهران",
  "city": "تهران",                              // شهر یا روستا
  "location": { "lat": 35.7000, "lng": 51.4000 }, // مختصات یک نقطه از ملک (انتخاب روی نقشه)
  "address": "خیابان ... پلاک ۱۲",
  "postalCode": "1234567890",                   // اختیاری

  // اطلاعات ملک
  "propertyType": "apartment",                  // propertyTypes
  "approximateArea": 120,                       // مساحت تقریبی (متر مربع، > 0)
  "usage": "residential",                       // propertyUsages
  "ownershipType": "land_and_building",         // ownershipTypes
  "hasBuildings": true,                         // آیا ملک اعیانی دارد؟
  "annexCount": 2,                              // تعداد منضمات (پارکینگ، انباری...) — عدد صحیح ≥ 0

  // دسترسی اشخاص دیگر به نقشه (ماده ۷)
  "grantAccess": true,
  "accessList": ["0067749828", "10101010103"],  // کد ملی یا شناسه ملی؛ اگر grantAccess=true الزامی

  // ماده ۱۳: کارشناس نقشه‌بردار
  "surveyorNationalCode": "0499370899"          // باید کاربر فعال با نقش surveyor باشد
}
```

ملاحظات اختصاصی در `submit`: نقشه‌بردار مجاز (ماده ۵ دستورالعمل) و ثبت‌شده در سامانه مانا باشد.

### ۸-۳. `POST /api/maps/:id/survey/check-in` — احراز حضور نقشه‌بردار (تبصره ماده ۱۶)

نقش: `surveyor` تخصیص‌یافته (یا admin). وضعیت: `surveying`.

```json
{ "location": { "lat": 35.7001, "lng": 51.4002 } }
```

مختصات را از `navigator.geolocation` گوشی نقشه‌بردار بگیرید (نه ورود دستی).
- فاصله تا مختصات ملک ≤ ۵۰۰ متر (`SURVEY_MAX_DISTANCE_M`) → موفق؛ `request.survey.presence` پر می‌شود.
- دورتر → `422` با پیامی مثل «فاصله شما از ملک ۸۴۰ متر است (حداکثر مجاز ۵۰۰ متر)». وضعیت تغییر نمی‌کند و می‌توان دوباره تلاش کرد.

### ۸-۴. `POST /api/maps/:id/survey` — ثبت نتیجه نقشه‌برداری (ماده ۱۷)

نقش: `surveyor` تخصیص‌یافته (یا admin). وضعیت: `surveying`. پیش‌نیاز: check-in موفق (وگرنه `409`).

```jsonc
{
  "photoFileIds": [101, 102, 103, 104],   // دقیقاً ۴ عکس متفاوت از ۴ ضلع ملک (kind = survey_photo، آپلود توسط خود نقشه‌بردار)
  "mapFileId": 105,                       // kind = map_file
  "descriptiveInfo": {                    // جدول اطلاعات توصیفی (کلید/مقدار آزاد، حداقل یک کلید)
    "area": 118.5,
    "perimeter": 44.2,
    "northBoundary": "به طول ۱۰ متر به کوچه",
    "southBoundary": "...",
    "eastBoundary": "...",
    "westBoundary": "..."
  }
}
```

- موقعیت هر عکس باید حداکثر ۵۰۰ متر از ملک فاصله داشته باشد؛ وگرنه `400` و هیچ چیز ذخیره نمی‌شود.
- موفق → وضعیت `awaiting_applicant_approval`.

ساختار `request.survey` پس از این مرحله:

```jsonc
{
  "presence": { "verifiedAt": "...", "location": { "lat": 35.7001, "lng": 51.4002 }, "distance": 25, "surveyorId": 5 },
  "photos": [ { "fileId": 101, "lat": 35.7, "lng": 51.4, "geoSource": "exif", "distance": 12 }, ... ],
  "mapFileId": 105,
  "descriptiveInfo": { ... },
  "submittedAt": "...",
  "applicantApproval": null,               // بعد از تأیید: { approved, notes, at, byUserId }
  "finalCost": null                        // بعد از تعیین هزینه نهایی: { previousAmount, finalAmount, reason, at }
}
```

فرانت در صفحه تأیید متقاضی: عکس‌ها را با `fileId` (از `files`) نشان دهد، فایل نقشه را برای دانلود/نمایش و `descriptiveInfo` را به صورت جدول.

### ۸-۵. `POST /api/maps/:id/applicant-approval` — تأیید نقشه توسط متقاضی (ماده ۱۷ ردیف ۶)

نقش: admin، operator، applicant. وضعیت: `awaiting_applicant_approval`.

```json
{ "approved": true, "notes": "اختیاری" }
```

پاسخ شامل کلید `next`:

| `next` | معنی | اقدام بعدی فرانت |
|---|---|---|
| `"surveying"` | متقاضی رد کرد؛ برگشت به نقشه‌بردار | — |
| `"pay"` | تأیید شد ولی مابه‌التفاوت هزینه باقی است | `pay` و سپس `finalize` |
| `"completed"` | نقشه ثبت شد | نمایش `request.trackingCode` |

اگر سازمان ایرادی بگیرد → `422` و وضعیت به `surveying` برمی‌گردد.

### ۸-۶. `POST /api/maps/:id/final-cost` — هزینه نهایی (ماده ۱۸)

نقش: admin، operator. وضعیت: `surveying` یا `awaiting_applicant_approval`.

```json
{ "finalAmount": 7000000, "reason": "مساحت واقعی بیشتر از مساحت اعلامی بود" }
```

- کمتر از مبلغ پرداخت‌شده → اختلاف خودکار عودت می‌شود (`refund`).
- بیشتر → `dueAmount` افزایش می‌یابد و متقاضی باید پرداخت کند (`extra_charge`).

### ۸-۷. `POST /api/maps/:id/finalize` — ارسال به سازمان (ماده ۱۹)

نقش: admin، operator، applicant. وضعیت: `awaiting_applicant_approval` **بعد از** تأیید متقاضی. فقط وقتی لازم است که پس از تأیید، مابه‌التفاوت پرداخت شده باشد.
- `dueAmount > 0` → `402`
- نقشه تأیید نشده یا ناقص → `422` و برگشت به `surveying`
- موفق → `completed`، `trackingCode` (مثل `MAP2026120912345678`) و پیامک به متقاضی؛ اشخاص `accessList` اجازه استفاده از نقشه را می‌گیرند.

این `trackingCode` همان کدی است که در فرم **درج ادعا** (`mapTrackingCode`) استفاده می‌شود.

---

## ۹. خدمت درج ادعا `/api/claims`

### ۹-۱. جریان

```
[draft] → pay → submit → (expert_review) → [awaiting_consent]  (پیامک رضایت + هشدار تبعات ادعای واهی)
   → consent/verify → [stage3]   ← نمایش نقشه (orgData.map) به متقاضی
   → stage3
        ├─ ادعا بدون حقوق دولتی ──► [completed] + trackingCode + فایل گواهی
        └─ شامل حقوق دولتی ──► [awaiting_gov_fee]  (orgData.governmentFee)
                                   → gov-fee { reference } ──► [completed]
   → (اختیاری) guidance: راهنمایی ثبتی (مرحله پنج) — ممکن است هزینه داشته باشد → pay
```

### ۹-۲. مرحله یک — `POST /api/claims`

```jsonc
{
  "applicant": {
    "nationalCode": "0012345679",
    "birthDate": "1990-05-20",              // در درج ادعا الزامی
    "mobile": "09121234567",
    "sanaRegistered": true,
    "role": "principal"
  },
  // "representation": {...}  ← در ادعا: legal_rep نیازمند establishmentDate و natural_rep نیازمند principalBirthDate
  // "expertNationalCode": "..."

  "postalCode": "1234567890",               // کد پستی متقاضی (با املاک و اسکان تطبیق داده می‌شود)
  "informedOfNote5": true,                  // تیک «از مفاد تبصره ۵ ماده ۱۰ قانون مطلع هستم» — باید true باشد
  "mapTrackingCode": "MAP2026120912345678", // کد رهگیری نقشه
  "claimType": "ownership",                 // ownership | easement | usufruct | benefits_ownership

  // فقط اگر claimType = easement (ماده ۷)
  "easement": {
    "isOfficialOwnerOfDominant": true,      // آیا مدعی مالک رسمی ملک صاحب حق ارتفاق است؟
    // اگر true (تبصره ۱): مشخصات ثبتی ملک صاحب حق
    "registry": {
      "unit": "واحد ثبتی", "section": "بخش ۱۱", "district": "ناحیه ...",
      "mainPlate": "۱۲۳", "subPlate": "۴۵", "separatedFrom": "۱۲۰"
    },
    // اگر false (تبصره ۲): کد رهگیری ادعای مالکیت عین/منافع/حق انتفاع ملک صاحب حق (متعلق به خود مدعی)
    "dominantClaimTrackingCode": "CLM2026..."
  }
}
```

> متن تبصره ۵ ماده ۱۰ قانون را کنار تیک `informedOfNote5` به کاربر نشان دهید.

ملاحظات اختصاصی در `submit`:
- کد پستی با املاک و اسکان متقاضی منطبق باشد
- نقشه وجود داشته باشد و متقاضی (یا اصیلِ او) مالک نقشه یا در `accessList` آن باشد
- حق ارتفاق: مدعی مالک رسمی ملک با مشخصات ثبتی باشد، یا کد رهگیری ادعای ملک صاحب حق متعلق به مدعی و از نوع مالکیت عین/منافع/حق انتفاع باشد

پس از `submit` موفق، اطلاعات نقشه در `request.orgData.map` قرار می‌گیرد:

```jsonc
"orgData": {
  "claimantNationalCode": "0012345679",
  "map": {
    "found": true, "trackingCode": "MAP...", "ownerNationalCode": "...", "accessList": [],
    "property": { "province": "...", "address": "...", "propertyType": "apartment", "usage": "residential", "approximateArea": 120, ... },
    "descriptiveInfo": { ... },   // جدول اطلاعات توصیفی نقشه
    "mapFileId": 105,             // اگر نقشه در همین سامانه تهیه شده باشد
    "registeredAt": "..."
  }
}
```

### ۹-۳. مرحله سه — `POST /api/claims/:id/stage3`

وضعیت: `stage3`. ساختار بدنه به `stage1.claimType` بستگی دارد. سه بخش همیشه هست؛ و **فقط** بخش مربوط به نوع ادعا فرستاده شود.

```jsonc
{
  // ماده ۱۵: متقاضی نقشه و اطلاعات توصیفی (orgData.map) را دیده و تأیید می‌کند — باید true باشد
  "mapApproved": true,

  // ماده ۱۶: اطلاعات ملک
  "property": {
    "propertyType": "apartment",
    "usage": "residential",
    "mainPlate": "۱۲۳",   // اختیاری
    "subPlate": "۴۵"      // اختیاری
  },

  // ماده ۱۷: مستندات ادعا (حداقل یکی)
  "documents": [
    {
      "docType": "sale_contract",          // documentTypes
      "number": "اختیاری",
      "date": "2020-04-01",                // اختیاری
      "fileId": 61,                        // kind = claim_document
      "parties": [                         // اصحاب مستند (حداقل یکی)
        {
          "personType": "natural",         // natural | legal
          "name": "حسن احمدی",
          "nationalId": "0067749828",      // اختیاری — کد ملی یا شناسه ملی
          "birthOrEstablishmentDate": "1960-01-01",  // اختیاری
          "fatherName": "محمد",            // اختیاری
          "role": "transferor"             // transferor | transferee | witness
        }
      ]
    }
  ],

  // ===== فقط یکی از چهار بخش زیر، مطابق claimType =====

  // claimType = ownership (ماده ۱۸)
  "ownership": {
    "ownershipType": "land_and_building",
    "othersHaveEasement": false,           // آیا املاک دیگر حق ارتفاقی روی این ملک دارند؟
    // سهم: یا هر دو عدد زیر با هم، یا shareText (یکی از دو حالت الزامی است)
    "totalShares": 6,                      // تعداد سهم کل
    "partShares": 2,                       // تعداد سهم جزء (≤ کل)
    // "shareText": "دو دانگ مشاع از شش دانگ",   ← فقط اگر اعداد سهم ارسال نشوند
    "easements": [                         // اگر othersHaveEasement = true الزامی
      { "easementType": "passage", "address": "آدرس ملک صاحب حق", "description": "شرح ارتفاق" }
    ]
  },

  // claimType = easement (ماده ۱۹)
  "easement": { "easementType": "passage", "address": "آدرس ملک مجاور", "description": "حق عبور از ضلع شمالی" },

  // claimType = usufruct (ماده ۲۰)
  "usufruct": {
    "transferorPersonType": "natural",
    "transferorId": "0067749828",          // کد/شناسه ملی انتقال‌دهنده حق
    "transferorName": "حسن احمدی",
    "startDate": "2024-01-01",             // مبدأ زمانی ایجاد حق
    "usufructType": "lifetime",            // lifetime (عمری) | raqabi (رقبی) | absolute (مطلق)
    "lifetime": { "basisNationalCode": "0067749828", "basisBirthDate": "1960-01-01" },  // اگر lifetime
    "raqabi": { "startDate": "2024-01-01", "endDate": "2030-01-01" }                   // اگر raqabi؛ endDate منقضی نشده و بعد از startDate
  },

  // claimType = benefits_ownership (ماده ۲۱)
  "benefitsOwnership": {
    "ownershipType": "building",
    "transferorPersonType": "legal",
    "transferorId": "10101010103",
    "transferorName": "شرکت ...",
    "startDate": "2025-01-01",
    "endDate": "2030-01-01"                // بیش از ۲ سال بعد از startDate و منقضی نشده
  }
}
```

> توجه: کلید بخش مالکیت منافع `benefitsOwnership` (camelCase) است، در حالی که مقدار `claimType` آن `benefits_ownership` است.

پاسخ‌ها:
- `request.status = "completed"`: `trackingCode` صادر شده و فایل گواهی درج ادعا در `request.orgData.certificateFileId` است (و در `files` با `kind: "org_certificate"`). دکمه «دانلود گواهی» بگذارید.
- `request.status = "awaiting_gov_fee"`: درج ادعا شامل حقوق دولتی است؛ مبلغ در `request.orgData.governmentFee`.
- `422`: مثلاً «شخص مبنای عمری باید زنده باشد» (اطلاعات ذخیره می‌شود و وضعیت `stage3` می‌ماند؛ اصلاح کنید و دوباره بفرستید).

### ۹-۴. `POST /api/claims/:id/gov-fee` — اعلام واریز حقوق دولتی (تبصره ماده ۲۲)

وضعیت: `awaiting_gov_fee`.

```json
{ "reference": "شماره فیش واریز به خزانه" }
```

موفق → `completed` + `trackingCode` + فایل گواهی.

### ۹-۵. `POST /api/claims/:id/guidance` — راهنمایی ثبتی (ماده ۲۳)

نقش: admin، operator، legal_expert. وضعیت: `completed`. فقط یک بار برای هر درخواست (بار دوم `409`).

```jsonc
{
  "legalActionType": "طرح دعوای الزام به تنظیم سند رسمی در دادگاه",  // نوع اقدام قانونی لازم برای اخذ سند رسمی
  "process": "۱- ثبت دادخواست در دفتر خدمات قضایی ...",              // فرایند انجام اقدام
  "requiredDocuments": ["مبایعه‌نامه", "کارت ملی", "گواهی درج ادعا"],  // حداقل یکی
  "providedBy": "expert",                // expert (کارشناس ثبتی و حقوقی) | ai (ابزارهای هوش مصنوعی)
  "expertNationalCode": "0499370899",    // اگر providedBy = expert و کاربر خودش legal_expert نیست، الزامی
  "fee": 2000000                         // هزینه توافقی (ریال)، پیش‌فرض ۰
}
```

اگر `fee > 0` باشد، `dueAmount` درخواست افزایش می‌یابد و با `pay` (نوع `guidance_fee`) پرداخت می‌شود. نتیجه در `request.guidance` است.

---

## ۱۰. خدمت درج گواهی اقدام `/api/action-certificates`

### ۱۰-۱. جریان

```
[draft] → pay → submit → (expert_review) → [awaiting_consent] → consent/verify
   → [stage3]   ← نمایش اطلاعات ادعا (orgData.claim) به متقاضی
   → certificate ──► [completed] + trackingCode
```

### ۱۰-۲. مرحله یک — `POST /api/action-certificates`

```jsonc
{
  "applicant": { "nationalCode": "0012345679", "mobile": "09121234567", "sanaRegistered": true, "role": "principal" },
  // "representation": {...}, "expertNationalCode": "..."

  "isClaimantDeceased": false,              // آیا مدعی فوت شده است؟
  "claimTrackingCode": "CLM2026120912345678",

  // فقط اگر isClaimantDeceased = true (ماده ۷)
  "deceased": { "nationalCode": "1000000001", "deathDate": "2026-10-01" }
}
```

- اگر مدعی فوت شده باشد، متقاضی باید یکی از وراث (`principal`) یا نماینده حقیقی یکی از وراث (`natural_rep`) باشد؛ `legal_rep` → `400`.

ملاحظات اختصاصی در `submit`:
- ادعا با این کد رهگیری وجود داشته باشد
- ادعا متعلق به متقاضی یا اصیلِ او باشد (یا در حالت فوت، متعلق به متوفی)
- بیش از ۲ سال از درج ادعا نگذشته باشد
- فوت: شخص طبق ثبت احوال فوت کرده باشد، متقاضی (یا اصیلش) طبق گواهی انحصار وراثت وارث باشد، و مهلت (بیشترِ ۵ ماه از فوت یا ۲ سال از درج ادعا) نگذشته باشد

پس از `submit` موفق، اطلاعات ادعا در `request.orgData.claim`:

```jsonc
"orgData": {
  "claim": {
    "found": true, "trackingCode": "CLM...", "claimantNationalCode": "0012345679",
    "registeredAt": "2026-03-01", "claimType": "ownership", "mapTrackingCode": "MAP...",
    "property": { "propertyType": "apartment", "usage": "residential", ... }
  }
}
```

### ۱۰-۳. مرحله سه — `POST /api/action-certificates/:id/certificate`

وضعیت: `stage3`.

```jsonc
{
  "claimInfoConfirmed": true,              // ماده ۱۵: متقاضی اطلاعات ادعا (orgData.claim) را تأیید می‌کند — باید true باشد
  "authority": "judiciary",                // actionAuthorities — مرجع اقدام
  "issueDate": "2026-11-01",               // تاریخ صدور گواهی اقدام (گذشته)
  "actionType": "court_lawsuit",           // actionTypes — نوع اقدام
  "certificateUniqueId": "اختیاری",        // شناسه یکتای گواهی اقدام
  "certificateFileId": 77                  // kind = action_certificate
}
```

موفق → `completed` + `trackingCode` (مثل `ACT2026120912345678`) + پیامک به متقاضی.

---

## ۱۱. Log ها `/api/logs`

نقش: `org_auditor`، `admin` (ماده ۴: دسترسی برخط سازمان به Log ها).

### `GET /api/logs/exchange` — تبادل داده با سازمان

پارامترها: `requestId`، `operation` (مثل `inquirePerson`، `registerClaim`)، `success` (`true`/`false`)، `from`، `to` (تاریخ ISO)، `page`، `pageSize` (حداکثر ۲۰۰، پیش‌فرض ۵۰).

```json
{
  "success": true,
  "items": [
    { "id": 120, "requestId": 12, "actorId": 2, "operation": "inquireShahkar", "gatewayMode": "mock",
      "requestBody": { "nationalCode": "...", "mobile": "..." }, "responseBody": { "match": true },
      "success": true, "errorMessage": null, "durationMs": 4, "createdAt": "..." }
  ],
  "pagination": { "page": 1, "pageSize": 50, "total": 830 }
}
```

مقادیر حساس (`otp`، `password`، `code`) با `***` ماسک شده‌اند.

### `GET /api/logs/events` — رویدادهای درخواست‌ها

پارامترها: `requestId`، `action`، `from`، `to`، `page`، `pageSize`.

### نام رویدادها (`events[].action`)

| action | معنی |
|---|---|
| `created` | ثبت درخواست |
| `stage1_updated` | ویرایش مرحله یک |
| `paid` | پرداخت |
| `refunded` | عودت وجه |
| `sent_to_expert` | ارجاع به کارشناس |
| `expert_verified` / `expert_rejected` | نظر کارشناس |
| `org_returned` | بازگشت توسط سازمان |
| `consent_requested` / `consent_resent` / `consent_verified` | رضایت متقاضی |
| `surveyor_checked_in` / `surveyor_check_in_failed` | حضور نقشه‌بردار |
| `survey_submitted` | ثبت نقشه و عکس‌ها |
| `map_approved_by_applicant` / `map_rejected_by_applicant` | تأیید/رد نقشه |
| `final_cost_set` | تعیین هزینه نهایی نقشه |
| `stage3_submitted` | ارسال مرحله سه |
| `org_returned_stage3` | ایراد سازمان در مرحله سه ادعا |
| `gov_fee_required` | نیاز به واریز حقوق دولتی |
| `guidance_provided` | ثبت راهنمایی ثبتی |
| `completed` | صدور کد رهگیری |
| `cancelled` | لغو |

برای نمایش «تاریخچه» در صفحه جزئیات، از `request.events` در `GET /:id` استفاده کنید.

---

## ۱۲. مقادیر ثابت (enum ها)

> منبع اصلی همیشه `GET /<service>/base-info` است. این جدول برای مرجع است.

### وضعیت‌ها (`status`)

| مقدار | برچسب | خدمت | نهایی؟ |
|---|---|---|:-:|
| `draft` | پیش‌نویس (مرحله یک) | همه | |
| `expert_review` | در انتظار نظر کارشناس امور ثبتی و حقوقی | همه | |
| `expert_rejected` | نمایندگی احراز نشد | همه | ✓ |
| `returned` | بازگشت داده شده توسط سازمان | همه | |
| `awaiting_consent` | در انتظار رضایت متقاضی (رمز یکبارمصرف) | همه | |
| `surveying` | در حال نقشه‌برداری | نقشه | |
| `awaiting_applicant_approval` | در انتظار تأیید نقشه توسط متقاضی | نقشه | |
| `stage3` | درج اطلاعات مرحله سه | ادعا، گواهی اقدام | |
| `awaiting_gov_fee` | در انتظار واریز حقوق دولتی | ادعا | |
| `completed` | تکمیل شده - کد رهگیری صادر شد | همه | ✓ |
| `cancelled` | لغو شده | همه | ✓ |

### دکمه‌های مجاز در هر وضعیت (برای UI)

| وضعیت | دکمه‌ها |
|---|---|
| `draft` | ویرایش، پرداخت (اگر `dueAmount > 0`)، ارسال، لغو |
| `returned` | نمایش `validationErrors`، ویرایش، لغو |
| `expert_review` | (کارشناس) ثبت نظر؛ (دیگران) لغو |
| `awaiting_consent` | ورود رمز یکبارمصرف، ارسال مجدد، لغو |
| `surveying` | (نقشه‌بردار) ثبت حضور، ثبت نقشه؛ (کارمند) هزینه نهایی؛ لغو |
| `awaiting_applicant_approval` | تأیید/رد نقشه، پرداخت مابه‌التفاوت، ارسال به سازمان (`finalize`)، (کارمند) هزینه نهایی، لغو |
| `stage3` | فرم مرحله سه، لغو |
| `awaiting_gov_fee` | اعلام واریز حقوق دولتی، لغو |
| `completed` | نمایش کد رهگیری؛ (ادعا) دانلود گواهی، راهنمایی ثبتی، پرداخت هزینه راهنمایی |

### اطلاعات پایه

**sanaStatuses** — وضعیت ثبت نام متقاضی در سامانه ثنا قوه قضاییه: `true` در سامانه ثنا ثبت نام کرده است · `false` در سامانه ثنا ثبت نام نکرده است

**applicantRoles** — سمت متقاضی: `principal` اصیل · `natural_rep` نماینده قانونی شخص حقیقی · `legal_rep` نماینده قانونی شخص حقوقی

**representationVerificationMethods**: `document_upload` بارگذاری سند نمایندگی · `legal_db_inquiry` استعلام پایگاه اطلاعات اشخاص حقوقی

**expertOpinions**: `verified` نمایندگی احراز شد · `not_verified` نمایندگی احراز نشد

**propertyTypes**: `land` زمین · `apartment` آپارتمان · `villa` ویلایی

**propertyUsages**: `residential` مسکونی · `commercial` تجاری · `office` اداری · `agricultural` کشاورزی

**ownershipTypes**: `land` عرصه · `building` اعیان · `land_and_building` عرصه و اعیان

**claimTypes**: `ownership` مالکیت عین · `easement` حق ارتفاق · `usufruct` حق انتفاع · `benefits_ownership` مالکیت منافع

**easementTypes**: `passage` حق عبور · `conduit` حق مجرا · `water_network` حق شبکه آب · `other` سایر

**usufructTypes**: `lifetime` عمری · `raqabi` رقبی · `absolute` مطلق

**personTypes**: `natural` حقیقی · `legal` حقوقی

**documentTypes**: `sale_contract` مبایعه‌نامه · `promissory` قولنامه · `settlement` صلح‌نامه · `endowment` وقف‌نامه · `lease_to_own` قرارداد اجاره به شرط تملیک · `partition` تقسیم‌نامه · `gift` هبه‌نامه · `competent_authority_ruling` رای مرجع ذی‌صلاح · `farming_lease` نسق زارعانه · `attestation` استشهادیه · `presale` مستند پیش‌فروش ساختمان · `will` وصیت‌نامه · `inheritance_certificate` گواهی حصر وراثت · `other` سایر مستندات

**documentPartyRoles**: `transferor` انتقال‌دهنده حق · `transferee` انتقال‌گیرنده حق · `witness` شاهد

**guidanceProviders**: `expert` کارشناس ثبتی و حقوقی · `ai` ابزارهای هوش مصنوعی

**actionAuthorities** — مرجع اقدام: `registration_org` سازمان ثبت · `judiciary` قوه قضاییه · `village_organizing_board` هیئت سامان دهی · `assignment_board` هیئت تعیین تکلیف

**actionTypes** — نوع اقدام: `court_lawsuit` طرح دعوا در مراجع قضایی · `first_registration` ثبت اولیه · `village_board_request` طرح تقاضا در هیئت سامان دهی · `assignment_board_request` طرح تقاضا در هیئت تعیین تکلیف

---

## ۱۳. داده‌های تست در محیط توسعه

تا اتصال واقعی به سازمان ثبت، بک‌اند با **شبیه‌ساز** (mock) کار می‌کند:

| مورد | رفتار شبیه‌ساز |
|---|---|
| ثبت احوال | همه کدهای ملی معتبر «زنده و بالای ۱۸ سال» هستند. تاریخ تولد = تاریخ تولد کاربر در سامانه، یا همان تاریخی که فرستاده شده |
| فوت‌شده | کد ملی `1000000001` |
| شاهکار | تطابق دارد، مگر موبایل متعلق به کاربر دیگری با کد ملی دیگر در سامانه باشد |
| کارشناس مجاز | هر کاربر فعال با نقش `legal_expert` (کارشناس ثبتی) یا `surveyor` (نقشه‌بردار) |
| نقشه با کد رهگیری | نقشه‌ای که در همین سامانه تکمیل شده، یا کد ساختگی `MAP-<کد ملی مالک>` (مثلاً `MAP-0012345679`) |
| ادعا با کد رهگیری | ادعایی که در همین سامانه تکمیل شده، یا کد ساختگی `CLM-<کد ملی مدعی>-<YYYYMMDD تاریخ درج>` (مثلاً `CLM-0012345679-20260301`) |
| رمز رضایت | در پاسخ `submit` با کلید `devOtp` |
| کد OTP ورود | در پاسخ `send-code` با کلید `code` |
| پرداخت | فوری و موفق |

کدهای ملی معتبر برای تست: `0012345679`، `0067749828`، `0499370899`، `1000000001` (فوت‌شده). شناسه ملی حقوقی معتبر: `10101010103`.

**سناریوی کامل پیشنهادی برای تست فرانت:**
1. مدیر: ساخت یک `operator`، یک `surveyor` (کد ملی `0499370899`) و یک `legal_expert`.
2. نقشه: ثبت با `surveyorNationalCode = 0499370899` ← pay ← submit ← verify با `devOtp`.
3. ورود با نقشه‌بردار ← check-in با همان مختصات ملک ← آپلود ۴ عکس (با lat/lng نزدیک ملک) + فایل نقشه ← survey.
4. تأیید متقاضی ← `completed` و `trackingCode` نقشه.
5. ادعا: ثبت با همان `mapTrackingCode` ← … ← stage3 ← `completed`، `trackingCode` ادعا و فایل گواهی.
6. گواهی اقدام: ثبت با `claimTrackingCode` ادعای مرحله ۵ ← … ← certificate ← `completed`.

---

## ۱۴. چک‌لیست صفحات پیشنهادی فرانت

**عمومی**
- [ ] ورود با رمز / OTP، تغییر رمز اجباری (`mustChangePassword`)، خروج، تمدید خودکار توکن روی `401`
- [ ] منوی بر اساس `user.role`

**مدیر**
- [ ] فهرست/جستجوی کاربران، ساخت، ویرایش، فعال/غیرفعال، بازنشانی رمز، حذف
- [ ] تعرفه سه خدمت

**هر خدمت (operator / applicant / admin)**
- [ ] فهرست با فیلتر وضعیت و جستجو
- [ ] فرم مرحله یک (فیلدهای شرطی نمایندگی و کارشناس؛ آپلود سند نمایندگی)
- [ ] صفحه جزئیات: وضعیت، مبالغ، دکمه‌های مجاز، فایل‌ها، پرداخت‌ها، تاریخچه، `validationErrors`
- [ ] پنجره رمز یکبارمصرف با تایمر ۵ دقیقه و ارسال مجدد

**نقشه**
- [ ] انتخاب موقعیت ملک روی نقشه (Leaflet / Neshan)
- [ ] پنل نقشه‌بردار (موبایل‌محور): ثبت حضور با GPS، عکاسی ۴ ضلع با GPS، آپلود فایل نقشه، جدول اطلاعات توصیفی
- [ ] صفحه تأیید نقشه برای متقاضی
- [ ] تعیین هزینه نهایی (کارمند)

**ادعا**
- [ ] نمایش نقشه و اطلاعات توصیفی (`orgData.map`) و تأیید آن
- [ ] فرم مرحله سه پویا بر اساس `claimType` و فهرست مستندات با اصحاب هر مستند
- [ ] واریز حقوق دولتی، دانلود گواهی درج ادعا، فرم راهنمایی ثبتی

**گواهی اقدام**
- [ ] فرم فوت مدعی (شرطی)
- [ ] نمایش اطلاعات ادعا (`orgData.claim`) و فرم گواهی اقدام

**کارشناس امور ثبتی** — کارتابل `?status=expert_review`، مشاهده سند نمایندگی، ثبت نظر

**ناظر سازمان** — جدول Log تبادل و رویدادها با فیلتر
