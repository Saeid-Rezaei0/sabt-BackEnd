const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

/**
 * رویدادهای امنیتی (ورود، قفل حساب، مسدودسازی IP، تغییر دسترسی‌ها، دسترسی غیرمجاز و…)
 * جدول append-only است (تریگر دیتابیس) و هر ردیف هش ردیف قبلی را دارد
 * تا هر گونه دستکاری یا حذف قابل تشخیص باشد.
 */
const SecurityEvent = sequelize.define(
  "SecurityEvent",
  {
    id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
    event: { type: DataTypes.STRING(80), allowNull: false },
    severity: { type: DataTypes.STRING(10), allowNull: false, defaultValue: "info" },
    userId: { type: DataTypes.INTEGER, allowNull: true },
    actorId: { type: DataTypes.INTEGER, allowNull: true },
    ip: { type: DataTypes.STRING(45), allowNull: true },
    userAgent: { type: DataTypes.STRING(300), allowNull: true },
    method: { type: DataTypes.STRING(10), allowNull: true },
    path: { type: DataTypes.STRING(300), allowNull: true },
    requestId: { type: DataTypes.STRING(64), allowNull: true },
    details: { type: DataTypes.JSONB, allowNull: true },
    prevHash: { type: DataTypes.STRING(64), allowNull: false },
    hash: { type: DataTypes.STRING(64), allowNull: false },
  },
  { tableName: "SecurityEvent", freezeTableName: true, timestamps: true, updatedAt: false },
);

module.exports = SecurityEvent;
