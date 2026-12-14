/**
 * موتور مشترک فرایند خدمات کارگزاری (نقشه ثبتی، درج ادعا، درج گواهی اقدام)
 *
 * بخش‌های مشترک سه سند الزامات:
 *   مرحله یک  - اطلاعات اولیه متقاضی، نمایندگی (مواد ۸ تا ۱۰)، هزینه (ماده ۱۱)، کارشناس (ماده ۱۲)
 *   مرحله دو  - کنترل ملاحظات توسط سازمان و اخذ رضایت متقاضی با رمز یکبارمصرف
 *   لغو، عودت وجه، دسترسی‌ها، تاریخچه رویدادها
 *
 * هر خدمت یک «تعریف» (types/*.js) دارد که بخش‌های اختصاصی را مشخص می‌کند:
 *   { type, claimStyle, stage1Schema, pickStage1, applyStage1, orgControl, consentWarning, afterConsent }
 */
const { Op } = require("sequelize");

const {
  sequelize,
  User,
  ServiceRequest,
  RequestEvent,
  RequestFile,
  ServiceTariff,
  Payment,
} = require("../../models");
const gateway = require("../orgGateway");
const simulator = require("../simulator");

/** همه مقادیر متنی/عددی یک ساختار تودرتو (برای تطبیق با سناریوهای شبیه‌ساز) */
function collectValues(input, out = []) {
  if (input == null) return out;
  if (Array.isArray(input)) input.forEach((v) => collectValues(v, out));
  else if (typeof input === "object") Object.values(input).forEach((v) => collectValues(v, out));
  else if (typeof input === "string" || typeof input === "number") out.push(String(input));
  return out;
}
const { attachFiles } = require("../fileService");
const common = require("./schemas/common");
const {
  ROLES,
  STATUS,
  STATUS_LABELS,
  TERMINAL_STATUSES,
  SERVICE_LABELS,
  SERVICE_PREFIX,
  RULES,
  BASE_INFO,
} = require("../../config/constants");
const { ageInYears } = require("../../utils/validators");
const { HttpError, badRequest, forbidden, notFound, conflict } = require("../../utils/httpError");

const EDITABLE = [STATUS.DRAFT, STATUS.RETURNED];
const REQUIRE_PAYMENT = process.env.REQUIRE_PAYMENT_BEFORE_SUBMIT !== "false";

const defs = {};
function register(def) {
  defs[def.type] = def;
}
function getDef(type) {
  const d = defs[type];
  if (!d) throw notFound("خدمت یافت نشد");
  return d;
}

// ============================== دسترسی ==============================

const isStaff = (user) => [ROLES.ADMIN, ROLES.OPERATOR].includes(user.role);

function isOwner(user, request) {
  return (
    request.applicantUserId === user.id ||
    request.createdById === user.id ||
    (!!user.nationalCode && request.applicantNationalCode === user.nationalCode)
  );
}

function canView(user, request) {
  if (isStaff(user) || user.role === ROLES.ORG_AUDITOR) return true;
  if (user.role === ROLES.LEGAL_EXPERT && request.expertUserId === user.id) return true;
  if (user.role === ROLES.SURVEYOR && request.surveyorUserId === user.id) return true;
  return user.role === ROLES.APPLICANT && isOwner(user, request);
}

function canManage(user, request) {
  return isStaff(user) || (user.role === ROLES.APPLICANT && isOwner(user, request));
}

function assertManage(user, request) {
  if (!canManage(user, request)) throw forbidden("شما اجازه انجام این عملیات روی این درخواست را ندارید");
}

function assertStatus(request, allowed, action) {
  if (!allowed.includes(request.status)) {
    throw conflict(`${action} در وضعیت «${STATUS_LABELS[request.status]}» امکان‌پذیر نیست`, {
      status: request.status,
      allowed,
    });
  }
}

// ============================== کمکی ==============================

async function addEvent(t, request, actor, action, { from, to, note, payload } = {}) {
  await RequestEvent.create(
    {
      requestId: request.id,
      actorId: actor?.id || null,
      action,
      fromStatus: from ?? null,
      toStatus: to ?? null,
      note: note || null,
      payload: payload || null,
    },
    { transaction: t },
  );
}

async function setStatus(t, request, actor, to, action, extra = {}) {
  const from = request.status;
  request.status = to;
  await addEvent(t, request, actor, action, { from, to, ...extra });
}

/** بارگذاری درخواست با قفل ردیف برای جلوگیری از اجرای هم‌زمان دو عملیات */
async function withLockedRequest(type, id, fn) {
  return sequelize.transaction(async (t) => {
    const request = await ServiceRequest.findOne({
      where: { id, type },
      lock: t.LOCK.UPDATE,
      transaction: t,
    });
    if (!request) throw notFound("درخواست یافت نشد");
    return fn(request, t);
  });
}

const ctx = (request, user) => ({ requestId: request?.id, actorId: user?.id });

function parse(schema, body) {
  const result = schema.safeParse(body ?? {});
  if (!result.success) {
    throw badRequest(
      "اطلاعات ارسالی نامعتبر است",
      result.error.issues.map((i) => ({ field: i.path.join("."), message: i.message })),
    );
  }
  return result.data;
}

/** شکست کنترل سازمان: درخواست در وضعیت مشخص ذخیره و خطای ۴۲۲ با فهرست ملاحظات برگردانده می‌شود */
class OrgRejection extends Error {
  constructor(errors, message = "درخواست به دلیل عدم رعایت ملاحظات توسط سازمان بازگشت داده شد") {
    super(message);
    this.errors = errors;
  }
}

/**
 * اجرای عملیات روی درخواست قفل‌شده؛ اگر fn یک OrgRejection برگرداند (نه throw)،
 * تغییرات ذخیره و سپس خطای ۴۲۲ برگردانده می‌شود.
 */
async function runWithRejection(type, id, fn) {
  const result = await withLockedRequest(type, id, fn);
  if (result instanceof OrgRejection) throw new HttpError(422, result.message, result.errors);
  return result;
}

const net = (r) => Number(r.paidAmount) - Number(r.refundedAmount);
const totalCharges = (r) =>
  Number(r.feeAmount) + Number(r.expertFeeAmount) + Number(r.guidance?.fee || 0);
const dueAmount = (r) =>
  [STATUS.CANCELLED, STATUS.EXPERT_REJECTED].includes(r.status) ? 0 : Math.max(0, totalCharges(r) - net(r));

/** کد ملی / شناسه ملی شخصی که متقاضی از طرف او اقدام می‌کند */
function principalOf(request) {
  if (request.applicantRole === "natural_rep") return request.representation.principalNationalCode;
  if (request.applicantRole === "legal_rep") return request.representation.legalNationalId;
  return request.applicantNationalCode;
}

/**
 * کارشناس مجاز ← کاربر
 * legal: ماده ۴ دستورالعمل (امور ثبتی و حقوقی) | surveyor: ماده ۵ دستورالعمل + ثبت در سامانه مانا
 */
async function resolveLicensedUser({ nationalCode, kind, request, user, field }) {
  const license = await gateway.call("inquireExpertLicense", ctx(request, user), { nationalCode, kind });
  const role = kind === "surveyor" ? ROLES.SURVEYOR : ROLES.LEGAL_EXPERT;
  const found = await User.findOne({ where: { nationalCode, role, accountStatus: "active" } });
  // در شبیه‌سازی، کارشناس مجاز لازم نیست حساب کاربری در سامانه داشته باشد (کار او را مدیر انجام می‌دهد)
  if (simulator.MODE === "mock" && license.licensed && (kind !== "surveyor" || license.registeredInMana)) return found || null;
  const errors = [];
  if (!license.licensed || !found) {
    errors.push({
      field,
      message:
        kind === "surveyor"
          ? "کارشناس باید از افراد مجاز برای کارشناسی موضوع ماده ۵ دستورالعمل باشد و باید کد ملی وی در سامانه مانا ثبت شده باشد."
          : "کارشناس باید از افراد مجاز برای کارشناسی موضوع ماده ۴ دستورالعمل باشد.",
    });
  } else if (kind === "surveyor" && !license.registeredInMana) {
    errors.push({ field, message: "کارشناس باید از افراد مجاز برای کارشناسی موضوع ماده ۵ دستورالعمل باشد و باید کد ملی وی در سامانه مانا ثبت شده باشد." });
  }
  if (errors.length) throw badRequest("کارشناس مجاز یافت نشد", errors);
  return found;
}

/** عودت وجه. پیش‌فرض (تبصره ماده ۱۱): همه هزینه‌ها به جز هزینه بررسی اسناد نمایندگی توسط کارشناس */
async function refund(t, request, user, reason, amount) {
  if (amount === undefined) {
    const keep = request.expertReview ? Number(request.expertFeeAmount) : 0;
    amount = net(request) - keep;
  }
  amount = Math.max(0, Math.min(amount, net(request)));
  if (amount <= 0) return null;
  const payment = await Payment.create(
    {
      requestId: request.id,
      type: "refund",
      amount,
      status: "succeeded",
      reference: `MOCK-REFUND-${Date.now()}`,
      description: reason,
      actorId: user?.id || null,
    },
    { transaction: t },
  );
  request.refundedAmount = Number(request.refundedAmount) + amount;
  await addEvent(t, request, user, "refunded", { payload: { amount, paymentId: payment.id }, note: reason });
  return payment;
}

// ============================== مرحله یک ==============================

function enforceApplicantSelf(user, data) {
  if (user.role !== ROLES.APPLICANT) return;
  if (!user.nationalCode) throw forbidden("ابتدا کد ملی شما باید توسط مدیر در پروفایل ثبت شود");
  if (data.applicant.nationalCode !== user.nationalCode) {
    throw forbidden("متقاضی فقط می‌تواند برای کد ملی خودش درخواست ثبت کند");
  }
}

async function applyStage1(def, request, data, user, t) {
  const needsExpert = common.needsExpertReview(data.applicant.role, data.representation);
  const expert = needsExpert
    ? await resolveLicensedUser({
        nationalCode: data.expertNationalCode,
        kind: "legal",
        request,
        user,
        field: "expertNationalCode",
      })
    : null;
  const applicantUser = await User.findOne({
    where: { nationalCode: data.applicant.nationalCode },
    transaction: t,
  });
  const tariff = await ServiceTariff.findOne({ where: { serviceType: def.type, isActive: true } });

  // اگر نمایندگی یا کارشناس تغییر کند، نظر قبلی کارشناس باطل می‌شود
  const repChanged =
    JSON.stringify(request.representation || null) !== JSON.stringify(data.representation || null) ||
    request.applicantRole !== data.applicant.role ||
    (request.expertUserId || null) !== (expert?.id || null);
  if (repChanged) request.expertReview = null;

  Object.assign(request, {
    applicantUserId: applicantUser?.id || null,
    applicantNationalCode: data.applicant.nationalCode,
    applicantMobile: data.applicant.mobile,
    applicantSanaRegistered: data.applicant.sanaRegistered,
    applicantRole: data.applicant.role,
    representation: data.representation,
    expertUserId: expert?.id || null,
    stage1: {
      ...def.pickStage1(data),
      applicantBirthDate: data.applicant.birthDate || null,
      applicantSanaStatus: data.applicant.sanaStatus, // مقدار گزینه انتخابی از داده‌های اولیه
      expertNationalCode: expert ? data.expertNationalCode : null,
    },
    feeAmount: tariff ? tariff.amount : 0,
    expertFeeAmount: needsExpert && tariff ? tariff.expertReviewFee : 0,
  });

  const docFileId = data.representation?.document?.fileId;
  if (docFileId) {
    await attachFiles({
      fileIds: [docFileId],
      kind: "representation_doc",
      request,
      allowedUploaderIds: [user.id, request.createdById].filter(Boolean),
      transaction: t,
    });
  }
  if (def.applyStage1) await def.applyStage1(request, data, user, t);
}

const cleanKey = (k) => (typeof k === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(k) ? k : null);

/**
 * ثبت درخواست. با کلید Idempotency-Key، ارسال دوباره همان فرم (دوبار کلیک، قطع شبکه)
 * درخواست تکراری نمی‌سازد و همان درخواست قبلی برگردانده می‌شود.
 */
async function create(type, user, body, { clientKey } = {}) {
  const def = getDef(type);
  const key = cleanKey(clientKey);
  if (key) {
    const existing = await ServiceRequest.findOne({ where: { createdById: user.id, clientKey: key } });
    if (existing) {
      if (existing.type !== type) throw conflict("این کلید قبلاً برای خدمت دیگری استفاده شده است");
      existing.duplicate = true;
      return existing;
    }
  }
  const data = parse(def.stage1Schema, body);
  enforceApplicantSelf(user, data);

  return sequelize.transaction(async (t) => {
    const request = ServiceRequest.build({
      type,
      status: STATUS.DRAFT,
      createdById: user.id,
      clientKey: key,
      stage1: {},
      applicantNationalCode: data.applicant.nationalCode,
      applicantMobile: data.applicant.mobile,
      applicantSanaRegistered: data.applicant.sanaRegistered,
      applicantRole: data.applicant.role,
    });
    await request.save({ transaction: t }); // برای دریافت id (پیوست فایل)
    await applyStage1(def, request, data, user, t);
    request.requestNumber = `${SERVICE_PREFIX[type]}-${new Date().getFullYear()}-${String(request.id).padStart(6, "0")}`;
    await request.save({ transaction: t });
    await addEvent(t, request, user, "created", { to: STATUS.DRAFT });
    return request;
  });
}

async function updateStage1(type, user, id, body) {
  const def = getDef(type);
  const data = parse(def.stage1Schema, body);
  return withLockedRequest(type, id, async (request, t) => {
    assertManage(user, request);
    assertStatus(request, EDITABLE, "ویرایش اطلاعات مرحله یک");
    enforceApplicantSelf(user, data);
    await applyStage1(def, request, data, user, t);
    if (request.status === STATUS.RETURNED) {
      await setStatus(t, request, user, STATUS.DRAFT, "stage1_updated");
    } else {
      await addEvent(t, request, user, "stage1_updated");
    }
    await request.save({ transaction: t });
    return request;
  });
}

// ============================== پرداخت ==============================

/** پرداخت مبلغ قابل پرداخت (ماده ۱۱) - درگاه پرداخت فعلاً شبیه‌سازی شده است */
async function pay(type, user, id, body = {}) {
  return withLockedRequest(type, id, async (request, t) => {
    assertManage(user, request);
    if ([STATUS.CANCELLED, STATUS.EXPERT_REJECTED].includes(request.status)) {
      assertStatus(request, [], "پرداخت");
    }
    const due = dueAmount(request);
    if (due <= 0) throw conflict("مبلغی برای پرداخت وجود ندارد");
    let paymentType = "charge";
    let description = `هزینه ${SERVICE_LABELS[type]}`;
    if (request.guidance?.fee && request.status === STATUS.COMPLETED) {
      paymentType = "guidance_fee";
      description = "هزینه راهنمایی ثبتی";
    } else if (Number(request.paidAmount) > 0) {
      paymentType = "extra_charge";
      description = "مابه‌التفاوت هزینه";
    }
    const payment = await Payment.create(
      {
        requestId: request.id,
        type: paymentType,
        amount: due,
        status: "succeeded",
        reference: String(body.reference || `MOCK-${Date.now()}`).slice(0, 100),
        description,
        actorId: user.id,
      },
      { transaction: t },
    );
    request.paidAmount = Number(request.paidAmount) + due;
    await request.save({ transaction: t });
    await addEvent(t, request, user, "paid", { payload: { amount: due, paymentId: payment.id, type: paymentType } });
    return { request, payment: { ...payment.toJSON(), amount: Number(payment.amount) } };
  });
}

// ============================== مرحله دو ==============================

/** کنترل ملاحظات مشترک اطلاعات اولیه متقاضی و نمایندگی */
async function commonOrgControl(def, request, user, err) {
  const c = ctx(request, user);
  const s1 = request.stage1;

  // متقاضی باید دارای شرط سن قانونی (بالای ۱۸ سال) و در قید حیات باشد
  const person = await gateway.call("inquirePerson", c, {
    nationalCode: request.applicantNationalCode,
    birthDate: s1.applicantBirthDate,
  });
  if (!person.found) err("applicant.nationalCode", "کد ملی متقاضی در ثبت احوال یافت نشد");
  else {
    // یک ملاحظه واحد (فوت یا زیر ۱۸ سال) → یک پیام
    const underage = person.birthDate && ageInYears(person.birthDate) < RULES.MIN_AGE;
    if (!person.isAlive || underage) {
      err("applicant.nationalCode", "متقاضی باید دارای شرط سن قانونی (بالای ۱۸ سال) و در قید حیات باشد");
    } else if (def.claimStyle && s1.applicantBirthDate && person.birthDate && person.birthDate !== s1.applicantBirthDate) {
      // تطابق تاریخ تولد فقط وقتی معنا دارد که ملاحظه سن/حیات رد نشده باشد
      err("applicant.birthDate", "تاریخ تولد متقاضی با اطلاعات ثبت احوال مطابقت ندارد");
    }
  }

  // شماره تلفن باید در سامانه شاهکار به نام متقاضی ثبت شده باشد
  const shahkar = await gateway.call("inquireShahkar", c, {
    nationalCode: request.applicantNationalCode,
    mobile: request.applicantMobile,
  });
  if (!shahkar.match) {
    err("applicant.mobile", `شماره تلفن باید در سامانه شاهکار به نام متقاضی ثبت شده باشد${shahkar.mockReason ? ` (${shahkar.mockReason})` : ""}`);
  }

  // متقاضی باید در سامانه ثنا ثبت‌نام کرده باشد
  const sana = await gateway.call("inquireSana", c, { nationalCode: request.applicantNationalCode });
  if (!request.applicantSanaRegistered || !sana.registered) {
    err("applicant.sanaRegistered", "متقاضی باید در سامانه ثنا ثبت نام کرده باشد.");
  }

  // نمایندگی
  const rep = request.representation;
  if (request.applicantRole === "legal_rep" && rep.verificationMethod === "legal_db_inquiry") {
    const r = await gateway.call("inquireLegalPersonRep", c, {
      legalNationalId: rep.legalNationalId,
      representativeNationalCode: request.applicantNationalCode,
    });
    if (!r.found || !r.isRepresentative) {
      err("representation", "در صورتی که گزینه «استعلام پایگاه اطلاعات اشخاص حقوقی» انتخاب شود، باید متقاضی در پایگاه اطلاعات اشخاص حقوقی به عنوان نماینده شخص حقوقی ثبت شده باشد.");
    }
  }
  if (request.applicantRole === "natural_rep") {
    const principal = await gateway.call("inquirePerson", c, {
      nationalCode: rep.principalNationalCode,
      birthDate: rep.principalBirthDate,
    });
    if (!principal.found || !principal.isAlive) {
      err("representation.principalNationalCode", "اصیل باید در قید حیات باشد");
    }
    if (def.claimStyle && rep.principalBirthDate && principal.birthDate && principal.birthDate !== rep.principalBirthDate) {
      err("representation.principalBirthDate", "تاریخ تولد اصیل با اطلاعات ثبت احوال مطابقت ندارد");
    }
  }
  if (common.needsExpertReview(request.applicantRole, rep) && request.expertReview?.opinion !== "verified") {
    err("expertReview", "در صورت عدم احراز نمایندگی توسط کارشناس، ادامه فرآیند انجام نخواهد شد.");
  }
}

/**
 * ارسال مرحله یک.
 * اگر احراز نمایندگی با کارشناس لازم باشد و هنوز انجام نشده، ابتدا به کارتابل کارشناس می‌رود؛
 * در غیر این صورت سازمان ملاحظات را کنترل می‌کند و پیامک رضایت ارسال می‌شود.
 */
async function submit(type, user, id) {
  const def = getDef(type);
  return runWithRejection(type, id, async (request, t) => {
    assertManage(user, request);
    assertStatus(request, EDITABLE, "ارسال درخواست");

    if (REQUIRE_PAYMENT && dueAmount(request) > 0) {
      throw new HttpError(402, `ابتدا هزینه خدمت (${dueAmount(request)} ریال) پرداخت شود (ماده ۱۱)`);
    }

    if (
      common.needsExpertReview(request.applicantRole, request.representation) &&
      request.expertReview?.opinion !== "verified"
    ) {
      await setStatus(t, request, user, STATUS.EXPERT_REVIEW, "sent_to_expert");
      await request.save({ transaction: t });
      return { request, next: "expert_review" };
    }

    // کنترل ملاحظات توسط سازمان
    const errors = [];
    // پیام تکراری (همان فیلد و همان متن) فقط یک بار اعلام می‌شود
    const err = (field, message) => { if (!errors.some((e) => e.field === field && e.message === message)) errors.push({ field, message }); };
    await commonOrgControl(def, request, user, err);
    const orgData = def.orgControl ? await def.orgControl({ request, user, c: ctx(request, user), err }) : {};
    request.submittedAt = new Date();

    if (errors.length) {
      request.validationErrors = errors;
      await setStatus(t, request, user, STATUS.RETURNED, "org_returned", { payload: { errors } });
      await request.save({ transaction: t });
      return new OrgRejection(errors);
    }

    request.validationErrors = null;
    request.orgData = { ...(orgData || {}) };
    const consent = await gateway.call("requestConsent", ctx(request, user), {
      requestId: request.id,
      type,
      mobile: request.applicantMobile,
      serviceLabel: SERVICE_LABELS[type],
      warning: def.consentWarning || null,
    });
    request.orgRequestId = consent.orgRequestId;
    await setStatus(t, request, user, STATUS.AWAITING_CONSENT, "consent_requested");
    await request.save({ transaction: t });
    return { request, next: "consent", consent };
  });
}

/**
 * ثبت و ارسال یکجا (ماده ۳: داده‌های هر مرحله یکجا تبادل می‌شود):
 * پرداخت علی‌الحساب (ماده ۱۱، در صورت تأیید دریافت هزینه) ← ارسال به سازمان ← نتیجه کنترل ملاحظات.
 * اگر سازمان درخواست را بازگشت دهد، درخواست با وضعیت «بازگشت داده شده» و علت‌ها برگردانده می‌شود.
 */
async function sendToOrg(type, user, id, { paymentConfirmed = false, paymentReference } = {}) {
  const current = await ServiceRequest.findOne({ where: { id, type } });
  if (!current) throw notFound("درخواست یافت نشد");
  assertManage(user, current);
  assertStatus(current, EDITABLE, "ارسال درخواست");
  if (REQUIRE_PAYMENT && dueAmount(current) > 0) {
    if (!paymentConfirmed) {
      return { request: current, outcome: "payment_required", message: "درخواست ثبت شد؛ برای ارسال به سازمان، ابتدا هزینه خدمت دریافت شود (ماده ۱۱)" };
    }
    await pay(type, user, id, { reference: paymentReference });
  }
  try {
    const result = await submit(type, user, id);
    return { request: result.request, outcome: result.next, devOtp: result.consent?.devOtp };
  } catch (e) {
    if (e instanceof HttpError && e.status === 422) {
      const request = await ServiceRequest.findOne({ where: { id, type } });
      // در حالت شبیه‌سازی: کدام سناریوی منفی شبیه‌ساز روی مقادیر این درخواست اثر گذاشت؟
      const simulationRules = await simulator.matchingRules(collectValues([
        request.applicantNationalCode, request.applicantMobile, request.stage1, request.representation,
      ]));
      return { request, outcome: "returned", orgErrors: e.details || [], message: e.message, simulationRules };
    }
    throw e;
  }
}

/** ماده ۱۲: ثبت نظر کارشناس امور ثبتی و حقوقی */
async function submitExpertReview(type, user, id, body) {
  const data = parse(common.expertReview, body);
  return withLockedRequest(type, id, async (request, t) => {
    if (user.role !== ROLES.ADMIN && !(user.role === ROLES.LEGAL_EXPERT && request.expertUserId === user.id)) {
      throw forbidden("فقط کارشناس تخصیص‌یافته به این درخواست می‌تواند نظر ثبت کند");
    }
    assertStatus(request, [STATUS.EXPERT_REVIEW], "ثبت نظر کارشناس");
    const expert = await User.findByPk(request.expertUserId, { transaction: t });
    request.expertReview = {
      expertNationalCode: expert?.nationalCode || null,
      opinion: data.opinion,
      notes: data.notes || null,
      reviewedAt: new Date(),
      reviewedById: user.id,
    };
    if (data.opinion === "verified") {
      await setStatus(t, request, user, STATUS.DRAFT, "expert_verified", { note: data.notes });
    } else {
      // در صورت عدم احراز نمایندگی توسط کارشناس، ادامه فرایند انجام نخواهد شد
      await setStatus(t, request, user, STATUS.EXPERT_REJECTED, "expert_rejected", { note: data.notes });
      await refund(t, request, user, "عدم احراز نمایندگی توسط کارشناس (تبصره ماده ۱۱)");
      request.cancelledAt = new Date();
      request.cancelReason = "نمایندگی توسط کارشناس احراز نشد";
    }
    await request.save({ transaction: t });
    return request;
  });
}

async function resendConsent(type, user, id) {
  const def = getDef(type);
  return withLockedRequest(type, id, async (request, t) => {
    assertManage(user, request);
    assertStatus(request, [STATUS.AWAITING_CONSENT], "ارسال مجدد رمز یکبارمصرف");
    const consent = await gateway.call("requestConsent", ctx(request, user), {
      requestId: request.id,
      type,
      mobile: request.applicantMobile,
      serviceLabel: SERVICE_LABELS[type],
      warning: def.consentWarning || null,
    });
    request.orgRequestId = consent.orgRequestId;
    await addEvent(t, request, user, "consent_resent");
    await request.save({ transaction: t });
    return { request, consent };
  });
}

/** ارسال رمز یکبارمصرف دریافتی از متقاضی به سازمان و دریافت مجوز ادامه فرایند */
async function verifyConsent(type, user, id, body) {
  const def = getDef(type);
  const otp = String(body?.otp ?? "").trim();
  if (!/^\d{4,8}$/.test(otp)) throw badRequest("رمز یکبارمصرف نامعتبر است");
  return withLockedRequest(type, id, async (request, t) => {
    assertManage(user, request);
    assertStatus(request, [STATUS.AWAITING_CONSENT], "تأیید رضایت متقاضی");
    const res = await gateway.call("verifyConsent", ctx(request, user), { requestId: request.id, otp });
    if (!res.valid) throw badRequest("رمز یکبارمصرف اشتباه یا منقضی شده است");
    request.consentAt = new Date();
    const next = def.afterConsent ? await def.afterConsent(request, user, t) : STATUS.STAGE3;
    await setStatus(t, request, user, next, "consent_verified");
    await request.save({ transaction: t });
    return request;
  });
}

// ============================== لغو ==============================

async function cancel(type, user, id, body = {}) {
  return withLockedRequest(type, id, async (request, t) => {
    assertManage(user, request);
    if (TERMINAL_STATUSES.includes(request.status)) assertStatus(request, [], "لغو درخواست");
    const reason = String(body.reason || "لغو توسط کاربر").slice(0, 1000);
    request.cancelledAt = new Date();
    request.cancelReason = reason;
    await setStatus(t, request, user, STATUS.CANCELLED, "cancelled", { note: reason });
    await refund(t, request, user, `عودت وجه به دلیل لغو: ${reason}`);
    await request.save({ transaction: t });
    return request;
  });
}

// ============================== خواندن ==============================

const userAttrs = ["id", "firstName", "lastName", "fullName", "nationalCode", "phone", "role"];

function serialize(request) {
  const r = request.toJSON();
  const out = {
    ...r,
    feeAmount: Number(r.feeAmount),
    expertFeeAmount: Number(r.expertFeeAmount),
    paidAmount: Number(r.paidAmount),
    refundedAmount: Number(r.refundedAmount),
    dueAmount: dueAmount(request),
    statusLabel: STATUS_LABELS[r.status],
    serviceLabel: SERVICE_LABELS[r.type],
    needsExpertReview: common.needsExpertReview(r.applicantRole, r.representation),
  };
  delete out.deletedAt;
  if (request.files) out.files = request.files.map((f) => f.toPublicJSON());
  if (request.payments) {
    out.payments = request.payments.map((p) => ({ ...p.toJSON(), amount: Number(p.amount) }));
  }
  return out;
}

async function getById(type, user, id) {
  const request = await ServiceRequest.findOne({
    where: { id, type },
    include: [
      { model: RequestFile, as: "files" },
      { model: User, as: "expert", attributes: userAttrs },
      { model: User, as: "surveyor", attributes: userAttrs },
      { model: User, as: "createdBy", attributes: userAttrs },
      { model: User, as: "applicantUser", attributes: userAttrs },
      { model: Payment, as: "payments" },
      { model: RequestEvent, as: "events", include: [{ model: User, as: "actor", attributes: userAttrs }] },
    ],
    order: [
      [{ model: RequestEvent, as: "events" }, "id", "ASC"],
      [{ model: RequestFile, as: "files" }, "id", "ASC"],
    ],
  });
  if (!request) throw notFound("درخواست یافت نشد");
  if (!canView(user, request)) throw forbidden();
  return request;
}

async function list(type, user, query = {}) {
  const page = Math.min(10000, Math.max(1, parseInt(query.page) || 1));
  const pageSize = Math.min(100, Math.max(1, parseInt(query.pageSize) || 20));
  const and = [{ type }];

  if (user.role === ROLES.APPLICANT) {
    and.push({
      [Op.or]: [
        { applicantUserId: user.id },
        { createdById: user.id },
        ...(user.nationalCode ? [{ applicantNationalCode: user.nationalCode }] : []),
      ],
    });
  } else if (user.role === ROLES.LEGAL_EXPERT) {
    and.push({ expertUserId: user.id });
  } else if (user.role === ROLES.SURVEYOR) {
    and.push({ surveyorUserId: user.id });
  }

  if (query.status) and.push({ status: String(query.status).split(",").slice(0, 20) });
  if (query.search) {
    // escape کاراکترهای ویژه LIKE؛ مقدار به صورت پارامتری به دیتابیس می‌رود
    const term = String(query.search).trim().slice(0, 100).replace(/[\\%_]/g, (c) => `\\${c}`);
    const s = `%${term}%`;
    and.push({
      [Op.or]: [
        { requestNumber: { [Op.iLike]: s } },
        { applicantNationalCode: { [Op.iLike]: s } },
        { applicantMobile: { [Op.iLike]: s } },
        { trackingCode: { [Op.iLike]: s } },
        { claimTrackingCode: { [Op.iLike]: s } },
        { mapTrackingCode: { [Op.iLike]: s } },
      ],
    });
  }

  const { rows, count } = await ServiceRequest.findAndCountAll({
    where: { [Op.and]: and },
    order: [["id", "DESC"]],
    limit: pageSize,
    offset: (page - 1) * pageSize,
  });
  return {
    items: rows.map((r) => {
      const s = serialize(r);
      delete s.orgData;
      delete s.stage3;
      delete s.survey;
      return s;
    }),
    pagination: { page, pageSize, total: count, totalPages: Math.ceil(count / pageSize) },
  };
}

async function baseInfo(type) {
  await require("../baseInfo").ensureLoaded();
  const tariff = await ServiceTariff.findOne({ where: { serviceType: type, isActive: true } });
  return {
    service: { type, label: SERVICE_LABELS[type] },
    tariff: { amount: Number(tariff?.amount || 0), expertReviewFee: Number(tariff?.expertReviewFee || 0) },
    requirePayment: REQUIRE_PAYMENT,
    statuses: Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label })),
    ...BASE_INFO,
  };
}

module.exports = {
  register,
  getDef,
  // عملیات مشترک
  create,
  updateStage1,
  pay,
  submit,
  sendToOrg,
  submitExpertReview,
  resendConsent,
  verifyConsent,
  cancel,
  getById,
  list,
  serialize,
  baseInfo,
  // کمکی‌ها برای ماژول خدمات
  helpers: {
    isStaff,
    canView,
    assertManage,
    assertStatus,
    addEvent,
    setStatus,
    withLockedRequest,
    runWithRejection,
    OrgRejection,
    ctx,
    parse,
    net,
    dueAmount,
    totalCharges,
    refund,
    principalOf,
    resolveLicensedUser,
    gateway,
    attachFiles,
  },
};
