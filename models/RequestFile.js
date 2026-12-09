const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

const FILE_KINDS = [
  "representation_doc", // تصویر سند نمایندگی (مواد ۹ و ۱۰ هر سه سند)
  "survey_photo", // نقشه: عکس اضلاع ملک با موقعیت جغرافیایی (ماده ۱۷)
  "map_file", // نقشه: فایل نقشه (ماده ۱۷)
  "claim_document", // ادعا: تصویر مستند ادعا (ماده ۱۷)
  "action_certificate", // گواهی اقدام: تصویر گواهی اقدام (ماده ۱۶)
  "org_certificate", // گواهی صادره از سازمان (ادعا - ماده ۲۲)
];

const RequestFile = sequelize.define(
  "RequestFile",
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    requestId: { type: DataTypes.INTEGER, allowNull: true },
    uploadedById: { type: DataTypes.INTEGER, allowNull: false },
    kind: {
      type: DataTypes.STRING(30),
      allowNull: false,
      validate: { isIn: [FILE_KINDS] },
    },
    originalName: { type: DataTypes.STRING, allowNull: false },
    mimeType: { type: DataTypes.STRING(100), allowNull: false },
    size: { type: DataTypes.INTEGER, allowNull: false },
    storagePath: { type: DataTypes.STRING, allowNull: false },
    sha256: { type: DataTypes.STRING(64), allowNull: false },
    // عکس نقشه‌برداری: { lat, lng, geoSource: "exif" | "client" }
    metadata: { type: DataTypes.JSONB, allowNull: true },
  },
  { tableName: "RequestFile", freezeTableName: true, timestamps: true },
);

RequestFile.FILE_KINDS = FILE_KINDS;

RequestFile.prototype.toPublicJSON = function () {
  return {
    id: this.id,
    requestId: this.requestId,
    kind: this.kind,
    originalName: this.originalName,
    mimeType: this.mimeType,
    size: this.size,
    metadata: this.metadata,
    createdAt: this.createdAt,
    url: `/api/files/${this.id}`,
  };
};

RequestFile.associate = (models) => {
  RequestFile.belongsTo(models.ServiceRequest, { foreignKey: "requestId", as: "request" });
  RequestFile.belongsTo(models.User, { foreignKey: "uploadedById", as: "uploadedBy" });
};

module.exports = RequestFile;
