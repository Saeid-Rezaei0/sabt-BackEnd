/**
 * خدمت «تهیه نقشه ثبتی»
 *
 * مرحله یک  (مواد ۶ تا ۱۳)  ← موتور مشترک + اطلاعات مکانی/ملک، دسترسی اشخاص دیگر، نقشه‌بردار
 * مرحله دو  (مواد ۱۴ و ۱۵)  ← موتور مشترک
 * مرحله سه  (مواد ۱۶ تا ۱۸) ← checkIn، submitSurvey، applicantApproval، setFinalCost
 * مرحله چهار (ماده ۱۹)      ← finalize: کنترل سازمان، کد رهگیری، اعطای دسترسی
 */
const engine = require("../engine");
const schemas = require("../schemas/map");
const { SERVICE_TYPES, SERVICE_LABELS, STATUS, RULES, ROLES } = require("../../../config/constants");
const { distanceMeters } = require("../../../utils/validators");
const { HttpError, forbidden, badRequest } = require("../../../utils/httpError");

const TYPE = SERVICE_TYPES.MAP;
const h = engine.helpers;
const SURVEY_STATUSES = [STATUS.SURVEYING, STATUS.AWAITING_APPLICANT_APPROVAL];

const round = (n) => Math.round(n);

const def = {
  type: TYPE,
  claimStyle: false,
  stage1Schema: schemas.stage1,

  pickStage1: (d) => ({
    province: d.province,
    county: d.county,
    city: d.city,
    location: d.location,
    address: d.address,
    postalCode: d.postalCode || null,
    propertyType: d.propertyType,
    approximateArea: d.approximateArea,
    usage: d.usage,
    ownershipType: d.ownershipType,
    hasBuildings: d.hasBuildings,
    annexCount: d.annexCount,
    grantAccess: d.grantAccess,
    accessList: d.accessList,
    surveyorNationalCode: d.surveyorNationalCode,
  }),

  // ماده ۱۳: تخصیص کارشناس نقشه‌بردار
  async applyStage1(request, d, user) {
    const surveyor = await h.resolveLicensedUser({
      nationalCode: d.surveyorNationalCode,
      kind: "surveyor",
      request,
      user,
      field: "surveyorNationalCode",
    });
    request.surveyorUserId = surveyor?.id || null;
  },

  async orgControl({ request, c, err }) {
    const lic = await h.gateway.call("inquireExpertLicense", c, {
      nationalCode: request.stage1.surveyorNationalCode,
      kind: "surveyor",
    });
    if (!lic.licensed) err("surveyorNationalCode", "کارشناس باید از افراد مجاز برای کارشناسی موضوع ماده ۵ دستورالعمل باشد و باید کد ملی وی در سامانه مانا ثبت شده باشد.");
    else if (!lic.registeredInMana) err("surveyorNationalCode", "کارشناس باید از افراد مجاز برای کارشناسی موضوع ماده ۵ دستورالعمل باشد و باید کد ملی وی در سامانه مانا ثبت شده باشد.");
    return {};
  },

  // ماده ۱۵: صدور اجازه ادامه فرایند ← مرحله سه: نقشه‌برداری
  async afterConsent(request) {
    request.survey = { presence: null, photos: [], mapFileId: null, descriptiveInfo: null, applicantApproval: null };
    return STATUS.SURVEYING;
  },
};

engine.register(def);

function assertSurveyor(user, request) {
  if (user.role === ROLES.ADMIN) return;
  if (!(user.role === ROLES.SURVEYOR && request.surveyorUserId === user.id)) {
    throw forbidden("فقط کارشناس نقشه‌بردار تخصیص‌یافته به این درخواست مجاز است");
  }
}

/** تبصره ماده ۱۶: نقشه‌بردار شخصاً در محل حضور یابد و کارگزار این امر را احراز کند (با موقعیت GPS) */
async function checkIn(user, id, body) {
  const data = h.parse(schemas.checkIn, body);
  return h.runWithRejection(TYPE, id, async (request, t) => {
    assertSurveyor(user, request);
    h.assertStatus(request, [STATUS.SURVEYING], "ثبت حضور نقشه‌بردار");
    const distance = round(distanceMeters(request.stage1.location, data.location));
    const ok = distance <= RULES.SURVEY_MAX_DISTANCE_M;
    await h.addEvent(t, request, user, ok ? "surveyor_checked_in" : "surveyor_check_in_failed", {
      payload: { location: data.location, distance },
    });
    if (!ok) {
      return new h.OrgRejection(
        [{ field: "location", message: `فاصله شما از ملک ${distance} متر است (حداکثر مجاز ${RULES.SURVEY_MAX_DISTANCE_M} متر)` }],
        "حضور نقشه‌بردار در محل ملک احراز نشد",
      );
    }
    request.survey = {
      ...request.survey,
      presence: { verifiedAt: new Date(), location: data.location, distance, surveyorId: user.id },
    };
    await request.save({ transaction: t });
    return request;
  });
}

/**
 * ماده ۱۷: چهار عکس از چهار نقطه در اضلاع مختلف ملک (با موقعیت جغرافیایی منطبق با ملک)،
 * نقشه و اطلاعات توصیفی آن ← نمایش به متقاضی برای تأیید
 */
async function submitSurvey(user, id, body) {
  const data = h.parse(schemas.survey, body);
  return h.runWithRejection(TYPE, id, async (request, t) => {
    assertSurveyor(user, request);
    h.assertStatus(request, [STATUS.SURVEYING], "ثبت نتیجه نقشه‌برداری");
    if (!request.survey?.presence) {
      throw new HttpError(409, "ابتدا حضور نقشه‌بردار در محل ملک باید احراز شود (survey/check-in)");
    }
    const uploaders = [user.id, request.surveyorUserId].filter(Boolean);
    const photos = await h.attachFiles({
      fileIds: data.photoFileIds,
      kind: "survey_photo",
      request,
      allowedUploaderIds: uploaders,
      transaction: t,
    });
    await h.attachFiles({ fileIds: [data.mapFileId], kind: "map_file", request, allowedUploaderIds: uploaders, transaction: t });

    const errors = [];
    const photoInfo = photos.map((p) => {
      const loc = { lat: p.metadata?.lat, lng: p.metadata?.lng };
      const distance = round(distanceMeters(request.stage1.location, loc));
      if (!(distance <= RULES.SURVEY_MAX_DISTANCE_M)) {
        errors.push({
          field: "photoFileIds",
          message: `موقعیت جغرافیایی عکس ${p.id} با موقعیت ملک مطابقت ندارد (فاصله ${distance} متر)`,
        });
      }
      return { fileId: p.id, ...loc, geoSource: p.metadata?.geoSource, distance };
    });
    if (errors.length) throw badRequest("عکس‌ها با موقعیت جغرافیایی ملک مورد تقاضا مطابقت ندارند", errors);

    request.survey = {
      ...request.survey,
      photos: photoInfo,
      mapFileId: data.mapFileId,
      descriptiveInfo: data.descriptiveInfo,
      submittedAt: new Date(),
      applicantApproval: null,
    };
    await h.setStatus(t, request, user, STATUS.AWAITING_APPLICANT_APPROVAL, "survey_submitted");
    await request.save({ transaction: t });
    return request;
  });
}

/** ماده ۱۹: کنترل سازمان و صدور کد رهگیری نقشه (روی درخواست قفل‌شده) */
async function finalizeLocked(request, user, t) {
  if (h.dueAmount(request) > 0) {
    throw new HttpError(402, `ابتدا مابه‌التفاوت هزینه (${h.dueAmount(request)} ریال) پرداخت شود (ماده ۱۸)`);
  }
  const s = request.survey || {};
  const errors = [];
  if (!s.presence) errors.push({ field: "survey.presence", message: "حضور نقشه‌بردار در محل احراز نشده است" });
  if ((s.photos || []).length !== RULES.SURVEY_PHOTO_COUNT) {
    errors.push({ field: "survey.photos", message: "چهار عکس از اضلاع ملک الزامی است" });
  }
  if ((s.photos || []).some((p) => !(p.distance <= RULES.SURVEY_MAX_DISTANCE_M))) {
    errors.push({ field: "survey.photos", message: "موقعیت جغرافیایی عکس‌ها باید با موقعیت جغرافیایی ملک مورد تقاضا مطابقت داشته باشد." });
  }
  if (!s.mapFileId || !s.descriptiveInfo) {
    errors.push({ field: "survey.mapFileId", message: "نقشه و اطلاعات توصیفی آن الزامی است" });
  }
  if (!s.applicantApproval?.approved) {
    errors.push({ field: "survey.applicantApproval", message: "تا زمانی که نقشه مورد تایید متقاضی نباشد، ادامه فرآیند انجام نخواهد شد." });
  }
  if (errors.length) {
    request.validationErrors = errors;
    await h.setStatus(t, request, user, STATUS.SURVEYING, "org_returned", { payload: { errors } });
    await request.save({ transaction: t });
    return new h.OrgRejection(errors);
  }

  const c = h.ctx(request, user);
  const res = await h.gateway.call("registerMap", c, {
    requestId: request.id,
    type: TYPE,
    mobile: request.applicantMobile,
    serviceLabel: SERVICE_LABELS[TYPE],
    stage1: request.stage1,
    survey: s,
  });
  if (!res.registered) throw new HttpError(422, "سازمان نقشه را نپذیرفت", res.errors || []);

  // اجازه استفاده دیگر اشخاص مورد تقاضای متقاضی (موضوع ماده ۷) از نقشه
  if (request.stage1.accessList?.length) {
    await h.gateway.call("grantMapAccess", c, { trackingCode: res.trackingCode, accessList: request.stage1.accessList });
  }

  request.validationErrors = null;
  request.trackingCode = res.trackingCode;
  request.completedAt = new Date();
  await h.setStatus(t, request, user, STATUS.COMPLETED, "completed", { payload: { trackingCode: res.trackingCode } });
  await request.save({ transaction: t });
  return request;
}

/** ماده ۱۷ ردیف ۶: آیا نقشه مورد تأیید متقاضی است؟ تا تأیید نشود، ادامه فرایند انجام نمی‌شود */
async function applicantApproval(user, id, body) {
  const data = h.parse(schemas.applicantApproval, body);
  return h.runWithRejection(TYPE, id, async (request, t) => {
    h.assertManage(user, request);
    h.assertStatus(request, [STATUS.AWAITING_APPLICANT_APPROVAL], "تأیید نقشه");
    request.survey = {
      ...request.survey,
      applicantApproval: { approved: data.approved, notes: data.notes || null, at: new Date(), byUserId: user.id },
    };
    if (!data.approved) {
      // بازگشت به نقشه‌بردار برای اصلاح
      await h.setStatus(t, request, user, STATUS.SURVEYING, "map_rejected_by_applicant", { note: data.notes });
      await request.save({ transaction: t });
      return { request, next: "surveying" };
    }
    await h.addEvent(t, request, user, "map_approved_by_applicant", { note: data.notes });
    if (h.dueAmount(request) > 0) {
      await request.save({ transaction: t });
      return { request, next: "pay" };
    }
    const result = await finalizeLocked(request, user, t);
    if (result instanceof h.OrgRejection) return result;
    return { request: result, next: "completed" };
  });
}

/** ماده ۱۸: هزینه نهایی تهیه نقشه؛ کمتر ← عودت اختلاف، بیشتر ← دریافت اختلاف از متقاضی */
async function setFinalCost(user, id, body) {
  const data = h.parse(schemas.finalCost, body);
  return h.withLockedRequest(TYPE, id, async (request, t) => {
    if (!h.isStaff(user)) throw forbidden("فقط کارگزاری می‌تواند هزینه نهایی را تعیین کند");
    h.assertStatus(request, SURVEY_STATUSES, "تعیین هزینه نهایی");
    const previous = Number(request.feeAmount);
    request.feeAmount = data.finalAmount;
    request.survey = {
      ...request.survey,
      finalCost: { previousAmount: previous, finalAmount: data.finalAmount, reason: data.reason || null, at: new Date() },
    };
    await h.addEvent(t, request, user, "final_cost_set", {
      payload: { previous, final: data.finalAmount },
      note: data.reason,
    });
    const excess = h.net(request) - h.totalCharges(request);
    if (excess > 0) await h.refund(t, request, user, "عودت اختلاف هزینه نهایی تهیه نقشه (ماده ۱۸)", excess);
    await request.save({ transaction: t });
    return request;
  });
}

/** ارسال به سازمان پس از تأیید متقاضی (مثلاً بعد از پرداخت مابه‌التفاوت) */
async function finalize(user, id) {
  return h.runWithRejection(TYPE, id, async (request, t) => {
    h.assertManage(user, request);
    h.assertStatus(request, [STATUS.AWAITING_APPLICANT_APPROVAL], "ارسال نقشه به سازمان");
    return finalizeLocked(request, user, t);
  });
}

module.exports = { TYPE, checkIn, submitSurvey, applicantApproval, setFinalCost, finalize };
