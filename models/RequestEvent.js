const { DataTypes } = require("sequelize");
const sequelize = require("../config/database");

/** تاریخچه رویدادها و تغییر وضعیت هر درخواست */
const RequestEvent = sequelize.define(
  "RequestEvent",
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    requestId: { type: DataTypes.INTEGER, allowNull: false },
    actorId: { type: DataTypes.INTEGER, allowNull: true },
    action: { type: DataTypes.STRING(60), allowNull: false },
    fromStatus: { type: DataTypes.STRING(40), allowNull: true },
    toStatus: { type: DataTypes.STRING(40), allowNull: true },
    note: { type: DataTypes.TEXT, allowNull: true },
    payload: { type: DataTypes.JSONB, allowNull: true },
  },
  { tableName: "RequestEvent", freezeTableName: true, timestamps: true, updatedAt: false },
);

RequestEvent.associate = (models) => {
  RequestEvent.belongsTo(models.ServiceRequest, { foreignKey: "requestId", as: "request" });
  RequestEvent.belongsTo(models.User, { foreignKey: "actorId", as: "actor" });
};

module.exports = RequestEvent;
