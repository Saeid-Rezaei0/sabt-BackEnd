require("./env");
const { Sequelize } = require("sequelize");
const configs = require("./config");

const cfg = configs[process.env.NODE_ENV] || configs.development;

// همه کوئری‌ها از طریق ORM و به صورت پارامتری اجرا می‌شوند (جلوگیری از SQL Injection)
const sequelize = new Sequelize(cfg.database, cfg.username, cfg.password, cfg);

module.exports = sequelize;
