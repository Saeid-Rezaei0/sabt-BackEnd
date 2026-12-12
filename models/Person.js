const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

/**
 * داده‌های اولیه: اشخاص (حقیقی / حقوقی) که یک بار ثبت می‌شوند
 * و در فرم‌های عملیات از فهرست کشویی انتخاب می‌شوند.
 */
const Person = sequelize.define(
  "Person",
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    personType: { type: DataTypes.STRING(10), allowNull: false, defaultValue: "natural", validate: { isIn: [["natural", "legal"]] } },
    fullName: { type: DataTypes.STRING(150), allowNull: false },
    nationalCode: { type: DataTypes.STRING(11), allowNull: false, unique: true }, // کد ملی (حقیقی) یا شناسه ملی (حقوقی)
    mobile: { type: DataTypes.STRING(11), allowNull: true },
    birthDate: { type: DataTypes.DATEONLY, allowNull: true }, // تاریخ تولد یا تأسیس
    postalCode: { type: DataTypes.STRING(10), allowNull: true },
    address: { type: DataTypes.TEXT, allowNull: true },
    notes: { type: DataTypes.TEXT, allowNull: true },
    createdBy: { type: DataTypes.INTEGER, allowNull: true },
  },
  { tableName: "Person", freezeTableName: true, timestamps: true },
);

module.exports = Person;
