require("dotenv").config();

const commonOptions = {
  dialect: "postgres",
  logging: process.env.DB_LOGGING === "true" ? console.log : false,
  pool: {
    max: parseInt(process.env.DB_POOL_MAX) || 50,
    min: parseInt(process.env.DB_POOL_MIN) || 10,
    acquire: parseInt(process.env.DB_POOL_ACQUIRE) || 30000,
    idle: parseInt(process.env.DB_POOL_IDLE) || 10000,
  },
  dialectOptions: {
    // جلوگیری از قفل شدن کوئری‌های طولانی
    statement_timeout: parseInt(process.env.DB_STATEMENT_TIMEOUT) || 60000,
    // قطع نشست‌های تراکنشی بیکار
    idle_in_transaction_session_timeout: parseInt(process.env.DB_IDLE_TX_TIMEOUT) || 60000,
  },
  retry: {
    max: 3,
    match: [/SequelizeConnectionError/, /SequelizeConnectionAcquireTimeoutError/],
  },
};

module.exports = {
  development: {
    ...commonOptions,
    username: process.env.DB_USER_DEV || process.env.DB_USER,
    password: process.env.DB_PASSWORD_DEV || process.env.DB_PASSWORD,
    database: process.env.DB_NAME_DEV || process.env.DB_NAME,
    host: process.env.DB_HOST_DEV || process.env.DB_HOST || "localhost",
    port: parseInt(process.env.DB_PORT_DEV || process.env.DB_PORT || 5433),
    dialectOptions: {
      ...commonOptions.dialectOptions,
      ssl:
        process.env.DB_SSL_DEV === "true" ||
        process.env.DB_SSL === "true"
          ? { require: true, rejectUnauthorized: false }
          : false,
    },
    pool: {
      max: parseInt(process.env.DB_POOL_MAX_DEV) || 10, // در محیط توسعه کمتر
      min: parseInt(process.env.DB_POOL_MIN_DEV) || 2,
      acquire: 30000,
      idle: 10000,
    },
  },

  production: {
    ...commonOptions,
    username: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    host: process.env.DB_HOST,
    port: parseInt(process.env.DB_PORT || 5432),
    dialectOptions: {
      ...commonOptions.dialectOptions,
      ssl:
        process.env.DB_SSL === "true"
          ? { require: true, rejectUnauthorized: false }
          : false,
    },
    pool: {
      max: parseInt(process.env.DB_POOL_MAX) || 50,
      min: parseInt(process.env.DB_POOL_MIN) || 10,
      acquire: parseInt(process.env.DB_POOL_ACQUIRE) || 30000,
      idle: parseInt(process.env.DB_POOL_IDLE) || 10000,
    },
  },
};
// require("dotenv").config();

// module.exports = {
//   development: {
//     username: process.env.DB_USER,
//     password: process.env.DB_PASSWORD,
//     database: process.env.DB_NAME,
//     host: process.env.DB_HOST || "localhost",
//     port: process.env.DB_PORT || 5433,
//     dialect: "postgres",
    
//     dialectOptions:
//       process.env.DB_SSL === "true"
//         ? {
//             ssl: { require: true, rejectUnauthorized: false },
//           }
//         : {},
//   },
//   production: {
//     username: process.env.DB_USER,
//     password: process.env.DB_PASSWORD,
//     database: process.env.DB_NAME,
//     host: process.env.DB_HOST,
//     port: process.env.DB_PORT,
//     dialect: "postgres",
//     dialectOptions:
//       process.env.DB_SSL === "true"
//         ? {
//             ssl: { require: true, rejectUnauthorized: false },
//           }
//         : {},
//   },
// };
