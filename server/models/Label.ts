import type {
  InferAttributes,
  InferCreationAttributes,
  Transaction,
} from "sequelize";
import { col, fn, Op, QueryTypes, where } from "sequelize";
import type { SaveOptions } from "sequelize";
import {
  BeforeDestroy,
  BeforeSave,
  BelongsTo,
  Column,
  DataType,
  ForeignKey,
  IsIn,
  Table,
} from "sequelize-typescript";
import { LabelGroup } from "@shared/types";
import { LabelValidation } from "@shared/validations";
import { ValidationError } from "@server/errors";
import Team from "./Team";
import User from "./User";
import IdModel from "./base/IdModel";
import Length from "./validators/Length";

/** A name that admins manage, used to describe documents and collections. */
@Table({ tableName: "labels", modelName: "label" })
class Label extends IdModel<
  InferAttributes<Label>,
  Partial<InferCreationAttributes<Label>>
> {
  /**
   * Check that labels exist in a team before they are assigned. The labels stay
   * locked against deletion until the transaction, if there is one, ends.
   *
   * @param teamId the team that the labels must belong to.
   * @param ids the ids of the labels.
   * @param transaction the transaction that assigns the labels.
   * @throws {ValidationError} if any label is missing or in another team.
   */
  static async verifyIds(
    teamId: string,
    ids: string[],
    transaction?: Transaction | null
  ): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    const labels = await this.findAll({
      attributes: ["id"],
      where: { id: ids, teamId },
      lock: transaction?.LOCK.KEY_SHARE,
      transaction,
    });
    if (labels.length !== new Set(ids).size) {
      throw ValidationError("One or more labels do not exist");
    }
  }

  @Length({
    min: 1,
    max: LabelValidation.maxNameLength,
    msg: `label name must be between 1 and ${LabelValidation.maxNameLength} characters`,
  })
  @Column(DataType.STRING)
  name: string;

  /** The kind of label. */
  @IsIn([Object.values(LabelGroup)])
  @Column(DataType.STRING)
  group: LabelGroup;

  @BelongsTo(() => Team, "teamId")
  team: Team;

  @ForeignKey(() => Team)
  @Column(DataType.UUID)
  teamId: string;

  @BelongsTo(() => User, "createdById")
  createdBy: User | null;

  @ForeignKey(() => User)
  @Column(DataType.UUID)
  createdById: string | null;

  @BeforeSave
  static async checkUniqueName(
    model: Label,
    options: SaveOptions<Label>
  ): Promise<void> {
    if (!model.changed("name")) {
      return;
    }
    const existing = await this.findOne({
      where: {
        id: { [Op.ne]: model.id },
        teamId: model.teamId,
        group: model.group,
        [Op.and]: [where(fn("lower", col("name")), fn("lower", model.name))],
      },
      transaction: options.transaction,
    });

    if (existing) {
      throw ValidationError(`Label "${model.name}" already exists.`);
    }
  }

  @BeforeDestroy
  static async removeFromModels(
    model: Label,
    options: { transaction?: Transaction | null }
  ): Promise<void> {
    for (const table of ["documents", "collections"]) {
      await this.sequelize!.query(
        `UPDATE "${table}" SET "labelIds" = array_remove("labelIds", :id::uuid)
         WHERE "teamId" = :teamId AND "labelIds" @> ARRAY[:id]::uuid[]`,
        {
          replacements: { id: model.id, teamId: model.teamId },
          type: QueryTypes.UPDATE,
          transaction: options.transaction,
        }
      );
    }
  }
}

export default Label;
