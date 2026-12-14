/**
 * داده‌های اولیه (اطلاعات پایه اسناد الزامات)
 * مشاهده: همه کاربران واردشده · ویرایش: مدیر سامانه و کارمند کارگزاری
 */
const express = require("express");
const auth = require("../middleware/auth");
const requireRole = require("../middleware/requireRole");
const { ROLES } = require("../config/constants");
const baseInfo = require("../services/baseInfo");

const router = express.Router();
router.use(auth);
const editorRoles = requireRole(ROLES.ADMIN, ROLES.OPERATOR);

router.get("/", async (req, res) => {
  const categories = await baseInfo.listAll({ includeInactive: [ROLES.ADMIN, ROLES.OPERATOR].includes(req.user.role) });
  res.json({ success: true, categories });
});

router.post("/items", editorRoles, async (req, res) => {
  const item = await baseInfo.addItem(req.body);
  res.status(201).json({ success: true, message: `گزینه «${item.label}» به اطلاعات پایه اضافه شد`, item });
});

router.put("/items/:id", editorRoles, async (req, res) => {
  const item = await baseInfo.updateItem(req.params.id, req.body);
  res.json({ success: true, message: `گزینه «${item.label}» ذخیره شد`, item });
});

router.delete("/items/:id", editorRoles, async (req, res) => {
  const { restorable } = await baseInfo.removeItem(req.params.id);
  res.json({
    success: true,
    message: restorable ? "گزینه از فهرست حذف شد (گزینه پیش‌فرض سند است و از بخش «حذف‌شده‌ها» قابل بازگردانی است)" : "گزینه حذف شد",
  });
});

module.exports = router;
