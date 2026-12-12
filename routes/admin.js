const express = require("express");
const { z } = require("zod");

const auth = require("../middleware/auth");
const requireRole = require("../middleware/requireRole");
const users = require("../controllers/userController");
const { ServiceTariff } = require("../models");
const { ROLES, SERVICE_LABELS } = require("../config/constants");
const { badRequest, notFound } = require("../utils/httpError");

const router = express.Router();
router.use(auth, requireRole(ROLES.ADMIN));

// ========== مدیریت کاربران ==========
router.get("/roles", users.roles);
router.get("/users", users.list);
router.post("/users", users.create);
router.get("/users/:id", users.get);
router.patch("/users/:id", users.update);
router.patch("/users/:id/status", users.setStatus);
router.post("/users/:id/reset-password", users.resetPassword);
router.delete("/users/:id", users.remove);
router.post("/users/:id/erase", users.erase); // حق فراموش شدن (حذف دائمی اطلاعات شخصی)

// ========== تعرفه خدمات (ماده ۱۱) ==========
const tariffSchema = z.object({
  orgMaxAmount: z.coerce.number().int().min(0).optional(),
  amount: z.coerce.number().int().min(0).optional(),
  expertReviewFee: z.coerce.number().int().min(0).optional(),
  description: z.string().max(1000).optional().nullable(),
  isActive: z.boolean().optional(),
});

router.get("/tariffs", async (req, res) => {
  const items = await ServiceTariff.findAll({ order: [["id", "ASC"]] });
  res.json({
    success: true,
    items: items.map((t) => ({ ...t.toJSON(), serviceLabel: SERVICE_LABELS[t.serviceType] })),
  });
});

router.patch("/tariffs/:serviceType", async (req, res) => {
  const tariff = await ServiceTariff.findOne({ where: { serviceType: req.params.serviceType } });
  if (!tariff) throw notFound("تعرفه یافت نشد");
  const r = tariffSchema.safeParse(req.body || {});
  if (!r.success) {
    throw badRequest("اطلاعات نامعتبر", r.error.issues.map((i) => ({ field: i.path.join("."), message: i.message })));
  }
  const before = { orgMaxAmount: tariff.orgMaxAmount, amount: tariff.amount, expertReviewFee: tariff.expertReviewFee };
  await tariff.update(r.data);
  require("../services/securityLog").record("admin.tariff.updated", {
    req,
    details: { serviceType: tariff.serviceType, before, after: r.data },
  });
  res.json({ success: true, tariff });
});

module.exports = router;
