import { http, HttpResponse } from "msw";
import { IntegrationService, IntegrationType } from "@shared/types";
import type { User } from "@server/models";
import { Integration, IntegrationAuthentication } from "@server/models";
import {
  buildAdmin,
  buildGuestUser,
  buildIntegration,
  buildUser,
  buildViewer,
} from "@server/test/factories";
import { server as giteaApi } from "@server/test/msw";
import { getTestServer } from "@server/test/support";
import { Gitea } from "../gitea";

const server = getTestServer();
const giteaUrl = "https://93.184.215.14";

async function buildConnectedIntegration() {
  const user = await buildAdmin();
  const authentication = await IntegrationAuthentication.create({
    service: IntegrationService.Gitea,
    userId: user.id,
    teamId: user.teamId,
    clientId: "id",
    clientSecret: "secret",
    token: "old-token",
    refreshToken: "old-refresh",
  });
  const integration = await Integration.create({
    service: IntegrationService.Gitea,
    type: IntegrationType.Embed,
    userId: user.id,
    teamId: user.teamId,
    authenticationId: authentication.id,
    settings: {
      gitea: {
        url: giteaUrl,
        installation: {
          id: 42,
          account: { id: 42, name: "octo", avatarUrl: "" },
        },
      },
    },
  });
  return { user, integration };
}

async function connect(user: User, clientId = "id") {
  const res = await server.post("/api/gitea.connect", user, {
    body: { url: giteaUrl, clientId, clientSecret: "secret" },
  });
  const { data } = await res.json();
  return new URL(data.redirectUrl).searchParams.get("state") ?? "";
}

function callback(user: User, state: string) {
  const { nonce } = JSON.parse(state);
  return server.get(
    `/api/gitea.callback?state=${encodeURIComponent(state)}&code=123`,
    user,
    {
      redirect: "manual",
      headers: { Cookie: `giteaOAuthNonce=${nonce}` },
    }
  );
}

describe("#gitea.connect", () => {
  it("should require all of url, clientId and clientSecret", async () => {
    const user = await buildAdmin();
    const res = await server.post("/api/gitea.connect", user, {
      body: { url: giteaUrl },
    });
    expect(res.status).toEqual(400);
  });

  it("should require an https url", async () => {
    const user = await buildAdmin();
    const res = await server.post("/api/gitea.connect", user, {
      body: { url: "http://93.184.215.14", clientId: "id", clientSecret: "s" },
    });
    expect(res.status).toEqual(400);
  });

  it("should not allow a member to connect", async () => {
    const user = await buildUser();
    const res = await server.post("/api/gitea.connect", user, {
      body: { url: giteaUrl, clientId: "id", clientSecret: "secret" },
    });
    expect(res.status).toEqual(403);
  });

  it("should create a pending integration and return the redirect url", async () => {
    const user = await buildAdmin();
    const res = await server.post("/api/gitea.connect", user, {
      body: { url: `${giteaUrl}/`, clientId: "id", clientSecret: "secret" },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);

    const redirectUrl = new URL(body.data.redirectUrl);
    expect(redirectUrl.origin).toEqual(giteaUrl);
    expect(redirectUrl.pathname).toEqual("/login/oauth/authorize");
    expect(redirectUrl.searchParams.get("client_id")).toEqual("id");
    expect(redirectUrl.searchParams.get("scope")).toContain("write:issue");

    const integration = await Integration.findOne({
      where: { service: IntegrationService.Gitea, teamId: user.teamId },
      include: [{ model: IntegrationAuthentication, as: "authentication" }],
    });
    expect(integration?.settings).toEqual({ gitea: { url: giteaUrl } });
    expect(integration?.authentication.clientId).toEqual("id");
    expect(integration?.authentication.token).toBeFalsy();
  });
});

describe("#gitea.connect reconnect", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("should remove an earlier connection attempt by the same user", async () => {
    const user = await buildAdmin();
    const body = { url: giteaUrl, clientId: "id", clientSecret: "secret" };

    await server.post("/api/gitea.connect", user, { body });
    await server.post("/api/gitea.connect", user, {
      body: { ...body, clientId: "id2" },
    });

    const integrations = await Integration.findAll({
      where: { service: IntegrationService.Gitea, teamId: user.teamId },
      include: [{ model: IntegrationAuthentication, as: "authentication" }],
    });
    expect(integrations.length).toEqual(1);
    expect(integrations[0].authentication.clientId).toEqual("id2");
    expect(
      await IntegrationAuthentication.count({
        where: { service: IntegrationService.Gitea, teamId: user.teamId },
      })
    ).toEqual(1);
  });

  it("should keep the connected integration working until the callback succeeds", async () => {
    const { user, integration } = await buildConnectedIntegration();

    const res = await server.post("/api/gitea.connect", user, {
      body: { url: giteaUrl, clientId: "id2", clientSecret: "secret2" },
    });
    expect(res.status).toEqual(200);

    const authentication = await IntegrationAuthentication.findByPk(
      integration.authenticationId
    );
    expect(authentication?.token).toEqual("old-token");
    expect(authentication?.clientId).toEqual("id");
  });

  it("should move the new authentication to the connected integration", async () => {
    const { user, integration } = await buildConnectedIntegration();
    const state = await connect(user, "id2");
    vi.spyOn(Gitea, "oauthAccess").mockResolvedValue({
      access_token: "new-token",
      refresh_token: "new-refresh",
      token_type: "bearer",
      expires_in: 3600,
    });
    vi.spyOn(Gitea, "getCurrentUser").mockResolvedValue({
      id: 43,
      login: "other",
      avatar_url: "https://93.184.215.14/other.png",
    });

    const res = await callback(user, state);
    expect(res.headers.get("location")).not.toContain("error=");

    const integrations = await Integration.findAll({
      where: { service: IntegrationService.Gitea, teamId: user.teamId },
      include: [{ model: IntegrationAuthentication, as: "authentication" }],
      paranoid: false,
    });
    expect(integrations.length).toEqual(1);
    expect(integrations[0].id).toEqual(integration.id);
    expect(integrations[0].authentication.token).toEqual("new-token");
    expect(integrations[0].authentication.clientId).toEqual("id2");
    expect(integrations[0].settings).toMatchObject({
      gitea: { url: giteaUrl, installation: { id: 43 } },
    });
    expect(
      await IntegrationAuthentication.findByPk(integration.authenticationId)
    ).toBeNull();
  });
});

describe("#gitea.callback", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("should reject callback when state nonce does not match cookie", async () => {
    const user = await buildAdmin();
    const state = JSON.stringify({
      teamId: user.teamId,
      nonce: "attacker-nonce",
    });
    const res = await server.get(
      `/api/gitea.callback?state=${encodeURIComponent(state)}&code=123`,
      user,
      { redirect: "manual" }
    );
    const body = await res.json();
    expect(res.status).toEqual(400);
    expect(body.error).toEqual("state_mismatch");
  });

  it("should fail when state is not valid JSON", async () => {
    const user = await buildAdmin();
    const res = await server.get(
      `/api/gitea.callback?state=bad&code=123`,
      user,
      { redirect: "manual" }
    );
    expect(res.status).toEqual(400);
  });

  it.each([
    ["member", buildUser],
    ["viewer", buildViewer],
  ])("should not allow a %s to create an integration", async (_, build) => {
    const user = await build();
    const state = JSON.stringify({ teamId: user.teamId, nonce: "nonce" });
    const res = await server.get(
      `/api/gitea.callback?state=${encodeURIComponent(state)}&code=123`,
      user,
      {
        redirect: "manual",
        headers: { Cookie: "giteaOAuthNonce=nonce" },
      }
    );
    expect(res.status).toEqual(403);
  });

  it("should redirect with an error when there is no pending connection", async () => {
    const user = await buildAdmin();
    const state = JSON.stringify({ teamId: user.teamId, nonce: "nonce" });
    const res = await server.get(
      `/api/gitea.callback?state=${encodeURIComponent(state)}&code=123`,
      user,
      {
        redirect: "manual",
        headers: { Cookie: "giteaOAuthNonce=nonce" },
      }
    );
    expect(res.status).toEqual(302);
    expect(res.headers.get("location")).toContain("error=unauthenticated");
  });

  it("should reject an administrator, who can read every repository", async () => {
    const user = await buildAdmin();
    const state = await connect(user);
    vi.spyOn(Gitea, "oauthAccess").mockResolvedValue({
      access_token: "access",
      refresh_token: "refresh",
      token_type: "bearer",
      expires_in: 3600,
    });
    vi.spyOn(Gitea, "getCurrentUser").mockResolvedValue({
      id: 1,
      login: "root",
      is_admin: true,
      avatar_url: "https://93.184.215.14/avatar.png",
    });

    const res = await callback(user, state);
    expect(res.status).toEqual(302);
    expect(res.headers.get("location")).toContain("error=administrator");

    const authentication = await IntegrationAuthentication.findOne({
      where: { service: IntegrationService.Gitea, teamId: user.teamId },
    });
    expect(authentication?.token).toEqual("");
  });

  it("should complete the pending connection", async () => {
    const user = await buildAdmin();
    const connectRes = await server.post("/api/gitea.connect", user, {
      body: { url: giteaUrl, clientId: "id", clientSecret: "secret" },
    });
    const { data } = await connectRes.json();
    const state = new URL(data.redirectUrl).searchParams.get("state") ?? "";
    const { nonce } = JSON.parse(state);

    const oauthAccess = vi.spyOn(Gitea, "oauthAccess").mockResolvedValue({
      access_token: "access",
      refresh_token: "refresh",
      token_type: "bearer",
      expires_in: 3600,
    });
    vi.spyOn(Gitea, "getCurrentUser").mockResolvedValue({
      id: 42,
      login: "octo",
      avatar_url: "https://93.184.215.14/avatar.png",
    });

    const res = await server.get(
      `/api/gitea.callback?state=${encodeURIComponent(state)}&code=123`,
      user,
      {
        redirect: "manual",
        headers: { Cookie: `giteaOAuthNonce=${nonce}` },
      }
    );
    expect(res.status).toEqual(302);
    expect(res.headers.get("location")).not.toContain("error=");
    expect(oauthAccess).toHaveBeenCalledWith({
      code: "123",
      baseUrl: giteaUrl,
      clientId: "id",
      clientSecret: "secret",
    });

    const integration = await Integration.findOne({
      where: { service: IntegrationService.Gitea, teamId: user.teamId },
      include: [{ model: IntegrationAuthentication, as: "authentication" }],
    });
    expect(integration?.settings).toEqual({
      gitea: {
        url: giteaUrl,
        installation: {
          id: 42,
          account: {
            id: 42,
            name: "octo",
            avatarUrl: "https://93.184.215.14/avatar.png",
          },
        },
      },
    });
    expect(integration?.authentication.token).toEqual("access");
    expect(integration?.authentication.refreshToken).toEqual("refresh");
  });
});

describe("repository files", () => {
  const instance = "https://git.example.com";
  const api = `${instance}/api/v1/repos/acme/app`;

  async function buildConnectedUser(build = buildUser) {
    const user = await build();
    const integration = await buildIntegration({
      userId: user.id,
      teamId: user.teamId,
      service: IntegrationService.Gitea,
      type: IntegrationType.Embed,
      settings: {
        gitea: {
          url: instance,
          installation: {
            id: 1,
            account: { id: 1, name: "canon-bot", avatarUrl: "" },
          },
        },
      },
    });
    await IntegrationAuthentication.update(
      { token: "token" },
      { where: { id: integration.authenticationId } }
    );
    return user;
  }

  const file = (path: string, text: string) => ({
    type: "file",
    encoding: "base64",
    path,
    html_url: `${instance}/acme/app/src/branch/main/${path}`,
    content: Buffer.from(text).toString("base64"),
  });

  describe("#gitea.content", () => {
    const content = (user: User, url: string) =>
      server.post("/api/gitea.content", user, { body: { url } });

    it("should return a file on the ref in the link", async () => {
      const user = await buildConnectedUser();
      giteaApi.use(
        http.get(`${api}/contents/docs/my%20guide.md`, ({ request }) =>
          new URL(request.url).searchParams.get("ref") === "feature/x"
            ? HttpResponse.json(file("docs/my guide.md", "# Guide é"))
            : new HttpResponse(null, { status: 404 })
        )
      );

      const res = await content(
        user,
        `${instance}/acme/app/src/branch/feature%2Fx/docs/my%20guide.md`
      );

      expect(res.status).toEqual(200);
      expect((await res.json()).data).toEqual({
        path: "docs/my guide.md",
        language: "markdown",
        content: "# Guide é",
        url: `${instance}/acme/app/src/branch/main/docs/my guide.md`,
      });
    });

    it("should return the README of a repository", async () => {
      const user = await buildConnectedUser();
      giteaApi.use(
        http.get(api, () =>
          HttpResponse.json({
            id: 1,
            name: "app",
            full_name: "acme/app",
            html_url: `${instance}/acme/app`,
            default_branch: "main",
            owner: { id: 1, login: "acme", avatar_url: "" },
          })
        ),
        http.get(`${api}/git/trees/main`, () =>
          HttpResponse.json({
            tree: [
              { path: "readme", type: "tree" },
              { path: "README.txt", type: "blob" },
              { path: "ReadMe.md", type: "blob" },
            ],
          })
        ),
        http.get(`${api}/contents/ReadMe.md`, () =>
          HttpResponse.json(file("ReadMe.md", "# App"))
        )
      );

      const res = await content(user, `${instance}/acme/app`);

      expect(res.status).toEqual(200);
      expect((await res.json()).data).toMatchObject({
        path: "ReadMe.md",
        content: "# App",
      });
    });

    it("should serve repeated requests from the cache", async () => {
      const user = await buildConnectedUser();
      let requests = 0;
      giteaApi.use(
        http.get(`${api}/contents/a.ts`, () => {
          requests++;
          return HttpResponse.json(file("a.ts", "a()"));
        })
      );
      const url = `${instance}/acme/app/src/branch/main/a.ts#${user.teamId}`;

      await content(user, url);
      await content(user, url);

      expect(requests).toEqual(1);
    });

    it("should reject a file that is too large without reading it all", async () => {
      const user = await buildConnectedUser();
      giteaApi.use(
        http.get(`${api}/contents/big.txt`, () =>
          HttpResponse.json(file("big.txt", "x".repeat(2_000_000)))
        )
      );

      const res = await content(
        user,
        `${instance}/acme/app/src/branch/main/big.txt`
      );

      expect(res.status).toEqual(400);
      expect((await res.json()).message).toContain("too large");
    });

    it("should reject a directory", async () => {
      const user = await buildConnectedUser();
      giteaApi.use(
        http.get(`${api}/contents/src`, () =>
          HttpResponse.json([{ type: "file", path: "src/a.ts" }])
        )
      );

      const res = await content(
        user,
        `${instance}/acme/app/src/branch/main/src`
      );

      expect(res.status).toEqual(400);
    });

    it("should report a file that does not exist", async () => {
      const user = await buildConnectedUser();
      giteaApi.use(
        http.get(
          `${api}/contents/nope.ts`,
          () => new HttpResponse(null, { status: 404 })
        )
      );

      const res = await content(
        user,
        `${instance}/acme/app/src/branch/main/nope.ts`
      );

      expect(res.status).toEqual(404);
    });

    it("should reject links outside the team's instances", async () => {
      const user = await buildConnectedUser();
      const stranger = await buildUser();
      const url = `${instance}/acme/app/src/branch/main/a.ts`;

      expect((await content(stranger, url)).status).toEqual(404);
      for (const other of [
        "https://other.example.com/acme/app",
        `${instance}/acme/app/issues/1`,
        `${instance}/acme/app/src/branch/main/..%2F..%2F..%2Fuser`,
      ]) {
        expect((await content(user, other)).status).toEqual(404);
      }
    });

    it("should reject guests and anonymous requests", async () => {
      const guest = await buildConnectedUser(buildGuestUser);
      const url = `${instance}/acme/app/src/branch/main/a.ts`;

      expect((await content(guest, url)).status).toEqual(403);
      const res = await server.post("/api/gitea.content", { body: { url } });
      expect(res.status).toEqual(401);
    });
  });

  describe("#gitea.snippet", () => {
    const permalink = (range: string) =>
      `${instance}/acme/app/src/commit/abc123/src/index.ts#${range}`;
    const snippet = (user: User, url: string) =>
      server.post("/api/gitea.snippet", user, { body: { url } });

    beforeEach(() => {
      giteaApi.use(
        http.get(`${api}/contents/src/index.ts`, ({ request }) =>
          new URL(request.url).searchParams.get("ref") === "abc123"
            ? HttpResponse.json(file("src/index.ts", "one\ntwo\nthree\nfour"))
            : new HttpResponse(null, { status: 404 })
        )
      );
    });

    it("should return the selected lines and language", async () => {
      const user = await buildConnectedUser();

      const res = await snippet(user, permalink("L2-L3"));

      expect(res.status).toEqual(200);
      expect((await res.json()).data).toEqual({
        language: "typescript",
        code: "two\nthree",
      });
    });

    it("should reject a range that is too long or outside the file", async () => {
      const user = await buildConnectedUser();

      expect((await snippet(user, permalink("L1-L201"))).status).toEqual(400);
      expect((await snippet(user, permalink("L9"))).status).toEqual(400);
    });

    it("should reject links without lines", async () => {
      const user = await buildConnectedUser();

      expect((await snippet(user, permalink("readme"))).status).toEqual(404);
    });

    it("should reject guests", async () => {
      const guest = await buildConnectedUser(buildGuestUser);

      expect((await snippet(guest, permalink("L1"))).status).toEqual(403);
    });
  });
});
