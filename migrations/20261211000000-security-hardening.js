"use strict";

/**
 * سخت‌سازی امنیتی:
 *  - نشست‌ها: نگهداری هش SHA-256 توکن به جای خود توکن + ستون‌های چرخش (rotation)
 *  - کدهای یکبارمصرف: نگهداری هش به جای مقدار خام
 *  - کاربر: erasedAt (حق فراموش شدن)
 *  - جدول SecurityEvent با زنجیره هش (ضد دستکاری)
 *  - تریگر: جلوگیری از UPDATE / DELETE / TRUNCATE روی Log ها (Immutable)
 */
const IMMUTABLE_TABLES = ["SecurityEvent", "ExchangeLog", "RequestEvent"];

module.exports = {
  async up(queryInterface, Sequelize) {
    const t = await queryInterface.sequelize.transaction();
    try {
      const q = (sql) => queryInterface.sequelize.query(sql, { transaction: t });

      // ---------- نشست‌ها ----------
      await queryInterface.addColumn("UserSession", "previousToken", { type: Sequelize.STRING(128), allowNull: true }, { transaction: t });
      await queryInterface.addColumn("UserSession", "rotatedAt", { type: Sequelize.DATE, allowNull: true }, { transaction: t });
      await queryInterface.addIndex("UserSession", ["previousToken"], { transaction: t, name: "user_session_previous_token" });
      // توکن‌های موجود به هش تبدیل می‌شوند تا نشست‌های فعلی معتبر بمانند
      await q(`UPDATE "UserSession" SET token = encode(sha256(convert_to(token, 'UTF8')), 'hex') WHERE length(token) <> 64`);

      // ---------- کدهای یکبارمصرف ----------
      await queryInterface.changeColumn("User", "verificationCode", { type: Sequelize.STRING(64), allowNull: true }, { transaction: t });
      await queryInterface.changeColumn("User", "emailVerificationCode", { type: Sequelize.STRING(64), allowNull: true }, { transaction: t });
      await q(`UPDATE "User" SET "verificationCode" = NULL, "emailVerificationCode" = NULL`);
      await queryInterface.addColumn("User", "erasedAt", { type: Sequelize.DATE, allowNull: true }, { transaction: t });

      // ---------- رویدادهای امنیتی ----------
      await queryInterface.createTable(
        "SecurityEvent",
        {
          id: { type: Sequelize.BIGINT, primaryKey: true, autoIncrement: true },
          event: { type: Sequelize.STRING(80), allowNull: false },
          severity: { type: Sequelize.STRING(10), allowNull: false, defaultValue: "info" },
          userId: { type: Sequelize.INTEGER, allowNull: true },
          actorId: { type: Sequelize.INTEGER, allowNull: true },
          ip: { type: Sequelize.STRING(45), allowNull: true },
          userAgent: { type: Sequelize.STRING(300), allowNull: true },
          method: { type: Sequelize.STRING(10), allowNull: true },
          path: { type: Sequelize.STRING(300), allowNull: true },
          requestId: { type: Sequelize.STRING(64), allowNull: true },
          details: { type: Sequelize.JSONB, allowNull: true },
          prevHash: { type: Sequelize.STRING(64), allowNull: false },
          hash: { type: Sequelize.STRING(64), allowNull: false },
          createdAt: { type: Sequelize.DATE, allowNull: false },
        },
        { transaction: t },
      );
      await queryInterface.addIndex("SecurityEvent", ["event"], { transaction: t });
      await queryInterface.addIndex("SecurityEvent", ["userId"], { transaction: t });
      await queryInterface.addIndex("SecurityEvent", ["ip"], { transaction: t });
      await queryInterface.addIndex("SecurityEvent", ["createdAt"], { transaction: t });

      // ---------- Log های غیرقابل تغییر ----------
      await q(`
        CREATE OR REPLACE FUNCTION sabt_forbid_log_change() RETURNS trigger AS $$
        BEGIN
          RAISE EXCEPTION 'Log table % is append-only', TG_TABLE_NAME;
        END;
        $$ LANGUAGE plpgsql;
      `);
      for (const table of IMMUTABLE_TABLES) {
        await q(`DROP TRIGGER IF EXISTS "${table}_immutable" ON "${table}"`);
        await q(`CREATE TRIGGER "${table}_immutable" BEFORE UPDATE OR DELETE ON "${table}" FOR EACH ROW EXECUTE FUNCTION sabt_forbid_log_change()`);
        await q(`DROP TRIGGER IF EXISTS "${table}_no_truncate" ON "${table}"`);
        await q(`CREATE TRIGGER "${table}_no_truncate" BEFORE TRUNCATE ON "${table}" FOR EACH STATEMENT EXECUTE FUNCTION sabt_forbid_log_change()`);
      }

      await t.commit();
    } catch (e) {
      await t.rollback();
      throw e;
    }
  },

  async down(queryInterface) {
    const q = (sql) => queryInterface.sequelize.query(sql);
    for (const table of IMMUTABLE_TABLES) {
      await q(`DROP TRIGGER IF EXISTS "${table}_immutable" ON "${table}"`);
      await q(`DROP TRIGGER IF EXISTS "${table}_no_truncate" ON "${table}"`);
    }
    await q(`DROP FUNCTION IF EXISTS sabt_forbid_log_change()`);
    await queryInterface.dropTable("SecurityEvent");
    await queryInterface.removeColumn("User", "erasedAt");
    await queryInterface.removeIndex("UserSession", "user_session_previous_token");
    await queryInterface.removeColumn("UserSession", "rotatedAt");
    await queryInterface.removeColumn("UserSession", "previousToken");
  },
};
