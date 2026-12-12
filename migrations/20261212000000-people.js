"use strict";

/** داده‌های اولیه: جدول اشخاص برای انتخاب در فرم‌ها */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("Person", {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      personType: { type: Sequelize.STRING(10), allowNull: false, defaultValue: "natural" },
      fullName: { type: Sequelize.STRING(150), allowNull: false },
      nationalCode: { type: Sequelize.STRING(11), allowNull: false, unique: true },
      mobile: { type: Sequelize.STRING(11), allowNull: true },
      birthDate: { type: Sequelize.DATEONLY, allowNull: true },
      postalCode: { type: Sequelize.STRING(10), allowNull: true },
      address: { type: Sequelize.TEXT, allowNull: true },
      notes: { type: Sequelize.TEXT, allowNull: true },
      createdBy: { type: Sequelize.INTEGER, allowNull: true, references: { model: "User", key: "id" }, onDelete: "SET NULL" },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex("Person", ["fullName"], { name: "person_full_name" });
    await queryInterface.addIndex("Person", ["mobile"], { name: "person_mobile" });
  },
  async down(queryInterface) {
    await queryInterface.dropTable("Person");
  },
};
