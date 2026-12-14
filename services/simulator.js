/**
 * شبیه‌ساز سازمان ثبت (ORG_GATEWAY_MODE=mock)
 *
 * هر سناریو می‌گوید «استعلام سازمان برای این مقدار منفی است» و پیام برگشتی سازمان
 * همان متن «ملاحظه» اسناد الزامات است. سناریوها از صفحه «شبیه‌ساز سازمان ثبت»
 * (فقط مدیر) یا متغیرهای محیطی MOCK_* تعریف می‌شوند.
 */
const { SimulationRule } = require("../models");
const { badRequest, notFound, conflict } = require("../utils/httpError");
const { isValidNationalCode, isValidLegalNationalId, isValidMobile, isValidPostalCode, toEnglishDigits } = require("../utils/validators");

const MODE = process.env.ORG_GATEWAY_MODE === "live" ? "live" : "mock";

const nc = (v) => isValidNationalCode(v);
const KINDS = [
  {
    kind: "sana_unregistered",
    env: "MOCK_SANA_UNREGISTERED",
    title: "متقاضی در سامانه ثنا ثبت نام نکرده است",
    input: "کد ملی متقاضی",
    valid: nc,
    effect: "متقاضی باید در سامانه ثنا ثبت نام کرده باشد.",
    hint: "راه ساده‌تر: در فرم، «وضعیت ثبت نام متقاضی در سامانه ثنا قوه قضاییه» را «در سامانه ثنا ثبت نام نکرده است» انتخاب کنید.",
  },
  {
    kind: "deceased",
    env: "MOCK_DECEASED_NATIONAL_CODES",
    title: "شخص در قید حیات نیست (فوت شده)",
    input: "کد ملی",
    valid: nc,
    effect: "متقاضی باید دارای شرط سن قانونی (بالای ۱۸ سال) و در قید حیات باشد / اصیل باید در قید حیات باشد",
  },
  {
    kind: "underage",
    env: "MOCK_UNDERAGE_NATIONAL_CODES",
    title: "متقاضی زیر ۱۸ سال است",
    input: "کد ملی متقاضی",
    valid: nc,
    effect: "متقاضی باید دارای شرط سن قانونی (بالای ۱۸ سال) و در قید حیات باشد",
  },
  {
    kind: "shahkar_mismatch",
    env: "MOCK_SHAHKAR_MISMATCH",
    title: "شماره تلفن همراه در سامانه شاهکار به نام متقاضی نیست",
    input: "شماره تلفن همراه",
    valid: isValidMobile,
    effect: "شماره تلفن باید در سامانه شاهکار به نام متقاضی ثبت شده باشد",
  },
  {
    kind: "not_legal_rep",
    env: "MOCK_NOT_LEGAL_REP_NATIONAL_CODES",
    title: "متقاضی در پایگاه اطلاعات اشخاص حقوقی نماینده ثبت‌شده نیست",
    input: "کد ملی متقاضی",
    valid: nc,
    effect:
      "در صورتی که گزینه «استعلام پایگاه اطلاعات اشخاص حقوقی» انتخاب شود، باید متقاضی در پایگاه اطلاعات اشخاص حقوقی به عنوان نماینده شخص حقوقی ثبت شده باشد.",
  },
  {
    kind: "not_heir",
    env: "MOCK_NOT_HEIR_NATIONAL_CODES",
    title: "متقاضی طبق گواهی انحصار وراثت از وراث متوفی نیست",
    input: "کد ملی متقاضی (یا اصیل)",
    valid: nc,
    effect:
      "متقاضی باید بر اساس گواهی انحصار وراثت (که از سازمان ثبت احوال استعلام می‌شود) یکی از وراث متوفی یا نماینده قانونی یکی از وراث باشد",
  },
  {
    kind: "postal_mismatch",
    env: "MOCK_POSTAL_MISMATCH",
    title: "کد پستی با املاک و اسکان متقاضی منطبق نیست",
    input: "کد پستی",
    valid: isValidPostalCode,
    effect: "باید با املاک و اسکان متقاضی منطبق باشد",
  },
  {
    kind: "not_registry_owner",
    env: "MOCK_NOT_REGISTRY_OWNER",
    title: "مدعی مالک رسمی ملک با مشخصات ثبتی اعلامی نیست",
    input: "کد ملی / شناسه ملی مدعی",
    valid: (v) => isValidNationalCode(v) || isValidLegalNationalId(v),
    effect: "مدعی باید مالک رسمی ملک با این مشخصات ثبتی باشد.",
  },
];
const kindOf = (k) => KINDS.find((x) => x.kind === k);

const envList = (name) =>
  (process.env[name] || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

/** آیا برای این مقدار سناریوی منفی تعریف شده است؟ (env یا جدول) */
async function has(kind, value) {
  const def = kindOf(kind);
  if (!def || value == null || value === "") return false;
  const v = toEnglishDigits(String(value));
  if (envList(def.env).includes(v)) return true;
  return Boolean(await SimulationRule.findOne({ where: { kind, value: v } }));
}

function assertMock() {
  if (MODE !== "mock") throw conflict("شبیه‌ساز فقط در حالت شبیه‌سازی (ORG_GATEWAY_MODE=mock) فعال است");
}

async function overview() {
  const rules = await SimulationRule.findAll({ order: [["id", "DESC"]] });
  return {
    mode: MODE,
    nationalCodeKinds: NATIONAL_CODE_KINDS,
    kinds: KINDS.map(({ valid, env, ...k }) => ({
      ...k,
      envValues: envList(env),
      rules: rules.filter((r) => r.kind === k.kind).map((r) => ({ id: r.id, value: r.value, note: r.note, createdAt: r.createdAt })),
    })),
  };
}

async function addRule(body = {}, userId) {
  assertMock();
  const def = kindOf(body.kind);
  if (!def) throw badRequest("نوع سناریو نامعتبر است");
  const value = toEnglishDigits(String(body.value || "").trim());
  if (!def.valid(value)) throw badRequest("اطلاعات ارسالی نامعتبر است", [{ field: "value", message: `${def.input} نامعتبر است` }]);
  const duplicate = () => badRequest("اطلاعات ارسالی نامعتبر است", [{ field: "value", message: "این سناریو قبلاً ثبت شده است" }]);
  if (await SimulationRule.findOne({ where: { kind: def.kind, value } })) throw duplicate();
  try {
    return await SimulationRule.create({ kind: def.kind, value, note: String(body.note || "").slice(0, 300) || null, createdBy: userId || null });
  } catch (e) {
    if (e.name === "SequelizeUniqueConstraintError") throw duplicate();
    throw e;
  }
}

/** سناریوهایی که مقدارشان کد ملی است (برای «افزودن یک کد ملی به همه سناریوها») */
const NATIONAL_CODE_KINDS = KINDS.filter((k) => k.valid === nc || k.kind === "not_registry_owner").map((k) => k.kind);

/**
 * یک کد ملی را یکجا به چند سناریو اضافه می‌کند (پیش‌فرض: همه سناریوهای کد ملی).
 * سناریوهایی که این کد قبلاً در آن‌ها ثبت شده، رد می‌شوند و خطا نمی‌دهند.
 */
async function addToKinds(body = {}, userId) {
  assertMock();
  const value = toEnglishDigits(String(body.value || "").trim());
  if (!nc(value)) throw badRequest("اطلاعات ارسالی نامعتبر است", [{ field: "value", message: "کد ملی نامعتبر است" }]);
  const requested = Array.isArray(body.kinds) && body.kinds.length ? body.kinds : NATIONAL_CODE_KINDS;
  const kinds = requested.filter((k) => NATIONAL_CODE_KINDS.includes(k));
  if (!kinds.length) throw badRequest("حداقل یک سناریو را انتخاب کنید");
  const added = [];
  const skipped = [];
  for (const kind of kinds) {
    const def = kindOf(kind);
    if (await SimulationRule.findOne({ where: { kind, value } })) { skipped.push(def.title); continue; }
    try {
      await SimulationRule.create({ kind, value, note: String(body.note || "").slice(0, 300) || null, createdBy: userId || null });
      added.push(def.title);
    } catch (e) {
      if (e.name !== "SequelizeUniqueConstraintError") throw e;
      skipped.push(def.title);
    }
  }
  return { value, added, skipped };
}

/**
 * کدام سناریوهای شبیه‌ساز روی مقادیر این درخواست اثر گذاشته‌اند؟
 * (برای اینکه کاربر بفهمد پاسخ منفی سازمان ناشی از شبیه‌ساز است)
 */
async function matchingRules(values = []) {
  if (MODE !== "mock") return [];
  const vals = [...new Set(values.filter(Boolean).map((v) => toEnglishDigits(String(v))))];
  if (!vals.length) return [];
  const rows = await SimulationRule.findAll({ where: { value: vals }, order: [["id", "ASC"]] });
  const out = rows.map((r) => ({ id: r.id, kind: r.kind, title: kindOf(r.kind)?.title || r.kind, value: r.value, source: "rule" }));
  for (const def of KINDS) {
    for (const v of envList(def.env)) if (vals.includes(v)) out.push({ kind: def.kind, title: def.title, value: v, source: "env" });
  }
  return out;
}

/** حذف یک مقدار از همه سناریوها (بازگشت به پاسخ مثبت) */
async function removeValue(value) {
  assertMock();
  const v = toEnglishDigits(String(value || "").trim());
  if (!v) throw badRequest("مقدار الزامی است");
  return SimulationRule.destroy({ where: { value: v } });
}

async function removeRule(id) {
  assertMock();
  const rule = await SimulationRule.findByPk(id);
  if (!rule) throw notFound("سناریو یافت نشد");
  await rule.destroy();
}

module.exports = { MODE, KINDS, NATIONAL_CODE_KINDS, has, overview, addRule, addToKinds, matchingRules, removeValue, removeRule };
