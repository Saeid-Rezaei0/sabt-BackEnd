// generate-migration.js
const fs = require("fs");
const path = require("path");
const Sequelize = require("sequelize");

// بارگذاری مدل‌ها از طریق فایل index.js شما
const db = require("./models");

const models = db;

// تابع کمکی برای تبدیل نوع داده به رشته مناسب migration
function getDataType(attr) {
  if (attr.type instanceof Sequelize.ENUM) {
    const values = attr.type.values.map((v) => `'${v}'`).join(", ");
    return `Sequelize.ENUM(${values})`;
  }
  let typeStr = attr.type.key || attr.type.constructor.name;
  // مدیریت STRING با طول
  if (attr.type.options && attr.type.options.length) {
    if (typeStr === "STRING" && attr.type.options.length) {
      return `Sequelize.STRING(${attr.type.options.length})`;
    }
  }
  return `Sequelize.${typeStr}`;
}

// تابع تولید createTable برای یک مدل (بدون FK)
function generateCreateTable(model, modelName) {
  const tableName = model.tableName || modelName;
  const attributes = { ...model.rawAttributes };

  let code = `// ایجاد جدول ${tableName}\n`;
  code += `const tableExists = await queryInterface.tableExists('${tableName}');\n`;
  code += `if (!tableExists) {\n`;
  code += `  await queryInterface.createTable('${tableName}', {\n`;

  for (const [fieldName, attr] of Object.entries(attributes)) {
    let line = `    ${fieldName}: {\n`;
    line += `      type: ${getDataType(attr)},\n`;
    if (attr.primaryKey) line += `      primaryKey: true,\n`;
    if (attr.autoIncrement) line += `      autoIncrement: true,\n`;
    if (attr.allowNull === false) line += `      allowNull: false,\n`;
    if (attr.unique) line += `      unique: true,\n`;
    if (attr.defaultValue !== undefined) {
      let defVal = attr.defaultValue;
      if (typeof defVal === "string") defVal = `'${defVal}'`;
      line += `      defaultValue: ${defVal},\n`;
    }
    // references را فعلاً نادیده می‌گیریم
    line = line.replace(/,\n$/, "\n");
    line += `    },\n`;
    code += line;
  }

  // اضافه کردن timestamp fields اگر مدل از timestamps استفاده می‌کند
  if (model.options.timestamps !== false) {
    code += `    createdAt: {\n      type: Sequelize.DATE,\n      allowNull: false,\n      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP')\n    },\n`;
    code += `    updatedAt: {\n      type: Sequelize.DATE,\n      allowNull: false,\n      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP')\n    },\n`;
  }
  if (model.options.paranoid) {
    code += `    deletedAt: {\n      type: Sequelize.DATE,\n      allowNull: true\n    },\n`;
  }

  // حذف کامای آخر
  code = code.slice(0, -2); // حذف ',\n' آخر
  code += `\n  });\n}\n\n`;
  return { tableName, code };
}

// تولید بخش up
let upCode = "";
let downCode = "";
const tableNames = [];

// ابتدا همه جداول بدون FK ایجاد می‌شوند (با بررسی وجود)
for (const modelName in models) {
  if (modelName === "sequelize" || modelName === "Sequelize") continue;
  const model = models[modelName];
  if (!model || !model.rawAttributes) continue; // فقط مدل‌ها
  const { tableName, code } = generateCreateTable(model, modelName);
  tableNames.push(tableName);
  upCode += code;
}

// سپس اضافه کردن کلیدهای خارجی با addConstraint (با try/catch برای جلوگیری از خطای تکراری)
upCode += `// اضافه کردن کلیدهای خارجی\n`;
for (const modelName in models) {
  if (modelName === "sequelize" || modelName === "Sequelize") continue;
  const model = models[modelName];
  if (!model || !model.rawAttributes) continue;
  const tableName = model.tableName || modelName;
  const attributes = model.rawAttributes;
  for (const [fieldName, attr] of Object.entries(attributes)) {
    if (attr.references) {
      const refTable = attr.references.model; // نام جدول مرجع (مطابق با نام مدل)
      const constraintName = `fk_${tableName}_${fieldName}`;
      upCode += `try {\n`;
      upCode += `  await queryInterface.addConstraint('${tableName}', {\n`;
      upCode += `    fields: ['${fieldName}'],\n`;
      upCode += `    type: 'foreign key',\n`;
      upCode += `    name: '${constraintName}',\n`;
      upCode += `    references: {\n`;
      upCode += `      table: '${refTable}',\n`;
      upCode += `      field: '${attr.references.key || "id"}',\n`;
      upCode += `    },\n`;
      upCode += `    onDelete: 'SET NULL',\n`;
      upCode += `    onUpdate: 'CASCADE',\n`;
      upCode += `  });\n`;
      upCode += `} catch (error) {\n`;
      upCode += `  console.log('⚠️ Foreign key ${constraintName} ممکن است از قبل وجود داشته باشد، ادامه می‌دهیم.');\n`;
      upCode += `}\n\n`;
    }
  }
}

// تولید down: حذف جداول به ترتیب معکوس (با بررسی وجود)
downCode += `// حذف کلیدهای خارجی ابتدا (در صورت نیاز) و سپس جداول\n`;
for (let i = tableNames.length - 1; i >= 0; i--) {
  const tableName = tableNames[i];
  downCode += `await queryInterface.dropTable('${tableName}', { cascade: true });\n`;
}

// ساخت فایل migration
const migrationContent = `'use strict';\n\nmodule.exports = {\n  up: async (queryInterface, Sequelize) => {\n${upCode
  .split("\n")
  .map((l) => "    " + l)
  .join(
    "\n",
  )}\n  },\n\n  down: async (queryInterface, Sequelize) => {\n${downCode
  .split("\n")
  .map((l) => "    " + l)
  .join("\n")}\n  }\n};\n`;

const timestamp = new Date()
  .toISOString()
  .replace(/[^0-9]/g, "")
  .slice(0, 14);
const fileName = path.join(
  __dirname,
  "migrations",
  `${timestamp}-initial-schema.js`,
);
fs.writeFileSync(fileName, migrationContent);
console.log(`✅ فایل migration با موفقیت در مسیر زیر ایجاد شد:\n${fileName}`);
console.log("⚠️  لطفاً فایل تولید شده را بررسی کنید.");
