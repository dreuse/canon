import { http, HttpResponse } from "msw";
import { IntegrationService } from "@shared/types";
import type { User } from "@server/models";
import { Integration, IntegrationAuthentication } from "@server/models";
import { buildAdmin, buildUser } from "@server/test/factories";
import { server as forgejo } from "@server/test/msw";
import { getTestServer } from "@server/test/support";
import { GiteaUtils } from "../shared/GiteaUtils";

const server = getTestServer();
const url = "https://93.184.215.14";
const api = `${url}/api/v1`;
const setupToken = "setup-token-12345678";
const botToken = "bot-token";

interface Account {
  login: string;
  email: string;
  password?: string;
}

interface Team {
  id: number;
  name: string;
  permission: string;
  units_map?: Record<string, string>;
}

interface Options {
  accounts?: Account[];
  teams?: Team[];
  isAdmin?: boolean;
  revocable?: boolean;
  failingOrganization?: string;
}

function presentUser(login: string, email = "", isAdmin = false) {
  return {
    id: login.length,
    login,
    email,
    is_admin: isAdmin,
    avatar_url: `${url}/avatars/${login}`,
  };
}

function fakeForgejo({
  accounts = [],
  teams = [],
  isAdmin = true,
  revocable = true,
  failingOrganization,
}: Options = {}) {
  const state = {
    accounts: [...accounts],
    teams: [...teams],
    members: [] as string[],
    collaborators: [] as string[],
    watched: ["acme/secret", "acme/other"],
    botTokens: [{ id: 1, name: "Canon 2026-01-01" }],
    tokenRequests: [] as { scopes: string[] }[],
    accountRequests: [] as Record<string, string | boolean>[],
    hidesEmail: false,
    setupTokenRevoked: false,
    revokedBotTokens: [] as string[],
  };
  const notFound = () => HttpResponse.json({ message: "" }, { status: 404 });
  const basicPassword = (request: Request) =>
    atob(
      request.headers.get("authorization")?.replace("Basic ", "") ?? ""
    ).split(":")[1];
  const isBot = (request: Request) => {
    const password = basicPassword(request);
    return state.accounts.some((account) => account.password === password);
  };

  forgejo.use(
    http.get(`${api}/user`, ({ request }) =>
      request.headers.get("authorization") === `Bearer ${botToken}`
        ? HttpResponse.json(presentUser(state.accounts[0].login))
        : HttpResponse.json(presentUser("root", "root@example.com", isAdmin))
    ),
    http.get(`${api}/admin/orgs`, ({ request }) => {
      const page = Number(new URL(request.url).searchParams.get("page"));
      const names = Array.from({ length: 51 }, (_, index) => `org${index}`);
      return isAdmin
        ? HttpResponse.json(
            names.slice((page - 1) * 50, page * 50).map((name) => ({ name }))
          )
        : HttpResponse.json({ message: "" }, { status: 403 });
    }),
    http.get(`${api}/users/root/repos`, () =>
      HttpResponse.json([
        { full_name: "root/mine", private: true },
        { full_name: "root/public", private: false },
      ])
    ),
    http.get(`${api}/users/:login`, ({ params }) => {
      const account = state.accounts.find(
        ({ login }) => login === params.login
      );
      return account
        ? HttpResponse.json(presentUser(account.login, account.email))
        : notFound();
    }),
    http.post<never, Record<string, string>>(
      `${api}/admin/users`,
      async ({ request }) => {
        const body = await request.json();
        state.accountRequests.push(body);
        if (body.username === "reserved") {
          return HttpResponse.json({ message: "" }, { status: 422 });
        }
        state.accounts.push({
          login: body.username,
          email: body.email,
          password: body.password,
        });
        return HttpResponse.json(presentUser(body.username, body.email), {
          status: 201,
        });
      }
    ),
    http.patch<{ login: string }, Record<string, string>>(
      `${api}/admin/users/:login`,
      async ({ request, params }) => {
        const { password } = await request.json();
        state.accounts = state.accounts.map((account) =>
          account.login === params.login ? { ...account, password } : account
        );
        return HttpResponse.json(presentUser(params.login));
      }
    ),
    http.patch<never, { hide_email: boolean }>(
      `${api}/user/settings`,
      async ({ request }) => {
        if (!isBot(request)) {
          return HttpResponse.json({ message: "" }, { status: 401 });
        }
        state.hidesEmail = (await request.json()).hide_email;
        return HttpResponse.json({});
      }
    ),
    http.get(`${api}/orgs/:org/teams/search`, () =>
      HttpResponse.json({ data: state.teams })
    ),
    http.post<{ org: string }, Omit<Team, "id">>(
      `${api}/orgs/:org/teams`,
      async ({ request, params }) => {
        if (params.org === failingOrganization) {
          return HttpResponse.json({ message: "" }, { status: 500 });
        }
        const team = { ...(await request.json()), id: 7 };
        state.teams.push(team);
        return HttpResponse.json(team, { status: 201 });
      }
    ),
    http.put<{ id: string; login: string }>(
      `${api}/teams/:id/members/:login`,
      ({ params }) => {
        state.members.push(`${params.id}/${params.login}`);
        return new HttpResponse(null, { status: 204 });
      }
    ),
    http.put<
      { owner: string; repo: string; login: string },
      { permission: string }
    >(
      `${api}/repos/:owner/:repo/collaborators/:login`,
      async ({ request, params }) => {
        const { permission } = await request.json();
        state.collaborators.push(
          `${params.owner}/${params.repo}/${params.login}:${permission}`
        );
        return new HttpResponse(null, { status: 204 });
      }
    ),
    http.get(`${api}/users/:login/tokens`, ({ request }) =>
      isBot(request)
        ? HttpResponse.json([
            ...state.botTokens,
            { id: 2, name: "Made by hand" },
          ])
        : HttpResponse.json({ message: "" }, { status: 401 })
    ),
    http.post<{ login: string }, { name: string; scopes: string[] }>(
      `${api}/users/:login/tokens`,
      async ({ request }) => {
        if (!isBot(request)) {
          return HttpResponse.json({ message: "" }, { status: 401 });
        }
        const body = await request.json();
        state.tokenRequests.push(body);
        state.botTokens.push({ id: 9, name: body.name });
        return HttpResponse.json({ id: 9, sha1: botToken }, { status: 201 });
      }
    ),
    http.delete(`${api}/users/:login/tokens/:id`, ({ params }) => {
      state.revokedBotTokens.push(String(params.id));
      return new HttpResponse(null, { status: 204 });
    }),
    http.get(`${api}/user/subscriptions`, ({ request }) =>
      request.headers.get("sudo") === state.accounts[0].login
        ? HttpResponse.json(state.watched.map((full_name) => ({ full_name })))
        : notFound()
    ),
    http.delete<{ owner: string; repo: string }>(
      `${api}/repos/:owner/:repo/subscription`,
      ({ params }) => {
        state.watched = state.watched.filter(
          (name) => name !== `${params.owner}/${params.repo}`
        );
        return new HttpResponse(null, { status: 204 });
      }
    ),
    http.get(`${api}/admin/users/root/tokens`, () =>
      revocable
        ? HttpResponse.json([
            { id: 3, token_last_eight: "87654321" },
            { id: 4, token_last_eight: "12345678" },
          ])
        : notFound()
    ),
    http.delete(`${api}/admin/users/root/tokens/:id`, ({ params }) => {
      state.setupTokenRevoked = params.id === "4";
      return new HttpResponse(null, { status: 204 });
    })
  );

  return state;
}

function createBot(
  user: User,
  body: {
    username?: string;
    organizations?: string[];
    repositories?: string[];
  } = {}
) {
  return server.post("/api/gitea.createBot", user, {
    body: {
      url,
      setupToken,
      username: "canon-bot",
      organizations: ["acme"],
      repositories: ["root/mine"],
      ...body,
    },
  });
}

function findIntegrations(user: User) {
  return Integration.findAll({
    where: { service: IntegrationService.Gitea, teamId: user.teamId },
    include: [{ model: IntegrationAuthentication, as: "authentication" }],
  });
}

describe("#gitea.instance", () => {
  function instance(version: () => Response, tokenPageStatus: number) {
    forgejo.use(
      http.get(`${api}/version`, version),
      http.get(
        `${url}/user/settings/applications/tokens/new`,
        () => new HttpResponse(null, { status: tokenPageStatus })
      )
    );
  }

  async function check(user: User) {
    return server.post("/api/gitea.instance", user, { body: { url } });
  }

  it("should tell whether the token page can be filled in by a link", async () => {
    const user = await buildAdmin();
    instance(() => HttpResponse.json({ version: "17.0.4" }), 303);
    const res = await check(user);
    expect(res.status).toEqual(200);
    expect((await res.json()).data).toEqual({ url, hasTokenLinks: true });

    instance(() => HttpResponse.json({ version: "11.0.0" }), 404);
    expect((await (await check(user)).json()).data.hasTokenLinks).toBe(false);
  });

  it("should accept an instance that hides its version from visitors", async () => {
    const user = await buildAdmin();
    instance(
      () => HttpResponse.json({ message: "Only signed in" }, { status: 403 }),
      303
    );
    expect((await check(user)).status).toEqual(200);
  });

  it("should reject an address that is not an instance", async () => {
    const user = await buildAdmin();
    instance(() => HttpResponse.html("<html></html>"), 404);
    const res = await check(user);
    expect(res.status).toEqual(400);
    expect((await res.json()).message).toContain("Forgejo or Gitea");
  });
});

describe("#gitea.botAccess", () => {
  function botAccess(user: User) {
    return server.post("/api/gitea.botAccess", user, {
      body: { url, setupToken },
    });
  }

  it("should list every organization and the administrator's private repositories", async () => {
    fakeForgejo();
    const res = await botAccess(await buildAdmin());
    const { data } = await res.json();
    expect(res.status).toEqual(200);
    expect(data.organizations).toHaveLength(51);
    expect(data.repositories).toEqual(["root/mine"]);
  });

  it("should explain that the token must belong to an administrator", async () => {
    fakeForgejo({ isAdmin: false });
    const res = await botAccess(await buildAdmin());
    expect(res.status).toEqual(400);
    expect((await res.json()).message).toContain("administrator");
  });

  it("should not allow a member", async () => {
    fakeForgejo();
    expect((await botAccess(await buildUser())).status).toEqual(403);
  });
});

describe("#gitea.createBot", () => {
  it("should create a bot that can only read what was chosen, and connect it", async () => {
    const state = fakeForgejo();
    const user = await buildAdmin();
    const res = await createBot(user);
    expect(res.status).toEqual(200);
    expect((await res.json()).data).toEqual({
      account: "canon-bot",
      setupTokenRevoked: true,
    });

    expect(state.teams[0]).toMatchObject({
      name: "canon-bot",
      permission: "read",
      includes_all_repositories: true,
    });
    expect(state.members).toEqual(["7/canon-bot"]);
    expect(state.collaborators).toEqual(["root/mine/canon-bot:read"]);
    expect(state.tokenRequests[0].scopes).toEqual(GiteaUtils.tokenScopes);

    const [integration] = await findIntegrations(user);
    expect(integration.settings).toMatchObject({
      gitea: { url, installation: { account: { name: "canon-bot" } } },
    });
    expect(integration.authentication.token).toEqual(botToken);
    expect(integration.authentication.refreshToken).toBeFalsy();
    expect(integration.authentication.scopes).toEqual(GiteaUtils.tokenScopes);
  });

  it("should hide the address that proves who created the bot before giving access", async () => {
    const state = fakeForgejo({ failingOrganization: "acme" });
    expect((await createBot(await buildAdmin())).status).toEqual(400);
    expect(state.hidesEmail).toBe(true);
  });

  it("should stop the bot from watching repositories and revoke the setup token", async () => {
    const state = fakeForgejo();
    await createBot(await buildAdmin());
    expect(state.watched).toEqual([]);
    expect(state.setupTokenRevoked).toBe(true);
  });

  it("should replace only the tokens that an earlier setup made", async () => {
    const state = fakeForgejo();
    await createBot(await buildAdmin());
    expect(state.revokedBotTokens).toEqual(["1"]);
  });

  it("should connect even when the instance cannot revoke the setup token", async () => {
    fakeForgejo({ revocable: false });
    const user = await buildAdmin();
    const res = await createBot(user);
    expect(res.status).toEqual(200);
    expect((await res.json()).data.setupTokenRevoked).toBe(false);
    expect(await findIntegrations(user)).toHaveLength(1);
  });

  it("should finish an earlier setup that stopped halfway", async () => {
    const user = await buildAdmin();
    const state = fakeForgejo({ failingOrganization: "acme" });
    expect((await createBot(user)).status).toEqual(400);
    expect(await findIntegrations(user)).toHaveLength(0);
    expect(state.setupTokenRevoked).toBe(false);

    fakeForgejo({ accounts: state.accounts });
    expect((await createBot(user)).status).toEqual(200);
    expect(await findIntegrations(user)).toHaveLength(1);
  });

  it("should keep a single connection when it runs again", async () => {
    const user = await buildAdmin();
    const state = fakeForgejo();
    await createBot(user);
    expect((await createBot(user)).status).toEqual(200);
    expect(state.accounts).toHaveLength(1);
    expect(state.teams).toHaveLength(1);
    expect(await findIntegrations(user)).toHaveLength(1);
    expect(
      await IntegrationAuthentication.count({
        where: { service: IntegrationService.Gitea, teamId: user.teamId },
      })
    ).toEqual(1);
  });

  it("should never take over an account that it did not create", async () => {
    const account = { login: "canon-bot", email: "person@example.com" };
    const state = fakeForgejo({ accounts: [account] });
    const user = await buildAdmin();
    const res = await createBot(user);
    expect(res.status).toEqual(400);
    expect((await res.json()).message).toContain("already exists");
    expect(state.accounts).toEqual([account]);
    expect(state.members).toEqual([]);
    expect(await findIntegrations(user)).toHaveLength(0);
  });

  it("should not trust an account that someone else registered for the workspace", async () => {
    const user = await buildAdmin();
    const account = {
      login: "canon-bot",
      email: `canon-bot@${user.teamId}.invalid`,
    };
    const state = fakeForgejo({ accounts: [account] });
    const res = await createBot(user);
    expect(res.status).toEqual(400);
    expect((await res.json()).message).toContain("already exists");
    expect(state.accounts).toEqual([account]);
    expect(state.members).toEqual([]);
    expect(await findIntegrations(user)).toHaveLength(0);
  });

  it("should explain that a name cannot be used", async () => {
    fakeForgejo();
    const res = await createBot(await buildAdmin(), { username: "reserved" });
    expect(res.status).toEqual(400);
    expect((await res.json()).message).toContain("name");
  });

  it.each([
    { permission: "write" },
    { permission: "none", units_map: { "repo.code": "write" } },
  ])("should not join a team that can do more than read", async (team) => {
    const state = fakeForgejo({
      teams: [{ id: 3, name: "canon-bot", ...team }],
    });
    const res = await createBot(await buildAdmin());
    expect(res.status).toEqual(400);
    expect(state.members).toEqual([]);
  });

  it("should reject names that would reach another API path", async () => {
    const user = await buildAdmin();
    for (const body of [
      { organizations: [".."] },
      { repositories: ["root/.."] },
      { username: "../root" },
    ]) {
      expect((await createBot(user, body)).status).toEqual(400);
    }
  });

  it("should not allow a member", async () => {
    fakeForgejo();
    expect((await createBot(await buildUser())).status).toEqual(403);
  });
});

describe("#gitea.connectToken", () => {
  function connectToken(user: User) {
    return server.post("/api/gitea.connectToken", user, {
      body: { url, accessToken: "pasted" },
    });
  }

  function pastedToken({
    isAdmin = false,
    repositories = 200,
    comments = 404,
  }) {
    forgejo.use(
      http.get(`${api}/user`, () =>
        HttpResponse.json(presentUser("docs-bot", "", isAdmin))
      ),
      http.get(`${api}/repos/search`, () =>
        HttpResponse.json({ data: [] }, { status: repositories })
      ),
      http.post(`${api}/repos/docs-bot/:repo/issues/1/comments`, () =>
        HttpResponse.json({ message: "" }, { status: comments })
      )
    );
  }

  it("should connect the account that the token belongs to", async () => {
    pastedToken({});
    const user = await buildAdmin();
    const res = await connectToken(user);
    expect(res.status).toEqual(200);
    expect((await res.json()).data).toEqual({ account: "docs-bot" });
    const [integration] = await findIntegrations(user);
    expect(integration.authentication.token).toEqual("pasted");
    expect(integration.authentication.scopes).toEqual(GiteaUtils.tokenScopes);
  });

  it.each([{ repositories: 403 }, { comments: 403 }])(
    "should reject a token that is missing a permission",
    async (options) => {
      pastedToken(options);
      const user = await buildAdmin();
      const res = await connectToken(user);
      expect(res.status).toEqual(400);
      expect((await res.json()).message).toContain("permission");
      expect(await findIntegrations(user)).toHaveLength(0);
    }
  );

  it("should reject an administrator, who can read every repository", async () => {
    pastedToken({ isAdmin: true });
    const res = await connectToken(await buildAdmin());
    expect(res.status).toEqual(400);
    expect((await res.json()).message).toContain("administrator");
  });

  it("should not allow a member", async () => {
    pastedToken({});
    expect((await connectToken(await buildUser())).status).toEqual(403);
  });
});
