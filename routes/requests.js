/**
 * API سه خدمت کارگزاری:
 *   /api/maps                  تهیه نقشه ثبتی
 *   /api/claims                درج ادعا موضوع ماده ۱۰ قانون
 *   /api/action-certificates   درج گواهی اقدام موضوع ماده ۱۰ قانون
 *
 * مسیرهای مشترک هر سه خدمت با buildRouter ساخته می‌شوند و مسیرهای اختصاصی جداگانه اضافه می‌شوند.
 */
const express = require("express");

const auth = require("../middleware/auth");
const requireRole = require("../middleware/requireRole");
const { engine, map, claim, actionCertificate } = require("../services/requests");
const { ROLES } = require("../config/constants");

const ALL = Object.values(ROLES);
const MANAGERS = [ROLES.ADMIN, ROLES.OPERATOR, ROLES.APPLICANT];

const { limiter } = require("../middleware/rateLimit");

// رمز یکبارمصرف رضایت: حداکثر ۵ تلاش در ۵ دقیقه برای هر درخواست (جلوگیری از حدس رمز)
const consentVerifyLimit = (type) =>
  limiter({
    name: `consent-verify-${type}`,
    windowSec: 300,
    max: 5,
    key: (req) => req.params.id,
    message: "تعداد تلاش برای ورود رمز رضایت بیش از حد مجاز است؛ ۵ دقیقه بعد رمز جدید درخواست کنید",
  });
// ارسال مجدد پیامک رضایت: حداکثر ۳ بار در ۱۰ دقیقه برای هر درخواست
const consentResendLimit = (type) =>
  limiter({ name: `consent-resend-${type}`, windowSec: 600, max: 3, key: (req) => req.params.id });

const send = (res, request, extra = {}, status = 200) =>
  res.status(status).json({ success: true, request: engine.serialize(request), ...extra });

/** پاسخ عملیات‌هایی که { request, next, ... } برمی‌گردانند */
const sendResult = (res, result, extra = {}) => {
  if (result && result.request) {
    const { request, ...rest } = result;
    return send(res, request, { ...rest, ...extra });
  }
  return send(res, result, extra);
};

function buildRouter(type) {
  const router = express.Router();
  router.use(auth);

  // اطلاعات پایه (فهرست گزینه‌ها)
  router.get("/base-info", async (req, res) => res.json({ success: true, ...(await engine.baseInfo(type)) }));

  // فهرست و جزئیات
  router.get("/", requireRole(...ALL), async (req, res) => {
    res.json({ success: true, ...(await engine.list(type, req.user, req.query)) });
  });
  router.get("/:id", requireRole(...ALL), async (req, res) => {
    send(res, await engine.getById(type, req.user, req.params.id));
  });

  // مرحله یک
  const OUTCOME_MESSAGES = {
    expert_review: "درخواست ثبت شد و برای احراز نمایندگی به کارشناس امور ثبتی و حقوقی ارجاع شد (ماده ۱۲)",
    consent: "درخواست ثبت و به سازمان ارسال شد. ملاحظات رعایت شده است؛ پیامک رضایت و رمز یکبارمصرف برای متقاضی ارسال شد",
    returned: "درخواست ثبت شد اما سازمان آن را به دلیل عدم رعایت ملاحظات بازگشت داد",
  };
  /** ?submit=1 : ثبت/ویرایش و ارسال یکجا به سازمان و برگرداندن نتیجه در همان پاسخ */
  async function respondWithSend(req, res, request, status) {
    if (!["1", "true"].includes(String(req.query.submit))) {
      return send(res, request, { duplicate: request.duplicate || undefined, message: request.duplicate ? "این درخواست قبلاً ثبت شده است" : "درخواست ذخیره شد" }, status);
    }
    const r = await engine.sendToOrg(type, req.user, request.id, {
      paymentConfirmed: req.body?.payment?.confirmed === true,
      paymentReference: req.body?.payment?.reference,
    });
    const fresh = await engine.getById(type, req.user, request.id);
    return send(res, fresh, {
      outcome: r.outcome,
      orgErrors: r.orgErrors,
      simulationRules: r.simulationRules?.length ? r.simulationRules : undefined,
      devOtp: r.devOtp,
      duplicate: request.duplicate || undefined,
      message: r.message && r.outcome !== "returned" ? r.message : OUTCOME_MESSAGES[r.outcome] || "درخواست ثبت شد",
    }, status);
  }
  router.post("/", requireRole(...MANAGERS), async (req, res) => {
    const request = await engine.create(type, req.user, req.body, { clientKey: req.get("Idempotency-Key") });
    await respondWithSend(req, res, request, request.duplicate ? 200 : 201);
  });
  router.put("/:id", requireRole(...MANAGERS), async (req, res) => {
    const request = await engine.updateStage1(type, req.user, req.params.id, req.body);
    await respondWithSend(req, res, request, 200);
  });

  // ماده ۱۱: پرداخت
  router.post("/:id/pay", requireRole(...MANAGERS), async (req, res) => {
    sendResult(res, await engine.pay(type, req.user, req.params.id, req.body));
  });

  // ارسال به کارشناس / سازمان (مرحله دو)
  router.post("/:id/submit", requireRole(...MANAGERS), async (req, res) => {
    const { request, next, consent } = await engine.submit(type, req.user, req.params.id);
    send(res, request, {
      next,
      message:
        next === "expert_review"
          ? "درخواست برای احراز نمایندگی به کارشناس امور ثبتی و حقوقی ارجاع شد"
          : "ملاحظات رعایت شده است. پیامک رضایت و رمز یکبارمصرف برای متقاضی ارسال شد",
      devOtp: consent?.devOtp,
    });
  });

  // ماده ۱۲: نظر کارشناس امور ثبتی و حقوقی
  router.post("/:id/expert-review", requireRole(ROLES.LEGAL_EXPERT, ROLES.ADMIN), async (req, res) => {
    send(res, await engine.submitExpertReview(type, req.user, req.params.id, req.body));
  });

  // رضایت متقاضی
  router.post("/:id/consent/resend", requireRole(...MANAGERS), consentResendLimit(type), async (req, res) => {
    const { request, consent } = await engine.resendConsent(type, req.user, req.params.id);
    send(res, request, { devOtp: consent.devOtp });
  });
  router.post("/:id/consent/verify", requireRole(...MANAGERS), consentVerifyLimit(type), async (req, res) => {
    send(res, await engine.verifyConsent(type, req.user, req.params.id, req.body), {
      message: "رضایت متقاضی تأیید شد و سازمان اجازه ادامه فرایند را صادر کرد",
    });
  });

  // لغو و عودت وجه
  router.post("/:id/cancel", requireRole(...MANAGERS), async (req, res) => {
    send(res, await engine.cancel(type, req.user, req.params.id, req.body));
  });

  return router;
}

// ==================== تهیه نقشه ثبتی ====================
const maps = buildRouter(map.TYPE);
maps.post("/:id/survey/check-in", requireRole(ROLES.SURVEYOR, ROLES.ADMIN), async (req, res) => {
  send(res, await map.checkIn(req.user, req.params.id, req.body), { message: "حضور نقشه‌بردار در محل احراز شد" });
});
maps.post("/:id/survey", requireRole(ROLES.SURVEYOR, ROLES.ADMIN), async (req, res) => {
  send(res, await map.submitSurvey(req.user, req.params.id, req.body), {
    message: "نقشه و اطلاعات توصیفی ثبت شد و برای تأیید متقاضی آماده است",
  });
});
maps.post("/:id/applicant-approval", requireRole(...MANAGERS), async (req, res) => {
  sendResult(res, await map.applicantApproval(req.user, req.params.id, req.body));
});
maps.post("/:id/final-cost", requireRole(ROLES.OPERATOR, ROLES.ADMIN), async (req, res) => {
  send(res, await map.setFinalCost(req.user, req.params.id, req.body));
});
maps.post("/:id/finalize", requireRole(...MANAGERS), async (req, res) => {
  send(res, await map.finalize(req.user, req.params.id), { message: "کد رهگیری نقشه صادر شد" });
});

// ==================== درج ادعا ====================
const claims = buildRouter(claim.TYPE);
claims.post("/:id/stage3", requireRole(...MANAGERS), async (req, res) => {
  send(res, await claim.submitStage3(req.user, req.params.id, req.body));
});
claims.post("/:id/gov-fee", requireRole(...MANAGERS), async (req, res) => {
  send(res, await claim.payGovFee(req.user, req.params.id, req.body), { message: "ادعا در سامانه ماده ۱۰ درج شد" });
});
claims.post("/:id/guidance", requireRole(ROLES.OPERATOR, ROLES.ADMIN, ROLES.LEGAL_EXPERT), async (req, res) => {
  send(res, await claim.guidance(req.user, req.params.id, req.body), { message: "راهنمایی ثبتی ثبت شد" });
});

// ==================== درج گواهی اقدام ====================
const actionCertificates = buildRouter(actionCertificate.TYPE);
actionCertificates.post("/:id/certificate", requireRole(...MANAGERS), async (req, res) => {
  send(res, await actionCertificate.submitStage3(req.user, req.params.id, req.body), {
    message: "گواهی اقدام در سامانه موضوع ماده ۱۰ قانون درج شد",
  });
});

module.exports = { maps, claims, actionCertificates };
