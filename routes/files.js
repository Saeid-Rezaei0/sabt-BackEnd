const express = require("express");
const auth = require("../middleware/auth");
const { limiter } = require("../middleware/rateLimit");
const { RequestFile, ServiceRequest } = require("../models");
const { upload, saveUploadedFile, fileExists, openReadStream, INLINE_MIMES } = require("../services/fileService");
const { engine } = require("../services/requests");
const securityLog = require("../services/securityLog");
const logger = require("../utils/logger");
const { ROLES, SERVICE_TYPES } = require("../config/constants");
const { int } = require("../config/env");
const { forbidden, notFound } = require("../utils/httpError");

const router = express.Router();
router.use(auth);

const uploadLimiter = limiter({
  name: "upload",
  windowSec: 60,
  max: int(process.env.RATE_LIMIT_UPLOAD_PER_MIN, 30),
  key: (req) => `u${req.user.id}`,
});

/**
 * آپلود فایل (multipart/form-data)
 * فیلدها: file، kind، و برای survey_photo در صورت نبود EXIF: lat و lng
 * خروجی شامل id است که در بدنه درخواست‌ها (fileId / photoFileIds / ...) استفاده می‌شود.
 */
router.post("/", uploadLimiter, upload.single("file"), async (req, res) => {
  const record = await saveUploadedFile({
    file: req.file,
    kind: req.body?.kind,
    userId: req.user.id,
    body: req.body || {},
  });
  res.status(201).json({ success: true, file: record.toPublicJSON() });
});

/** آیا کاربر به فایل نقشه دسترسی دارد؟ (مالک نقشه یا اشخاص دارای دسترسی - ماده ۷ سند نقشه) */
function hasMapAccess(user, mapRequest) {
  if (!user.nationalCode || mapRequest.type !== SERVICE_TYPES.MAP || !mapRequest.trackingCode) return false;
  const allowed = [
    mapRequest.applicantNationalCode,
    mapRequest.representation?.principalNationalCode,
    mapRequest.representation?.legalNationalId,
    ...(mapRequest.stage1?.accessList || []),
  ];
  return allowed.includes(user.nationalCode);
}

/** دانلود فایل - کنترل مالکیت/دسترسی (BOLA) پیش از ارسال */
router.get("/:id", async (req, res) => {
  const record = await RequestFile.findByPk(req.params.id);
  if (!record) throw notFound("فایل یافت نشد");

  const user = req.user;
  let allowed =
    record.uploadedById === user.id || [ROLES.ADMIN, ROLES.OPERATOR, ROLES.ORG_AUDITOR].includes(user.role);
  if (!allowed && record.requestId) {
    const r = await ServiceRequest.findByPk(record.requestId);
    allowed = !!r && (engine.helpers.canView(user, r) || (record.kind === "map_file" && hasMapAccess(user, r)));
  }
  if (!allowed) throw forbidden();

  if (!(await fileExists(record))) throw notFound("فایل ذخیره‌شده یافت نشد");
  const stream = await openReadStream(record);

  const inline = INLINE_MIMES.has(record.mimeType);
  res.setHeader("Content-Type", record.mimeType);
  res.setHeader("Content-Length", String(record.size));
  res.setHeader(
    "Content-Disposition",
    `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(record.originalName)}`,
  );
  // حتی اگر فایل در مرورگر باز شود، هیچ اسکریپتی اجرا نمی‌شود
  res.setHeader("Content-Security-Policy", "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
  res.setHeader("Cache-Control", "private, no-store");

  securityLog.record("file.download", { req, details: { fileId: record.id, kind: record.kind, requestId: record.requestId } });

  stream.on("error", (e) => {
    // خطای رمزگشایی (مثلاً دستکاری فایل یا کلید اشتباه)
    logger.error("file_stream_error", { fileId: record.id, error: e.message });
    res.destroy(e);
  });
  stream.pipe(res);
});

module.exports = router;
