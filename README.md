# سامانه کارگزاری ثبت اسناد — Backend

بک‌اند کارگزاری خدمات ثبتی موضوع بند (پ) ماده ۱۱۴ قانون برنامه هفتم پیشرفت.

**پیاده‌سازی‌شده:**

1. **مدیریت کاربران**: مدیر کاربر می‌سازد (نام، نام خانوادگی، کد ملی، موبایل، ایمیل، نقش و…) و کاربر با رمز عبور یا OTP وارد می‌شود.
2. **تهیه نقشه ثبتی** طبق «سند الزامات تهیه نقشه ثبتی» (مواد ۱ تا ۱۹)
3. **درج ادعا موضوع ماده ۱۰ قانون** طبق «نسخه دوم (اصلاحی) سند الزامات درج ادعا» (مواد ۱ تا ۲۳)
4. **درج گواهی اقدام موضوع ماده ۱۰ قانون** طبق «سند الزامات درج گواهی اقدام» (مواد ۱ تا ۱۷)

**فناوری‌ها:** Node.js 22 · Express 5 · PostgreSQL 16 (Sequelize) · Redis · Zod · Docker Compose

> 📘 **مستند کامل API برای تیم فرانت‌اند:** [`docs/API.md`](docs/API.md)
> 🧪 **Swagger UI:** پس از اجرای بک‌اند به مسیر `/api-docs` بروید؛ فایل OpenAPI خام در `/api-docs.json` است.
> 🧭 **چرخه پرونده و دسترسی نقش‌ها:** [`docs/REQUEST_LIFECYCLE_FA.md`](docs/REQUEST_LIFECYCLE_FA.md)

---

## فهرست

- [اجرا با داکر](#اجرا-با-داکر)
- [اجرا بدون داکر](#اجرا-بدون-داکر)
- [ساختار پروژه](#ساختار-پروژه)
- [معماری فرایند خدمات](#معماری-فرایند-خدمات)
- [راهنمای چرخه پرونده و دسترسی نقش‌ها](docs/REQUEST_LIFECYCLE_FA.md)
- [نقش‌ها و دسترسی‌ها](#نقشها-و-دسترسیها)
- [خدمت تهیه نقشه ثبتی](#خدمت-تهیه-نقشه-ثبتی)
- [خدمت درج ادعا](#خدمت-درج-ادعا)
- [خدمت درج گواهی اقدام](#خدمت-درج-گواهی-اقدام)
- [خلاصه API](#خلاصه-api)
- [درگاه سازمان ثبت (mock / live)](#درگاه-سازمان-ثبت-mock--live)
- [پایگاه داده](#پایگاه-داده)
- [تست](#تست)
- [متغیرهای محیطی](#متغیرهای-محیطی)
- [کارهای باقی‌مانده](#کارهای-باقیمانده)
- [تاریخچه تغییرات](#تاریخچه-تغییرات)

---

## اجرا با داکر

```bash
cd Backend/BackEnd
docker compose up -d --build        # یا: npm run docker:up
docker compose logs -f backend      # یا: npm run docker:logs
docker compose down                 # توقف (داده‌ها در volume می‌مانند)
```

| سرویس | کانتینر | آدرس روی میزبان |
|---|---|---|
| API | `sabt-backend` | http://localhost:4010 |
| MinIO S3 API | `sabt-minio` | `http://localhost:9000` |
| MinIO Console | `sabt-minio` | `http://localhost:9001` |
| PostgreSQL 16 | `sabt-postgres` | `localhost:5440` (کاربر `sabt_admin` / رمز `sabt_pass_123` / دیتابیس `sabt_asnad`) |
| Redis 7 | `sabt-redis` | `localhost:6390` |
| pgAdmin (اختیاری) | — | `docker compose --profile tools up -d` → http://localhost:5060 |

در هر بار بالا آمدن، کانتینر backend به ترتیب این کارها را انجام می‌دهد (`docker-entrypoint.sh`):
1. اجرای migration ها (`sequelize-cli db:migrate`)
2. ساخت کاربر مدیر اولیه، اگر وجود نداشته باشد (`scripts/create-admin.js`)
3. اجرای سرور

**مدیر پیش‌فرض:** نام کاربری `09120000000` (یا کد ملی `1234567891`) و رمز `Admin@12345`.
پیش از استفاده واقعی، این مقادیر و `JWT_SECRET` را تغییر دهید.

تغییر تنظیمات بدون ویرایش compose: در فایل `.env` کنار `docker-compose.yml` متغیرهای `SABT_*` را تعریف کنید، مثلاً:

```env
SABT_API_PORT=4010
SABT_JWT_SECRET=...
SABT_ADMIN_PASSWORD=...
SABT_NODE_ENV=production
```

> نام پروژه compose ثابت و برابر `sabt-asnad` است تا با کانتینرها و volumeهای پروژه‌های دیگر که در پوشه‌ای به نام `backend` هستند تداخل نکند.

> **NODE_ENV:** پیش‌فرض compose `development` است تا کدهای OTP (ورود و رضایت) برای تست در پاسخ API هم برگردانده شوند. در محیط عملیاتی `SABT_NODE_ENV=production` بگذارید.

فایل‌های آپلودی در volume پایدار MinIO، داخل bucket `sabt-files` ذخیره می‌شوند. کانتینر `minio-init` bucket و کاربر محدود برنامه را می‌سازد؛ backend از کلیدهای کاربر برنامه استفاده می‌کند و فایل‌ها را با API سازگار با S3 می‌خواند و می‌نویسد. در محیط عملیاتی، رمزهای پیش‌فرض MinIO را در `.env` عوض کنید:

```env
SABT_MINIO_ROOT_USER=نام-کاربری-مدیر-قوی
SABT_MINIO_ROOT_PASSWORD=رمز-مدیر-قوی-و-متفاوت
SABT_MINIO_ACCESS_KEY=نام-کاربری-برنامه
SABT_MINIO_SECRET_KEY=رمز-برنامه-قوی-و-متفاوت
SABT_FILE_ENCRYPTION_KEY=۶۴-کاراکتر-hex-ساخته‌شده-با-openssl-rand-hex-32
```

Console و S3 API فقط روی `127.0.0.1` منتشر می‌شوند. هنگام اجرای backend بیرون Docker، `FILE_STORAGE_DRIVER=minio` و `MINIO_ENDPOINT=http://localhost:9000` را تنظیم کنید؛ اگر از ذخیره‌سازی محلی استفاده می‌کنید، `FILE_STORAGE_DRIVER=local` بگذارید.

## اجرا بدون داکر

```bash
cp .env.example .env        # و تنظیم مقادیر
npm install
npm run migrate
npm run create-admin
npm run dev
```

برای دیتابیس و Redis می‌توانید فقط همان دو سرویس را از داکر بالا بیاورید: `docker compose up -d db redis`

---

## ساختار پروژه

```
config/
  constants.js              نقش‌ها، وضعیت‌ها، اطلاعات پایه (enum ها)، قواعد عددی و زمانی
  config.js database.js     اتصال PostgreSQL (CLI و اپ)
  redis.js                  اتصال Redis
controllers/
  authController.js         ورود (OTP / رمز)، خروج، تمدید توکن، تغییر رمز
  userController.js         مدیریت کاربران (مدیر)
middleware/
  auth.js                   اعتبارسنجی JWT + نشست
  requireRole.js            محدودیت نقش
migrations/                 ساختار جداول
models/                     User, UserSession, ServiceRequest, RequestFile,
                            RequestEvent, ExchangeLog, ServiceTariff, Payment
routes/
  auth.js                   /api/auth
  admin.js                  /api/admin   (کاربران + تعرفه)
  requests.js               /api/maps · /api/claims · /api/action-certificates
  files.js                  /api/files
  logs.js                   /api/logs    (ماده ۴)
services/
  requests/
    engine.js               موتور مشترک: مرحله یک، پرداخت، کارشناس، کنترل سازمان، رضایت، لغو، عودت وجه
    types/map.js            بخش اختصاصی تهیه نقشه (نقشه‌بردار، حضور، عکس‌ها، تأیید متقاضی، هزینه نهایی)
    types/claim.js          بخش اختصاصی درج ادعا (نقشه، حق ارتفاق، مرحله سه، حقوق دولتی، راهنمایی)
    types/actionCertificate.js  بخش اختصاصی گواهی اقدام (ادعا، متوفی، مهلت‌ها)
    schemas/*.js            اعتبارسنجی اقلام اطلاعاتی (zod) طبق جداول هر سند
  orgGateway/               درگاه سازمان ثبت (index + mock + live) با Log کامل
  fileService.js            آپلود، EXIF/GPS، پیوست فایل به درخواست
  smsService.js  emailService.js
utils/
  validators.js             کد ملی، شناسه ملی حقوقی، سن، تاریخ، فاصله جغرافیایی
  httpError.js  zodFa.js    خطاها و پیام‌های فارسی
scripts/
  create-admin.js           ساخت مدیر اولیه
  e2e-test.js               تست end-to-end هر سه خدمت
docs/
  API.md                    مستند کامل API برای فرانت‌اند
```

---

## معماری فرایند خدمات

بخش بزرگی از سه سند الزامات مشترک است (اطلاعات اولیه متقاضی، نمایندگی، هزینه، کارشناس، کنترل ملاحظات، رضایت با رمز یکبارمصرف). این بخش‌ها یک‌بار در `services/requests/engine.js` پیاده شده‌اند و هر خدمت فقط بخش اختصاصی خودش را در `types/*.js` تعریف می‌کند:

```js
{ type, claimStyle, stage1Schema, pickStage1, applyStage1, orgControl, consentWarning, afterConsent }
```

- همه درخواست‌ها در جدول `ServiceRequest` با ستون `type` (`map` | `claim` | `action_certificate`) ذخیره می‌شوند.
- هر تغییر وضعیت درون تراکنش و با قفل ردیف (`SELECT … FOR UPDATE`) انجام می‌شود تا عملیات هم‌زمان تداخل نکنند.
- اگر سازمان درخواست را بازگرداند، تغییر وضعیت ذخیره می‌شود و سپس پاسخ `422` با فهرست ملاحظات برمی‌گردد.

چرخه مشترک:

```
 [draft] ──pay──► submit ──┬─(نیاز به کارشناس)─► [expert_review] ──verified──► [draft]
                           │                          └──not_verified──► [expert_rejected] (+عودت وجه)
                           ├─(ملاحظات رعایت نشده)──► [returned] ──ویرایش──► [draft]
                           └─(همه ملاحظات OK)──► [awaiting_consent]  ← پیامک + رمز یکبارمصرف
                                                       │ consent/verify
                                    نقشه ◄─────────────┴─────────────► ادعا / گواهی اقدام
                                 [surveying]                               [stage3]

 هر وضعیت غیرنهایی ──cancel──► [cancelled] (+عودت وجه)
```

### نگاشت مواد مشترک سه سند

| ماده | الزام | محل پیاده‌سازی |
|---|---|---|
| ۱ | تعاریف و اطلاعات پایه | `config/constants.js` + `GET /base-info` |
| ۲ | تبادل داده از طریق مرکز ملی تبادل اطلاعات | `services/orgGateway` |
| ۳ | ارسال یکجای داده‌های هر مرحله | هر مرحله یک endpoint با بدنه کامل |
| ۴ | دسترسی برخط سازمان به Log ها | `ExchangeLog` + `RequestEvent` + `/api/logs` + نقش `org_auditor` |
| ۵ | اطلاعات ارسالی = تأیید کارگزاری | ثبت `actorId` در Log و رویدادها |
| ۶ (ردیف ۱ تا ۴) | کد ملی (بالای ۱۸ و زنده)، موبایل در شاهکار، ثبت‌نام ثنا، سمت متقاضی | `schemas/common.js` + `commonOrgControl` |
| ۸ | نماینده شخص حقوقی: شناسه ملی، نحوه احراز | `representation` + `inquireLegalPersonRep` |
| ۹ | سند نمایندگی: تصویر، تاریخ، شناسه و رمز تصدیق (اختیاری) | `representation.document` |
| ۱۰ | نماینده شخص حقیقی: کد ملی اصیل + سند | `representation.principalNationalCode` |
| ۱۱ | هزینه حداکثر به میزان تعرفه سازمان؛ عودت به جز هزینه کارشناس | `ServiceTariff` + `pay` + `refund()` |
| ۱۲ | تخصیص کارشناس امور ثبتی و حقوقی؛ عدم احراز = توقف | `expertNationalCode` + `/expert-review` |
| مرحله دو | کنترل ملاحظات، بازگشت درخواست، پیامک رضایت و رمز یکبارمصرف | `submit` + `consent/verify` |

---

## نقش‌ها و دسترسی‌ها

| نقش | مقدار `role` | دسترسی |
|---|---|---|
| مدیر سامانه | `admin` | همه‌چیز |
| کارمند کارگزاری | `operator` | ثبت و پیگیری درخواست برای هر متقاضی، هزینه نهایی نقشه، راهنمایی ثبتی |
| کارشناس امور ثبتی و حقوقی | `legal_expert` | درخواست‌های تخصیص‌یافته؛ احراز نمایندگی (ماده ۱۲)؛ راهنمایی ثبتی ادعا |
| کارشناس نقشه‌بردار | `surveyor` | نقشه‌های تخصیص‌یافته؛ احراز حضور، عکس‌ها، نقشه و اطلاعات توصیفی |
| متقاضی | `applicant` | فقط درخواست‌های خودش (کد ملی خودش) |
| ناظر سازمان ثبت | `org_auditor` | مشاهده Log ها و درخواست‌ها، فقط خواندنی (ماده ۴) |

- ثبت‌نام آزاد بسته است: ورود با OTP فقط برای کاربرانی است که مدیر ساخته است (`ALLOW_SELF_REGISTER=true` برای باز کردن).
- رمزی که مدیر تعیین می‌کند موقت است (`mustChangePassword=true`).
- با تغییر نقش، غیرفعال‌سازی، حذف یا بازنشانی رمز، نشست‌های کاربر باطل می‌شوند.
- کارشناس‌ها با کد ملی تخصیص داده می‌شوند و باید کاربر فعال با نقش مربوط باشند.

---

## خدمت تهیه نقشه ثبتی

```
[awaiting_consent] → consent/verify → [surveying]
   → survey/check-in (GPS نقشه‌بردار ≤ ۵۰۰ متر از ملک)
   → survey (۴ عکس دارای موقعیت + فایل نقشه + اطلاعات توصیفی) → [awaiting_applicant_approval]
   → applicant-approval: رد → [surveying] | تأیید → (پرداخت مابه‌التفاوت → finalize) → [completed] + کد رهگیری
```

| ماده | الزام | محل پیاده‌سازی |
|---|---|---|
| ۶ (ردیف ۵ تا ۱۱) | استان، شهرستان، شهر/روستا، مختصات، نشانی، کدپستی (اختیاری) | `schemas/map.js` |
| ۶ (ردیف ۱۲ تا ۱۷) | نوع ملک، مساحت تقریبی، کاربری، نوع مالکیت، اعیانی، منضمات | `schemas/map.js` |
| ۶ ردیف ۱۸ و ۷ | اعطای دسترسی اشخاص دیگر به نقشه | `grantAccess` + `accessList` → `grantMapAccess` |
| ۱۳ | تخصیص نقشه‌بردار مجاز (ماده ۵ دستورالعمل) و ثبت‌شده در مانا | `surveyorNationalCode` + `inquireExpertLicense` |
| ۱۵ | صدور اجازه ادامه فرایند پس از رضایت | `afterConsent` → `surveying` |
| ۱۶ تبصره | احراز حضور شخص نقشه‌بردار در محل | `POST /:id/survey/check-in` (فاصله GPS) |
| ۱۷ | ۴ عکس از ۴ ضلع با موقعیت منطبق با ملک، نقشه، اطلاعات توصیفی | `POST /:id/survey` + EXIF/GPS در `fileService` |
| ۱۷ ردیف ۶ | تأیید نقشه توسط متقاضی؛ بدون تأیید ادامه نمی‌یابد | `POST /:id/applicant-approval` |
| ۱۸ | هزینه نهایی؛ عودت یا دریافت اختلاف | `POST /:id/final-cost` |
| ۱۹ | کنترل سازمان، کد رهگیری، پیامک، اعطای دسترسی | `finalizeLocked` → `registerMap` |

## خدمت درج ادعا

```
[awaiting_consent] (پیامک با هشدار تبعات ادعای واهی) → consent/verify → [stage3] (نمایش نقشه)
   → stage3 → [completed] + کد رهگیری + فایل گواهی
            └ یا [awaiting_gov_fee] → gov-fee → [completed]
   → guidance (راهنمایی ثبتی، اختیاری، با هزینه توافقی)
```

| ماده | الزام | محل پیاده‌سازی |
|---|---|---|
| ۶ | تاریخ تولد متقاضی (تطبیق با ثبت احوال)، کد پستی (املاک و اسکان)، اطلاع از تبصره ۵، کد رهگیری نقشه (جواز دسترسی در مانا)، نوع ادعا | `schemas/claim.js` + `orgControl` |
| ۷ | حق ارتفاق: مالک رسمی ملک صاحب حق (مشخصات ثبتی) یا کد رهگیری ادعای ملک صاحب حق | `easement` + `inquireRegistryOwnership` / `getClaim` |
| ۸ و ۱۰ | تاریخ تأسیس شخص حقوقی / تاریخ تولد اصیل | `claimStyle: true` |
| ۱۳ تبصره | هشدار تبعات ادعای واهی در پیامک | `consentWarning` |
| ۱۴ | ارسال نقشه و جدول توصیفی پس از رضایت | `orgData.map` |
| ۱۵ | تأیید نقشه توسط متقاضی | `mapApproved: true` |
| ۱۶ | نوع ملک، کاربری، پلاک اصلی و فرعی (اختیاری) | `stage3.property` |
| ۱۷ | مستندات ادعا و اصحاب هر مستند | `stage3.documents` |
| ۱۸ | مالکیت عین: نوع، سهم (عدد یا متن)، حقوق ارتفاق دیگران | `stage3.ownership` |
| ۱۹ | حق ارتفاق: نوع، آدرس ملک مجاور، شرح | `stage3.easement` |
| ۲۰ | حق انتفاع: عمری (مبنا زنده)، رقبی (منقضی نشده)، مطلق | `stage3.usufruct` |
| ۲۱ | مالکیت منافع: فاصله بیش از ۲ سال، منقضی نشده | `stage3.benefitsOwnership` |
| ۲۲ | درج ادعا، کد رهگیری، فایل گواهی، پیامک | `registerClaim` → `completeClaim` |
| ۲۲ تبصره | حقوق دولتی | `awaiting_gov_fee` + `POST /:id/gov-fee` |
| ۲۳ | راهنمایی ثبتی (کارشناس یا هوش مصنوعی، هزینه توافقی) | `POST /:id/guidance` |

## خدمت درج گواهی اقدام

```
[awaiting_consent] → consent/verify → [stage3] (نمایش اطلاعات ادعا) → certificate → [completed] + کد رهگیری
```

| ماده | الزام | محل پیاده‌سازی |
|---|---|---|
| ۶-۵ | آیا مدعی فوت شده؟ | `isClaimantDeceased` |
| ۶-۶ ملاحظه ۱ | بیش از ۲ سال از درج ادعا نگذشته باشد (مبدأ نسخه آزمایشی = راه‌اندازی رسمی) | `claimBaseDate` + `CLAIM_SYSTEM_LAUNCH_DATE` |
| ۶-۶ ملاحظه ۲ | ادعا متعلق به متقاضی یا اصیلِ او | `orgControl` |
| پانویس ۱ | در صورت فوت مدعی، متقاضی وارث یا نماینده حقیقی وارث | `legal_rep` رد می‌شود |
| ۷ | کد ملی متوفی (متقاضی وارث باشد)، تاریخ فوت؛ مهلت = بیشترِ (۵ ماه از فوت، ۲ سال از ادعا) | `deceased` + `inquireHeirs` |
| ۱۴ | ارسال اطلاعات ادعا پس از رضایت | `orgData.claim` |
| ۱۵ | تأیید اطلاعات ادعا توسط متقاضی | `claimInfoConfirmed: true` |
| ۱۶ | مرجع اقدام، تاریخ صدور، نوع اقدام، شناسه یکتا (اختیاری)، تصویر گواهی | `schemas/actionCertificate.js` |
| ۱۷ | درج سیستمی، کد رهگیری و پیامک | `registerActionCertificate` |

---

## خلاصه API

جزئیات کامل، بدنه‌ها، نمونه پاسخ‌ها و کدهای خطا در [`docs/API.md`](docs/API.md).

| مسیر | توضیح |
|---|---|
| `/api/auth` | `login`، `send-code`، `verify`، `refresh-token`، `logout`، `me`، `change-password` |
| `/api/admin` | کاربران (CRUD، وضعیت، بازنشانی رمز) و تعرفه سه خدمت |
| `/api/files` | آپلود (`multipart`: `file` + `kind` [+ `lat`/`lng`]) و دانلود |
| `/api/maps` · `/api/claims` · `/api/action-certificates` | مسیرهای مشترک: `base-info`، فهرست، جزئیات، ثبت، ویرایش، `pay`، `submit`، `expert-review`، `consent/resend`، `consent/verify`، `cancel` |
| `/api/maps/:id/...` | `survey/check-in`، `survey`، `applicant-approval`، `final-cost`، `finalize` |
| `/api/claims/:id/...` | `stage3`، `gov-fee`، `guidance` |
| `/api/action-certificates/:id/...` | `certificate` |
| `/api/logs` | `exchange` و `events` (ماده ۴) |

احراز هویت: هدر `Authorization: Bearer <token>` به همراه کوکی `sessionToken` یا هدر `x-session-token`.
تاریخ‌ها میلادی `YYYY-MM-DD`، مبالغ ریال.

---

## درگاه سازمان ثبت (mock / live)

تمام ارتباط با سازمان از `services/orgGateway/index.js` می‌گذرد و هر فراخوانی، موفق یا ناموفق، در `ExchangeLog` ثبت می‌شود (مقادیر حساس ماسک می‌شوند).

| عملیات | کاربرد |
|---|---|
| `inquirePerson` | ثبت احوال: تاریخ تولد، در قید حیات |
| `inquireShahkar` | تطابق موبایل با کد ملی |
| `inquireSana` | ثبت‌نام در سامانه ثنا |
| `inquireLegalPersonRep` | پایگاه اشخاص حقوقی |
| `inquireHeirs` | گواهی انحصار وراثت |
| `inquirePostalCode` | املاک و اسکان (کد پستی متقاضی) |
| `inquireRegistryOwnership` | مالکیت رسمی ملک با مشخصات ثبتی |
| `inquireExpertLicense` | مجوز کارشناس امور ثبتی (ماده ۴ دستورالعمل) / نقشه‌بردار + مانا (ماده ۵) |
| `getMap` / `getClaim` | نقشه و ادعای ثبت‌شده با کد رهگیری |
| `requestConsent` / `verifyConsent` | پیامک رضایت و رمز یکبارمصرف (اعتبار ۵ دقیقه) |
| `registerMap` / `grantMapAccess` | صدور کد رهگیری نقشه و اعطای دسترسی |
| `registerClaim` / `confirmGovernmentFee` | درج ادعا، گواهی، حقوق دولتی |
| `registerActionCertificate` | درج گواهی اقدام |

### حالت mock (پیش‌فرض)

مشخصات وب‌سرویس‌های مرکز ملی تبادل اطلاعات هنوز در دست نیست، بنابراین شبیه‌ساز رفتار سازمان را تقلید می‌کند:

- نقشه و ادعایی که در همین سامانه تکمیل شده‌اند از دیتابیس خوانده می‌شوند (زنجیره نقشه → ادعا → گواهی اقدام کامل کار می‌کند).
- نقشه/ادعای «کارگزاری‌های دیگر» با الگو شبیه‌سازی می‌شود: `MAP-<کد ملی مالک>` و `CLM-<کد ملی مدعی>-<YYYYMMDD>`.
- **کارشناس مجاز** = کاربر فعال با نقش `legal_expert` یا `surveyor`.
- **شاهکار**: اگر شماره به کاربر دیگری با کد ملی متفاوت تعلق داشته باشد، تطابق ندارد.
- فایل گواهی درج ادعا به صورت JSON ساخته می‌شود (`kind = org_certificate`).
- **سناریوهای منفی** با متغیرهای محیطی (در compose با پیشوند `SABT_`؛ چند کد با کاما):

| متغیر | اثر |
|---|---|
| `MOCK_DECEASED_NATIONAL_CODES` | فوت‌شده (پیش‌فرض compose: `1000000001`) |
| `MOCK_UNDERAGE_NATIONAL_CODES` | زیر ۱۸ سال |
| `MOCK_SANA_UNREGISTERED` | در ثنا ثبت‌نام نکرده |
| `MOCK_SHAHKAR_MISMATCH` | (موبایل) به نام متقاضی نیست |
| `MOCK_NOT_HEIR_NATIONAL_CODES` | وارث نیست |
| `MOCK_NOT_LEGAL_REP_NATIONAL_CODES` | نماینده ثبت‌شده شخص حقوقی نیست |
| `MOCK_POSTAL_MISMATCH` | (کد پستی) با املاک و اسکان منطبق نیست |
| `MOCK_NOT_REGISTRY_OWNER` | مالک رسمی ملک با مشخصات ثبتی نیست |
| `MOCK_GOV_FEE_AMOUNT` | مبلغ حقوق دولتی درج ادعا (۰ = ندارد) |

- پیامک‌ها (`SMS_PROVIDER=console`) در لاگ کانتینر چاپ می‌شوند.
- در `NODE_ENV=development` رمز رضایت با کلید `devOtp` در پاسخ برمی‌گردد.

### حالت live

`ORG_GATEWAY_MODE=live` و پیاده‌سازی توابع در `services/orgGateway/liveGateway.js` با همان ورودی/خروجی `mockGateway.js`. بقیه سامانه نیازی به تغییر ندارد.

---

## پایگاه داده

PostgreSQL 16 و مدیریت ساختار با migration:

| جدول | کاربرد |
|---|---|
| `User` | کاربران: نام، نام خانوادگی، کد ملی (یکتا و معتبر)، موبایل، ایمیل، تاریخ تولد، نقش، وضعیت |
| `UserSession` | نشست‌های ورود |
| `ServiceRequest` | درخواست هر سه خدمت: متقاضی (ستونی)، `stage1` / `stage3` / `survey` / `guidance` / `orgData` (JSONB)، کارشناس و نقشه‌بردار، مالی، کدهای رهگیری |
| `RequestFile` | فایل‌ها (هش SHA-256، موقعیت جغرافیایی عکس‌ها در `metadata`) |
| `RequestEvent` | تاریخچه رویدادها و تغییر وضعیت |
| `ExchangeLog` | Log تبادل با سازمان (ماده ۴) |
| `ServiceTariff` | تعرفه هر خدمت (`amount ≤ orgMaxAmount`) |
| `Payment` | پرداخت، مابه‌التفاوت، هزینه راهنمایی و عودت وجه |

| migration | محتوا |
|---|---|
| `20261209000000-sabt-asnad-core` | ستون‌های کاربر، جداول اصلی، تعرفه گواهی اقدام |
| `20261210000000-map-and-claim` | نقشه‌بردار، `survey`، `guidance`، `mapTrackingCode`، تعرفه نقشه و ادعا |

```bash
npm run migrate          # اجرای migration ها
npm run migrate:undo     # بازگشت آخرین migration
```

---

## تست

تست end-to-end روی سرور در حال اجرا، با ۸۴ بررسی: مدیریت کاربران، زنجیره کامل نقشه → ادعا → گواهی اقدام، احراز حضور و موقعیت عکس‌ها، رد/تأیید نقشه، هزینه نهایی و مابه‌التفاوت، حق ارتفاق، انواع ادعا، راهنمایی ثبتی، بازگشت سازمان، کارشناس، مدعی متوفی، لغو و عودت وجه، دسترسی نقش‌ها و Log ها:

```bash
docker compose up -d --build
node scripts/e2e-test.js                 # پیش‌فرض http://localhost:4010
```

سناریوی حقوق دولتی درج ادعا (۵۰ بررسی):

```bash
SABT_MOCK_GOV_FEE_AMOUNT=3000000 docker compose up -d
E2E_GOV_FEE=1 node scripts/e2e-test.js
docker compose up -d                     # بازگشت به حالت عادی
```

> این تست کاربر و درخواست واقعی در دیتابیس می‌سازد و تعرفه‌ها را تغییر می‌دهد. فقط روی محیط توسعه اجرا شود.

---

## متغیرهای محیطی

فهرست کامل با توضیح در `.env.example` است. مهم‌ترین‌ها:

| متغیر | پیش‌فرض | توضیح |
|---|---|---|
| `JWT_SECRET` | — | کلید امضای JWT (الزامی) |
| `DB_*` | — | اتصال PostgreSQL |
| `REDIS_URL` | — | اتصال Redis |
| `ORG_GATEWAY_MODE` | `mock` | `mock` یا `live` |
| `SMS_PROVIDER` | `console` | ارسال پیامک |
| `REQUIRE_PAYMENT_BEFORE_SUBMIT` | `true` | الزام پرداخت پیش از ارسال به سازمان |
| `CLAIM_SYSTEM_LAUNCH_DATE` | — | گواهی اقدام، ملاحظه ۱ ماده ۶ |
| `SURVEY_MAX_DISTANCE_M` | `500` | حداکثر فاصله حضور نقشه‌بردار و عکس‌ها از ملک (متر) |
| `SURVEY_PHOTO_REQUIRE_EXIF` | `false` | اگر `true` باشد، مختصات عکس فقط از EXIF پذیرفته می‌شود |
| `ALLOW_SELF_REGISTER` | `false` | ثبت‌نام آزاد با OTP |
| `CORS_ORIGIN` | همه | دامنه‌های مجاز فرانت (با کاما) |
| `FILE_STORAGE_DRIVER` | `local`؛ در Compose برابر `minio` | مقصد ذخیره فایل |
| `MINIO_ENDPOINT` / `MINIO_BUCKET` | — / `sabt-files` | نشانی S3 و bucket |
| `MINIO_ACCESS_KEY` / `MINIO_SECRET_KEY` | — | اعتبارنامه محدود backend |
| `UPLOAD_DIR` / `MAX_FILE_MB` | `./uploads` / `20` | فضای موقت آپلود / بیشینه اندازه فایل |

---

## کارهای باقی‌مانده

- [ ] اتصال واقعی به مرکز ملی تبادل اطلاعات (`liveGateway.js`) پس از دریافت مستندات وب‌سرویس از سازمان
- [ ] دریافت فهرست‌های اطلاعات پایه از سازمان به جای `BASE_INFO` ثابت
- [ ] اتصال درگاه پرداخت بانکی (فعلاً `/pay` و عودت وجه شبیه‌سازی‌شده‌اند)
- [ ] اتصال پنل پیامک (`services/smsService.js`)
- [ ] ابزار هوش مصنوعی راهنمایی ثبتی (فعلاً فقط ثبت نتیجه با `providedBy: "ai"`)
- [ ] تبدیل تاریخ شمسی در فرانت‌اند

---

## تاریخچه تغییرات

### ۱۴۰۵/۰۹/۱۸ (2026-12-09): پیاده‌سازی هر سه خدمت

- **موتور مشترک خدمات** (`services/requests/engine.js`): بخش‌های مشترک سه سند (مرحله یک، نمایندگی، کارشناس، پرداخت، کنترل سازمان، رضایت، لغو و عودت وجه) از سرویس گواهی اقدام جدا و برای هر سه خدمت مشترک شد. `services/actionCertificateService.js` و `routes/actionCertificates.js` حذف و با `services/requests/types/*` و `routes/requests.js` جایگزین شدند.
- **تهیه نقشه ثبتی:** نقشه‌بردار مجاز، احراز حضور با GPS، ۴ عکس با موقعیت جغرافیایی (EXIF یا GPS کلاینت)، فایل نقشه و اطلاعات توصیفی، تأیید/رد متقاضی، هزینه نهایی (عودت یا مابه‌التفاوت)، کد رهگیری و اعطای دسترسی.
- **درج ادعا:** تطبیق تاریخ تولد و کد پستی، جواز دسترسی به نقشه، حق ارتفاق (مالکیت ثبتی یا ادعای ملک صاحب حق)، مرحله سه برای چهار نوع ادعا، مستندات و اصحاب آن‌ها، حقوق دولتی، فایل گواهی، راهنمایی ثبتی.
- **migration جدید** `20261210000000-map-and-claim` و تعرفه نقشه و ادعا.
- **فایل‌ها:** انواع `survey_photo`، `map_file`، `claim_document`، `org_certificate`؛ حداکثر حجم ۲۰ مگابایت.
- **رفع بن‌بست:** ساخت فایل گواهی درج ادعا با کلید خارجی به ردیفِ قفل‌شده از بیرون تراکنش باعث قفل متقابل می‌شد؛ پیوست فایل به داخل تراکنش اصلی منتقل شد.
- **مستند API فرانت:** `docs/API.md`.
- **تست:** ۸۴ بررسی end-to-end (و ۵۰ بررسی سناریوی حقوق دولتی)، همه موفق.

### ۱۴۰۵/۰۹/۱۸ (2026-12-09): پیاده‌سازی اولیه

- **رفع مشکل اجرا:** فایل‌های `routes/auth.js` و `services/emailService.js` که `app.js` و کنترلر به آن‌ها ارجاع می‌دادند وجود نداشتند و سرور بالا نمی‌آمد. هر دو ساخته شدند.
- **کاربران:** فیلدهای `firstName`, `lastName`, `birthDate`, `role`, `mustChangePassword`, `lastLoginAt`, `createdById` اضافه شدند. کد ملی یکتا و با الگوریتم رقم کنترل اعتبارسنجی می‌شود.
- **ورود:** ثبت‌نام خودکار با OTP غیرفعال شد (فقط مدیر کاربر می‌سازد). ورود با رمز با موبایل، ایمیل یا کد ملی ممکن است. تغییر رمز اضافه شد و نقش کاربر در JWT قرار گرفت.
- **پنل مدیر:** CRUD کاربران، تغییر وضعیت، بازنشانی رمز، تعرفه‌ها.
- **خدمت درج گواهی اقدام:** مراحل ۱ تا ۴ سند الزامات، با کنترل همه ملاحظات، کارشناس، رضایت OTP، پرداخت و عودت وجه.
- **درگاه سازمان:** لایه‌ای با Log کامل؛ پیاده‌سازی mock برای توسعه و اسکلت live.
- **Log ها (ماده ۴):** API و نقش ناظر سازمان.
- **داکر:** `dockerfile` (Node 22، کاربر غیر root، healthcheck) و `docker-compose.yml` با نام پروژه `sabt-asnad`، PostgreSQL 16، Redis 7 و migration و ساخت مدیر خودکار. `.dockerignore` که به جای الگو حاوی دستور shell بود اصلاح شد.
- **وابستگی‌ها:** پکیج‌های زمان اجرا از `devDependencies` به `dependencies` منتقل شدند تا `npm ci --omit=dev` در داکر کار کند. `zod`، `exifr` و `sequelize-cli` اضافه شدند. نام پکیج به `sabt-asnad-backend` تغییر کرد.
