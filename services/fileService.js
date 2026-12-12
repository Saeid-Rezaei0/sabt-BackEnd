/**
 * مدیریت فایل‌ها
 *
 * امنیت:
 *  - نوع فایل فقط از روی Content-Type اعلامی کلاینت پذیرفته نمی‌شود؛ امضای محتوا (magic bytes) بررسی می‌شود
 *  - پسوند فایل باید با نوع آن سازگار باشد؛ نام فایل پاک‌سازی می‌شود
 *  - رمزنگاری در حالت سکون (AES-256-GCM) با FILE_ENCRYPTION_KEY (۶۴ کاراکتر hex)
 *    قالب فایل رمزشده: [IV ۱۲ بایت][ciphertext][Auth tag ۱۶ بایت]  ← پسوند .enc
 *    فایل‌های قدیمیِ بدون .enc همچنان خوانده می‌شوند.
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { pipeline } = require("stream/promises");
const { Readable } = require("stream");
const multer = require("multer");
const exifr = require("exifr");
const { Op } = require("sequelize");
const { S3Client, PutObjectCommand, GetObjectCommand, HeadObjectCommand, DeleteObjectCommand } = require("@aws-sdk/client-s3");

const { RequestFile } = require("../models");
const { badRequest } = require("../utils/httpError");

const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, "..", "uploads"));
const MAX_FILE_MB = Number(process.env.MAX_FILE_MB || 20);
const FILE_STORAGE_DRIVER = (process.env.FILE_STORAGE_DRIVER || "local").toLowerCase();
const MINIO_BUCKET = process.env.MINIO_BUCKET || "sabt-files";
const MINIO_PREFIX = "minio:";
if (!["local", "minio"].includes(FILE_STORAGE_DRIVER)) throw new Error("FILE_STORAGE_DRIVER باید local یا minio باشد");
if (FILE_STORAGE_DRIVER === "minio" && (!process.env.MINIO_ENDPOINT || !process.env.MINIO_ACCESS_KEY || !process.env.MINIO_SECRET_KEY)) {
  throw new Error("برای ذخیره‌سازی MinIO، MINIO_ENDPOINT و MINIO_ACCESS_KEY و MINIO_SECRET_KEY را تنظیم کنید");
}
const s3 = FILE_STORAGE_DRIVER === "minio" ? new S3Client({
  region: process.env.MINIO_REGION || "us-east-1",
  endpoint: process.env.MINIO_ENDPOINT,
  forcePathStyle: true,
  credentials: { accessKeyId: process.env.MINIO_ACCESS_KEY, secretAccessKey: process.env.MINIO_SECRET_KEY },
}) : null;
const KEY = /^[0-9a-f]{64}$/i.test(process.env.FILE_ENCRYPTION_KEY || "")
  ? Buffer.from(process.env.FILE_ENCRYPTION_KEY, "hex")
  : null;
const IV_LEN = 12;
const TAG_LEN = 16;

// ---------------- انواع مجاز ----------------
// هر نوع محتوا: پسوندهای مجاز و تابع تشخیص امضای فایل
const SIGNATURES = {
  jpeg: { exts: [".jpg", ".jpeg"], mimes: ["image/jpeg"], test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  png: { exts: [".png"], mimes: ["image/png"], test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  webp: { exts: [".webp"], mimes: ["image/webp"], test: (b) => b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP" },
  pdf: { exts: [".pdf"], mimes: ["application/pdf"], test: (b) => b.toString("latin1", 0, 5) === "%PDF-" },
  zip: {
    exts: [".zip", ".kmz"],
    mimes: ["application/zip", "application/x-zip-compressed", "application/vnd.google-earth.kmz", "application/octet-stream"],
    test: (b) => b[0] === 0x50 && b[1] === 0x4b && (b[2] === 0x03 || b[2] === 0x05),
  },
  dwg: {
    exts: [".dwg"],
    mimes: ["application/acad", "image/vnd.dwg", "application/octet-stream"],
    test: (b) => /^AC10\d\d$/.test(b.toString("latin1", 0, 6)),
  },
  dxf: {
    exts: [".dxf"],
    mimes: ["image/vnd.dxf", "application/dxf", "application/octet-stream", "text/plain"],
    test: (b) => /^\s*0\s*\r?\n\s*SECTION/i.test(b.toString("latin1", 0, 64)),
  },
  json: {
    exts: [".geojson", ".json"],
    mimes: ["application/geo+json", "application/json", "application/octet-stream", "text/plain"],
    test: (b) => /^﻿?\s*[{[]/.test(b.toString("utf8", 0, 64)),
  },
  kml: {
    exts: [".kml"],
    mimes: ["application/vnd.google-earth.kml+xml", "application/xml", "text/xml", "application/octet-stream"],
    test: (b) => /^﻿?\s*<(\?xml|kml)/i.test(b.toString("utf8", 0, 64)),
  },
};

const IMAGES = ["jpeg", "png", "webp"];
const ALLOWED_BY_KIND = {
  representation_doc: [...IMAGES, "pdf"],
  claim_document: [...IMAGES, "pdf"],
  action_certificate: [...IMAGES, "pdf"],
  survey_photo: IMAGES,
  // فایل نقشه (فرمت سامانه مانا): DWG / DXF / GeoJSON / KML / KMZ / ZIP (Shapefile) / PDF / تصویر
  map_file: [...IMAGES, "pdf", "zip", "dwg", "dxf", "json", "kml"],
};
const ALL_MIMES = new Set(Object.values(SIGNATURES).flatMap((s) => s.mimes));

// نوع MIME ذخیره‌شده (مستقل از ادعای کلاینت)
const CANONICAL_MIME = {
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  pdf: "application/pdf",
  zip: "application/zip",
  dwg: "image/vnd.dwg",
  dxf: "image/vnd.dxf",
  json: "application/geo+json",
  kml: "application/vnd.google-earth.kml+xml",
};
/** فقط این انواع در مرورگر inline نمایش داده می‌شوند؛ بقیه دانلود می‌شوند */
const INLINE_MIMES = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const dir = path.join(UPLOAD_DIR, new Date().toISOString().slice(0, 7)); // YYYY-MM
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    // نام فایل روی دیسک تصادفی است؛ نام اصلی فقط در دیتابیس (پاک‌سازی‌شده) نگهداری می‌شود
    filename: (req, file, cb) => cb(null, `${crypto.randomUUID()}.upload`),
  }),
  limits: { fileSize: MAX_FILE_MB * 1024 * 1024, files: 1, fields: 10, fieldSize: 1024, parts: 12 },
  fileFilter: (req, file, cb) => {
    if (!ALL_MIMES.has(file.mimetype)) return cb(badRequest(`نوع فایل مجاز نیست (${file.mimetype})`));
    cb(null, true);
  },
});

/** پاک‌سازی نام فایل: حذف مسیر، کاراکترهای کنترلی و کاراکترهای خطرناک */
function sanitizeName(name) {
  const utf8 = Buffer.from(String(name || "file"), "latin1").toString("utf8");
  const base = path.basename(utf8.replace(/\\/g, "/"));
  const clean = base.replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, "_").replace(/^\.+/, "").trim();
  return (clean || "file").slice(0, 200);
}

async function readHead(filePath, n = 64) {
  const fh = await fs.promises.open(filePath, "r");
  try {
    const buf = Buffer.alloc(n);
    const { bytesRead } = await fh.read(buf, 0, n, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }
}

/** تشخیص نوع واقعی فایل بر اساس محتوا و سازگاری با پسوند و نوع اعلامی */
async function detectType(file, kind) {
  const head = await readHead(file.path);
  const ext = path.extname(sanitizeName(file.originalname)).toLowerCase();
  for (const type of ALLOWED_BY_KIND[kind]) {
    const sig = SIGNATURES[type];
    if (sig.test(head) && sig.exts.includes(ext) && sig.mimes.includes(file.mimetype)) return type;
  }
  return null;
}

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

// ---------------- رمزنگاری ----------------

/** رمزنگاری فایل روی دیسک و حذف نسخه متن ساده؛ مسیر جدید برمی‌گردد */
async function encryptInPlace(plainPath) {
  if (!KEY) return plainPath;
  const encPath = plainPath.replace(/\.upload$/, "") + ".enc";
  const iv = crypto.randomBytes(IV_LEN);
  const cipher = crypto.createCipheriv("aes-256-gcm", KEY, iv);
  const out = fs.createWriteStream(encPath, { mode: 0o600 });
  out.write(iv);
  await pipeline(fs.createReadStream(plainPath), cipher, out, { end: false });
  await new Promise((resolve, reject) => out.end(cipher.getAuthTag(), (e) => (e ? reject(e) : resolve())));
  await fs.promises.unlink(plainPath);
  return encPath;
}

/** ذخیره بافر (مثلاً فایل‌هایی که سازمان ارسال می‌کند) به صورت رمزشده */
async function writeBuffer(relativeDir, baseName, buffer) {
  const dir = path.join(UPLOAD_DIR, relativeDir);
  fs.mkdirSync(dir, { recursive: true });
  const plain = path.join(dir, `${baseName}.upload`);
  await fs.promises.writeFile(plain, buffer, { mode: 0o600 });
  if (FILE_STORAGE_DRIVER === "minio") return storeInMinio(plain, `${relativeDir}/${baseName}`);
  const finalPath = KEY ? await encryptInPlace(plain) : plain.replace(/\.upload$/, "");
  if (!KEY) await fs.promises.rename(plain, finalPath);
  return path.relative(UPLOAD_DIR, finalPath);
}

function absolutePath(record) {
  if (String(record.storagePath || "").startsWith(MINIO_PREFIX)) throw new Error("file is stored in MinIO");
  const p = path.resolve(UPLOAD_DIR, record.storagePath);
  // جلوگیری از Path Traversal
  if (!p.startsWith(UPLOAD_DIR + path.sep)) throw new Error("invalid storage path");
  return p;
}

function minioKey(record) {
  const key = String(record.storagePath || "").slice(MINIO_PREFIX.length);
  if (!key || key.startsWith("/") || key.split("/").some((part) => !part || part === "." || part === "..")) {
    throw new Error("invalid MinIO object key");
  }
  return key;
}

/** جریان خواندن محتوای اصلی (رمزگشایی خودکار) */
async function openReadStream(record) {
  if (String(record.storagePath || "").startsWith(MINIO_PREFIX)) {
    const key = minioKey(record);
    const result = await s3.send(new GetObjectCommand({ Bucket: MINIO_BUCKET, Key: key }));
    if (!key.endsWith(".enc")) return result.Body;
    if (!KEY) throw new Error("FILE_ENCRYPTION_KEY برای رمزگشایی فایل MinIO تنظیم نشده است");
    const chunks = [];
    for await (const chunk of result.Body) chunks.push(Buffer.from(chunk));
    const encrypted = Buffer.concat(chunks);
    if (encrypted.length < IV_LEN + TAG_LEN) throw new Error("فایل رمزنگاری‌شده MinIO ناقص است");
    const iv = encrypted.subarray(0, IV_LEN);
    const tag = encrypted.subarray(encrypted.length - TAG_LEN);
    const decipher = crypto.createDecipheriv("aes-256-gcm", KEY, iv);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(encrypted.subarray(IV_LEN, encrypted.length - TAG_LEN)), decipher.final()]);
    return Readable.from([plain]);
  }
  const p = absolutePath(record);
  if (!p.endsWith(".enc")) return fs.createReadStream(p);
  if (!KEY) throw new Error("FILE_ENCRYPTION_KEY برای رمزگشایی فایل تنظیم نشده است");
  const { size } = await fs.promises.stat(p);
  const fh = await fs.promises.open(p, "r");
  const iv = Buffer.alloc(IV_LEN);
  const tag = Buffer.alloc(TAG_LEN);
  try {
    await fh.read(iv, 0, IV_LEN, 0);
    await fh.read(tag, 0, TAG_LEN, size - TAG_LEN);
  } finally {
    await fh.close();
  }
  const decipher = crypto.createDecipheriv("aes-256-gcm", KEY, iv);
  decipher.setAuthTag(tag);
  return fs.createReadStream(p, { start: IV_LEN, end: size - TAG_LEN - 1 }).pipe(decipher);
}

async function fileExists(record) {
  if (String(record.storagePath || "").startsWith(MINIO_PREFIX)) {
    try {
      await s3.send(new HeadObjectCommand({ Bucket: MINIO_BUCKET, Key: minioKey(record) }));
      return true;
    } catch (error) {
      if (error?.$metadata?.httpStatusCode === 404 || error?.name === "NotFound" || error?.name === "NoSuchKey") return false;
      throw error;
    }
  }
  return fs.existsSync(absolutePath(record));
}

async function deleteStoredFile(record) {
  try {
    if (String(record.storagePath || "").startsWith(MINIO_PREFIX)) {
      await s3.send(new DeleteObjectCommand({ Bucket: MINIO_BUCKET, Key: minioKey(record) }));
      return;
    }
    await fs.promises.unlink(absolutePath(record));
  } catch (e) {
    // فایل وجود ندارد
  }
}

async function storeInMinio(plainPath, keyBase) {
  const prepared = await encryptInPlace(plainPath);
  const safeBase = String(keyBase).split("/").filter(Boolean).map((part) => part.replace(/[^a-zA-Z0-9_-]/g, "_"));
  if (!safeBase.length || safeBase.some((part) => part === "." || part === "..")) throw new Error("invalid MinIO object key");
  const key = `${safeBase.join("/")}${KEY ? ".enc" : ".blob"}`;
  try {
    const stat = await fs.promises.stat(prepared);
    await s3.send(new PutObjectCommand({
      Bucket: MINIO_BUCKET,
      Key: key,
      Body: fs.createReadStream(prepared),
      ContentLength: stat.size,
      ContentType: "application/octet-stream",
    }));
  } finally {
    await fs.promises.unlink(prepared).catch(() => {});
  }
  return `${MINIO_PREFIX}${key}`;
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
  if (!Object.prototype.hasOwnProperty.call(ALLOWED_BY_KIND, kind)) {
    throw reject(`نوع فایل (kind) نامعتبر است. مقادیر مجاز: ${Object.keys(ALLOWED_BY_KIND).join(", ")}`);
  }
  const type = await detectType(file, kind);
  if (!type) {
    throw reject(
      `محتوای فایل با نوع و پسوند آن مطابقت ندارد یا برای ${kind} مجاز نیست. فرمت‌های مجاز: ${ALLOWED_BY_KIND[kind]
        .flatMap((t) => SIGNATURES[t].exts)
        .join(" ")}`,
    );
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

  const sha256 = await sha256File(file.path);
  const storedPath = FILE_STORAGE_DRIVER === "minio"
    ? await storeInMinio(file.path, `uploads/${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}`)
    : path.relative(UPLOAD_DIR, await encryptInPlace(file.path));
  return RequestFile.create({
    uploadedById: userId,
    kind,
    originalName: sanitizeName(file.originalname),
    mimeType: CANONICAL_MIME[type],
    size: file.size,
    storagePath: storedPath,
    sha256,
    metadata,
  });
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

module.exports = {
  upload,
  saveUploadedFile,
  attachFiles,
  absolutePath,
  openReadStream,
  fileExists,
  writeBuffer,
  deleteStoredFile,
  sanitizeName,
  INLINE_MIMES,
  UPLOAD_DIR,
  ENCRYPTION_ENABLED: !!KEY,
};
