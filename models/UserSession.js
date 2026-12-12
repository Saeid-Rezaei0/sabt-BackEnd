const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

const UserSession = sequelize.define(
  "UserSession",
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    // هش SHA-256 توکن نشست (خود توکن ذخیره نمی‌شود)
    token: { type: DataTypes.STRING(128), allowNull: false, unique: true },
    // هش توکن قبلی پس از چرخش؛ استفاده مجدد از آن = نشانه سرقت توکن
    previousToken: { type: DataTypes.STRING(128), allowNull: true },
    rotatedAt: { type: DataTypes.DATE, allowNull: true },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    ipAddress: { type: DataTypes.STRING(45) },
    userAgent: { type: DataTypes.TEXT },
    expiresAt: { type: DataTypes.DATE, allowNull: false },
    isRevoked: { type: DataTypes.BOOLEAN, defaultValue: false },
    lastActivityAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
  },
  { timestamps: true, tableName: "UserSession" },
);

UserSession.associate = function (models) {
  UserSession.belongsTo(models.User, { foreignKey: "userId", as: "user" });
};

module.exports = UserSession;
