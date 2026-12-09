const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");
const { SERVICE_TYPES } = require("../config/constants");

/**
 * تعرفه خدمات (ماده ۱۱): هزینه دریافتی کارگزار حداکثر به میزان تعرفه اعلامی سازمان است.
 * مبالغ به ریال.
 */
const ServiceTariff = sequelize.define(
  "ServiceTariff",
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    serviceType: {
      type: DataTypes.STRING(30),
      allowNull: false,
      unique: true,
      validate: { isIn: [Object.values(SERVICE_TYPES)] },
    },
    orgMaxAmount: { type: DataTypes.BIGINT, allowNull: false, defaultValue: 0 }, // سقف تعرفه سازمان
    amount: { type: DataTypes.BIGINT, allowNull: false, defaultValue: 0 }, // مبلغ دریافتی کارگزار
    expertReviewFee: { type: DataTypes.BIGINT, allowNull: false, defaultValue: 0 }, // هزینه بررسی سند نمایندگی
    description: { type: DataTypes.TEXT, allowNull: true },
    isActive: { type: DataTypes.BOOLEAN, defaultValue: true },
  },
  {
    tableName: "ServiceTariff",
    freezeTableName: true,
    timestamps: true,
    validate: {
      amountNotAboveOrgTariff() {
        if (Number(this.orgMaxAmount) > 0 && Number(this.amount) > Number(this.orgMaxAmount)) {
          throw new Error("مبلغ کارگزار نمی‌تواند بیشتر از تعرفه اعلامی سازمان باشد");
        }
      },
    },
  },
);

module.exports = ServiceTariff;
