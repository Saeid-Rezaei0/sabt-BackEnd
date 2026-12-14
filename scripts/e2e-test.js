/**
 * تست end-to-end سه خدمت (نقشه ← ادعا ← گواهی اقدام) روی سرور در حال اجرا
 *   node scripts/e2e-test.js [baseUrl]                 (پیش‌فرض http://localhost:4010)
 *   E2E_GOV_FEE=1 node scripts/e2e-test.js             (وقتی سرور با MOCK_GOV_FEE_AMOUNT>0 اجرا شده)
 * پیش‌نیاز: NODE_ENV=development ، ORG_GATEWAY_MODE=mock ، MOCK_DECEASED_NATIONAL_CODES شامل 1000000001
 * ⚠️ کاربر، درخواست و تعرفه واقعی در دیتابیس می‌سازد؛ فقط روی محیط توسعه اجرا شود.
 */
const BASE = process.argv[2] || "http://localhost:4010";
require("dotenv").config({ path: require("path").resolve(__dirname, "../.env") });
const ADMIN = {
  username: process.env.ADMIN_PHONE || process.env.SABT_ADMIN_PHONE || "09120000000",
  password: process.env.ADMIN_PASSWORD || process.env.SABT_ADMIN_PASSWORD || "Admin@12345",
};
const GOV_FEE_MODE = process.env.E2E_GOV_FEE === "1";

let passed = 0;
let failed = 0;
function check(name, cond, extra) {
  if (cond) {
    passed++;
    console.log(`  ✅ ${name}`);
  } else {
    failed++;
    console.log(`  ❌ ${name}`, extra !== undefined ? JSON.stringify(extra).slice(0, 700) : "");
  }
}

// تولید کد ملی معتبر
function nc(nine) {
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(nine[i]) * (10 - i);
  const r = sum % 11;
  return nine + (r < 2 ? r : 11 - r);
}
const rnd9 = () => String(Math.floor(100000000 + Math.random() * 899999999));
const newNC = () => nc(rnd9());
const rndPhone = () => "09" + String(Math.floor(100000000 + Math.random() * 899999999));

async function api(session, method, path, body, isForm) {
  const headers = {};
  if (session) {
    headers.Authorization = `Bearer ${session.token}`;
    headers["x-session-token"] = session.sessionToken;
  }
  let payload;
  if (isForm) payload = body;
  else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const res = await fetch(BASE + path, { method, headers, body: payload });
  const ct = res.headers.get("content-type") || "";
  const json = ct.includes("application/json") && !path.startsWith("/api/files/") ? await res.json().catch(() => ({})) : {};
  return { status: res.status, ...json };
}

async function login(username, password) {
  let r = await api(null, "POST", "/api/auth/login", { username, password });
  // احراز دومرحله‌ای (مدیر): کد در development با devCode برمی‌گردد
  if (r.mfaRequired) r = await api(null, "POST", "/api/auth/mfa/verify", { mfaToken: r.mfaToken, code: r.devCode });
  if (!r.success) throw new Error(`login failed for ${username}: ${JSON.stringify(r)}`);
  return { token: r.token, sessionToken: r.sessionToken, user: r.user };
}

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);
async function upload(session, kind, extra = {}, { type = "image/png", name = "file.png", data = PNG } = {}) {
  const form = new FormData();
  form.append("kind", kind);
  for (const [k, v] of Object.entries(extra)) form.append(k, String(v));
  form.append("file", new Blob([data], { type }), name);
  return api(session, "POST", "/api/files", form, true);
}
const uploadId = async (...a) => (await upload(...a)).file?.id;
async function downloadFile(session, id) {
  const headers = { Authorization: `Bearer ${session.token}`, "x-session-token": session.sessionToken };
  const res = await fetch(`${BASE}/api/files/${id}`, { headers });
  return { status: res.status, body: Buffer.from(await res.arrayBuffer()) };
}

// ============================================================

async function main() {
  console.log(`\n🔗 ${BASE}`);
  const health = await fetch(BASE + "/health").then((r) => r.json());
  check("health", health.status === "ok");

  // ==================== کاربران ====================
  console.log("\n👤 مدیریت کاربران");
  const admin = await login(ADMIN.username, ADMIN.password);
  check("ورود مدیر", admin.user.role === "admin");

  const people = {};
  const mk = async (key, role, extra = {}) => {
    const data = {
      firstName: "کاربر",
      lastName: `تست ${key}`,
      nationalCode: newNC(),
      phone: rndPhone(),
      email: `${key}.${Date.now()}@test.local`,
      role,
      password: "Passw0rd!x",
      ...extra,
    };
    const r = await api(admin, "POST", "/api/admin/users", data);
    check(`ساخت کاربر ${key} (${role})`, r.status === 201, r);
    people[key] = data;
    return data;
  };
  await mk("operator", "operator");
  await mk("expert", "legal_expert");
  await mk("surveyor", "surveyor");
  await mk("applicant", "applicant", { birthDate: "1990-05-20" });
  await mk("applicant2", "applicant", { birthDate: "1985-03-10" });
  await mk("stranger", "applicant");
  await mk("auditor", "org_auditor");

  const dup = await api(admin, "POST", "/api/admin/users", { ...people.operator, email: null });
  check("کد ملی تکراری → 409", dup.status === 409, dup);
  const bad = await api(admin, "POST", "/api/admin/users", { ...people.operator, nationalCode: "1234567890", phone: rndPhone() });
  check("کد ملی نامعتبر → 400", bad.status === 400, bad);

  for (const [type, amount] of [["map", 8000000], ["claim", 5000000], ["action_certificate", 5000000]]) {
    const r = await api(admin, "PATCH", `/api/admin/tariffs/${type}`, { orgMaxAmount: 10000000, amount, expertReviewFee: 1000000 });
    check(`تعرفه ${type}`, r.success, r);
  }
  const badTariff = await api(admin, "PATCH", "/api/admin/tariffs/map", { amount: 12000000 });
  check("تعرفه بیشتر از سقف سازمان → 400", badTariff.status === 400, badTariff);

  const op = await login(people.operator.phone, people.operator.password);
  const expert = await login(people.expert.phone, people.expert.password);
  const surveyor = await login(people.surveyor.phone, people.surveyor.password);
  const auditor = await login(people.auditor.phone, people.auditor.password);
  check("اپراتور به پنل مدیر دسترسی ندارد", (await api(op, "GET", "/api/admin/users")).status === 403);

  const A = people.applicant;
  const A2 = people.applicant2;
  const applicantBlock = (p, extra = {}) => ({ nationalCode: p.nationalCode, mobile: p.phone, sanaRegistered: true, role: "principal", ...extra });

  // consent helper
  async function toStage(session, base, id, expectStatus) {
    const p = await api(session, "POST", `${base}/${id}/pay`);
    const s = await api(session, "POST", `${base}/${id}/submit`);
    if (s.status !== 200) return { submit: s, pay: p };
    const v = await api(session, "POST", `${base}/${id}/consent/verify`, { otp: s.devOtp });
    return { submit: s, verify: v, ok: v.request?.status === expectStatus };
  }

  // ==================== ۱. تهیه نقشه ثبتی ====================
  console.log("\n🗺️  سند الزامات تهیه نقشه ثبتی");
  const LOC = { lat: 35.7, lng: 51.4 };
  const mapBody = {
    applicant: applicantBlock(A),
    province: "تهران",
    county: "تهران",
    city: "تهران",
    location: LOC,
    address: "تهران، خیابان آزادی، پلاک ۱",
    postalCode: "1234567890",
    propertyType: "apartment",
    approximateArea: 120,
    usage: "residential",
    ownershipType: "land_and_building",
    hasBuildings: true,
    annexCount: 2,
    grantAccess: true,
    accessList: [A2.nationalCode],
    surveyorNationalCode: people.surveyor.nationalCode,
  };
  let r = await api(op, "POST", "/api/maps", { ...mapBody, grantAccess: true, accessList: [] });
  check("ماده ۷: دسترسی بدون لیست → 400", r.status === 400, r);
  r = await api(op, "POST", "/api/maps", { ...mapBody, surveyorNationalCode: people.operator.nationalCode });
  check("ماده ۱۳: نقشه‌بردار غیرمجاز → 400", r.status === 400, r);
  r = await api(op, "POST", "/api/maps", mapBody);
  check("مرحله یک نقشه (علی‌الحساب ۸ میلیون)", r.status === 201 && r.request.feeAmount === 8000000 && !!r.request.surveyorUserId, r);
  const mapId = r.request.id;

  const flow = await toStage(op, "/api/maps", mapId, "surveying");
  check("مرحله دو: کنترل سازمان + رضایت → نقشه‌برداری", flow.ok, flow);

  r = await api(surveyor, "GET", "/api/maps");
  check("کارتابل نقشه‌بردار", r.items?.some((i) => i.id === mapId), r.items?.length);
  r = await api(op, "POST", `/api/maps/${mapId}/survey/check-in`, { location: LOC });
  check("فقط نقشه‌بردار حضور ثبت می‌کند (403)", r.status === 403, r);
  r = await api(surveyor, "POST", `/api/maps/${mapId}/survey`, { photoFileIds: [1, 2, 3, 4], mapFileId: 5, descriptiveInfo: { a: 1 } });
  check("ثبت نقشه بدون احراز حضور → 409", r.status === 409, r);
  r = await api(surveyor, "POST", `/api/maps/${mapId}/survey/check-in`, { location: { lat: 35.75, lng: 51.4 } });
  check("تبصره ماده ۱۶: نقشه‌بردار دور از ملک → 422", r.status === 422, r);
  r = await api(surveyor, "POST", `/api/maps/${mapId}/survey/check-in`, { location: { lat: 35.7003, lng: 51.4002 } });
  check("احراز حضور نقشه‌بردار در محل", r.success && r.request.survey.presence?.distance < 100, r);

  r = await upload(surveyor, "survey_photo");
  check("عکس بدون لوکیشن تگ → 400", r.status === 400, r);
  const photos = [];
  for (const [dl, dg] of [[0.0005, 0], [0, 0.0005], [-0.0005, 0], [0, -0.0005]]) {
    photos.push(await uploadId(surveyor, "survey_photo", { lat: LOC.lat + dl, lng: LOC.lng + dg }));
  }
  const farPhoto = await uploadId(surveyor, "survey_photo", { lat: 35.8, lng: 51.4 });
  const mapGeoJSON = Buffer.from('{"type":"FeatureCollection","features":[]}');
  const mapFile = await uploadId(surveyor, "map_file", {}, { type: "application/json", name: "map.geojson", data: mapGeoJSON });
  check("آپلود ۴ عکس با موقعیت + فایل نقشه", photos.every(Boolean) && !!mapFile && !!farPhoto);
  const descriptiveInfo = { area: 118.5, floors: 4, unit: 2, boundaries: { north: "خیابان", south: "پلاک ۳" } };

  r = await api(surveyor, "POST", `/api/maps/${mapId}/survey`, { photoFileIds: photos.slice(0, 3), mapFileId: mapFile, descriptiveInfo });
  check("ماده ۱۷: کمتر از ۴ عکس → 400", r.status === 400, r);
  r = await api(surveyor, "POST", `/api/maps/${mapId}/survey`, { photoFileIds: [...photos.slice(0, 3), farPhoto], mapFileId: mapFile, descriptiveInfo });
  check("ماده ۱۷: عکس با موقعیت نامنطبق → 400", r.status === 400 && r.errors?.some((e) => e.message.includes(String(farPhoto))), r);
  r = await api(surveyor, "POST", `/api/maps/${mapId}/survey`, { photoFileIds: photos, mapFileId: mapFile, descriptiveInfo });
  check("ثبت نقشه + اطلاعات توصیفی → انتظار تأیید متقاضی", r.request?.status === "awaiting_applicant_approval", r);

  r = await api(op, "POST", `/api/maps/${mapId}/applicant-approval`, { approved: false, notes: "ضلع شمالی اشتباه است" });
  check("عدم تأیید متقاضی → بازگشت به نقشه‌برداری", r.request?.status === "surveying", r);
  r = await api(surveyor, "POST", `/api/maps/${mapId}/survey`, { photoFileIds: photos, mapFileId: mapFile, descriptiveInfo: { ...descriptiveInfo, fixed: true } });
  check("اصلاح نقشه توسط نقشه‌بردار", r.request?.status === "awaiting_applicant_approval", r);

  r = await api(op, "POST", `/api/maps/${mapId}/final-cost`, { finalAmount: 7000000, reason: "مساحت کمتر" });
  check("ماده ۱۸: هزینه نهایی کمتر → عودت اختلاف", r.request?.refundedAmount === 1000000 && r.request.dueAmount === 0, r.request);
  r = await api(op, "POST", `/api/maps/${mapId}/final-cost`, { finalAmount: 9000000, reason: "منضمات بیشتر" });
  check("ماده ۱۸: هزینه نهایی بیشتر → مابه‌التفاوت", r.request?.dueAmount === 2000000, r.request);
  r = await api(op, "POST", `/api/maps/${mapId}/applicant-approval`, { approved: true });
  check("تأیید متقاضی ولی مابه‌التفاوت پرداخت نشده → next=pay", r.next === "pay" && r.request.status === "awaiting_applicant_approval", r);
  r = await api(op, "POST", `/api/maps/${mapId}/finalize`);
  check("ارسال بدون پرداخت مابه‌التفاوت → 402", r.status === 402, r);
  r = await api(op, "POST", `/api/maps/${mapId}/pay`);
  check("پرداخت مابه‌التفاوت (extra_charge)", r.payment?.type === "extra_charge" && r.payment.amount === 2000000, r.payment);
  r = await api(op, "POST", `/api/maps/${mapId}/finalize`);
  check("ماده ۱۹: صدور کد رهگیری نقشه", r.request?.status === "completed" && /^MAP\d{16}$/.test(r.request.trackingCode), r);
  const MAP_CODE = r.request?.trackingCode;

  const applicant2Session = await login(A2.phone, A2.password);
  const strangerSession = await login(people.stranger.phone, people.stranger.password);
  const dl1 = await downloadFile(applicant2Session, mapFile);
  check("MinIO: آپلود و دریافت فایل نقشه بدون تغییر محتوا", dl1.status === 200 && dl1.body.equals(mapGeoJSON), { status: dl1.status, size: dl1.body.length });
  const dl2 = await api(strangerSession, "GET", `/api/files/${mapFile}`);
  check("شخص بدون دسترسی فایل نقشه را دریافت نمی‌کند (403)", dl2.status === 403);

  // ==================== ۲. درج ادعا ====================
  console.log("\n📜 سند الزامات درج ادعا (نسخه دوم اصلاحی)");
  const claimBody = {
    applicant: applicantBlock(A, { birthDate: A.birthDate }),
    postalCode: "1234567890",
    informedOfNote5: true,
    mapTrackingCode: MAP_CODE,
    claimType: "ownership",
  };
  r = await api(op, "POST", "/api/claims", { ...claimBody, informedOfNote5: false });
  check("ماده ۶ ردیف ۷: عدم اطلاع از تبصره ۵ → 400", r.status === 400, r);
  r = await api(op, "POST", "/api/claims", { ...claimBody, applicant: { ...claimBody.applicant, birthDate: undefined } });
  check("ماده ۶ ردیف ۲: تاریخ تولد الزامی → 400", r.status === 400, r);

  r = await api(op, "POST", "/api/claims", { ...claimBody, applicant: { ...claimBody.applicant, birthDate: "1991-01-01" } });
  let f = await toStage(op, "/api/claims", r.request.id, "stage3");
  check("تاریخ تولد مغایر با ثبت احوال → بازگشت", f.submit.status === 422 && f.submit.errors.some((e) => e.field === "applicant.birthDate"), f.submit);

  r = await api(op, "POST", "/api/claims", { ...claimBody, applicant: applicantBlock(people.stranger, { birthDate: "1990-01-01" }) });
  f = await toStage(op, "/api/claims", r.request.id, "stage3");
  check("ماده ۶ ردیف ۸: بدون جواز دسترسی به نقشه → بازگشت", f.submit.status === 422 && f.submit.errors.some((e) => e.field === "mapTrackingCode"), f.submit);

  r = await api(op, "POST", "/api/claims", claimBody);
  check("مرحله یک ادعا", r.status === 201 && r.request.mapTrackingCode === MAP_CODE, r);
  const claimId = r.request.id;
  f = await toStage(op, "/api/claims", claimId, "stage3");
  check("مرحله دو: رضایت → مرحله سه + نقشه و اطلاعات توصیفی (ماده ۱۴)", f.ok && f.verify.request.orgData.map?.descriptiveInfo?.fixed === true, f.verify?.request?.orgData);

  const docFile = await uploadId(op, "claim_document");
  const docs = [{
    docType: "sale_contract", number: "۱۲۳", date: "2015-04-01", fileId: docFile,
    parties: [
      { personType: "natural", name: "فروشنده نمونه", nationalId: newNC(), fatherName: "حسن", role: "transferor" },
      { personType: "natural", name: "کاربر تست", nationalId: A.nationalCode, role: "transferee" },
    ],
  }];
  const property = { propertyType: "apartment", usage: "residential", mainPlate: "۱۲", subPlate: "۳۴" };
  r = await api(op, "POST", `/api/claims/${claimId}/stage3`, { mapApproved: true, property, documents: docs, ownership: { ownershipType: "land_and_building", othersHaveEasement: false, totalShares: 6 } });
  check("تبصره ۱ ماده ۱۸: سهم کل بدون سهم جزء → 400", r.status === 400, r);
  r = await api(op, "POST", `/api/claims/${claimId}/stage3`, { mapApproved: true, property, documents: docs, ownership: { ownershipType: "land_and_building", othersHaveEasement: true, shareText: "شش دانگ" } });
  check("تبصره ۲ ماده ۱۸: حق ارتفاق دیگران بدون جزئیات → 400", r.status === 400, r);
  r = await api(op, "POST", `/api/claims/${claimId}/stage3`, {
    mapApproved: true, property, documents: docs,
    ownership: { ownershipType: "land_and_building", othersHaveEasement: true, totalShares: 6, partShares: 6,
      easements: [{ easementType: "passage", address: "ملک مجاور شرقی", description: "حق عبور از حیاط" }] },
  });
  const CLAIM_CODE = r.request?.trackingCode;
  if (GOV_FEE_MODE) {
    check("تبصره ماده ۲۲: حقوق دولتی → انتظار واریز", r.request?.status === "awaiting_gov_fee" && r.request.orgData.governmentFee > 0, r);
    r = await api(op, "POST", `/api/claims/${claimId}/gov-fee`, { reference: "TREASURY-123" });
    check("واریز حقوق دولتی → درج ادعا", r.request?.status === "completed", r);
    console.log(`\n${failed ? "❌" : "✅"} ${passed} passed, ${failed} failed\n`);
    process.exit(failed ? 1 : 0);
  }
  check("ماده ۲۲: درج ادعا + کد رهگیری + فایل گواهی", r.request?.status === "completed" && /^CLM\d{16}$/.test(CLAIM_CODE) && !!r.request.orgData.certificateFileId, r);
  const certId = r.request?.orgData?.certificateFileId;
  const applicantSession = await login(A.phone, A.password);
  check("متقاضی فایل گواهی درج ادعا را دریافت می‌کند", (await api(applicantSession, "GET", `/api/files/${certId}`)).status === 200);

  // حق ارتفاق - تبصره ۲ ماده ۷
  const easeBody = { ...claimBody, claimType: "easement", easement: { isOfficialOwnerOfDominant: false, dominantClaimTrackingCode: CLAIM_CODE } };
  r = await api(op, "POST", "/api/claims", { ...easeBody, applicant: applicantBlock(A2, { birthDate: A2.birthDate }) });
  f = await toStage(op, "/api/claims", r.request.id, "stage3");
  check("تبصره ۲ ماده ۷: ادعای ملک صاحب حق متعلق به مدعی نیست → بازگشت", f.submit.status === 422 && f.submit.errors.some((e) => e.field === "easement.dominantClaimTrackingCode"), f.submit);

  r = await api(op, "POST", "/api/claims", easeBody);
  const easeId = r.request.id;
  f = await toStage(op, "/api/claims", easeId, "stage3");
  check("ادعای حق ارتفاق (مالک غیررسمی) → مرحله سه", f.ok, f.submit);
  r = await api(op, "POST", `/api/claims/${easeId}/stage3`, {
    mapApproved: true, property, documents: [{ ...docs[0], fileId: await uploadId(op, "claim_document") }],
    easement: { easementType: "conduit", address: "ملک مجاور غربی", description: "حق مجرای آب" },
  });
  check("ماده ۱۹: درج ادعای حق ارتفاق", r.request?.status === "completed", r);

  // حق ارتفاق - تبصره ۱ ماده ۷ (مالک رسمی)
  r = await api(op, "POST", "/api/claims", {
    ...claimBody, claimType: "easement",
    easement: { isOfficialOwnerOfDominant: true, registry: { unit: "تهران", section: "۱۱", district: "۲", mainPlate: "۱۲", subPlate: "۳۴", separatedFrom: "۵" } },
  });
  f = await toStage(op, "/api/claims", r.request.id, "stage3");
  check("تبصره ۱ ماده ۷: مالک رسمی با مشخصات ثبتی → مرحله سه", f.ok, f.submit);

  // حق انتفاع عمری با شخص مبنای فوت‌شده - تبصره ۱ ماده ۲۰
  r = await api(op, "POST", "/api/claims", { ...claimBody, claimType: "usufruct" });
  const usuId = r.request.id;
  await toStage(op, "/api/claims", usuId, "stage3");
  const usuDoc = await uploadId(op, "claim_document");
  const usufruct = { transferorPersonType: "natural", transferorId: newNC(), transferorName: "انتقال‌دهنده", startDate: "2020-01-01", usufructType: "lifetime", lifetime: { basisNationalCode: "1000000001", basisBirthDate: "1950-01-01" } };
  r = await api(op, "POST", `/api/claims/${usuId}/stage3`, { mapApproved: true, property, documents: [{ ...docs[0], fileId: usuDoc }], usufruct });
  check("تبصره ۱ ماده ۲۰: شخص مبنای عمری فوت‌شده → بازگشت", r.status === 422 && r.errors?.some((e) => e.message.includes("زنده")), r);
  r = await api(op, "POST", `/api/claims/${usuId}/stage3`, { mapApproved: true, property, documents: [{ ...docs[0], fileId: usuDoc }], usufruct: { ...usufruct, lifetime: { basisNationalCode: A2.nationalCode, basisBirthDate: A2.birthDate } } });
  check("ماده ۲۰: درج ادعای حق انتفاع عمری", r.request?.status === "completed", r);

  // مالکیت منافع - ماده ۲۱
  r = await api(op, "POST", "/api/claims", { ...claimBody, claimType: "benefits_ownership" });
  const benId = r.request.id;
  await toStage(op, "/api/claims", benId, "stage3");
  const benefits = { ownershipType: "building", transferorPersonType: "natural", transferorId: newNC(), transferorName: "موجر", startDate: "2026-01-01", endDate: "2027-06-01" };
  r = await api(op, "POST", `/api/claims/${benId}/stage3`, { mapApproved: true, property, documents: [{ ...docs[0], fileId: await uploadId(op, "claim_document") }], benefitsOwnership: benefits });
  check("ماده ۲۱: فاصله انقضا و مبدأ کمتر از دو سال → 400", r.status === 400, r);
  r = await api(op, "POST", `/api/claims/${benId}/stage3`, { mapApproved: true, property, documents: [{ ...docs[0], fileId: await uploadId(op, "claim_document") }], benefitsOwnership: { ...benefits, endDate: "2030-01-01" } });
  check("ماده ۲۱: درج ادعای مالکیت منافع", r.request?.status === "completed", r);

  // راهنمایی ثبتی - ماده ۲۳
  r = await api(op, "POST", `/api/claims/${claimId}/guidance`, {
    legalActionType: "طرح دعوای الزام به تنظیم سند رسمی",
    process: "مراجعه به دادگاه محل وقوع ملک و طرح دعوا",
    requiredDocuments: ["مبایعه‌نامه", "کد رهگیری نقشه", "گواهی درج ادعا"],
    providedBy: "expert",
    expertNationalCode: people.expert.nationalCode,
    fee: 2000000,
  });
  check("ماده ۲۳: راهنمایی ثبتی با هزینه توافقی", r.request?.guidance?.fee === 2000000 && r.request.dueAmount === 2000000, r);
  r = await api(op, "POST", `/api/claims/${claimId}/pay`);
  check("پرداخت هزینه راهنمایی (guidance_fee)", r.payment?.type === "guidance_fee", r.payment);

  // ==================== ۳. درج گواهی اقدام ====================
  console.log("\n📄 سند الزامات درج گواهی اقدام");
  const actBody = { applicant: applicantBlock(A), isClaimantDeceased: false, claimTrackingCode: CLAIM_CODE };
  r = await api(op, "POST", "/api/action-certificates", actBody);
  const actId = r.request.id;
  r = await api(op, "POST", `/api/action-certificates/${actId}/submit`);
  check("ارسال بدون پرداخت → 402", r.status === 402, r);
  f = await toStage(op, "/api/action-certificates", actId, "stage3");
  check("ادعای درج‌شده در همین سامانه → مرحله سه + اطلاعات ادعا", f.ok && f.verify.request.orgData.claim.mapTrackingCode === MAP_CODE, f.verify?.request?.orgData);
  r = await api(op, "POST", `/api/action-certificates/${actId}/consent/verify`, { otp: "123456" });
  check("تأیید مجدد رضایت → 409", r.status === 409, r);
  const cert = await uploadId(op, "action_certificate");
  r = await api(op, "POST", `/api/action-certificates/${actId}/certificate`, { claimInfoConfirmed: true, authority: "judiciary", issueDate: "2026-11-01", actionType: "court_lawsuit", certificateFileId: cert });
  check("ماده ۱۷: درج گواهی اقدام → کد رهگیری", r.request?.status === "completed" && /^ACT\d{16}$/.test(r.request.trackingCode), r);

  r = await api(op, "POST", "/api/action-certificates", { ...actBody, applicant: applicantBlock(A2) });
  f = await toStage(op, "/api/action-certificates", r.request.id, "stage3");
  check("ملاحظه ۲: ادعای متعلق به دیگری → بازگشت", f.submit.status === 422, f.submit);

  r = await api(op, "POST", "/api/action-certificates", { ...actBody, claimTrackingCode: `CLM-${A.nationalCode}-20240101` });
  const oldId = r.request.id;
  f = await toStage(op, "/api/action-certificates", oldId, "stage3");
  check("ملاحظه ۱: بیش از دو سال از درج ادعا → بازگشت", f.submit.status === 422 && f.submit.errors.some((e) => e.message.includes("دو سال")), f.submit);
  r = await api(op, "PUT", `/api/action-certificates/${oldId}`, { ...actBody, claimTrackingCode: `CLM-${A.nationalCode}-20260601` });
  check("اصلاح درخواست بازگشتی → پیش‌نویس", r.request?.status === "draft", r);

  // نماینده حقیقی + کارشناس
  const principalNC = newNC();
  const rep = async () => ({ principalNationalCode: principalNC, document: { fileId: await uploadId(op, "representation_doc"), date: "2026-05-01" } });
  const repBody = async () => ({ applicant: applicantBlock(A, { role: "natural_rep" }), representation: await rep(), expertNationalCode: people.expert.nationalCode, isClaimantDeceased: false, claimTrackingCode: `CLM-${principalNC}-20260301` });
  r = await api(op, "POST", "/api/action-certificates", await repBody());
  const repId = r.request.id;
  check("ماده ۱۲: هزینه کارشناس محاسبه شد", r.request?.expertFeeAmount === 1000000 && r.request.needsExpertReview, r);
  await api(op, "POST", `/api/action-certificates/${repId}/pay`);
  r = await api(op, "POST", `/api/action-certificates/${repId}/submit`);
  check("ارجاع به کارشناس", r.next === "expert_review", r);
  check("کارشناس به درخواست دیگران دسترسی ندارد", (await api(expert, "GET", `/api/action-certificates/${actId}`)).status === 403);
  r = await api(expert, "POST", `/api/action-certificates/${repId}/expert-review`, { opinion: "not_verified", notes: "سند مخدوش" });
  check("عدم احراز → توقف + عودت وجه به جز هزینه کارشناس", r.request?.status === "expert_rejected" && r.request.refundedAmount === 5000000, r.request);

  r = await api(op, "POST", "/api/action-certificates", await repBody());
  const rep2 = r.request.id;
  await api(op, "POST", `/api/action-certificates/${rep2}/pay`);
  await api(op, "POST", `/api/action-certificates/${rep2}/submit`);
  await api(expert, "POST", `/api/action-certificates/${rep2}/expert-review`, { opinion: "verified" });
  r = await api(op, "POST", `/api/action-certificates/${rep2}/submit`);
  check("احراز نمایندگی → ارسال به سازمان", r.request?.status === "awaiting_consent", r);

  // مدعی متوفی - ماده ۷
  const dec = { ...actBody, isClaimantDeceased: true, claimTrackingCode: "CLM-1000000001-20240101" };
  r = await api(op, "POST", "/api/action-certificates", { ...dec, deceased: { nationalCode: "1000000001", deathDate: "2026-10-01" } });
  f = await toStage(op, "/api/action-certificates", r.request.id, "stage3");
  check("ماده ۷: فوت اخیر (مهلت ۵ ماهه) → مرحله سه", f.ok, f.submit);
  r = await api(op, "POST", "/api/action-certificates", { ...dec, deceased: { nationalCode: "1000000001", deathDate: "2025-01-01" } });
  f = await toStage(op, "/api/action-certificates", r.request.id, "stage3");
  check("ماده ۷: مهلت گذشته → بازگشت", f.submit.status === 422 && f.submit.errors.some((e) => e.message.includes("مهلت")), f.submit);
  r = await api(op, "POST", "/api/action-certificates", { ...dec, applicant: applicantBlock(A, { role: "legal_rep" }), representation: { legalNationalId: "10101010103", verificationMethod: "legal_db_inquiry" }, deceased: { nationalCode: "1000000001", deathDate: "2026-10-01" } });
  check("پانویس ۱: نماینده حقوقی برای متوفی → 400", r.status === 400, r);

  r = await api(op, "POST", `/api/action-certificates/${oldId}/cancel`, { reason: "انصراف" });
  check("لغو + عودت کامل وجه", r.request?.status === "cancelled" && r.request.refundedAmount === r.request.paidAmount, r.request);

  const postKey = async (session, path, body, key) => {
    const res = await fetch(BASE + path, {
      method: "POST",
      headers: { Authorization: `Bearer ${session.token}`, "x-session-token": session.sessionToken, "Content-Type": "application/json", "Idempotency-Key": key },
      body: JSON.stringify(body),
    });
    return { status: res.status, ...(await res.json().catch(() => ({}))) };
  };
  const PAID = { confirmed: true, reference: "POS-123456" };
  // ==================== داده‌های اولیه (اطلاعات پایه) ====================
  console.log("\n🗂️  داده‌های اولیه (اطلاعات پایه)");
  r = await api(op, "GET", "/api/base-info");
  const sanaCat = r.categories?.find((c) => c.key === "sanaStatuses");
  check("اطلاعات پایه: وضعیت ثبت نام در سامانه ثنا طبق سند",
    sanaCat?.items?.map((i) => i.label).join("|") === "در سامانه ثنا ثبت نام کرده است|در سامانه ثنا ثبت نام نکرده است", sanaCat);
  const catLabels = (k) => (r.categories?.find((c) => c.key === k)?.items || []).filter((i) => i.isActive !== false && i.isDefault).map((i) => i.label).join("|");
  check("اطلاعات پایه مو به مو طبق اسناد (نوع ملک، کاربری، نقش، مرجع/نوع اقدام، راهنمایی)",
    catLabels("propertyTypes") === "زمین|آپارتمان|ویلایی" &&
    catLabels("propertyUsages") === "مسکونی|تجاری|اداری|کشاورزی" &&
    catLabels("ownershipTypes") === "عرصه|اعیان|عرصه و اعیان" &&
    catLabels("documentPartyRoles") === "انتقال‌دهنده حق|انتقال‌گیرنده حق|شاهد" &&
    catLabels("actionAuthorities") === "سازمان ثبت|قوه قضاییه|هیئت سامان دهی|هیئت تعیین تکلیف" &&
    catLabels("actionTypes") === "طرح دعوا در مراجع قضایی|ثبت اولیه|طرح تقاضا در هیئت سامان دهی|طرح تقاضا در هیئت تعیین تکلیف" &&
    catLabels("guidanceProviders") === "کارشناس ثبتی و حقوقی|ابزارهای هوش مصنوعی",
    r.categories?.map((c) => [c.key, catLabels(c.key)]));
  r = await api(expert, "POST", "/api/base-info/items", { category: "propertyTypes", label: "ویلایی" });
  check("فقط مدیر و کارمند کارگزاری اطلاعات پایه را تغییر می‌دهند (403)", r.status === 403, r);
  r = await api(admin, "POST", "/api/base-info/items", { category: "sanaStatuses", label: "در حال ثبت نام در سامانه ثنا", registered: false });
  check("افزودن گزینه به «وضعیت ثبت نام متقاضی در سامانه ثنا قوه قضاییه»", r.status === 201 && r.item?.value?.startsWith("false_"), r);
  const sanaExtra = r.item;
  r = await postKey(op, "/api/maps?submit=1", { ...mapBody, applicant: applicantBlock(A, { sanaRegistered: sanaExtra?.value }), payment: PAID }, `e2e-${Date.now()}-sana`);
  check("گزینه افزوده ثنا (ثبت نام نکرده) → ثبت + بازگشت با علت سازمان",
    r.status === 201 && r.outcome === "returned" && r.request?.stage1?.applicantSanaStatus === sanaExtra?.value, r);
  r = await api(admin, "DELETE", `/api/base-info/items/${sanaExtra?.id}`);
  check("حذف گزینه افزوده‌شده + پیام", r.status === 200 && r.message === "گزینه حذف شد", r);
  r = await api(admin, "POST", "/api/base-info/items", { category: "propertyTypes", label: "ویلایی تست" });
  check("افزودن گزینه به نوع ملک + پیام", r.status === 201 && !!r.message, r);
  const newItem = r.item;
  r = await api(op, "GET", "/api/maps/base-info");
  check("گزینه جدید در فرم‌ها در دسترس است", r.propertyTypes?.some((o) => o.value === newItem?.value), r.propertyTypes);
  r = await api(op, "POST", "/api/maps", { ...mapBody, propertyType: newItem?.value });
  check("ثبت درخواست با گزینه جدید اطلاعات پایه", r.status === 201, r);
  r = await api(admin, "PUT", `/api/base-info/items/${newItem?.id}`, { label: "ویلایی (ویرایش)" });
  check("ویرایش عنوان گزینه", r.item?.label === "ویلایی (ویرایش)" && !!r.message, r);
  const [sanaYes, sanaNo] = sanaCat?.items || [];
  r = await api(admin, "DELETE", `/api/base-info/items/${sanaNo?.id}`);
  check("حذف گزینه پیش‌فرض سند (قابل بازگردانی)", r.status === 200 && r.message?.includes("بازگردانی"), r);
  r = await api(admin, "DELETE", `/api/base-info/items/${sanaYes?.id}`);
  check("آخرین گزینه فعال فهرست حذف نمی‌شود → 400", r.status === 400, r);
  r = await api(admin, "PUT", `/api/base-info/items/${sanaNo?.id}`, { isActive: true });
  check("بازگردانی گزینه پیش‌فرض", r.status === 200 && r.item?.isActive === true, r);
  r = await api(admin, "PUT", `/api/base-info/items/${newItem?.id}`, { isActive: false });
  r = await api(op, "POST", "/api/maps", { ...mapBody, propertyType: newItem?.value });
  check("گزینه غیرفعال در ثبت پذیرفته نمی‌شود → 400", r.status === 400, r);
  r = await api(admin, "DELETE", `/api/base-info/items/${newItem?.id}`); // پاک‌سازی گزینه آزمایشی (حذف کامل)
  check("حذف کامل گزینه آزمایشی افزوده‌شده", r.status === 200 && r.message === "گزینه حذف شد", r);

  // ==================== ثبت یکجا، جلوگیری از ثبت تکراری، شبیه‌ساز ====================
  console.log("\n🧪 ثبت و ارسال یکجا + شبیه‌ساز سازمان");
  r = await postKey(op, "/api/maps?submit=1", mapBody, `e2e-${Date.now()}-p`);
  check("ثبت + ارسال بدون تأیید دریافت هزینه → ثبت شد، منتظر پرداخت (ماده ۱۱)", r.status === 201 && r.outcome === "payment_required" && r.request?.status === "draft", r.outcome);
  const key1 = `e2e-${Date.now()}-a`;
  const first = await postKey(op, "/api/maps", mapBody, key1);
  const second = await postKey(op, "/api/maps", mapBody, key1);
  check("Idempotency-Key: ارسال دوباره فرم، درخواست تکراری نمی‌سازد",
    first.status === 201 && second.status === 200 && second.duplicate === true && second.request?.id === first.request?.id, { first: first.status, second });

  r = await postKey(op, "/api/maps?submit=1", { ...mapBody, applicant: applicantBlock(A, { sanaRegistered: false }), payment: PAID }, `e2e-${Date.now()}-b`);
  check("ثبت + ارسال یکجا: «ثبت نام نکرده در ثنا» → ثبت شد و علت بازگشت در همان پاسخ",
    r.status === 201 && r.outcome === "returned" && r.request?.status === "returned"
    && r.orgErrors?.some((e) => e.message === "متقاضی باید در سامانه ثنا ثبت نام کرده باشد."), r);

  r = await api(op, "GET", "/api/simulator");
  check("شبیه‌ساز: فهرست سناریوها", r.kinds?.some((k) => k.kind === "sana_unregistered"), r);
  r = await api(op, "POST", "/api/simulator/rules", { kind: "sana_unregistered", value: A2.nationalCode });
  check("فقط مدیر سناریو اضافه می‌کند (403)", r.status === 403, r);
  r = await api(admin, "POST", "/api/simulator/rules", { kind: "sana_unregistered", value: A2.nationalCode, note: "e2e" });
  check("شبیه‌ساز: افزودن «متقاضی در ثنا ثبت نام نکرده»", r.status === 201 && !!r.rule?.id, r);
  const ruleId = r.rule?.id;
  r = await api(admin, "POST", "/api/simulator/rules", { kind: "sana_unregistered", value: A2.nationalCode });
  check("سناریوی تکراری → 400", r.status === 400, r);
  r = await postKey(op, "/api/maps?submit=1", { ...mapBody, applicant: applicantBlock(A2), accessList: [A.nationalCode], payment: PAID }, `e2e-${Date.now()}-c`);
  check("پاسخ سازمان شبیه‌سازی‌شده (ثبت نام در فرم «کرده» ولی ثنا «نکرده») → بازگشت با علت",
    r.outcome === "returned" && r.orgErrors?.some((e) => e.field === "applicant.sanaRegistered"), r);
  r = await api(admin, "DELETE", `/api/simulator/rules/${ruleId}`);
  check("حذف سناریو", r.success === true, r);
  r = await postKey(op, "/api/maps?submit=1", { ...mapBody, applicant: applicantBlock(A2), accessList: [A.nationalCode], payment: PAID }, `e2e-${Date.now()}-d`);
  check("پس از حذف سناریو: ارسال موفق و پیامک رضایت", r.outcome === "consent" && r.request?.status === "awaiting_consent", r);

  // ==================== مستندات داخل سرویس ====================
  r = await api(op, "GET", "/api/docs");
  check("مستندات: فهرست", r.status === 200, r);
  r = await api(op, "GET", "/api/docs/guide");
  check("مستندات: راهنمای سامانه", r.status === 200 && typeof r.content === "string" && r.content.length > 500, { status: r.status });
  r = await api(null, "GET", "/api/docs/guide");
  check("مستندات بدون ورود → 401", r.status === 401, r);

  // ==================== متقاضی و ناظر ====================
  console.log("\n📱 متقاضی و ناظر سازمان");
  r = await api(null, "POST", "/api/auth/send-code", { phone: rndPhone() });
  check("ورود OTP شماره ثبت‌نشده → پاسخ یکسان بدون کد (ضد Enumeration)", r.status === 200 && !r.code, r);
  r = await api(null, "POST", "/api/auth/send-code", { phone: A.phone });
  r = await api(null, "POST", "/api/auth/verify", { phone: A.phone, code: r.code });
  check("ورود متقاضی با OTP", r.success && r.user.role === "applicant", r);
  const appOtp = { token: r.token, sessionToken: r.sessionToken };
  r = await api(appOtp, "GET", "/api/claims?pageSize=50");
  check("متقاضی فقط ادعاهای خودش را می‌بیند", r.items?.length > 0 && r.items.every((i) => i.applicantNationalCode === A.nationalCode), r.items?.length);
  r = await api(appOtp, "POST", "/api/maps", { ...mapBody, applicant: applicantBlock(A2) });
  check("متقاضی برای کد ملی دیگری ثبت نمی‌کند (403)", r.status === 403, r);
  r = await api(appOtp, "GET", `/api/maps/${mapId}`);
  check("جزئیات نقشه + فایل‌ها + پرداخت‌ها + تاریخچه", r.request?.files?.length === 5 && r.request.payments.length >= 3 && r.request.events.length >= 10, { files: r.request?.files?.length, pay: r.request?.payments?.length, ev: r.request?.events?.length });

  r = await api(auditor, "GET", `/api/logs/exchange?requestId=${claimId}`);
  check("ماده ۴: Log تبادل با سازمان", r.items?.some((l) => l.operation === "registerClaim") && r.items.some((l) => l.operation === "getMap"), r.items?.map((l) => l.operation));
  check("رمز یکبارمصرف در Log ماسک شده", r.items?.filter((l) => l.operation === "verifyConsent").every((l) => l.requestBody.otp === "***"));
  check("متقاضی به Log دسترسی ندارد", (await api(appOtp, "GET", "/api/logs/exchange")).status === 403);

  // ==================== امنیت ====================
  console.log("\n🔐 امنیت");
  const h = await fetch(BASE + "/health");
  check("هدرهای امنیتی (CSP، X-Frame-Options، nosniff، no-store)",
    h.headers.get("content-security-policy")?.includes("default-src 'none'") && h.headers.get("x-frame-options") === "DENY" &&
    h.headers.get("x-content-type-options") === "nosniff" && h.headers.get("cache-control") === "no-store");
  const cors = await fetch(BASE + "/health", { headers: { Origin: "https://evil.example" } });
  check("CORS: دامنه غیرمجاز پذیرفته نمی‌شود", !cors.headers.get("access-control-allow-origin"));
  const noneJwt = Buffer.from('{"alg":"none"}').toString("base64url") + "." + Buffer.from(`{"sub":"1","sid":1}`).toString("base64url") + ".";
  check("JWT با alg=none رد می‌شود", (await api({ token: noneJwt, sessionToken: appOtp.sessionToken }, "GET", "/api/auth/me")).status === 401);
  r = await upload(op, "claim_document", {}, { type: "image/png", name: "x.png", data: Buffer.from("<script>alert(1)</script>") });
  check("فایل با محتوای جعلی (magic bytes) رد می‌شود", r.status === 400, r);
  const ref = await api(null, "POST", "/api/auth/refresh-token", { sessionToken: appOtp.sessionToken });
  check("چرخش توکن نشست", ref.success && ref.sessionToken && ref.sessionToken !== appOtp.sessionToken, ref);
  await new Promise((res) => setTimeout(res, 16000));
  r = await api(null, "POST", "/api/auth/refresh-token", { sessionToken: appOtp.sessionToken });
  check("استفاده مجدد از توکن قدیمی → 401 و ابطال همه نشست‌ها", r.status === 401, r);
  r = await api({ token: ref.token, sessionToken: ref.sessionToken }, "GET", "/api/auth/me");
  check("نشست جدید هم باطل شده است", r.status === 401, { status: r.status, message: r.message });
  for (let i = 0; i < 5; i++) await api(null, "POST", "/api/auth/login", { username: people.stranger.phone, password: "wrong-pass-1" });
  r = await api(null, "POST", "/api/auth/login", { username: people.stranger.phone, password: people.stranger.password });
  check("قفل حساب پس از ۵ تلاش ناموفق → 429", r.status === 429, r);
  r = await api(auditor, "GET", "/api/logs/security?event=auth.");
  check("Log امنیتی رویدادهای ورود را دارد", r.items?.some((e) => e.event === "auth.lockout") && r.items.some((e) => e.event === "auth.refresh.reuse_detected"), r.items?.map((e) => e.event).slice(0, 10));
  r = await api(auditor, "GET", "/api/logs/security/verify");
  check("زنجیره هش Log امنیتی سالم است", r.valid === true, r);
  r = await api(admin, "POST", `/api/admin/users/${people.stranger.id || (await api(admin, "GET", `/api/admin/users?search=${people.stranger.nationalCode}`)).items[0].id}/erase`, { confirm: true });
  check("حق فراموش شدن: حذف دائمی اطلاعات شخصی", r.success, r);
  r = await api(admin, "POST", "/api/admin/users", { ...people.stranger, nationalCode: newNC(), phone: rndPhone(), email: null, password: "12345678" });
  check("رمز ضعیف رد می‌شود", r.status === 400, r);

  console.log(`\n${failed ? "❌" : "✅"} ${passed} passed, ${failed} failed\n`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error("💥", e);
  process.exit(1);
});
