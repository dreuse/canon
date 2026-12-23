import { createHmac, randomBytes } from "node:crypto";
import { chunk } from "es-toolkit";
import z from "zod";
import { toError } from "@shared/utils/error";
import env from "@server/env";
import { ValidationError } from "@server/errors";
import Logger from "@server/logging/Logger";
import { GiteaUtils, MAX_BOT_CHOICES } from "../shared/GiteaUtils";
import type { GiteaBotAccess } from "../shared/types";
import {
  Gitea,
  type GiteaRequest,
  GiteaRequestError,
  type InstanceParams,
} from "./gitea";

interface Credentials {
  username: string;
  password: string;
}

const AccountSchema = z.object({
  login: z.string(),
  email: z.string().nullish(),
});

const TeamSchema = z.object({
  id: z.number(),
  name: z.string(),
  permission: z.string().nullish(),
  units_map: z.record(z.string(), z.string()).nullish(),
});

const PAGE_SIZE = 50;
const MAX_PAGES = MAX_BOT_CHOICES / PAGE_SIZE;
const MAX_WATCHED_PAGES = 20;
const CONCURRENT_REQUESTS = 10;
const TOKEN_HINT_LENGTH = 8;
const PASSWORD_BYTES = 24;
const EMAIL_SIGNATURE_LENGTH = 32;

/** Satisfies instances that ask for every kind of character. */
const PASSWORD_SUFFIX = "aA1!";

const READ_PERMISSION = "read";
const READ_ONLY_PERMISSIONS = new Set([READ_PERMISSION, "none"]);
const TEAM_UNITS = ["repo.code", "repo.issues", "repo.pulls", "repo.releases"];

const NOT_FOUND = 404;
const UNPROCESSABLE = 422;
const SETUP_ERRORS: Record<number, string> = {
  401: "This token doesn’t work. Create a new one and paste it here.",
  403: "This token can’t set up a bot. Create it as an administrator, with every permission that is listed.",
};

/**
 * Sets up a bot account with a token of an administrator, which is never
 * stored. Every step can run again, so a setup that stopped halfway finishes on
 * the next attempt.
 */
export class GiteaBot {
  /**
   * @param instance - the instance, and the token of an administrator.
   * @param teamId - the team that the bot belongs to.
   */
  constructor(
    private instance: InstanceParams,
    private teamId: string
  ) {}

  /**
   * Lists what the bot can be given access to: the organizations on the
   * instance, and the private repositories of the administrator.
   *
   * @returns the names of the organizations and repositories.
   * @throws {ValidationError} if the token cannot set up a bot.
   */
  public async listAccess(): Promise<GiteaBotAccess> {
    return this.explainErrors(async () => {
      const { login } = await Gitea.getCurrentUser(this.instance);
      const [organizations, repositories] = await Promise.all([
        this.list("/admin/orgs", z.object({ name: z.string() })),
        this.list(
          `/users/${encodeURIComponent(login)}/repos`,
          z.object({ full_name: z.string(), private: z.boolean() })
        ),
      ]);

      return {
        organizations: organizations.map(({ name }) => name),
        repositories: repositories
          .filter((repository) => repository.private)
          .map((repository) => repository.full_name),
      };
    });
  }

  /**
   * Creates the bot, or finishes creating it, with read access to what was
   * chosen and a token of its own.
   *
   * @param username - the name of the bot.
   * @param access - what the bot can read.
   * @returns the account and its token.
   * @throws {ValidationError} if the instance refuses any of the steps.
   */
  public async create(username: string, access: GiteaBotAccess) {
    return this.explainErrors(async () => {
      const credentials = await this.ensureAccount(username);
      await this.hideEmail(credentials);
      await this.inBatches(access.organizations, (name) =>
        this.joinOrganization(name, credentials.username)
      );
      await this.inBatches(access.repositories, (name) =>
        this.send({
          path: `/repos/${name}/collaborators/${credentials.username}`,
          method: "PUT",
          body: { permission: READ_PERMISSION },
        })
      );

      const token = await this.createToken(credentials);
      const account = await Gitea.getCurrentUser({
        baseUrl: this.instance.baseUrl,
        accessToken: token.sha1,
      });
      return {
        credentials,
        account,
        tokenId: token.id,
        accessToken: token.sha1,
      };
    });
  }

  /**
   * Removes what the bot no longer needs once it is connected. Nothing here
   * stops the connection from working, so failures are only logged.
   *
   * @param bot - the bot that was created.
   * @returns whether the token of the administrator was revoked.
   */
  public async cleanUp({
    credentials,
    tokenId,
  }: Awaited<ReturnType<GiteaBot["create"]>>): Promise<boolean> {
    await this.attempt(() => this.revokeOldTokens(credentials, tokenId));
    await this.attempt(() => this.stopWatching(credentials.username));
    return this.attempt(() => this.revokeSetupToken());
  }

  /**
   * Creates the account, or gives it a new password if an earlier setup created
   * it. The email address, which cannot receive mail and only this server can
   * work out, tells the two apart from an account of someone else.
   *
   * @param username - the name of the bot.
   * @returns the credentials of the account.
   */
  private async ensureAccount(username: string): Promise<Credentials> {
    const email = this.signedEmail(username);
    const password = `${randomBytes(PASSWORD_BYTES).toString("base64url")}${PASSWORD_SUFFIX}`;
    const existing = await this.findAccount(username);

    if (!existing) {
      await this.createAccount(username, email, password);
      return { username, password };
    }

    if (existing.email?.toLowerCase() !== email) {
      throw ValidationError(
        `An account named ${username} already exists. Choose another name for the bot.`
      );
    }

    await this.send({
      path: `/admin/users/${existing.login}`,
      method: "PATCH",
      body: {
        password,
        must_change_password: false,
        login_name: "",
        source_id: 0,
      },
    });
    return { username: existing.login, password };
  }

  private signedEmail(username: string) {
    const signature = createHmac("sha256", env.SECRET_KEY)
      .update(
        `gitea-bot:${this.teamId}:${this.instance.baseUrl}:${username.toLowerCase()}`
      )
      .digest("hex")
      .slice(0, EMAIL_SIGNATURE_LENGTH);
    return `${signature}@${this.teamId}.invalid`.toLowerCase();
  }

  /**
   * Hides the address of the bot from other people on the instance. Anyone who
   * knows it could register it again after the bot is deleted, and the next
   * setup would trust their account.
   *
   * @param credentials - the credentials of the bot.
   */
  private async hideEmail(credentials: Credentials) {
    await this.send({
      path: "/user/settings",
      method: "PATCH",
      headers: this.basicAuth(credentials),
      body: { hide_email: true },
    });
  }

  private async findAccount(username: string) {
    try {
      return await this.request({
        path: `/users/${username}`,
        schema: AccountSchema,
      });
    } catch (err) {
      if (err instanceof GiteaRequestError && err.status === NOT_FOUND) {
        return undefined;
      }
      throw err;
    }
  }

  private async createAccount(
    username: string,
    email: string,
    password: string
  ) {
    try {
      await this.send({
        path: "/admin/users",
        body: {
          username,
          email,
          password,
          full_name: env.APP_NAME,
          must_change_password: false,
          send_notify: false,
        },
      });
    } catch (err) {
      if (err instanceof GiteaRequestError && err.status === UNPROCESSABLE) {
        throw ValidationError(
          "The instance doesn’t accept this name for the bot. Choose another name."
        );
      }
      throw err;
    }
  }

  /**
   * Adds the bot to a team that can read every repository of an organization,
   * including the ones added later.
   *
   * @param organization - the name of the organization.
   * @param username - the name of the bot, which is also the name of the team.
   */
  private async joinOrganization(organization: string, username: string) {
    const { data: teams } = await this.request({
      path: `/orgs/${organization}/teams/search?q=${username}`,
      schema: z.object({ data: z.array(TeamSchema) }),
    });
    const existing = teams.find(
      ({ name }) => name.toLowerCase() === username.toLowerCase()
    );
    const permissions = [
      existing?.permission ?? READ_PERMISSION,
      ...Object.values(existing?.units_map ?? {}),
    ];
    if (!permissions.every((value) => READ_ONLY_PERMISSIONS.has(value))) {
      throw ValidationError(
        `The team ${username} in ${organization} can do more than read. Choose another name for the bot.`
      );
    }

    const team =
      existing ??
      (await this.request({
        path: `/orgs/${organization}/teams`,
        schema: TeamSchema,
        body: {
          name: username,
          permission: READ_PERMISSION,
          includes_all_repositories: true,
          units: TEAM_UNITS,
        },
      }));
    await this.send({
      path: `/teams/${team.id}/members/${username}`,
      method: "PUT",
    });
  }

  private async createToken(credentials: Credentials) {
    try {
      return await this.request({
        path: `/users/${credentials.username}/tokens`,
        schema: z.object({ id: z.number(), sha1: z.string() }),
        headers: this.basicAuth(credentials),
        body: {
          name: `${env.APP_NAME} ${new Date().toISOString()}`,
          scopes: GiteaUtils.tokenScopes,
        },
      });
    } catch (err) {
      Logger.warn("Failed to create a token for the Gitea bot", toError(err));
      throw ValidationError(
        "The bot was created, but the instance didn’t give it a token. Sign in as the bot and use its own token instead."
      );
    }
  }

  private async revokeOldTokens(credentials: Credentials, tokenId: number) {
    const path = `/users/${credentials.username}/tokens`;
    const headers = this.basicAuth(credentials);
    const tokens = await this.request({
      path: `${path}?limit=${PAGE_SIZE}`,
      schema: z.array(z.object({ id: z.number(), name: z.string() })),
      headers,
    });
    const old = tokens.filter(
      ({ id, name }) => id !== tokenId && name.startsWith(`${env.APP_NAME} `)
    );
    await this.inBatches(old, ({ id }) =>
      this.send({ path: `${path}/${id}`, method: "DELETE", headers })
    );
    return true;
  }

  /**
   * Stops the bot from watching repositories. Instances watch them for anyone
   * who gets access, and would send mail to an address that does not exist.
   *
   * @param username - the name of the bot.
   * @returns whether the bot watches nothing anymore.
   */
  private async stopWatching(username: string) {
    const headers = { Sudo: username };

    for (let page = 0; page < MAX_WATCHED_PAGES; page++) {
      const watched = await this.request({
        path: `/user/subscriptions?limit=${PAGE_SIZE}`,
        schema: z.array(z.object({ full_name: z.string() })),
        headers,
      });
      if (!watched.length) {
        return true;
      }
      await this.inBatches(watched, ({ full_name }) =>
        this.send({
          path: `/repos/${full_name}/subscription`,
          method: "DELETE",
          headers,
        })
      );
    }
    return false;
  }

  private async revokeSetupToken() {
    const { login } = await Gitea.getCurrentUser(this.instance);
    const path = `/admin/users/${encodeURIComponent(login)}/tokens`;
    const tokens = await this.request({
      path: `${path}?limit=${PAGE_SIZE}`,
      schema: z.array(
        z.object({ id: z.number(), token_last_eight: z.string() })
      ),
    });
    const hint = this.instance.accessToken.slice(-TOKEN_HINT_LENGTH);
    const token = tokens.find(
      ({ token_last_eight }) => token_last_eight === hint
    );
    if (!token) {
      return false;
    }

    await this.send({ path: `${path}/${token.id}`, method: "DELETE" });
    return true;
  }

  private basicAuth({ username, password }: Credentials) {
    const value = Buffer.from(`${username}:${password}`).toString("base64");
    return { Authorization: `Basic ${value}` };
  }

  private async list<T extends z.ZodType>(path: string, schema: T) {
    const items: z.infer<T>[] = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      const results = await this.request({
        path: `${path}?limit=${PAGE_SIZE}&page=${page}`,
        schema: z.array(schema),
      });
      items.push(...results);
      if (results.length < PAGE_SIZE) {
        break;
      }
    }
    return items;
  }

  private async inBatches<T>(items: T[], run: (item: T) => Promise<void>) {
    for (const batch of chunk(items, CONCURRENT_REQUESTS)) {
      await Promise.all(batch.map(run));
    }
  }

  private async attempt(run: () => Promise<boolean>) {
    try {
      return await run();
    } catch (err) {
      Logger.warn("Failed to clean up after a Gitea bot setup", toError(err));
      return false;
    }
  }

  private async explainErrors<T>(run: () => Promise<T>) {
    try {
      return await run();
    } catch (err) {
      if (!(err instanceof GiteaRequestError)) {
        throw err;
      }
      throw ValidationError(
        SETUP_ERRORS[err.status] ??
          `The instance answered with an error (${err.status}). Try again, the setup continues where it stopped.`
      );
    }
  }

  private async request<T extends z.ZodType>(
    options: Omit<GiteaRequest<T>, keyof InstanceParams>
  ) {
    const { data } = await Gitea.request({ ...this.instance, ...options });
    return data;
  }

  private async send(
    options: Omit<GiteaRequest<z.ZodUnknown>, keyof InstanceParams | "schema">
  ) {
    await this.request({ ...options, schema: z.unknown() });
  }
}
