// ثابت‌ها و «اطلاعات پایه» سامانه کارگزاری ثبت اسناد
// مقادیر BASE_INFO فهرست گزینه‌هایی است که کارگزار باید از سازمان دریافت کند
// (بند ج ماده ۱ سند الزامات درج ادعا). در حالت mock از همین فهرست‌ها استفاده می‌شود.

const ROLES = Object.freeze({
  ADMIN: "admin", // مدیر سامانه
  OPERATOR: "operator", // کارمند کارگزاری (ثبت درخواست برای متقاضی)
  LEGAL_EXPERT: "legal_expert", // کارشناس امور ثبتی و حقوقی (احراز نمایندگی / راهنمایی ثبتی)
  SURVEYOR: "surveyor", // کارشناس نقشه‌بردار (ماده ۱۳ سند نقشه)
  APPLICANT: "applicant", // متقاضی
  ORG_AUDITOR: "org_auditor", // ناظر سازمان ثبت (دسترسی برخط به Log ها - ماده ۴)
});

const ROLE_LABELS = {
  admin: "مدیر سامانه",
  operator: "کارمند کارگزاری",
  legal_expert: "کارشناس امور ثبتی و حقوقی",
  surveyor: "کارشناس نقشه‌بردار",
  applicant: "متقاضی",
  org_auditor: "ناظر سازمان ثبت",
};

const SERVICE_TYPES = Object.freeze({
  MAP: "map", // تهیه نقشه ثبتی
  CLAIM: "claim", // درج ادعا موضوع ماده ۱۰ قانون
  ACTION_CERTIFICATE: "action_certificate", // درج گواهی اقدام موضوع ماده ۱۰ قانون
});

const SERVICE_LABELS = {
  map: "تهیه نقشه ثبتی",
  claim: "درج ادعا موضوع ماده ۱۰ قانون الزام به ثبت رسمی معاملات اموال غیرمنقول",
  action_certificate: "درج گواهی اقدام موضوع ماده ۱۰ قانون الزام به ثبت رسمی معاملات اموال غیرمنقول",
};

const SERVICE_PREFIX = { map: "MAP", claim: "CLM", action_certificate: "ACT" };

// وضعیت‌های چرخه عمر درخواست
const STATUS = Object.freeze({
  DRAFT: "draft", // مرحله یک: تکمیل داده‌های اولیه
  EXPERT_REVIEW: "expert_review", // منتظر نظر کارشناس امور ثبتی و حقوقی (ماده ۱۲)
  EXPERT_REJECTED: "expert_rejected", // نمایندگی احراز نشد - توقف فرایند
  RETURNED: "returned", // سازمان به دلیل عدم رعایت ملاحظات بازگشت داد
  AWAITING_CONSENT: "awaiting_consent", // مرحله دو: پیامک رضایت + رمز یکبارمصرف ارسال شد
  SURVEYING: "surveying", // نقشه - مرحله سه: نقشه‌برداری
  AWAITING_APPLICANT_APPROVAL: "awaiting_applicant_approval", // نقشه - منتظر تأیید متقاضی
  STAGE3: "stage3", // ادعا / گواهی اقدام - مرحله سه: درج اطلاعات
  AWAITING_GOV_FEE: "awaiting_gov_fee", // ادعا - منتظر واریز حقوق دولتی (تبصره ماده ۲۲)
  COMPLETED: "completed", // کد رهگیری صادر شد
  CANCELLED: "cancelled",
});

const STATUS_LABELS = {
  draft: "پیش‌نویس (مرحله یک)",
  expert_review: "در انتظار نظر کارشناس امور ثبتی و حقوقی",
  expert_rejected: "نمایندگی احراز نشد",
  returned: "بازگشت داده شده توسط سازمان",
  awaiting_consent: "در انتظار رضایت متقاضی (رمز یکبارمصرف)",
  surveying: "در حال نقشه‌برداری",
  awaiting_applicant_approval: "در انتظار تأیید نقشه توسط متقاضی",
  stage3: "درج اطلاعات مرحله سه",
  awaiting_gov_fee: "در انتظار واریز حقوق دولتی",
  completed: "تکمیل شده - کد رهگیری صادر شد",
  cancelled: "لغو شده",
};

// وضعیت‌هایی که در آن‌ها فرایند پایان یافته است
const TERMINAL_STATUSES = [STATUS.COMPLETED, STATUS.CANCELLED, STATUS.EXPERT_REJECTED];

const APPLICANT_ROLES = Object.freeze({
  PRINCIPAL: "principal", // اصیل
  NATURAL_REP: "natural_rep", // نماینده قانونی شخص حقیقی
  LEGAL_REP: "legal_rep", // نماینده قانونی شخص حقوقی
});

const BASE_INFO = {
  applicantRoles: [
    { value: "principal", label: "اصیل" },
    { value: "natural_rep", label: "نماینده قانونی شخص حقیقی" },
    { value: "legal_rep", label: "نماینده قانونی شخص حقوقی" },
  ],
  representationVerificationMethods: [
    { value: "document_upload", label: "بارگذاری سند نمایندگی" },
    { value: "legal_db_inquiry", label: "استعلام پایگاه اطلاعات اشخاص حقوقی" },
  ],
  expertOpinions: [
    { value: "verified", label: "نمایندگی احراز شد" },
    { value: "not_verified", label: "نمایندگی احراز نشد" },
  ],
  // ---------- ملک ----------
  propertyTypes: [
    { value: "land", label: "زمین" },
    { value: "apartment", label: "آپارتمان" },
    { value: "villa", label: "ویلایی" },
    { value: "garden", label: "باغ" },
    { value: "shop", label: "مغازه" },
    { value: "other", label: "سایر" },
  ],
  propertyUsages: [
    { value: "residential", label: "مسکونی" },
    { value: "commercial", label: "تجاری" },
    { value: "office", label: "اداری" },
    { value: "agricultural", label: "کشاورزی" },
    { value: "industrial", label: "صنعتی" },
    { value: "other", label: "سایر" },
  ],
  ownershipTypes: [
    { value: "land", label: "عرصه" },
    { value: "building", label: "اعیان" },
    { value: "land_and_building", label: "عرصه و اعیان" },
  ],
  // ---------- ادعا ----------
  claimTypes: [
    { value: "ownership", label: "مالکیت عین" },
    { value: "easement", label: "حق ارتفاق" },
    { value: "usufruct", label: "حق انتفاع" },
    { value: "benefits_ownership", label: "مالکیت منافع" },
  ],
  easementTypes: [
    { value: "passage", label: "حق عبور" },
    { value: "conduit", label: "حق مجرا" },
    { value: "water_network", label: "حق شبکه آب" },
    { value: "other", label: "سایر" },
  ],
  usufructTypes: [
    { value: "lifetime", label: "عمری" },
    { value: "raqabi", label: "رقبی" },
    { value: "absolute", label: "مطلق" },
  ],
  personTypes: [
    { value: "natural", label: "حقیقی" },
    { value: "legal", label: "حقوقی" },
  ],
  documentTypes: [
    { value: "sale_contract", label: "مبایعه‌نامه" },
    { value: "promissory", label: "قولنامه" },
    { value: "settlement", label: "صلح‌نامه" },
    { value: "endowment", label: "وقف‌نامه" },
    { value: "lease_to_own", label: "قرارداد اجاره به شرط تملیک" },
    { value: "partition", label: "تقسیم‌نامه" },
    { value: "gift", label: "هبه‌نامه" },
    { value: "competent_authority_ruling", label: "رأی مرجع ذی‌صلاح" },
    { value: "farming_lease", label: "نسق زارعانه" },
    { value: "attestation", label: "استشهادیه" },
    { value: "presale", label: "مستند پیش‌فروش ساختمان" },
    { value: "will", label: "وصیت‌نامه" },
    { value: "inheritance_certificate", label: "گواهی حصر وراثت" },
    { value: "other", label: "سایر مستندات" },
  ],
  documentPartyRoles: [
    { value: "transferor", label: "انتقال‌دهنده حق" },
    { value: "transferee", label: "انتقال‌گیرنده حق" },
    { value: "witness", label: "شاهد" },
  ],
  guidanceProviders: [
    { value: "expert", label: "کارشناس ثبتی و حقوقی" },
    { value: "ai", label: "ابزار هوش مصنوعی" },
  ],
  // ---------- گواهی اقدام ----------
  actionAuthorities: [
    { value: "registration_org", label: "سازمان ثبت" },
    { value: "judiciary", label: "قوه قضاییه" },
    { value: "village_organizing_board", label: "هیئت ساماندهی" },
    { value: "assignment_board", label: "هیئت تعیین تکلیف" },
    { value: "other", label: "سایر" },
  ],
  actionTypes: [
    { value: "court_lawsuit", label: "طرح دعوا در مراجع قضایی" },
    { value: "first_registration", label: "ثبت اولیه" },
    { value: "village_board_request", label: "طرح تقاضا در هیئت ساماندهی" },
    { value: "assignment_board_request", label: "طرح تقاضا در هیئت تعیین تکلیف" },
    { value: "other", label: "سایر" },
  ],
};

const valuesOf = (list) => list.map((i) => i.value);
const labelOf = (list, value) => list.find((i) => i.value === value)?.label || value;

// قواعد عددی و زمانی اسناد الزامات
const RULES = {
  MIN_AGE: 18, // ردیف ۱ ماده ۶ هر سه سند
  CLAIM_VALIDITY_YEARS: 2, // گواهی اقدام - ماده ۶ ردیف ۶
  DECEASED_DEADLINE_MONTHS: 5, // گواهی اقدام - ماده ۷ ردیف ۲
  BENEFITS_MIN_YEARS: 2, // درج ادعا - ماده ۲۱ ردیف ۶
  // گواهی اقدام - ملاحظه ۱ ماده ۶: مبدأ دو سال برای ادعاهای نسخه آزمایشی
  CLAIM_SYSTEM_LAUNCH_DATE: process.env.CLAIM_SYSTEM_LAUNCH_DATE || null,
  // نقشه - ماده ۱۷: حداکثر فاصله موقعیت عکس‌ها / حضور نقشه‌بردار از مختصات ملک (متر)
  SURVEY_MAX_DISTANCE_M: Number(process.env.SURVEY_MAX_DISTANCE_M || 500),
  SURVEY_PHOTO_COUNT: 4,
};

module.exports = {
  ROLES,
  ROLE_LABELS,
  SERVICE_TYPES,
  SERVICE_LABELS,
  SERVICE_PREFIX,
  STATUS,
  STATUS_LABELS,
  TERMINAL_STATUSES,
  APPLICANT_ROLES,
  BASE_INFO,
  RULES,
  valuesOf,
  labelOf,
};
