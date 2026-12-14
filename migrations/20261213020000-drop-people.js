"use strict";

/**
 * اطلاعات اشخاص در «داده‌های اولیه» نگهداری نمی‌شود؛ داده‌های اولیه فقط
 * «اطلاعات پایه» اسناد الزامات است (جدول BaseInfoItem). جدول Person حذف می‌شود.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.dropTable("Person").catch(() => {});
  },
  async down() {
    // بازگشت ندارد: جدول اشخاص دیگر بخشی از سامانه نیست
  },
};
