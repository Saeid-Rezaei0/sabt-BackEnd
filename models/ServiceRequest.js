const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");
const { SERVICE_TYPES, STATUS, APPLICANT_ROLES } = require("../config/constants");

/**
 * درخواست خدمت کارگزاری: تهیه نقشه ثبتی (map) / درج ادعا (claim) / درج گواهی اقدام (action_certificate)
 * اقلام مشترک (اطلاعات اولیه متقاضی) ستون مستقل دارند؛
 * اقلام اختصاصی هر خدمت در ستون‌های JSONB نگهداری و با zod اعتبارسنجی می‌شوند.
 */
const ServiceRequest = sequelize.define(
  "ServiceRequest",
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    requestNumber: { type: DataTypes.STRING(30), unique: true },
    clientKey: { type: DataTypes.STRING(64), allowNull: true }, // جلوگیری از ثبت تکراری (Idempotency-Key)
    type: {
      type: DataTypes.STRING(30),
      allowNull: false,
      validate: { isIn: [Object.values(SERVICE_TYPES)] },
    },
    status: {
      type: DataTypes.STRING(40),
      allowNull: false,
      defaultValue: STATUS.DRAFT,
      validate: { isIn: [Object.values(STATUS)] },
    },

    // ---------- اطلاعات اولیه متقاضی ----------
    applicantUserId: { type: DataTypes.INTEGER, allowNull: true },
    createdById: { type: DataTypes.INTEGER, allowNull: false },
    applicantNationalCode: { type: DataTypes.STRING(10), allowNull: false },
    applicantMobile: { type: DataTypes.STRING(11), allowNull: false },
    applicantSanaRegistered: { type: DataTypes.BOOLEAN, allowNull: false },
    applicantRole: {
      type: DataTypes.STRING(20),
      allowNull: false,
      validate: { isIn: [Object.values(APPLICANT_ROLES)] },
    },
    // اطلاعات نمایندگی (مواد ۸، ۹ و ۱۰)
    representation: { type: DataTypes.JSONB, allowNull: true },

    // ---------- داده‌های اختصاصی خدمت ----------
    stage1: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
    stage3: { type: DataTypes.JSONB, allowNull: true },
    orgData: { type: DataTypes.JSONB, allowNull: true }, // اطلاعات برگشتی از سازمان
    validationErrors: { type: DataTypes.JSONB, allowNull: true }, // ملاحظات رعایت‌نشده

    // ---------- کارشناس امور ثبتی و حقوقی (ماده ۱۲) ----------
    expertUserId: { type: DataTypes.INTEGER, allowNull: true },
    expertReview: { type: DataTypes.JSONB, allowNull: true },

    // ---------- نقشه‌برداری (سند نقشه - مواد ۱۳ و ۱۶ تا ۱۸) ----------
    surveyorUserId: { type: DataTypes.INTEGER, allowNull: true },
    survey: { type: DataTypes.JSONB, allowNull: true },

    // ---------- راهنمایی ثبتی (سند ادعا - مرحله پنج) ----------
    guidance: { type: DataTypes.JSONB, allowNull: true },

    // ---------- ارتباط با سازمان ----------
    mapTrackingCode: { type: DataTypes.STRING(64), allowNull: true }, // کد رهگیری نقشه (درج ادعا)
    orgRequestId: { type: DataTypes.STRING(64), allowNull: true },
    consentAt: { type: DataTypes.DATE, allowNull: true },
    trackingCode: { type: DataTypes.STRING(64), allowNull: true, unique: true }, // کد رهگیری صادره (ماده ۱۷)
    claimTrackingCode: { type: DataTypes.STRING(64), allowNull: true }, // کد رهگیری ادعای مرتبط

    // ---------- مالی (ماده ۱۱) ----------
    feeAmount: { type: DataTypes.BIGINT, allowNull: false, defaultValue: 0 },
    expertFeeAmount: { type: DataTypes.BIGINT, allowNull: false, defaultValue: 0 },
    paidAmount: { type: DataTypes.BIGINT, allowNull: false, defaultValue: 0 },
    refundedAmount: { type: DataTypes.BIGINT, allowNull: false, defaultValue: 0 },

    submittedAt: { type: DataTypes.DATE, allowNull: true },
    completedAt: { type: DataTypes.DATE, allowNull: true },
    cancelledAt: { type: DataTypes.DATE, allowNull: true },
    cancelReason: { type: DataTypes.TEXT, allowNull: true },
  },
  {
    tableName: "ServiceRequest",
    freezeTableName: true,
    timestamps: true,
    paranoid: true,
  },
);

ServiceRequest.associate = (models) => {
  ServiceRequest.belongsTo(models.User, { foreignKey: "applicantUserId", as: "applicantUser" });
  ServiceRequest.belongsTo(models.User, { foreignKey: "createdById", as: "createdBy" });
  ServiceRequest.belongsTo(models.User, { foreignKey: "expertUserId", as: "expert" });
  ServiceRequest.belongsTo(models.User, { foreignKey: "surveyorUserId", as: "surveyor" });
  ServiceRequest.hasMany(models.RequestFile, { foreignKey: "requestId", as: "files" });
  ServiceRequest.hasMany(models.RequestEvent, { foreignKey: "requestId", as: "events" });
  ServiceRequest.hasMany(models.Payment, { foreignKey: "requestId", as: "payments" });
};

module.exports = ServiceRequest;
