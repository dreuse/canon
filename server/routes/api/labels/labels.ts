import Router from "@koa/router";
import auth from "@server/middlewares/authentication";
import { rateLimiter } from "@server/middlewares/rateLimiter";
import { transaction } from "@server/middlewares/transaction";
import validate from "@server/middlewares/validate";
import { Label } from "@server/models";
import { authorize } from "@server/policies";
import { presentLabel, presentPolicies } from "@server/presenters";
import type { APIContext } from "@server/types";
import { RateLimiterStrategy } from "@server/utils/RateLimiter";
import pagination from "../middlewares/pagination";
import * as T from "./schema";

const router = new Router();

router.post(
  "labels.list",
  auth(),
  pagination(),
  validate(T.LabelsListSchema),
  async (ctx: APIContext<T.LabelsListReq>) => {
    const { user } = ctx.state.auth;
    authorize(user, "listLabels", user.team);

    const { rows: labels, count: total } = await Label.findAndCountAll({
      where: { teamId: user.teamId },
      order: [
        ["name", "ASC"],
        ["id", "ASC"],
      ],
      offset: ctx.state.pagination.offset,
      limit: ctx.state.pagination.limit,
    });

    ctx.body = {
      pagination: { ...ctx.state.pagination, total },
      data: labels.map(presentLabel),
      policies: presentPolicies(user, labels),
    };
  }
);

router.post(
  "labels.create",
  rateLimiter(RateLimiterStrategy.OneHundredPerMinute),
  auth(),
  validate(T.LabelsCreateSchema),
  transaction(),
  async (ctx: APIContext<T.LabelsCreateReq>) => {
    const { name, group } = ctx.input.body;
    const { user } = ctx.state.auth;
    authorize(user, "createLabel", user.team);

    const label = await Label.createWithCtx(ctx, {
      name,
      group,
      teamId: user.teamId,
      createdById: user.id,
    });

    ctx.body = {
      data: presentLabel(label),
      policies: presentPolicies(user, [label]),
    };
  }
);

router.post(
  "labels.update",
  auth(),
  validate(T.LabelsUpdateSchema),
  transaction(),
  async (ctx: APIContext<T.LabelsUpdateReq>) => {
    const { id, name } = ctx.input.body;
    const { user } = ctx.state.auth;
    const { transaction } = ctx.state;

    const label = await Label.findByPk(id, {
      transaction,
      rejectOnEmpty: true,
      lock: transaction.LOCK.NO_KEY_UPDATE,
    });
    authorize(user, "update", label);

    await label.updateWithCtx(ctx, { name });

    ctx.body = {
      data: presentLabel(label),
      policies: presentPolicies(user, [label]),
    };
  }
);

router.post(
  "labels.delete",
  auth(),
  validate(T.LabelsDeleteSchema),
  transaction(),
  async (ctx: APIContext<T.LabelsDeleteReq>) => {
    const { id } = ctx.input.body;
    const { user } = ctx.state.auth;
    const { transaction } = ctx.state;

    const label = await Label.findByPk(id, {
      transaction,
      rejectOnEmpty: true,
      lock: transaction.LOCK.UPDATE,
    });
    authorize(user, "delete", label);

    await label.destroyWithCtx(ctx);

    ctx.body = {
      success: true,
    };
  }
);

export default router;
