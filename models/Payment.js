const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

const PAYMENT_TYPES = [
  "charge", // دریافت هزینه خدمت (ماده ۱۱)
  "extra_charge", // دریافت مابه‌التفاوت هزینه نهایی نقشه (ماده ۱۸ نقشه)
  "guidance_fee", // هزینه راهنمایی ثبتی (تبصره ۱ ماده ۲۳ ادعا)
  "refund", // عودت وجه (تبصره ماده ۱۱ / ماده ۱۸ نقشه)
];

const Payment = sequelize.define(
  "Payment",
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    requestId: { type: DataTypes.INTEGER, allowNull: false },
    type: { type: DataTypes.STRING(20), allowNull: false, validate: { isIn: [PAYMENT_TYPES] } },
    amount: { type: DataTypes.BIGINT, allowNull: false },
    status: {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: "pending",
      validate: { isIn: [["pending", "succeeded", "failed"]] },
    },
    reference: { type: DataTypes.STRING(100), allowNull: true }, // شماره پیگیری بانکی
    description: { type: DataTypes.TEXT, allowNull: true },
    actorId: { type: DataTypes.INTEGER, allowNull: true },
  },
  { tableName: "Payment", freezeTableName: true, timestamps: true },
);

Payment.PAYMENT_TYPES = PAYMENT_TYPES;

Payment.associate = (models) => {
  Payment.belongsTo(models.ServiceRequest, { foreignKey: "requestId", as: "request" });
};

module.exports = Payment;
