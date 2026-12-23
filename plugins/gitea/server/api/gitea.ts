import Router from "@koa/router";
import { Op } from "sequelize";
import { addSeconds } from "date-fns";
import { toError } from "@shared/utils/error";
import { IntegrationService, IntegrationType } from "@shared/types";
import { Minute } from "@shared/utils/time";
import { AuthorizationError, ValidationError } from "@server/errors";
import Logger from "@server/logging/Logger";
import apexAuthRedirect from "@server/middlewares/apexAuthRedirect";
import auth from "@server/middlewares/authentication";
import { rateLimiter } from "@server/middlewares/rateLimiter";
import { transaction } from "@server/middlewares/transaction";
import validate from "@server/middlewares/validate";
import { createContext } from "@server/context";
import type { User } from "@server/models";
import { IntegrationAuthentication, Integration } from "@server/models";
import { authorize } from "@server/policies";
import { sequelize } from "@server/storage/database";
import type { APIContext } from "@server/types";
import {
  generateOAuthStateNonce,
  verifyOAuthStateNonce,
} from "@server/utils/oauth";
import { CacheHelper } from "@server/utils/CacheHelper";
import { RateLimiterStrategy } from "@server/utils/RateLimiter";
import { validateUrlNotPrivate } from "@server/utils/url";
import { GiteaOAuthNonceCookie, GiteaUtils } from "../../shared/GiteaUtils";
import { GiteaBot } from "../GiteaBot";
import { Gitea } from "../gitea";
import * as T from "./schema";

const CONTENT_CACHE_PREFIX = "gitea:content";

const router = new Router();

/**
 * Validates the address of an instance.
 *
 * @param input - the address from the request.
 * @returns the URL without a query or trailing slash.
 * @throws if the address is on a private network that is not allowed.
 */
async function parseInstanceUrl(input: string) {
  const { origin, pathname } = new URL(input);
  const url = `${origin}${pathname}`.replace(/\/+$/, "");
  await validateUrlNotPrivate(url);
  return url;
}

/**
 * Connects an account, replacing the credentials of the integration that
 * already exists for the instance. A pending integration that is not needed is
 * deleted without its hooks, which would delete the new credentials too.
 *
 * @param ctx - the context, with the transaction to use.
 * @param params.baseUrl - the URL of the instance.
 * @param params.account - the account to connect.
 * @param params.authentication - the credentials of the account.
 * @param params.pending - the integration to complete, unless one exists.
 */
async function saveConnection(
  ctx: APIContext,
  {
    baseUrl,
    account,
    authentication,
    pending,
  }: {
    baseUrl: string;
    account: { id: number; login: string; avatar_url: string };
    authentication: IntegrationAuthentication;
    pending?: Integration;
  }
) {
  const { transaction } = ctx.state;
  const existing = await Integration.findOne({
    where: {
      service: IntegrationService.Gitea,
      teamId: authentication.teamId,
      "settings.gitea.url": baseUrl,
      "settings.gitea.installation.id": { [Op.ne]: null },
    },
    transaction,
  });
  const integration =
    existing ??
    pending ??
    Integration.build({
      service: IntegrationService.Gitea,
      type: IntegrationType.Embed,
      userId: authentication.userId,
      teamId: authentication.teamId,
    });
  const previousAuthenticationId = existing?.authenticationId;

  if (existing && pending) {
    await Integration.destroy({
      where: { id: pending.id },
      force: true,
      transaction,
    });
  }

  integration.authenticationId = authentication.id;
  integration.settings = {
    gitea: {
      url: baseUrl,
      installation: {
        id: account.id,
        account: {
          id: account.id,
          name: account.login,
          avatarUrl: account.avatar_url,
        },
      },
    },
  } as Integration["settings"];

  // The integration is only usable once authorized, so publish the
  // create event now.
  await integration.saveWithCtx(ctx, undefined, { name: "create" });

  if (previousAuthenticationId) {
    await IntegrationAuthentication.destroy({
      where: { id: previousAuthenticationId },
      transaction,
    });
  }
}

/**
 * Connects the account that an access token belongs to.
 *
 * @param user - the user who connects it.
 * @param params.baseUrl - the URL of the instance.
 * @param params.account - the account that the token belongs to.
 * @param params.accessToken - the token to store.
 */
async function saveTokenConnection(
  user: User,
  {
    accessToken,
    ...params
  }: {
    baseUrl: string;
    account: { id: number; login: string; avatar_url: string };
    accessToken: string;
  }
) {
  await sequelize.transaction(async (transaction) => {
    const authentication = await IntegrationAuthentication.create(
      {
        service: IntegrationService.Gitea,
        userId: user.id,
        teamId: user.teamId,
        token: accessToken,
        scopes: GiteaUtils.tokenScopes,
      },
      { transaction }
    );
    await saveConnection(createContext({ user, transaction }), {
      ...params,
      authentication,
    });
  });
}

router.post(
  "gitea.instance",
  rateLimiter(RateLimiterStrategy.TwentyFivePerMinute),
  auth(),
  validate(T.GiteaInstanceSchema),
  async (ctx: APIContext<T.GiteaInstanceReq>) => {
    const { user } = ctx.state.auth;
    authorize(user, "createIntegration", user.team);

    const url = await parseInstanceUrl(ctx.input.body.url);
    ctx.body = {
      data: { url, hasTokenLinks: await Gitea.hasTokenLinks(url) },
    };
  }
);

router.post(
  "gitea.botAccess",
  rateLimiter(RateLimiterStrategy.TwentyFivePerMinute),
  auth(),
  validate(T.GiteaBotAccessSchema),
  async (ctx: APIContext<T.GiteaBotAccessReq>) => {
    const { user } = ctx.state.auth;
    authorize(user, "createIntegration", user.team);

    const baseUrl = await parseInstanceUrl(ctx.input.body.url);
    const bot = new GiteaBot(
      { baseUrl, accessToken: ctx.input.body.setupToken },
      user.teamId
    );
    ctx.body = { data: await bot.listAccess() };
  }
);

router.post(
  "gitea.createBot",
  rateLimiter(RateLimiterStrategy.TwentyFivePerMinute),
  auth(),
  validate(T.GiteaCreateBotSchema),
  async (ctx: APIContext<T.GiteaCreateBotReq>) => {
    const { user } = ctx.state.auth;
    const { setupToken, username, organizations, repositories } =
      ctx.input.body;
    authorize(user, "createIntegration", user.team);

    const baseUrl = await parseInstanceUrl(ctx.input.body.url);
    const setup = new GiteaBot(
      { baseUrl, accessToken: setupToken },
      user.teamId
    );
    const bot = await setup.create(username, { organizations, repositories });
    await saveTokenConnection(user, { baseUrl, ...bot });

    ctx.body = {
      data: {
        account: bot.account.login,
        setupTokenRevoked: await setup.cleanUp(bot),
      },
    };
  }
);

router.post(
  "gitea.connectToken",
  rateLimiter(RateLimiterStrategy.TwentyFivePerMinute),
  auth(),
  validate(T.GiteaConnectTokenSchema),
  async (ctx: APIContext<T.GiteaConnectTokenReq>) => {
    const { user } = ctx.state.auth;
    const { accessToken } = ctx.input.body;
    authorize(user, "createIntegration", user.team);

    const baseUrl = await parseInstanceUrl(ctx.input.body.url);
    const account = await Gitea.verifyToken({ baseUrl, accessToken });
    await saveTokenConnection(user, { baseUrl, account, accessToken });

    ctx.body = { data: { account: account.login } };
  }
);

router.post(
  "gitea.connect",
  auth(),
  validate(T.GiteaConnectSchema),
  transaction(),
  async (ctx: APIContext<T.GiteaConnectReq>) => {
    const { clientId, clientSecret } = ctx.input.body;
    const { user } = ctx.state.auth;
    const { transaction } = ctx.state;

    authorize(user, "createIntegration", user.team);
    const url = await parseInstanceUrl(ctx.input.body.url);

    // Remove this user's earlier connection attempts that were not completed.
    const staleAuths = await IntegrationAuthentication.findAll({
      attributes: ["id"],
      where: {
        service: IntegrationService.Gitea,
        userId: user.id,
        teamId: user.teamId,
        token: { [Op.is]: null } as never,
      },
      transaction,
    });

    if (staleAuths.length) {
      const staleIds = staleAuths.map((authentication) => authentication.id);
      await Integration.destroy({
        where: {
          service: IntegrationService.Gitea,
          teamId: user.teamId,
          authenticationId: staleIds,
        },
        force: true,
        transaction,
      });
      await IntegrationAuthentication.destroy({
        where: { id: staleIds },
        transaction,
      });
    }

    // The pending connection is separate from any connected integration for
    // the same URL, which keeps working until the callback succeeds.
    const pendingAuth = await IntegrationAuthentication.create(
      {
        service: IntegrationService.Gitea,
        userId: user.id,
        teamId: user.teamId,
        clientId,
        clientSecret,
      },
      { transaction }
    );

    await Integration.create(
      {
        service: IntegrationService.Gitea,
        type: IntegrationType.Embed,
        userId: user.id,
        teamId: user.teamId,
        authenticationId: pendingAuth.id,
        settings: { gitea: { url } },
      } as Partial<Integration>,
      { transaction }
    );

    const nonce = generateOAuthStateNonce(ctx, GiteaOAuthNonceCookie);
    const redirectUrl = GiteaUtils.authUrl(
      { teamId: user.teamId, nonce },
      url,
      clientId
    );

    ctx.body = {
      data: { redirectUrl },
    };
  }
);

router.get(
  "gitea.callback",
  auth({ optional: true }),
  validate(T.GiteaCallbackSchema),
  apexAuthRedirect<T.GiteaCallbackReq>({
    getTeamId: (ctx) => GiteaUtils.parseState(ctx.input.query.state)?.teamId,
    getRedirectPath: (ctx, team) =>
      GiteaUtils.callbackUrl({
        baseUrl: team.url,
        params: ctx.request.querystring,
      }),
    getErrorPath: () => GiteaUtils.errorUrl("unauthenticated"),
  }),
  transaction(),
  async (ctx: APIContext<T.GiteaCallbackReq>) => {
    const { code, error, state } = ctx.input.query;
    const { user } = ctx.state.auth;
    const { transaction } = ctx.state;

    if (error) {
      ctx.redirect(GiteaUtils.errorUrl(error));
      return;
    }

    const parsedState = GiteaUtils.parseState(state);
    if (!parsedState) {
      throw ValidationError("Invalid state");
    }

    verifyOAuthStateNonce(ctx, GiteaOAuthNonceCookie, parsedState.nonce);
    authorize(user, "createIntegration", user.team);

    try {
      const pendingAuth = await IntegrationAuthentication.findOne({
        where: {
          service: IntegrationService.Gitea,
          userId: user.id,
          teamId: user.teamId,
          token: { [Op.is]: null } as never,
        },
        transaction,
      });

      const pendingIntegration = pendingAuth
        ? await Integration.findOne({
            where: {
              service: IntegrationService.Gitea,
              teamId: user.teamId,
              authenticationId: pendingAuth.id,
            },
            transaction,
          })
        : null;

      const baseUrl = (
        pendingIntegration?.settings as { gitea?: { url?: string } } | undefined
      )?.gitea?.url;

      if (
        !code ||
        !pendingAuth?.clientId ||
        !pendingAuth.clientSecret ||
        !pendingIntegration ||
        !baseUrl
      ) {
        ctx.redirect(GiteaUtils.errorUrl("unauthenticated"));
        return;
      }

      const oauth = await Gitea.oauthAccess({
        code,
        baseUrl,
        clientId: pendingAuth.clientId,
        clientSecret: pendingAuth.clientSecret,
      });

      const userInfo = await Gitea.getCurrentUser({
        baseUrl,
        accessToken: oauth.access_token,
      });
      if (userInfo.is_admin) {
        ctx.redirect(GiteaUtils.errorUrl("administrator"));
        return;
      }

      await pendingAuth.update(
        {
          token: oauth.access_token,
          refreshToken: oauth.refresh_token,
          expiresAt: addSeconds(Date.now(), oauth.expires_in),
          scopes: GiteaUtils.scopes,
        },
        { transaction }
      );

      await saveConnection(ctx, {
        baseUrl,
        account: userInfo,
        authentication: pendingAuth,
        pending: pendingIntegration,
      });

      ctx.redirect(GiteaUtils.url);
    } catch (err) {
      Logger.error(
        "Encountered error during Gitea OAuth callback",
        toError(err)
      );
      ctx.redirect(GiteaUtils.errorUrl("unauthenticated"));
    }
  }
);

router.post(
  "gitea.snippet",
  rateLimiter(RateLimiterStrategy.TwentyFivePerMinute),
  auth(),
  validate(T.GiteaFileSchema),
  async (ctx: APIContext<T.GiteaFileReq>) => {
    const { user } = ctx.state.auth;

    if (user.isGuest) {
      throw AuthorizationError();
    }

    ctx.body = {
      data: await Gitea.snippet(user.teamId, new URL(ctx.input.body.url)),
    };
  }
);

router.post(
  "gitea.content",
  rateLimiter(RateLimiterStrategy.OneHundredPerMinute),
  auth(),
  validate(T.GiteaFileSchema),
  async (ctx: APIContext<T.GiteaFileReq>) => {
    const { user } = ctx.state.auth;
    const { url } = ctx.input.body;

    if (user.isGuest) {
      throw AuthorizationError();
    }

    ctx.body = {
      data: await CacheHelper.getDataOrSet(
        `${CONTENT_CACHE_PREFIX}:${user.teamId}:${url}`,
        () => Gitea.content(user.teamId, new URL(url)),
        Minute.seconds
      ),
    };
  }
);

export default router;
