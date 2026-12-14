/**
 * شبیه‌ساز سازمان ثبت: تعریف سناریوهای منفی استعلام‌ها (فقط مدیر، فقط حالت mock)
 */
const express = require("express");
const auth = require("../middleware/auth");
const requireRole = require("../middleware/requireRole");
const { ROLES } = require("../config/constants");
const sim = require("../services/simulator");

const router = express.Router();
router.use(auth);

// راهنما برای همه نقش‌های کاری قابل مشاهده است
router.get("/", requireRole(ROLES.ADMIN, ROLES.OPERATOR, ROLES.LEGAL_EXPERT, ROLES.SURVEYOR), async (req, res) => {
  res.json({ success: true, ...(await sim.overview()) });
});

router.post("/rules", requireRole(ROLES.ADMIN), async (req, res) => {
  const rule = await sim.addRule(req.body, req.user.id);
  res.status(201).json({ success: true, message: "سناریوی شبیه‌سازی ثبت شد", rule });
});

// یک کد ملی → همه سناریوهای کد ملی (یا سناریوهای انتخاب‌شده)
router.post("/rules/bulk", requireRole(ROLES.ADMIN), async (req, res) => {
  const r = await sim.addToKinds(req.body, req.user.id);
  const fa = (n) => new Intl.NumberFormat("fa-IR").format(n);
  const message = r.added.length
    ? `کد ملی ${r.value} به ${fa(r.added.length)} سناریو اضافه شد${r.skipped.length ? ` (${fa(r.skipped.length)} سناریو از قبل این کد را داشت)` : ""}`
    : `کد ملی ${r.value} از قبل در همه سناریوهای انتخاب‌شده ثبت شده است`;
  res.status(r.added.length ? 201 : 200).json({ success: true, message, ...r });
});

// حذف یک مقدار (کد ملی / موبایل / کد پستی) از همه سناریوها → پاسخ سازمان برای آن دوباره مثبت می‌شود
router.post("/rules/bulk-remove", requireRole(ROLES.ADMIN), async (req, res) => {
  const removed = await sim.removeValue(req.body?.value);
  const fa = (n) => new Intl.NumberFormat("fa-IR").format(n);
  res.json({
    success: true,
    removed,
    message: removed ? `${fa(removed)} سناریو حذف شد؛ پاسخ سازمان برای این مقدار از این پس مثبت است` : "این مقدار در هیچ سناریویی ثبت نشده بود",
  });
});

router.delete("/rules/:id", requireRole(ROLES.ADMIN), async (req, res) => {
  await sim.removeRule(req.params.id);
  res.json({ success: true, message: "سناریوی شبیه‌سازی حذف شد" });
});

module.exports = router;
