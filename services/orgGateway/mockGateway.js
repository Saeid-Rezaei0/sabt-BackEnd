/**
 * شبیه‌ساز سازمان ثبت برای توسعه و تست (ORG_GATEWAY_MODE=mock)
 *
 * استعلام‌ها (ثبت احوال، شاهکار، ثنا، اشخاص حقوقی، حصر وراثت، املاک و اسکان، مالکیت ثبتی،
 * مجوز کارشناس، مانا) با داده‌های محلی و متغیرهای محیطی شبیه‌سازی می‌شوند.
 *
 * نقشه و ادعایی که در همین سامانه تکمیل شده‌اند از دیتابیس خوانده می‌شوند.
 * برای شبیه‌سازی نقشه/ادعای ثبت‌شده توسط کارگزاری‌های دیگر:
 *   نقشه خارجی: MAP-<کد ملی/شناسه ملی مالک>                مثال: MAP-0012345679
 *   ادعای خارجی: CLM-<کد ملی/شناسه ملی مدعی>-<YYYYMMDD>    مثال: CLM-0012345679-20260301
 *
 * سناریوهای منفی (کدها با کاما جدا شوند):
 *   MOCK_DECEASED_NATIONAL_CODES        فوت‌شده
 *   MOCK_UNDERAGE_NATIONAL_CODES        زیر ۱۸ سال
 *   MOCK_SANA_UNREGISTERED              در ثنا ثبت‌نام نکرده
 *   MOCK_SHAHKAR_MISMATCH               (موبایل) به نام متقاضی نیست
 *   MOCK_NOT_HEIR_NATIONAL_CODES        وارث نیست
 *   MOCK_NOT_LEGAL_REP_NATIONAL_CODES   نماینده ثبت‌شده شخص حقوقی نیست
 *   MOCK_POSTAL_MISMATCH                (کد پستی) با املاک و اسکان متقاضی منطبق نیست
 *   MOCK_NOT_REGISTRY_OWNER             مالک رسمی ملک با مشخصات ثبتی اعلامی نیست
 *   MOCK_GOV_FEE_AMOUNT                 مبلغ حقوق دولتی درج ادعا (۰ = ندارد)
 */
const crypto = require("crypto");

const redis = require("../../config/redis");
const { sendSms } = require("../smsService");
const { User, ServiceRequest, RequestFile } = require("../../models");
const { SERVICE_PREFIX, SERVICE_TYPES, STATUS } = require("../../config/constants");
const { writeBuffer } = require("../fileService");
const sim = require("../simulator");

const CONSENT_TTL_SEC = 5 * 60;
// رمز رضایت فقط در development در پاسخ API برگردانده می‌شود
const IS_DEV = process.env.NODE_ENV === "development";

const listEnv = (name) =>
  (process.env[name] || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
const inList = (name, value) => listEnv(name).includes(String(value));
const hash = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");

function newTrackingCode(type) {
  const date = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  return `${SERVICE_PREFIX[type]}${date}${crypto.randomInt(10_000_000, 99_999_999)}`;
}

async function notifyCompletion(mobile, serviceLabel, trackingCode) {
  await sendSms(
    mobile,
    `سازمان ثبت اسناد و املاک کشور\n«${serviceLabel}» با موفقیت انجام شد.\nکد رهگیری: ${trackingCode}`,
  );
}

/**
 * شبیه‌سازی فایل گواهی درج ادعا که سازمان برای کارگزار می‌فرستد (ماده ۲۲).
 * فایل بدون requestId ساخته می‌شود و پیوست آن داخل تراکنش اصلی انجام می‌شود
 * (درج کلید خارجی به ردیفِ قفل‌شده از بیرون تراکنش باعث بن‌بست می‌شد).
 */
async function createClaimCertificate(info, trackingCode) {
  const content = JSON.stringify(
    {
      title: "گواهی درج ادعا موضوع ماده ۱۰ قانون (شبیه‌سازی)",
      trackingCode,
      requestNumber: info.requestNumber,
      claimType: info.claimType,
      mapTrackingCode: info.mapTrackingCode,
      claimantNationalCode: info.claimantNationalCode,
      issuedAt: new Date(),
    },
    null,
    2,
  );
  const storagePath = await writeBuffer("certificates", trackingCode, Buffer.from(content));
  const file = await RequestFile.create({
    requestId: null,
    uploadedById: info.createdById,
    kind: "org_certificate",
    originalName: `گواهی-درج-ادعا-${trackingCode}.json`,
    mimeType: "application/json",
    size: Buffer.byteLength(content),
    storagePath,
    sha256: hash(content),
  });
  return file.id;
}

module.exports = {
  // ======================== استعلام‌ها ========================

  // ثبت احوال: تاریخ تولد و در قید حیات بودن
  async inquirePerson({ nationalCode, birthDate, mockDeceased }) {
    // استعلام متوفای اعلام‌شده (گواهی اقدام): پاسخ مثبت = فوت شده است
    if (mockDeceased) return { found: true, nationalCode, birthDate: birthDate || "1950-01-01", isAlive: false };
    // پاسخ مثبت: تاریخ تولد اعلام‌شده تأیید می‌شود
    const user = birthDate ? null : await User.findOne({ where: { nationalCode } });
    let registeredBirthDate = birthDate || user?.birthDate || "1990-01-01";
    if ((await sim.has("underage", nationalCode))) {
      registeredBirthDate = new Date(Date.now() - 10 * 365 * 864e5).toISOString().slice(0, 10);
    }
    return {
      found: true,
      nationalCode,
      birthDate: registeredBirthDate,
      isAlive: !(await sim.has("deceased", nationalCode)),
    };
  },

  // شاهکار: شماره همراه به نام متقاضی
  async inquireShahkar({ nationalCode, mobile }) {
    // پیش‌فرض مثبت؛ فقط اگر در شبیه‌ساز سناریوی منفی تعریف شده باشد منفی است
    if ((await sim.has("shahkar_mismatch", mobile))) return { match: false };
    return { match: true };
  },

  // سامانه ثنا قوه قضاییه
  async inquireSana({ nationalCode }) {
    return { registered: !(await sim.has("sana_unregistered", nationalCode)) };
  },

  // پایگاه اطلاعات اشخاص حقوقی
  async inquireLegalPersonRep({ legalNationalId, representativeNationalCode }) {
    return { found: true, isRepresentative: !(await sim.has("not_legal_rep", representativeNationalCode)) };
  },

  // گواهی انحصار وراثت
  async inquireHeirs({ deceasedNationalCode, heirNationalCode }) {
    return { isHeir: !(await sim.has("not_heir", heirNationalCode)) };
  },

  // املاک و اسکان: تطابق کد پستی با متقاضی (درج ادعا ماده ۶ ردیف ۶)
  async inquirePostalCode({ nationalCode, postalCode }) {
    return { match: !(await sim.has("postal_mismatch", postalCode)) };
  },

  // مالکیت رسمی ملک با مشخصات ثبتی (درج ادعا تبصره ۱ ماده ۷)
  async inquireRegistryOwnership({ nationalCode, registry }) {
    return { isOwner: !(await sim.has("not_registry_owner", nationalCode)) };
  },

  // مجوز کارشناس (ماده ۴ دستورالعمل: امور ثبتی و حقوقی / ماده ۵: نقشه‌بردار + سامانه مانا)
  // در شبیه‌سازی پاسخ همیشه مثبت است: هر کد ملی، کارشناس مجاز (و برای نقشه‌بردار، ثبت‌شده در مانا) است
  async inquireExpertLicense({ kind }) {
    return { licensed: true, registeredInMana: kind === "surveyor" ? true : undefined };
  },

  // ======================== نقشه و ادعا ========================

  async getMap({ trackingCode, mockOwner }) {
    const map = await ServiceRequest.findOne({
      where: { type: SERVICE_TYPES.MAP, trackingCode, status: STATUS.COMPLETED },
    });
    if (map) {
      const s = map.stage1;
      return {
        found: true,
        trackingCode,
        ownerNationalCode: map.applicantNationalCode,
        principalNationalCode:
          map.representation?.principalNationalCode || map.representation?.legalNationalId || map.applicantNationalCode,
        accessList: s.accessList || [],
        property: {
          province: s.province,
          county: s.county,
          city: s.city,
          location: s.location,
          address: s.address,
          postalCode: s.postalCode || null,
          propertyType: s.propertyType,
          approximateArea: s.approximateArea,
          usage: s.usage,
          ownershipType: s.ownershipType,
          hasBuildings: s.hasBuildings,
          annexCount: s.annexCount,
        },
        descriptiveInfo: map.survey?.descriptiveInfo || null,
        mapFileId: map.survey?.mapFileId || null,
        registeredAt: map.completedAt,
      };
    }
    // نقشه خارجی: MAP-<کد ملی مالک>؛ هر کد دیگری هم (پاسخ مثبت) نقشه‌ای متعلق به مدعی همین درخواست است
    const m = /^MAP-(\d{10,11})$/.exec(trackingCode || "");
    const owner = m ? m[1] : mockOwner;
    if (!owner || !trackingCode) return { found: false };
    return {
      found: true,
      external: true,
      trackingCode,
      ownerNationalCode: owner,
      principalNationalCode: owner,
      accessList: [],
      property: { address: "آدرس نمونه (نقشه خارجی شبیه‌سازی)", propertyType: "apartment", usage: "residential" },
      descriptiveInfo: { area: 120, note: "شبیه‌سازی" },
      mapFileId: null,
    };
  },

  async getClaim({ trackingCode, mockClaimant }) {
    const claim = await ServiceRequest.findOne({
      where: { type: SERVICE_TYPES.CLAIM, trackingCode, status: STATUS.COMPLETED },
    });
    if (claim) {
      return {
        found: true,
        trackingCode,
        claimantNationalCode: claim.orgData?.claimantNationalCode,
        registeredAt: claim.completedAt.toISOString().slice(0, 10),
        registeredInTestVersion: false,
        claimType: claim.stage1.claimType,
        mapTrackingCode: claim.mapTrackingCode,
        property: claim.stage3?.property || null,
      };
    }
    const m = /^CLM-(\d{10,11})-(\d{4})(\d{2})(\d{2})$/.exec(trackingCode || "");
    if (!m) {
      // پاسخ مثبت: هر کد رهگیری دیگری، ادعای مالکیتِ ثبت‌شده امروز و متعلق به همین مدعی است
      if (!mockClaimant || !trackingCode) return { found: false };
      return {
        found: true,
        external: true,
        trackingCode,
        claimantNationalCode: mockClaimant,
        registeredAt: new Date().toISOString().slice(0, 10),
        registeredInTestVersion: false,
        claimType: "ownership",
        mapTrackingCode: `MAP-${mockClaimant}`,
        property: { propertyType: "apartment", usage: "residential" },
      };
    }
    const registeredAt = `${m[2]}-${m[3]}-${m[4]}`;
    if (Number.isNaN(Date.parse(registeredAt))) return { found: false };
    return {
      found: true,
      external: true,
      trackingCode,
      claimantNationalCode: m[1],
      registeredAt,
      registeredInTestVersion: false,
      claimType: "ownership",
      mapTrackingCode: `MAP-${m[1]}`,
      property: { propertyType: "apartment", usage: "residential" },
    };
  },

  // ======================== مرحله دو: رضایت ========================

  async requestConsent({ requestId, mobile, serviceLabel, warning }) {
    const otp = String(crypto.randomInt(100000, 999999));
    await redis.setex(`org:consent:${requestId}`, CONSENT_TTL_SEC, hash(otp));
    let text = `سازمان ثبت اسناد و املاک کشور\nدرخواست «${serviceLabel}» برای شما ثبت شده است. در صورت رضایت، رمز یکبارمصرف زیر را به کارگزار اعلام کنید:\n${otp}`;
    if (warning) text += `\n⚠️ ${warning}`;
    await sendSms(mobile, text);
    return {
      orgRequestId: `ORG-${requestId}-${Date.now()}`,
      expiresInSec: CONSENT_TTL_SEC,
      devOtp: IS_DEV ? otp : undefined, // فقط در محیط توسعه برای تست
    };
  },

  async verifyConsent({ requestId, otp }) {
    const key = `org:consent:${requestId}`;
    const stored = await redis.get(key);
    if (!stored || stored !== hash(otp)) return { valid: false };
    await redis.del(key);
    return { valid: true };
  },

  // ======================== مرحله نهایی ========================

  // نقشه - ماده ۱۹: صدور کد رهگیری نقشه
  async registerMap({ requestId, mobile, serviceLabel }) {
    const trackingCode = newTrackingCode(SERVICE_TYPES.MAP);
    await notifyCompletion(mobile, serviceLabel, trackingCode);
    return { registered: true, trackingCode };
  },

  // نقشه - ماده ۱۹: اجازه استفاده دیگر اشخاص (ماده ۷) از نقشه
  async grantMapAccess({ trackingCode, accessList }) {
    return { granted: accessList.length };
  },

  // ادعا - ماده ۲۲: درج ادعا در سامانه ماده ۱۰
  async registerClaim({ mobile, serviceLabel, certificateInfo }) {
    const governmentFee = Number(process.env.MOCK_GOV_FEE_AMOUNT) || 0;
    if (governmentFee > 0) {
      return { registered: false, governmentFeeRequired: true, governmentFee };
    }
    const trackingCode = newTrackingCode(SERVICE_TYPES.CLAIM);
    const certificateFileId = await createClaimCertificate(certificateInfo, trackingCode);
    await notifyCompletion(mobile, serviceLabel, trackingCode);
    return { registered: true, trackingCode, certificateFileId };
  },

  // ادعا - تبصره ماده ۲۲: پس از واریز حقوق دولتی به خزانه، گواهی درج می‌شود
  async confirmGovernmentFee({ reference, mobile, serviceLabel, certificateInfo }) {
    const trackingCode = newTrackingCode(SERVICE_TYPES.CLAIM);
    const certificateFileId = await createClaimCertificate(certificateInfo, trackingCode);
    await notifyCompletion(mobile, serviceLabel, trackingCode);
    return { registered: true, trackingCode, certificateFileId };
  },

  // گواهی اقدام - ماده ۱۷
  async registerActionCertificate({ requestId, mobile, serviceLabel }) {
    const trackingCode = newTrackingCode(SERVICE_TYPES.ACTION_CERTIFICATE);
    await notifyCompletion(mobile, serviceLabel, trackingCode);
    return { registered: true, trackingCode };
  },
};
