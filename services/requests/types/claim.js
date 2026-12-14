/**
 * خدمت «درج ادعا موضوع ماده (۱۰) قانون الزام به ثبت رسمی معاملات اموال غیرمنقول» - نسخه دوم (اصلاحی)
 *
 * مرحله یک  (مواد ۶ تا ۱۲)  ← موتور مشترک + کد پستی، تبصره ۵، نقشه، نوع ادعا، حق ارتفاق
 * مرحله دو  (مواد ۱۳ و ۱۴)  ← موتور مشترک (پیامک با هشدار تبعات ادعای واهی)؛ سازمان نقشه را ارسال می‌کند
 * مرحله سه  (مواد ۱۵ تا ۲۱) ← submitStage3
 * مرحله چهار (ماده ۲۲)      ← درج ادعا، کد رهگیری، فایل گواهی؛ حقوق دولتی ← payGovFee
 * مرحله پنج (ماده ۲۳)       ← guidance: راهنمایی ثبتی
 */
const engine = require("../engine");
const { RequestFile } = require("../../../models");
const schemas = require("../schemas/claim");
const { SERVICE_TYPES, SERVICE_LABELS, STATUS, ROLES } = require("../../../config/constants");
const { HttpError, forbidden, conflict } = require("../../../utils/httpError");

const MOCK = require("../../simulator").MODE === "mock";

const TYPE = SERVICE_TYPES.CLAIM;
const h = engine.helpers;

const DOMINANT_CLAIM_TYPES = ["ownership", "benefits_ownership", "usufruct"];

const def = {
  type: TYPE,
  claimStyle: true, // تاریخ تولد متقاضی/اصیل و تاریخ تأسیس شخص حقوقی الزامی و قابل تطبیق
  stage1Schema: schemas.stage1,

  // تبصره ماده ۱۳: در پیامک تبعات درج ادعای واهی به متقاضی هشدار داده می‌شود
  consentWarning:
    "هشدار: درج ادعای واهی مشمول تبعات قانونی موضوع تبصره ۵ ماده ۱۰ قانون الزام به ثبت رسمی معاملات اموال غیرمنقول است.",

  pickStage1: (d) => ({
    postalCode: d.postalCode,
    informedOfNote5: d.informedOfNote5,
    mapTrackingCode: d.mapTrackingCode,
    claimType: d.claimType,
    easement: d.easement || null,
  }),

  applyStage1: async (request, d) => {
    request.mapTrackingCode = d.mapTrackingCode;
  },

  async orgControl({ request, c, err }) {
    const s1 = request.stage1;
    const claimant = h.principalOf(request);

    // ماده ۶ ردیف ۶: کد پستی باید با املاک و اسکان متقاضی منطبق باشد
    const postal = await h.gateway.call("inquirePostalCode", c, {
      nationalCode: request.applicantNationalCode,
      postalCode: s1.postalCode,
    });
    if (!postal.match) err("postalCode", "باید با املاک و اسکان متقاضی منطبق باشد");

    // ماده ۶ ردیف ۸: متقاضی باید جواز دسترسی به این نقشه را در سامانه مانا داشته باشد
    // در شبیه‌سازی، هر کد رهگیری نقشه‌ای یافت می‌شود و متعلق به مدعی است (پاسخ مثبت)
    const map = await h.gateway.call("getMap", c, { trackingCode: s1.mapTrackingCode, ...(MOCK ? { mockOwner: claimant } : {}) });
    if (!map.found) {
      err(
        "mapTrackingCode",
        MOCK
          ? `نقشه‌ای با این کد رهگیری یافت نشد (حالت شبیه‌سازی: کد رهگیری آزمایشی به شکل MAP-<کد ملی متقاضی> است، مثلاً MAP-${request.applicantNationalCode}، یا کد رهگیری یک نقشه تکمیل‌شده در همین سامانه)`
          : "نقشه‌ای با این کد رهگیری یافت نشد"
      );
    } else {
      const allowed = new Set([map.ownerNationalCode, map.principalNationalCode, ...(map.accessList || [])]);
      if (!allowed.has(request.applicantNationalCode) && !allowed.has(claimant)) {
        err("mapTrackingCode", "متقاضی باید جواز دسترسی به این نقشه را در سامانه مانا داشته باشد.");
      }
    }

    // ماده ۷: حق ارتفاق
    if (s1.claimType === "easement") {
      if (s1.easement.isOfficialOwnerOfDominant) {
        // تبصره ۱: مدعی باید مالک رسمی ملک با این مشخصات ثبتی باشد
        const own = await h.gateway.call("inquireRegistryOwnership", c, {
          nationalCode: claimant,
          registry: s1.easement.registry,
        });
        if (!own.isOwner) err("easement.registry", "مدعی باید مالک رسمی ملک با این مشخصات ثبتی باشد.");
      } else {
        // تبصره ۲: کد رهگیری ادعای ملک صاحب حق باید متعلق به مدعی باشد
        const dominant = await h.gateway.call("getClaim", c, { trackingCode: s1.easement.dominantClaimTrackingCode, ...(MOCK ? { mockClaimant: claimant } : {}) });
        if (!dominant.found) {
          err("easement.dominantClaimTrackingCode", "ادعایی با این کد رهگیری یافت نشد");
        } else {
          if (dominant.claimantNationalCode !== claimant) {
            err("easement.dominantClaimTrackingCode", "این کد رهگیری باید متعلق به مدعی باشد.");
          }
          if (!DOMINANT_CLAIM_TYPES.includes(dominant.claimType)) {
            err("easement.dominantClaimTrackingCode", "کد رهگیری باید مربوط به ادعای مالکیت عین یا منافع یا حق انتفاع باشد");
          }
        }
      }
    }

    // ماده ۱۴: نقشه به همراه جدول اطلاعات توصیفی آن (پس از رضایت به متقاضی نمایش داده می‌شود)
    return { map: map.found ? map : null, claimantNationalCode: claimant };
  },

  afterConsent: async () => STATUS.STAGE3,
};

engine.register(def);

/** اطلاعاتی که در فایل گواهی درج ادعا قرار می‌گیرد */
const certificateInfo = (request) => ({
  requestNumber: request.requestNumber,
  claimType: request.stage1.claimType,
  mapTrackingCode: request.mapTrackingCode,
  claimantNationalCode: request.orgData?.claimantNationalCode,
  createdById: request.createdById,
});

async function completeClaim(request, user, t, res) {
  if (res.certificateFileId) {
    await RequestFile.update({ requestId: request.id }, { where: { id: res.certificateFileId }, transaction: t });
  }
  request.trackingCode = res.trackingCode;
  request.completedAt = new Date();
  request.orgData = { ...request.orgData, certificateFileId: res.certificateFileId || null };
  await h.setStatus(t, request, user, STATUS.COMPLETED, "completed", {
    payload: { trackingCode: res.trackingCode, certificateFileId: res.certificateFileId },
  });
}

/** مواد ۱۵ تا ۲۲: تأیید نقشه، اطلاعات ملک، مستندات و جزئیات نوع ادعا ← درج ادعا */
async function submitStage3(user, id, body) {
  return h.runWithRejection(TYPE, id, async (request, t) => {
    h.assertManage(user, request);
    h.assertStatus(request, [STATUS.STAGE3], "ارسال اطلاعات مرحله سه درج ادعا");
    const data = h.parse(schemas.stage3(request.stage1.claimType), body);
    const c = h.ctx(request, user);

    // ماده ۱۷: پیوست تصاویر مستندات ادعا
    await h.attachFiles({
      fileIds: data.documents.map((d) => d.fileId),
      kind: "claim_document",
      request,
      allowedUploaderIds: [user.id, request.createdById].filter(Boolean),
      transaction: t,
    });

    // ماده ۲۲: کنترل ملاحظات مرحله سه
    const errors = [];
    if (data.usufruct?.usufructType === "lifetime") {
      // تبصره ۱ ماده ۲۰: شخص مبنای عمری باید زنده باشد
      const basis = await h.gateway.call("inquirePerson", c, {
        nationalCode: data.usufruct.lifetime.basisNationalCode,
        birthDate: data.usufruct.lifetime.basisBirthDate,
      });
      if (!basis.isAlive) errors.push({ field: "usufruct.lifetime.basisNationalCode", message: "شخص باید زنده باشد." });
      if (basis.birthDate && basis.birthDate !== data.usufruct.lifetime.basisBirthDate) {
        errors.push({ field: "usufruct.lifetime.basisBirthDate", message: "تاریخ تولد شخص مبنای عمری با ثبت احوال مطابقت ندارد" });
      }
    }
    request.stage3 = data;
    if (errors.length) {
      request.validationErrors = errors;
      await h.addEvent(t, request, user, "org_returned_stage3", { payload: { errors } });
      await request.save({ transaction: t });
      return new h.OrgRejection(errors);
    }
    request.validationErrors = null;
    await h.addEvent(t, request, user, "stage3_submitted");

    const res = await h.gateway.call("registerClaim", c, {
      requestId: request.id,
      type: TYPE,
      mobile: request.applicantMobile,
      serviceLabel: SERVICE_LABELS[TYPE],
      claimantNationalCode: request.orgData?.claimantNationalCode,
      stage1: request.stage1,
      stage3: data,
      certificateInfo: certificateInfo(request),
    });

    if (res.registered) {
      await completeClaim(request, user, t, res);
    } else if (res.governmentFeeRequired) {
      // تبصره ماده ۲۲: درج ادعا شامل حقوق دولتی است
      request.orgData = { ...request.orgData, governmentFee: res.governmentFee };
      await h.setStatus(t, request, user, STATUS.AWAITING_GOV_FEE, "gov_fee_required", {
        payload: { governmentFee: res.governmentFee },
      });
    } else {
      throw new HttpError(422, "سازمان درج ادعا را نپذیرفت", res.errors || []);
    }
    await request.save({ transaction: t });
    return request;
  });
}

/** تبصره ماده ۲۲: اعلام واریز حقوق دولتی به خزانه توسط کارگزاری ← درج گواهی */
async function payGovFee(user, id, body) {
  const data = h.parse(schemas.govFee, body);
  return h.withLockedRequest(TYPE, id, async (request, t) => {
    h.assertManage(user, request);
    h.assertStatus(request, [STATUS.AWAITING_GOV_FEE], "اعلام واریز حقوق دولتی");
    const res = await h.gateway.call("confirmGovernmentFee", h.ctx(request, user), {
      requestId: request.id,
      reference: data.reference,
      amount: request.orgData?.governmentFee,
      mobile: request.applicantMobile,
      serviceLabel: SERVICE_LABELS[TYPE],
      certificateInfo: certificateInfo(request),
    });
    if (!res.registered) throw new HttpError(422, "سازمان واریز حقوق دولتی را تأیید نکرد", res.errors || []);
    request.orgData = {
      ...request.orgData,
      governmentFeePayment: { reference: data.reference, at: new Date() },
    };
    await completeClaim(request, user, t, res);
    await request.save({ transaction: t });
    return request;
  });
}

/** ماده ۲۳: راهنمایی ثبتی (انتخاب نوع اقدام قانونی، فرآیند و مدارک لازم) */
async function guidance(user, id, body) {
  const data = h.parse(schemas.guidance, body);
  return h.withLockedRequest(TYPE, id, async (request, t) => {
    if (!h.isStaff(user) && user.role !== ROLES.LEGAL_EXPERT) {
      throw forbidden("راهنمایی ثبتی توسط کارگزاری یا کارشناس ثبتی و حقوقی ارائه می‌شود");
    }
    h.assertStatus(request, [STATUS.COMPLETED], "ارائه راهنمایی ثبتی");
    if (request.guidance) throw conflict("راهنمایی ثبتی برای این درخواست قبلاً ثبت شده است");
    if (data.providedBy === "expert") {
      const nc = data.expertNationalCode || (user.role === ROLES.LEGAL_EXPERT ? user.nationalCode : null);
      if (!nc) throw new HttpError(400, "کد ملی کارشناس ثبتی و حقوقی الزامی است");
      await h.resolveLicensedUser({ nationalCode: nc, kind: "legal", request, user, field: "expertNationalCode" });
      data.expertNationalCode = nc;
    }
    request.guidance = { ...data, providedAt: new Date(), providedById: user.id };
    await h.addEvent(t, request, user, "guidance_provided", { payload: { fee: data.fee } });
    await request.save({ transaction: t });
    return request;
  });
}

module.exports = { TYPE, submitStage3, payGovFee, guidance };
