/**
 * داده‌های اولیه (اطلاعات پایه اسناد الزامات)
 *
 * فهرست‌های BASE_INFO در config/constants مقدار پیش‌فرض (مطابق اسناد) هستند.
 * در اولین اجرا در جدول BaseInfoItem ثبت می‌شوند و از آن پس مدیر سامانه می‌تواند
 * عنوان‌ها را ویرایش، گزینه اضافه یا غیرفعال کند. اعتبارسنجی فرم‌ها همیشه با
 * همین فهرست زنده انجام می‌شود (آرایه‌های BASE_INFO درجا به‌روز می‌شوند).
 */
const { BASE_INFO } = require("../config/constants");
const { BaseInfoItem } = require("../models");
const { badRequest, notFound } = require("../utils/httpError");

const MAP = "سند الزامات تهیه نقشه ثبتی";
const CLAIM = "سند الزامات درج ادعا";
const CERT = "سند الزامات درج گواهی اقدام";

/**
 * system: منطق سامانه از مقدار گزینه‌های پیش‌فرض سند استفاده می‌کند (مثلاً «نماینده قانونی شخص حقیقی»)؛
 *         گزینه‌های افزوده‌شده مانند یک گزینه عادی رفتار می‌کنند. همه فهرست‌ها قابل افزودن/حذف هستند.
 * refs: محل قلم اطلاعاتی در اسناد
 */
const CATEGORIES = [
  { key: "applicantRoles", title: "سمت متقاضی", system: true, refs: [`${MAP} - ماده ۶ ردیف ۴`, `${CLAIM} - ماده ۶ ردیف ۵`, `${CERT} - ماده ۶ ردیف ۴`] },
  { key: "sanaStatuses", title: "وضعیت ثبت نام متقاضی در سامانه ثنا قوه قضاییه", system: true, refs: [`${MAP} - ماده ۶ ردیف ۳`, `${CLAIM} - ماده ۶ ردیف ۴`, `${CERT} - ماده ۶ ردیف ۳`] },
  { key: "representationVerificationMethods", title: "نحوه احراز نمایندگی", system: true, refs: [`${MAP} - ماده ۸`, `${CLAIM} - ماده ۸`, `${CERT} - ماده ۸`] },
  { key: "expertOpinions", title: "نظر کارشناس مبنی بر احراز نمایندگی", system: true, refs: [`${MAP} - ماده ۱۲`, `${CLAIM} - ماده ۱۲`, `${CERT} - ماده ۱۲`] },
  { key: "propertyTypes", title: "نوع ملک", system: false, refs: [`${MAP} - ماده ۶ ردیف ۱۲`, `${CLAIM} - ماده ۱۶`] },
  { key: "propertyUsages", title: "کاربری ملک", system: false, refs: [`${MAP} - ماده ۶ ردیف ۱۴`, `${CLAIM} - ماده ۱۶`] },
  { key: "ownershipTypes", title: "نوع مالکیت", system: false, refs: [`${MAP} - ماده ۶ ردیف ۱۵`, `${CLAIM} - ماده ۱۸ و ۲۱`] },
  { key: "claimTypes", title: "نوع ادعا", system: true, refs: [`${CLAIM} - ماده ۶ ردیف ۹`] },
  { key: "documentTypes", title: "نوع مستند", system: false, refs: [`${CLAIM} - ماده ۱۷`] },
  { key: "personTypes", title: "نوع شخص", system: true, refs: [`${CLAIM} - تبصره ماده ۱۷ و مواد ۲۰ و ۲۱`] },
  { key: "documentPartyRoles", title: "نقش", system: false, refs: [`${CLAIM} - تبصره ماده ۱۷`] },
  { key: "easementTypes", title: "نوع حق ارتفاق", system: false, refs: [`${CLAIM} - تبصره ۲ ماده ۱۸ و ماده ۱۹`] },
  { key: "usufructTypes", title: "نوع حق انتفاع", system: true, refs: [`${CLAIM} - ماده ۲۰`] },
  { key: "guidanceProviders", title: "ارائه‌دهنده راهنمایی ثبتی", system: true, refs: [`${CLAIM} - تبصره ۲ ماده ۲۳`] },
  { key: "actionAuthorities", title: "مرجع اقدام", system: false, refs: [`${CERT} - ماده ۱۶`] },
  { key: "actionTypes", title: "نوع اقدام", system: false, refs: [`${CERT} - ماده ۱۶`] },
];
const categoryOf = (key) => CATEGORIES.find((c) => c.key === key);

// پیش‌فرض‌ها (مطابق اسناد) پیش از اولین بارگذاری از دیتابیس
const DEFAULTS = Object.fromEntries(CATEGORIES.map((c) => [c.key, (BASE_INFO[c.key] || []).map((i) => ({ ...i }))]));

let loaded = false;

/** جایگزینی درجای محتوای آرایه تا ارجاع‌های موجود (طرح‌واره‌ها) به‌روز بمانند */
function replaceInPlace(list, items) {
  list.splice(0, list.length, ...items);
}

async function seedMissing() {
  // bulkCreate + ignoreDuplicates (ON CONFLICT DO NOTHING): findOrCreate on Postgres
  // needs TEMP privilege, which the least-privilege app role does not have.
  const rows = [];
  for (const cat of CATEGORIES) {
    DEFAULTS[cat.key].forEach((d, i) => rows.push({
      category: cat.key, value: d.value, label: d.label, sortOrder: (i + 1) * 10, isActive: true, isSystem: cat.system,
    }));
  }
  await BaseInfoItem.bulkCreate(rows, { ignoreDuplicates: true });
}

/** بارگذاری از دیتابیس در کش (آرایه‌های BASE_INFO) */
async function load() {
  await seedMissing();
  const rows = await BaseInfoItem.findAll({ order: [["category", "ASC"], ["sortOrder", "ASC"], ["id", "ASC"]] });
  for (const cat of CATEGORIES) {
    if (!BASE_INFO[cat.key]) BASE_INFO[cat.key] = [];
    const active = rows.filter((r) => r.category === cat.key && r.isActive).map((r) => ({ value: r.value, label: r.label }));
    replaceInPlace(BASE_INFO[cat.key], active);
  }
  loaded = true;
}

async function ensureLoaded() {
  if (!loaded) await load();
}

/** همه دسته‌ها با گزینه‌ها (برای صفحه داده‌های اولیه) */
async function listAll({ includeInactive = false } = {}) {
  await ensureLoaded();
  const rows = await BaseInfoItem.findAll({ order: [["sortOrder", "ASC"], ["id", "ASC"]] });
  return CATEGORIES.map((cat) => ({
    ...cat,
    items: rows
      .filter((r) => r.category === cat.key && (includeInactive || r.isActive))
      .map((r) => ({
        id: r.id,
        value: r.value,
        label: r.label,
        sortOrder: r.sortOrder,
        isActive: r.isActive,
        isSystem: r.isSystem,
        isDefault: (DEFAULTS[cat.key] || []).some((d) => d.value === r.value),
        ...(cat.key === "sanaStatuses" ? { registered: r.value === "true" || r.value.startsWith("true_") } : {}),
      })),
  }));
}

const cleanLabel = (v) => String(v ?? "").trim().replace(/\s+/g, " ").slice(0, 300);

async function updateItem(id, body = {}) {
  const item = await BaseInfoItem.findByPk(id);
  if (!item) throw notFound("گزینه یافت نشد");
  const patch = {};
  if (body.label !== undefined) {
    const label = cleanLabel(body.label);
    if (!label) throw badRequest("اطلاعات ارسالی نامعتبر است", [{ field: "label", message: "عنوان گزینه الزامی است" }]);
    patch.label = label;
  }
  if (body.sortOrder !== undefined) patch.sortOrder = Math.max(0, Math.min(100000, parseInt(body.sortOrder) || 0));
  if (body.isActive !== undefined) {
    if (item.isActive && body.isActive === false) await assertNotLastActive(item);
    patch.isActive = Boolean(body.isActive);
  }
  await item.update(patch);
  await load();
  return item;
}

/** هر فهرست باید حداقل یک گزینه فعال داشته باشد؛ وگرنه فرم‌ها قابل تکمیل نیستند */
async function assertNotLastActive(item) {
  const active = await BaseInfoItem.count({ where: { category: item.category, isActive: true } });
  if (active <= 1) {
    const cat = categoryOf(item.category);
    throw badRequest(`فهرست «${cat?.title || item.category}» باید حداقل یک گزینه فعال داشته باشد`);
  }
}

async function addItem(body = {}) {
  const cat = categoryOf(body.category);
  if (!cat) throw badRequest("دسته اطلاعات پایه نامعتبر است");
  const label = cleanLabel(body.label);
  if (!label) throw badRequest("اطلاعات ارسالی نامعتبر است", [{ field: "label", message: "عنوان گزینه الزامی است" }]);
  // وضعیت ثنا: مدیر هنگام افزودن مشخص می‌کند گزینه به معنای «ثبت نام کرده» است یا «نکرده»
  // (مقدار با true_ یا false_ شروع می‌شود؛ سازمان فقط «ثبت نام کرده» را می‌پذیرد).
  let value = `c${Date.now().toString(36)}`;
  if (cat.key === "sanaStatuses") {
    const registered = body.registered === true || body.registered === "true" || body.value === "true";
    value = `${registered}_${Date.now().toString(36)}`;
  }
  const inactive = await BaseInfoItem.findOne({ where: { category: cat.key, label, isActive: false } });
  if (inactive) {
    await inactive.update({ isActive: true });
    await load();
    return inactive;
  }
  const exists = await BaseInfoItem.findOne({ where: { category: cat.key, label } });
  if (exists) throw badRequest("اطلاعات ارسالی نامعتبر است", [{ field: "label", message: "این گزینه قبلاً ثبت شده است" }]);
  const max = (await BaseInfoItem.max("sortOrder", { where: { category: cat.key } })) || 0;
  const item = await BaseInfoItem.create({
    category: cat.key,
    value,
    label,
    sortOrder: max + 10,
    isActive: true,
    isSystem: false,
  });
  await load();
  return item;
}

/**
 * حذف گزینه. گزینه‌های پیش‌فرض سند از فهرست حذف (غیرفعال) می‌شوند تا
 * پرونده‌های قبلی که آن را دارند معتبر بمانند و بتوان آن را بازگرداند؛
 * گزینه‌های افزوده‌شده به‌طور کامل حذف می‌شوند.
 * @returns {{restorable:boolean}}
 */
async function removeItem(id) {
  const item = await BaseInfoItem.findByPk(id);
  if (!item) throw notFound("گزینه یافت نشد");
  if (item.isActive) await assertNotLastActive(item);
  const isDefault = (DEFAULTS[item.category] || []).some((d) => d.value === item.value);
  const restorable = isDefault;
  if (restorable) await item.update({ isActive: false });
  else await item.destroy();
  await load();
  return { restorable };
}

module.exports = { CATEGORIES, load, ensureLoaded, listAll, updateItem, addItem, removeItem };
