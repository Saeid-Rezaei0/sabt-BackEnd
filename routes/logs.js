/**
 * ماده ۴: دسترسی برخط سازمان به Log های درگاه خدمات کارگزاری
 * نقش‌های مجاز: org_auditor (ناظر سازمان ثبت) و admin
 */
const express = require("express");
const { Op } = require("sequelize");

const auth = require("../middleware/auth");
const requireRole = require("../middleware/requireRole");
const { ExchangeLog, RequestEvent } = require("../models");
const { ROLES } = require("../config/constants");

const router = express.Router();
router.use(auth, requireRole(ROLES.ORG_AUDITOR, ROLES.ADMIN));

function paging(q) {
  const page = Math.max(1, parseInt(q.page) || 1);
  const pageSize = Math.min(200, Math.max(1, parseInt(q.pageSize) || 50));
  return { page, pageSize, limit: pageSize, offset: (page - 1) * pageSize };
}

function dateRange(q) {
  const range = {};
  if (q.from) range[Op.gte] = new Date(q.from);
  if (q.to) range[Op.lte] = new Date(q.to);
  return Object.getOwnPropertySymbols(range).length ? range : null;
}

/** Log تبادل داده با سازمان */
router.get("/exchange", async (req, res) => {
  const { page, pageSize, limit, offset } = paging(req.query);
  const where = {};
  if (req.query.requestId) where.requestId = req.query.requestId;
  if (req.query.operation) where.operation = req.query.operation;
  if (req.query.success) where.success = req.query.success === "true";
  const range = dateRange(req.query);
  if (range) where.createdAt = range;
  const { rows, count } = await ExchangeLog.findAndCountAll({ where, order: [["id", "DESC"]], limit, offset });
  res.json({ success: true, items: rows, pagination: { page, pageSize, total: count } });
});

/** Log رویدادهای درخواست‌ها (تغییر وضعیت، اقدامات کاربران) */
router.get("/events", async (req, res) => {
  const { page, pageSize, limit, offset } = paging(req.query);
  const where = {};
  if (req.query.requestId) where.requestId = req.query.requestId;
  if (req.query.action) where.action = req.query.action;
  const range = dateRange(req.query);
  if (range) where.createdAt = range;
  const { rows, count } = await RequestEvent.findAndCountAll({ where, order: [["id", "DESC"]], limit, offset });
  res.json({ success: true, items: rows, pagination: { page, pageSize, total: count } });
});

module.exports = router;
