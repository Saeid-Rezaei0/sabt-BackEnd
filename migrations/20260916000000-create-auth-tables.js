"use strict";

module.exports = {
  up: async (queryInterface, Sequelize) => {
    // ========== User ==========
    await queryInterface.createTable("User", {
      id: {
        type: Sequelize.INTEGER,
        primaryKey: true,
        autoIncrement: true,
      },

      phone: { type: Sequelize.STRING(11), allowNull: true, unique: true },
      email: { type: Sequelize.STRING, allowNull: true, unique: true },
      password: { type: Sequelize.STRING, allowNull: true },

      // کد تأیید موبایل
      verificationCode: { type: Sequelize.STRING(6), allowNull: true },
      verificationCodeExpires: { type: Sequelize.DATE, allowNull: true },
      isPhoneVerified: { type: Sequelize.BOOLEAN, defaultValue: false },

      // کد تأیید ایمیل
      emailVerificationCode: { type: Sequelize.STRING(6), allowNull: true },
      emailVerificationCodeExpires: { type: Sequelize.DATE, allowNull: true },
      isEmailVerified: { type: Sequelize.BOOLEAN, defaultValue: false },

      // اطلاعات شخصی
      fullName: { type: Sequelize.STRING, allowNull: true },
      nationalCode: { type: Sequelize.STRING(10), allowNull: true },

      // اطلاعات شغلی/شرکتی
      jobTitle: { type: Sequelize.STRING, allowNull: true },
      companyName: { type: Sequelize.STRING, allowNull: true },
      companyBrandName: { type: Sequelize.STRING, allowNull: true },
      registrationNumber: { type: Sequelize.STRING, allowNull: true },
      economicCode: { type: Sequelize.STRING, allowNull: true },
      businessType: { type: Sequelize.STRING, allowNull: true },
      headquartersAddress: { type: Sequelize.TEXT, allowNull: true },
      landlinePhone: { type: Sequelize.STRING(20), allowNull: true },
      whatsappNumber: { type: Sequelize.STRING(15), allowNull: true },
      telegramId: { type: Sequelize.STRING, allowNull: true },
      wechatId: { type: Sequelize.STRING, allowNull: true },

      // وضعیت احراز هویت (KYC)
      verificationStatus: { type: Sequelize.STRING, defaultValue: "pending" },

      // وضعیت حساب
      accountStatus: { type: Sequelize.STRING, defaultValue: "active" },
      accountStatusReason: { type: Sequelize.TEXT, allowNull: true },
      accountStatusDate: { type: Sequelize.DATE, allowNull: true },

      // روش احراز هویت
      authMethod: {
        type: Sequelize.ENUM("phone", "email"),
        defaultValue: "phone",
      },

      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false },
      deletedAt: { type: Sequelize.DATE, allowNull: true }, // paranoid
    });

    // ========== UserSession ==========
    await queryInterface.createTable("UserSession", {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      token: { type: Sequelize.STRING(128), allowNull: false, unique: true },
      userId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: "User", key: "id" },
        onDelete: "CASCADE",
        onUpdate: "CASCADE",
      },
      ipAddress: { type: Sequelize.STRING(45), allowNull: true },
      userAgent: { type: Sequelize.TEXT, allowNull: true },
      expiresAt: { type: Sequelize.DATE, allowNull: false },
      isRevoked: { type: Sequelize.BOOLEAN, defaultValue: false },
      lastActivityAt: { type: Sequelize.DATE, defaultValue: Sequelize.NOW },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false },
    });

    await queryInterface.addIndex("UserSession", ["userId"]);
    await queryInterface.addIndex("UserSession", ["expiresAt"]);
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable("UserSession");
    await queryInterface.dropTable("User");
    // پاک‌سازی نوع ENUM ساخته‌شده توسط postgres
    await queryInterface.sequelize.query(
      'DROP TYPE IF EXISTS "enum_User_authMethod";',
    );
  },
};
