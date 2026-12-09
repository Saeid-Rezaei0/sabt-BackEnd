const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const multer = require("multer");
const exifr = require("exifr");
const { Op } = require("sequelize");

const { RequestFile } = require("../models");
const { badRequest } = require("../utils/httpError");

const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, "..", "uploads"));
const MAX_FILE_MB = Number(process.env.MAX_FILE_MB || 20);

const IMAGE_PDF = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
// فرمت‌های مجاز هر نوع فایل
const ALLOWED_BY_KIND = {
  representation_doc: IMAGE_PDF,
  claim_document: IMAGE_PDF,
  action_certificate: IMAGE_PDF,
  survey_photo: ["image/jpeg", "image/png", "image/webp"],
  // فایل نقشه (فرمت سامانه مانا): DWG / DXF / GeoJSON / KML / KMZ / ZIP (Shapefile) / PDF
  map_file: [
    ...IMAGE_PDF,
    "application/acad",
    "image/vnd.dwg",
    "image/vnd.dxf",
    "application/dxf",
    "application/geo+json",
    "application/json",
    "application/vnd.google-earth.kml+xml",
    "application/vnd.google-earth.kmz",
    "application/zip",
    "application/x-zip-compressed",
    "application/octet-stream",
  ],
};
const ALL_ALLOWED = [...new Set(Object.values(ALLOWED_BY_KIND).flat())];

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const dir = path.join(UPLOAD_DIR, new Date().toISOString().slice(0, 7)); // YYYY-MM
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase().slice(0, 10);
      cb(null, `${crypto.randomUUID()}${ext}`);
    },
  }),
  limits: { fileSize: MAX_FILE_MB * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    if (!ALL_ALLOWED.includes(file.mimetype)) {
      return cb(badRequest(`نوع فایل مجاز نیست (${file.mimetype})`));
    }
    cb(null, true);
  },
});

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha256");
    fs.createReadStream(filePath)
      .on("data", (d) => hash.update(d))
      .on("end", () => resolve(hash.digest("hex")))
      .on("error", reject);
  });
}

/** استخراج مختصات GPS از EXIF تصویر */
async function readGeoTag(filePath) {
  try {
    const gps = await exifr.gps(filePath);
    if (gps && Number.isFinite(gps.latitude) && Number.isFinite(gps.longitude)) {
      return { lat: gps.latitude, lng: gps.longitude };
    }
  } catch (e) {
    // فایل EXIF ندارد
  }
  return null;
}

/**
 * ذخیره رکورد فایل آپلودشده.
 * عکس‌های نقشه‌برداری (survey_photo) باید موقعیت جغرافیایی داشته باشند (ماده ۱۷ سند نقشه):
 * ابتدا از EXIF خوانده می‌شود؛ در نبود EXIF و اگر SURVEY_PHOTO_REQUIRE_EXIF=true نباشد،
 * مختصات ارسالی کلاینت (فیلدهای lat و lng، مثلاً از GPS گوشی) پذیرفته می‌شود.
 */
async function saveUploadedFile({ file, kind, userId, body = {} }) {
  if (!file) throw badRequest("فایل ارسال نشده است (فیلد file)");
  const reject = (msg) => {
    fs.unlink(file.path, () => {});
    return badRequest(msg);
  };
  if (!RequestFile.FILE_KINDS.includes(kind) || kind === "org_certificate") {
    throw reject(
      `نوع فایل (kind) نامعتبر است. مقادیر مجاز: ${RequestFile.FILE_KINDS.filter((k) => k !== "org_certificate").join(", ")}`,
    );
  }
  if (!ALLOWED_BY_KIND[kind].includes(file.mimetype)) {
    throw reject(`فرمت ${file.mimetype} برای ${kind} مجاز نیست`);
  }

  let metadata = null;
  if (kind === "survey_photo") {
    const exifGeo = await readGeoTag(file.path);
    if (exifGeo) {
      metadata = { ...exifGeo, geoSource: "exif" };
    } else if (process.env.SURVEY_PHOTO_REQUIRE_EXIF !== "true" && body.lat != null && body.lng != null) {
      const lat = Number(body.lat);
      const lng = Number(body.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < 24 || lat > 40.5 || lng < 43.5 || lng > 64) {
        throw reject("مختصات جغرافیایی عکس نامعتبر است");
      }
      metadata = { lat, lng, geoSource: "client" };
    } else {
      throw reject("عکس باید دارای موقعیت جغرافیایی (لوکیشن تگ) باشد");
    }
  }

  return RequestFile.create({
    uploadedById: userId,
    kind,
    originalName: Buffer.from(file.originalname, "latin1").toString("utf8"),
    mimeType: file.mimetype,
    size: file.size,
    storagePath: path.relative(UPLOAD_DIR, file.path),
    sha256: await sha256File(file.path),
    metadata,
  });
}

function absolutePath(record) {
  return path.join(UPLOAD_DIR, record.storagePath);
}

/**
 * بررسی و پیوست فایل‌ها به یک درخواست.
 * فایل باید از نوع درست باشد، به درخواست دیگری پیوست نشده باشد و
 * توسط یکی از کاربران مجاز (allowedUploaderIds) آپلود شده باشد.
 */
async function attachFiles({ fileIds, kind, request, allowedUploaderIds, transaction }) {
  const ids = [...new Set(fileIds.filter((x) => x != null).map(Number))];
  if (!ids.length) return [];
  const files = await RequestFile.findAll({ where: { id: { [Op.in]: ids } }, transaction });
  const errors = [];
  for (const id of ids) {
    const f = files.find((x) => x.id === id);
    if (!f) errors.push({ field: "fileId", message: `فایل ${id} یافت نشد` });
    else if (f.kind !== kind) errors.push({ field: "fileId", message: `فایل ${id} از نوع ${kind} نیست` });
    else if (f.requestId && f.requestId !== request.id)
      errors.push({ field: "fileId", message: `فایل ${id} به درخواست دیگری پیوست شده است` });
    else if (allowedUploaderIds && !allowedUploaderIds.includes(f.uploadedById))
      errors.push({ field: "fileId", message: `فایل ${id} توسط شما آپلود نشده است` });
  }
  if (errors.length) throw badRequest("خطا در فایل‌های پیوست", errors);
  await RequestFile.update({ requestId: request.id }, { where: { id: { [Op.in]: ids } }, transaction });
  return ids.map((id) => files.find((f) => f.id === id));
}

module.exports = { upload, saveUploadedFile, attachFiles, absolutePath, UPLOAD_DIR };
