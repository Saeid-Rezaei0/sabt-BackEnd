/**
 * خدمت «درج گواهی اقدام موضوع ماده (۱۰) قانون الزام به ثبت رسمی معاملات اموال غیرمنقول»
 *
 * مرحله یک  (مواد ۶ تا ۱۲)  ← موتور مشترک + بخش اختصاصی ادعا/متوفی
 * مرحله دو  (مواد ۱۳ و ۱۴)  ← موتور مشترک؛ سازمان اطلاعات ادعا را ارسال می‌کند
 * مرحله سه  (مواد ۱۵ و ۱۶)  ← submitStage3
 * مرحله چهار (ماده ۱۷)      ← درج و صدور کد رهگیری
 */
const engine = require("../engine");
const schemas = require("../schemas/actionCertificate");
const { SERVICE_TYPES, SERVICE_LABELS, STATUS, RULES } = require("../../../config/constants");
const { addMonths, addYears } = require("../../../utils/validators");
const { HttpError } = require("../../../utils/httpError");

const MOCK = require("../../simulator").MODE === "mock";

const TYPE = SERVICE_TYPES.ACTION_CERTIFICATE;
const h = engine.helpers;

/** مبدأ محاسبه مهلت دو ساله (ملاحظه ۱ ماده ۶) */
function claimBaseDate(claim) {
  if (claim.registeredInTestVersion && RULES.CLAIM_SYSTEM_LAUNCH_DATE) {
    return new Date(RULES.CLAIM_SYSTEM_LAUNCH_DATE);
  }
  return new Date(claim.registeredAt);
}

const def = {
  type: TYPE,
  claimStyle: false,
  stage1Schema: schemas.stage1,

  pickStage1: (d) => ({
    isClaimantDeceased: d.isClaimantDeceased,
    claimTrackingCode: d.claimTrackingCode,
    deceased: d.deceased || null,
  }),

  applyStage1: async (request, d) => {
    request.claimTrackingCode = d.claimTrackingCode;
  },

  /** ملاحظات اختصاصی گواهی اقدام (ماده ۶ ردیف ۶ و ماده ۷) */
  async orgControl({ request, c, err }) {
    const s1 = request.stage1;
    // ملاحظه ۲: ادعا متعلق به متقاضی یا شخصی که متقاضی نماینده قانونی وی است (یا متوفی)
    const expectedClaimant = s1.isClaimantDeceased ? s1.deceased.nationalCode : h.principalOf(request);
    // در شبیه‌سازی، هر کد رهگیری ادعایی یافت می‌شود و متعلق به همین مدعی است (پاسخ مثبت)
    const claim = await h.gateway.call("getClaim", c, { trackingCode: s1.claimTrackingCode, ...(MOCK ? { mockClaimant: expectedClaimant } : {}) });
    if (!claim.found) {
      err("claimTrackingCode", "ادعایی با این کد رهگیری یافت نشد");
      return {};
    }

    if (claim.claimantNationalCode !== expectedClaimant) {
      err(
        "claimTrackingCode",
        s1.isClaimantDeceased
          ? "باید ادعای درج شده متعلق به متقاضی یا شخصی که متقاضی نماینده قانونی وی است، باشد."
          : "باید ادعای درج شده متعلق به متقاضی یا شخصی که متقاضی نماینده قانونی وی است، باشد.",
      );
    }

    const now = new Date();
    const claimDeadline = addYears(claimBaseDate(claim), RULES.CLAIM_VALIDITY_YEARS);

    if (s1.isClaimantDeceased) {
      const deceased = await h.gateway.call("inquirePerson", c, { nationalCode: s1.deceased.nationalCode, ...(MOCK ? { mockDeceased: true } : {}) });
      if (deceased.isAlive) err("deceased.nationalCode", "طبق استعلام ثبت احوال، شخص اعلام‌شده فوت نکرده است");

      // ماده ۷ ردیف ۱: متقاضی (یا اصیلِ متقاضی) بر اساس گواهی انحصار وراثت یکی از وراث باشد
      const heirs = await h.gateway.call("inquireHeirs", c, {
        deceasedNationalCode: s1.deceased.nationalCode,
        heirNationalCode: h.principalOf(request),
      });
      if (!heirs.isHeir) {
        err("deceased.nationalCode", "متقاضی باید بر اساس گواهی انحصار وراثت (که از سازمان ثبت احوال استعلام می‌شود) یکی از وراث متوفی یا نماینده قانونی یکی از وراث باشد");
      }

      // ماده ۷ ردیف ۲: حداکثر پنج ماه از فوت یا سقف مهلت اقدام متوفی (هر کدام بیشتر)
      const deathDeadline = addMonths(s1.deceased.deathDate, RULES.DECEASED_DEADLINE_MONTHS);
      const deadline = deathDeadline > claimDeadline ? deathDeadline : claimDeadline;
      if (now > deadline) {
        err("deceased.deathDate", "در صورتی که مدعی فوت شده باشد، مهلت درج گواهی اقدام حداکثر پنج ماه از زمان فوت یا در سقف مهلت اقدام متوفی (هر کدام بیشتر باشد)، است.");
      }
    } else if (now > claimDeadline) {
      // ملاحظه ۱ ماده ۶
      err("claimTrackingCode", "نباید از تاریخ درج ادعا در سامانه بیش از دو سال گذشته باشد. در صورتی که متقاضی در نسخه آزمایشی سامانه درج ادعا کرده باشد مبدا زمانی دو سال از زمان راه‌اندازی رسمی، محاسبه خواهد شد.");
    }

    // ماده ۱۴: اطلاعات ادعای مرتبط با کد رهگیری (پس از رضایت به متقاضی نمایش داده می‌شود)
    return { claim };
  },

  afterConsent: async () => STATUS.STAGE3,
};

engine.register(def);

/** مواد ۱۵ تا ۱۷: ارسال اطلاعات گواهی اقدام و درج در سامانه ماده ۱۰ */
async function submitStage3(user, id, body) {
  const data = h.parse(schemas.stage3, body);
  return h.withLockedRequest(TYPE, id, async (request, t) => {
    h.assertManage(user, request);
    h.assertStatus(request, [STATUS.STAGE3], "ارسال اطلاعات گواهی اقدام");

    await h.attachFiles({
      fileIds: [data.certificateFileId],
      kind: "action_certificate",
      request,
      allowedUploaderIds: [user.id, request.createdById].filter(Boolean),
      transaction: t,
    });
    request.stage3 = data;
    await h.addEvent(t, request, user, "stage3_submitted");

    const res = await h.gateway.call("registerActionCertificate", h.ctx(request, user), {
      requestId: request.id,
      type: TYPE,
      mobile: request.applicantMobile,
      serviceLabel: SERVICE_LABELS[TYPE],
      claimTrackingCode: request.claimTrackingCode,
      stage1: request.stage1,
      stage3: data,
    });
    if (!res.registered) throw new HttpError(422, "سازمان درج گواهی اقدام را نپذیرفت", res.errors || []);

    request.trackingCode = res.trackingCode;
    request.completedAt = new Date();
    await h.setStatus(t, request, user, STATUS.COMPLETED, "completed", { payload: { trackingCode: res.trackingCode } });
    await request.save({ transaction: t });
    return request;
  });
}

module.exports = { TYPE, submitStage3 };
