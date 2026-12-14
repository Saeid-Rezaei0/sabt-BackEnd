"use strict";

/**
 * - داده‌های اولیه (اطلاعات پایه اسناد الزامات) به جای جدول اشخاص
 * - سناریوهای شبیه‌ساز سازمان ثبت
 * - کلید یکتای درخواست کلاینت برای جلوگیری از ثبت تکراری
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.dropTable("Person").catch(() => {});

    await queryInterface.createTable("BaseInfoItem", {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      category: { type: Sequelize.STRING(60), allowNull: false },
      value: { type: Sequelize.STRING(60), allowNull: false },
      label: { type: Sequelize.STRING(300), allowNull: false },
      sortOrder: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      isActive: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      isSystem: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex("BaseInfoItem", ["category", "value"], { unique: true, name: "base_info_item_category_value" });

    await queryInterface.createTable("SimulationRule", {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      kind: { type: Sequelize.STRING(40), allowNull: false },
      value: { type: Sequelize.STRING(20), allowNull: false },
      note: { type: Sequelize.STRING(300), allowNull: true },
      createdBy: { type: Sequelize.INTEGER, allowNull: true, references: { model: "User", key: "id" }, onDelete: "SET NULL" },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex("SimulationRule", ["kind", "value"], { unique: true, name: "simulation_rule_kind_value" });

    await queryInterface.addColumn("ServiceRequest", "clientKey", { type: Sequelize.STRING(64), allowNull: true });
    await queryInterface.addIndex("ServiceRequest", ["createdById", "clientKey"], {
      unique: true,
      name: "service_request_client_key",
      where: { clientKey: { [Sequelize.Op.ne]: null } },
    });
  },

  async down(queryInterface) {
    await queryInterface.removeIndex("ServiceRequest", "service_request_client_key");
    await queryInterface.removeColumn("ServiceRequest", "clientKey");
    await queryInterface.dropTable("SimulationRule");
    await queryInterface.dropTable("BaseInfoItem");
  },
};
