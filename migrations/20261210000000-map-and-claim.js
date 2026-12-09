"use strict";

/**
 * افزودن خدمات «تهیه نقشه ثبتی» و «درج ادعا»:
 * - ستون‌های نقشه‌برداری، راهنمایی ثبتی و کد رهگیری نقشه در ServiceRequest
 * - تعرفه پیش‌فرض دو خدمت جدید
 */
module.exports = {
  up: async (queryInterface, Sequelize) => {
    const t = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.addColumn(
        "ServiceRequest",
        "surveyorUserId",
        {
          type: Sequelize.INTEGER,
          allowNull: true,
          references: { model: "User", key: "id" },
          onUpdate: "CASCADE",
          onDelete: "SET NULL",
        },
        { transaction: t },
      );
      await queryInterface.addColumn("ServiceRequest", "survey", { type: Sequelize.JSONB, allowNull: true }, { transaction: t });
      await queryInterface.addColumn("ServiceRequest", "guidance", { type: Sequelize.JSONB, allowNull: true }, { transaction: t });
      await queryInterface.addColumn(
        "ServiceRequest",
        "mapTrackingCode",
        { type: Sequelize.STRING(64), allowNull: true },
        { transaction: t },
      );
      await queryInterface.addIndex("ServiceRequest", ["surveyorUserId"], { transaction: t });
      await queryInterface.addIndex("ServiceRequest", ["mapTrackingCode"], { transaction: t });

      const now = new Date();
      await queryInterface.sequelize.query(
        `INSERT INTO "ServiceTariff" ("serviceType","orgMaxAmount","amount","expertReviewFee","isActive","createdAt","updatedAt")
         VALUES ('map',0,0,0,true,:now,:now), ('claim',0,0,0,true,:now,:now)
         ON CONFLICT ("serviceType") DO NOTHING`,
        { replacements: { now }, transaction: t },
      );
      await t.commit();
    } catch (err) {
      await t.rollback();
      throw err;
    }
  },

  down: async (queryInterface) => {
    await queryInterface.bulkDelete("ServiceTariff", { serviceType: ["map", "claim"] });
    for (const col of ["mapTrackingCode", "guidance", "survey", "surveyorUserId"]) {
      await queryInterface.removeColumn("ServiceRequest", col);
    }
  },
};
