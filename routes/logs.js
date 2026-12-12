/**
 * ماده ۴: دسترسی برخط سازمان به Log های درگاه خدمات کارگزاری + Log رویدادهای امنیتی
 * نقش‌های مجاز: org_auditor (ناظر سازمان ثبت) و admin
 */
const express = require("express");
const { Op } = require("sequelize");

const auth = require("../middleware/auth");
const requireRole = require("../middleware/requireRole");
const { ExchangeLog, RequestEvent, SecurityEvent } = require("../models");
const { verifyChain } = require("../services/securityLog");
const { ROLES } = require("../config/constants");

const router = express.Router();
router.use(auth, requireRole(ROLES.ORG_AUDITOR, ROLES.ADMIN));

function paging(q) {
  const page = Math.min(10000, Math.max(1, parseInt(q.page) || 1));
  const pageSize = Math.min(200, Math.max(1, parseInt(q.pageSize) || 50));
  return { page, pageSize, limit: pageSize, offset: (page - 1) * pageSize };
}

function dateRange(q) {
  const range = {};
  const from = q.from ? new Date(q.from) : null;
  const to = q.to ? new Date(q.to) : null;
  if (from && !Number.isNaN(from.getTime())) range[Op.gte] = from;
  if (to && !Number.isNaN(to.getTime())) range[Op.lte] = to;
  return Object.getOwnPropertySymbols(range).length ? range : null;
}

const intParam = (v) => (/^\d{1,10}$/.test(String(v || "")) ? Number(v) : undefined);

async function pageOf(model, where, q) {
  const { page, pageSize, limit, offset } = paging(q);
  const { rows, count } = await model.findAndCountAll({ where, order: [["id", "DESC"]], limit, offset });
  return { success: true, items: rows, pagination: { page, pageSize, total: count, totalPages: Math.ceil(count / pageSize) } };
}

/** Log تبادل داده با سازمان */
router.get("/exchange", async (req, res) => {
  const where = {};
  if (intParam(req.query.requestId)) where.requestId = intParam(req.query.requestId);
  if (req.query.operation) where.operation = String(req.query.operation).slice(0, 80);
  if (req.query.success) where.success = req.query.success === "true";
  const range = dateRange(req.query);
  if (range) where.createdAt = range;
  res.json(await pageOf(ExchangeLog, where, req.query));
});

/** Log رویدادهای درخواست‌ها (تغییر وضعیت، اقدامات کاربران) */
router.get("/events", async (req, res) => {
  const where = {};
  if (intParam(req.query.requestId)) where.requestId = intParam(req.query.requestId);
  if (req.query.action) where.action = String(req.query.action).slice(0, 80);
  const range = dateRange(req.query);
  if (range) where.createdAt = range;
  res.json(await pageOf(RequestEvent, where, req.query));
});

/** Log رویدادهای امنیتی (ورود، قفل حساب، مسدودسازی IP، تغییر دسترسی‌ها…) */
router.get("/security", async (req, res) => {
  const where = {};
  if (req.query.event) where.event = { [Op.like]: `${String(req.query.event).slice(0, 80).replace(/[\\%_]/g, "\\$&")}%` };
  if (req.query.severity) where.severity = String(req.query.severity).split(",").slice(0, 5);
  if (intParam(req.query.userId)) where.userId = intParam(req.query.userId);
  if (req.query.ip) where.ip = String(req.query.ip).slice(0, 45);
  const range = dateRange(req.query);
  if (range) where.createdAt = range;
  res.json(await pageOf(SecurityEvent, where, req.query));
});

/** بررسی یکپارچگی زنجیره هش Log امنیتی (تشخیص دستکاری یا حذف) */
router.get("/security/verify", async (req, res) => {
  res.json({ success: true, ...(await verifyChain()) });
});

module.exports = router;
