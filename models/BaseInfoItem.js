const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

/**
 * داده‌های اولیه (اطلاعات پایه): گزینه‌های هر قلم اطلاعاتی که در اسناد الزامات
 * با قالب «اطلاعات پایه» آمده‌اند (بند ج ماده ۱ سند الزامات درج ادعا).
 * isSystem: گزینه‌ای که منطق سامانه به مقدار آن وابسته است (فقط عنوان آن قابل ویرایش است).
 */
const BaseInfoItem = sequelize.define(
  "BaseInfoItem",
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    category: { type: DataTypes.STRING(60), allowNull: false },
    value: { type: DataTypes.STRING(60), allowNull: false },
    label: { type: DataTypes.STRING(300), allowNull: false },
    sortOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    isSystem: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  },
  {
    tableName: "BaseInfoItem",
    freezeTableName: true,
    timestamps: true,
    indexes: [{ unique: true, fields: ["category", "value"] }],
  },
);

module.exports = BaseInfoItem;
