"use strict";

/**
 * هسته سامانه کارگزاری ثبت اسناد (خدمت درج گواهی اقدام):
 * - افزودن فیلدهای نام، نام خانوادگی، نقش، تاریخ تولد به User
 * - جداول درخواست خدمت، فایل‌ها، رویدادها، Log تبادل با سازمان، تعرفه و پرداخت
 */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const t = await queryInterface.sequelize.transaction();
    try {
      // ========== User ==========
      const userColumns = {
        firstName: { type: Sequelize.STRING(100), allowNull: true },
        lastName: { type: Sequelize.STRING(100), allowNull: true },
        birthDate: { type: Sequelize.DATEONLY, allowNull: true },
        role: { type: Sequelize.STRING(30), allowNull: false, defaultValue: "applicant" },
        mustChangePassword: { type: Sequelize.BOOLEAN, defaultValue: false },
        lastLoginAt: { type: Sequelize.DATE, allowNull: true },
        createdById: { type: Sequelize.INTEGER, allowNull: true },
      };
      for (const [name, def] of Object.entries(userColumns)) {
        await queryInterface.addColumn("User", name, def, { transaction: t });
      }
      await queryInterface.addIndex("User", ["nationalCode"], {
        unique: true,
        name: "user_national_code_unique",
        transaction: t,
      });
      await queryInterface.addIndex("User", ["role"], { transaction: t });

      const fk = (table) => ({
        type: Sequelize.INTEGER,
        references: { model: table, key: "id" },
        onUpdate: "CASCADE",
      });
      const timestamps = {
        createdAt: { type: Sequelize.DATE, allowNull: false },
        updatedAt: { type: Sequelize.DATE, allowNull: false },
      };

      // ========== ServiceRequest ==========
      await queryInterface.createTable(
        "ServiceRequest",
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
          requestNumber: { type: Sequelize.STRING(30), unique: true },
          type: { type: Sequelize.STRING(30), allowNull: false },
          status: { type: Sequelize.STRING(40), allowNull: false, defaultValue: "draft" },

          applicantUserId: { ...fk("User"), allowNull: true, onDelete: "SET NULL" },
          createdById: { ...fk("User"), allowNull: false, onDelete: "RESTRICT" },
          applicantNationalCode: { type: Sequelize.STRING(10), allowNull: false },
          applicantMobile: { type: Sequelize.STRING(11), allowNull: false },
          applicantSanaRegistered: { type: Sequelize.BOOLEAN, allowNull: false },
          applicantRole: { type: Sequelize.STRING(20), allowNull: false },
          representation: { type: Sequelize.JSONB, allowNull: true },

          stage1: { type: Sequelize.JSONB, allowNull: false, defaultValue: {} },
          stage3: { type: Sequelize.JSONB, allowNull: true },
          orgData: { type: Sequelize.JSONB, allowNull: true },
          validationErrors: { type: Sequelize.JSONB, allowNull: true },

          expertUserId: { ...fk("User"), allowNull: true, onDelete: "SET NULL" },
          expertReview: { type: Sequelize.JSONB, allowNull: true },

          orgRequestId: { type: Sequelize.STRING(64), allowNull: true },
          consentAt: { type: Sequelize.DATE, allowNull: true },
          trackingCode: { type: Sequelize.STRING(64), allowNull: true, unique: true },
          claimTrackingCode: { type: Sequelize.STRING(64), allowNull: true },

          feeAmount: { type: Sequelize.BIGINT, allowNull: false, defaultValue: 0 },
          expertFeeAmount: { type: Sequelize.BIGINT, allowNull: false, defaultValue: 0 },
          paidAmount: { type: Sequelize.BIGINT, allowNull: false, defaultValue: 0 },
          refundedAmount: { type: Sequelize.BIGINT, allowNull: false, defaultValue: 0 },

          submittedAt: { type: Sequelize.DATE, allowNull: true },
          completedAt: { type: Sequelize.DATE, allowNull: true },
          cancelledAt: { type: Sequelize.DATE, allowNull: true },
          cancelReason: { type: Sequelize.TEXT, allowNull: true },
          ...timestamps,
          deletedAt: { type: Sequelize.DATE, allowNull: true },
        },
        { transaction: t },
      );
      for (const cols of [
        ["type", "status"],
        ["applicantNationalCode"],
        ["applicantUserId"],
        ["createdById"],
        ["expertUserId"],
        ["claimTrackingCode"],
      ]) {
        await queryInterface.addIndex("ServiceRequest", cols, { transaction: t });
      }

      // ========== RequestFile ==========
      await queryInterface.createTable(
        "RequestFile",
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
          requestId: { ...fk("ServiceRequest"), allowNull: true, onDelete: "SET NULL" },
          uploadedById: { ...fk("User"), allowNull: false, onDelete: "RESTRICT" },
          kind: { type: Sequelize.STRING(30), allowNull: false },
          originalName: { type: Sequelize.STRING, allowNull: false },
          mimeType: { type: Sequelize.STRING(100), allowNull: false },
          size: { type: Sequelize.INTEGER, allowNull: false },
          storagePath: { type: Sequelize.STRING, allowNull: false },
          sha256: { type: Sequelize.STRING(64), allowNull: false },
          metadata: { type: Sequelize.JSONB, allowNull: true },
          ...timestamps,
        },
        { transaction: t },
      );
      await queryInterface.addIndex("RequestFile", ["requestId"], { transaction: t });
      await queryInterface.addIndex("RequestFile", ["uploadedById"], { transaction: t });

      // ========== RequestEvent ==========
      await queryInterface.createTable(
        "RequestEvent",
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
          requestId: { ...fk("ServiceRequest"), allowNull: false, onDelete: "CASCADE" },
          actorId: { ...fk("User"), allowNull: true, onDelete: "SET NULL" },
          action: { type: Sequelize.STRING(60), allowNull: false },
          fromStatus: { type: Sequelize.STRING(40), allowNull: true },
          toStatus: { type: Sequelize.STRING(40), allowNull: true },
          note: { type: Sequelize.TEXT, allowNull: true },
          payload: { type: Sequelize.JSONB, allowNull: true },
          createdAt: { type: Sequelize.DATE, allowNull: false },
        },
        { transaction: t },
      );
      await queryInterface.addIndex("RequestEvent", ["requestId"], { transaction: t });

      // ========== ExchangeLog (ماده ۴) ==========
      await queryInterface.createTable(
        "ExchangeLog",
        {
          id: { type: Sequelize.BIGINT, primaryKey: true, autoIncrement: true },
          operation: { type: Sequelize.STRING(80), allowNull: false },
          requestId: { type: Sequelize.INTEGER, allowNull: true },
          actorId: { type: Sequelize.INTEGER, allowNull: true },
          gatewayMode: { type: Sequelize.STRING(10), allowNull: false },
          requestBody: { type: Sequelize.JSONB, allowNull: true },
          responseBody: { type: Sequelize.JSONB, allowNull: true },
          success: { type: Sequelize.BOOLEAN, allowNull: false },
          errorMessage: { type: Sequelize.TEXT, allowNull: true },
          durationMs: { type: Sequelize.INTEGER, allowNull: true },
          createdAt: { type: Sequelize.DATE, allowNull: false },
        },
        { transaction: t },
      );
      await queryInterface.addIndex("ExchangeLog", ["requestId"], { transaction: t });
      await queryInterface.addIndex("ExchangeLog", ["operation"], { transaction: t });
      await queryInterface.addIndex("ExchangeLog", ["createdAt"], { transaction: t });

      // ========== ServiceTariff ==========
      await queryInterface.createTable(
        "ServiceTariff",
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
          serviceType: { type: Sequelize.STRING(30), allowNull: false, unique: true },
          orgMaxAmount: { type: Sequelize.BIGINT, allowNull: false, defaultValue: 0 },
          amount: { type: Sequelize.BIGINT, allowNull: false, defaultValue: 0 },
          expertReviewFee: { type: Sequelize.BIGINT, allowNull: false, defaultValue: 0 },
          description: { type: Sequelize.TEXT, allowNull: true },
          isActive: { type: Sequelize.BOOLEAN, defaultValue: true },
          ...timestamps,
        },
        { transaction: t },
      );
      const now = new Date();
      await queryInterface.bulkInsert(
        "ServiceTariff",
        ["action_certificate"].map((serviceType) => ({
          serviceType,
          orgMaxAmount: 0,
          amount: 0,
          expertReviewFee: 0,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        })),
        { transaction: t },
      );

      // ========== Payment ==========
      await queryInterface.createTable(
        "Payment",
        {
          id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
          requestId: { ...fk("ServiceRequest"), allowNull: false, onDelete: "CASCADE" },
          type: { type: Sequelize.STRING(20), allowNull: false },
          amount: { type: Sequelize.BIGINT, allowNull: false },
          status: { type: Sequelize.STRING(20), allowNull: false, defaultValue: "pending" },
          reference: { type: Sequelize.STRING(100), allowNull: true },
          description: { type: Sequelize.TEXT, allowNull: true },
          actorId: { type: Sequelize.INTEGER, allowNull: true },
          ...timestamps,
        },
        { transaction: t },
      );
      await queryInterface.addIndex("Payment", ["requestId"], { transaction: t });

      await t.commit();
    } catch (err) {
      await t.rollback();
      throw err;
    }
  },

  down: async (queryInterface) => {
    for (const table of [
      "Payment",
      "ServiceTariff",
      "ExchangeLog",
      "RequestEvent",
      "RequestFile",
      "ServiceRequest",
    ]) {
      await queryInterface.dropTable(table);
    }
    await queryInterface.removeIndex("User", "user_national_code_unique");
    for (const col of [
      "firstName",
      "lastName",
      "birthDate",
      "role",
      "mustChangePassword",
      "lastLoginAt",
      "createdById",
    ]) {
      await queryInterface.removeColumn("User", col);
    }
  },
};
