const sequelize = require("../config/database");

const User = require("./User");
const UserSession = require("./UserSession");
const ServiceRequest = require("./ServiceRequest");
const RequestFile = require("./RequestFile");
const RequestEvent = require("./RequestEvent");
const ExchangeLog = require("./ExchangeLog");
const ServiceTariff = require("./ServiceTariff");
const Payment = require("./Payment");
const SecurityEvent = require("./SecurityEvent");
const BaseInfoItem = require("./BaseInfoItem");
const SimulationRule = require("./SimulationRule");

const db = {
  SecurityEvent,
  BaseInfoItem,
  SimulationRule,
  sequelize,
  Sequelize: require("sequelize"),
  User,
  UserSession,
  ServiceRequest,
  RequestFile,
  RequestEvent,
  ExchangeLog,
  ServiceTariff,
  Payment,
};

// اجرای associate برای تمام مدل‌های موجود
Object.values(db).forEach((model) => {
  if (model && typeof model.associate === "function") {
    model.associate(db);
  }
});

module.exports = db;
