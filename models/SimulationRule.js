const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

/**
 * سناریوهای شبیه‌ساز سازمان ثبت (فقط ORG_GATEWAY_MODE=mock):
 * مثلاً «این کد ملی در سامانه ثنا ثبت نام نکرده است».
 */
const SimulationRule = sequelize.define(
  "SimulationRule",
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    kind: { type: DataTypes.STRING(40), allowNull: false },
    value: { type: DataTypes.STRING(20), allowNull: false },
    note: { type: DataTypes.STRING(300), allowNull: true },
    createdBy: { type: DataTypes.INTEGER, allowNull: true },
  },
  {
    tableName: "SimulationRule",
    freezeTableName: true,
    timestamps: true,
    indexes: [{ unique: true, fields: ["kind", "value"] }],
  },
);

module.exports = SimulationRule;
