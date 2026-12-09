const express = require("express");
const fs = require("fs");

const auth = require("../middleware/auth");
const { RequestFile, ServiceRequest } = require("../models");
const { upload, saveUploadedFile, absolutePath } = require("../services/fileService");
const { engine } = require("../services/requests");
const { ROLES, SERVICE_TYPES } = require("../config/constants");
const { forbidden, notFound } = require("../utils/httpError");

const router = express.Router();
router.use(auth);

/**
 * آپلود فایل (multipart/form-data)
 * فیلدها: file، kind، و برای survey_photo در صورت نبود EXIF: lat و lng
 * خروجی شامل id است که در بدنه درخواست‌ها (fileId / photoFileIds / ...) استفاده می‌شود.
 */
router.post("/", upload.single("file"), async (req, res) => {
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

/** دانلود فایل */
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

  const filePath = absolutePath(record);
  if (!fs.existsSync(filePath)) throw notFound("فایل روی دیسک یافت نشد");
  res.setHeader("Content-Type", record.mimeType);
  res.setHeader("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(record.originalName)}`);
  fs.createReadStream(filePath).pipe(res);
});

module.exports = router;
