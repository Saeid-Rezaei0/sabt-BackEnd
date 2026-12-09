const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

/**
 * Log تبادل داده با سازمان ثبت (از طریق مرکز ملی تبادل اطلاعات)
 * ماده ۴ اسناد الزامات: کارگزار مکلف است دسترسی برخط سازمان به Log ها را فراهم کند.
 */
const ExchangeLog = sequelize.define(
  "ExchangeLog",
  {
    id: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
    operation: { type: DataTypes.STRING(80), allowNull: false },
    requestId: { type: DataTypes.INTEGER, allowNull: true },
    actorId: { type: DataTypes.INTEGER, allowNull: true },
    gatewayMode: { type: DataTypes.STRING(10), allowNull: false },
    requestBody: { type: DataTypes.JSONB, allowNull: true },
    responseBody: { type: DataTypes.JSONB, allowNull: true },
    success: { type: DataTypes.BOOLEAN, allowNull: false },
    errorMessage: { type: DataTypes.TEXT, allowNull: true },
    durationMs: { type: DataTypes.INTEGER, allowNull: true },
  },
  { tableName: "ExchangeLog", freezeTableName: true, timestamps: true, updatedAt: false },
);

module.exports = ExchangeLog;
