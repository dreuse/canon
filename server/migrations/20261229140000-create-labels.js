"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.createTable(
        "labels",
        {
          id: {
            type: Sequelize.UUID,
            allowNull: false,
            primaryKey: true,
          },
          name: {
            type: Sequelize.STRING,
            allowNull: false,
          },
          group: {
            type: Sequelize.STRING,
            allowNull: false,
          },
          teamId: {
            type: Sequelize.UUID,
            allowNull: false,
            references: { model: "teams" },
            onDelete: "cascade",
          },
          createdById: {
            type: Sequelize.UUID,
            allowNull: true,
            references: { model: "users" },
            onDelete: "set null",
          },
          createdAt: {
            type: Sequelize.DATE,
            allowNull: false,
          },
          updatedAt: {
            type: Sequelize.DATE,
            allowNull: false,
          },
        },
        { transaction }
      );
      await queryInterface.sequelize.query(
        'CREATE UNIQUE INDEX "labels_team_id_group_lower_name" ON "labels" ("teamId", "group", lower("name"));',
        { transaction }
      );
      for (const table of ["documents", "collections"]) {
        await queryInterface.addColumn(
          table,
          "labelIds",
          {
            type: Sequelize.ARRAY(Sequelize.UUID),
            allowNull: false,
            defaultValue: [],
          },
          { transaction }
        );
      }
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.removeColumn("collections", "labelIds", {
        transaction,
      });
      await queryInterface.removeColumn("documents", "labelIds", {
        transaction,
      });
      await queryInterface.dropTable("labels", { transaction });
    });
  },
};
