import { addHours } from "date-fns";
import { http, HttpResponse } from "msw";
import {
  IntegrationService,
  IntegrationType,
  UnfurlResourceType,
} from "@shared/types";
import { Integration, IntegrationAuthentication } from "@server/models";
import { buildUser } from "@server/test/factories";
import { server } from "@server/test/msw";
import { GiteaIssueProvider } from "./GiteaIssueProvider";
import { Gitea } from "./gitea";

const installation = {
  id: 1,
  account: { id: 1, name: "octo", avatarUrl: "" },
};

const author = { id: 7, login: "octo", avatar_url: "https://a.test/a.png" };

async function buildGiteaIntegration({
  teamId,
  userId,
  url,
  connected = true,
}: {
  teamId: string;
  userId: string;
  url: string;
  connected?: boolean;
}) {
  const authentication = await IntegrationAuthentication.create({
    service: IntegrationService.Gitea,
    userId,
    teamId,
    clientId: "id",
    clientSecret: "secret",
    ...(connected
      ? {
          token: "token",
          refreshToken: "refresh",
          expiresAt: addHours(new Date(), 1),
        }
      : {}),
  });

  return Integration.create({
    service: IntegrationService.Gitea,
    type: IntegrationType.Embed,
    userId,
    teamId,
    authenticationId: authentication.id,
    settings: { gitea: { url, ...(connected ? { installation } : {}) } },
  });
}

describe("Gitea.unfurl", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("should unfurl an issue from an instance served from a sub-path", async () => {
    const user = await buildUser();
    await buildGiteaIntegration({
      teamId: user.teamId,
      userId: user.id,
      url: "https://example.com/gitea",
    });
    const getIssue = vi.spyOn(Gitea, "getIssue").mockResolvedValue({
      number: 12,
      title: "Fix it",
      body: "Details",
      html_url: "https://example.com/gitea/owner/repo/issues/12",
      state: "open",
      user: author,
      labels: [{ name: "bug", color: "e11d21" }],
      created_at: "2026-01-01T00:00:00Z",
    });

    const result = await Gitea.unfurl(
      "https://example.com/gitea/owner/repo/issues/12",
      user
    );

    expect(getIssue).toHaveBeenCalledWith({
      baseUrl: "https://example.com/gitea",
      accessToken: "token",
      owner: "owner",
      repo: "repo",
      id: 12,
    });
    expect(result).toMatchObject({
      type: UnfurlResourceType.Issue,
      id: "#12",
      title: "Fix it",
      labels: [{ name: "bug", color: "#e11d21" }],
      state: { name: "open" },
    });
  });

  it("should unfurl a merged pull request", async () => {
    const user = await buildUser();
    await buildGiteaIntegration({
      teamId: user.teamId,
      userId: user.id,
      url: "https://gitea.example.com",
    });
    vi.spyOn(Gitea, "getPullRequest").mockResolvedValue({
      number: 3,
      title: "Add feature",
      body: null,
      html_url: "https://gitea.example.com/owner/repo/pulls/3",
      state: "closed",
      merged: true,
      draft: false,
      user: author,
      labels: [{ name: "bug", color: "e11d21" }],
      created_at: "2026-01-01T00:00:00Z",
    });

    const result = await Gitea.unfurl(
      "https://gitea.example.com/owner/repo/pulls/3",
      user
    );

    expect(result).toMatchObject({
      type: UnfurlResourceType.PR,
      id: "#3",
      state: { name: "merged", draft: false },
      labels: [{ name: "bug", color: "#e11d21" }],
    });
  });

  it("should not unfurl urls for another team's instance", async () => {
    const user = await buildUser();
    const other = await buildUser();
    await buildGiteaIntegration({
      teamId: other.teamId,
      userId: other.id,
      url: "https://gitea.example.com",
    });
    const getIssue = vi.spyOn(Gitea, "getIssue");

    const result = await Gitea.unfurl(
      "https://gitea.example.com/owner/repo/issues/1",
      user
    );

    expect(result).toBeUndefined();
    expect(getIssue).not.toHaveBeenCalled();
  });

  it("should not unfurl urls with a connection that is not authorized", async () => {
    const user = await buildUser();
    await buildGiteaIntegration({
      teamId: user.teamId,
      userId: user.id,
      url: "https://gitea.example.com",
      connected: false,
    });
    const getIssue = vi.spyOn(Gitea, "getIssue");

    const result = await Gitea.unfurl(
      "https://gitea.example.com/owner/repo/issues/1",
      user
    );

    expect(result).toBeUndefined();
    expect(getIssue).not.toHaveBeenCalled();
  });

  it("should refresh an expired token with the stored credentials", async () => {
    const user = await buildUser();
    const integration = await buildGiteaIntegration({
      teamId: user.teamId,
      userId: user.id,
      url: "https://gitea.example.com",
    });
    await IntegrationAuthentication.update(
      { expiresAt: new Date(Date.now() - 1000) },
      { where: { id: integration.authenticationId } }
    );
    const refreshToken = vi.spyOn(Gitea, "refreshToken").mockResolvedValue({
      access_token: "new-token",
      refresh_token: "new-refresh",
      token_type: "bearer",
      expires_in: 3600,
    });
    const getIssue = vi
      .spyOn(Gitea, "getIssue")
      .mockRejectedValue(new Error("Not found"));

    await Gitea.unfurl("https://gitea.example.com/owner/repo/issues/1", user);

    expect(refreshToken).toHaveBeenCalledWith({
      baseUrl: "https://gitea.example.com",
      refreshToken: "refresh",
      clientId: "id",
      clientSecret: "secret",
    });
    expect(getIssue).toHaveBeenCalledWith(
      expect.objectContaining({ accessToken: "new-token" })
    );

    const authentication = await IntegrationAuthentication.findByPk(
      integration.authenticationId
    );
    expect(authentication?.token).toEqual("new-token");
    expect(authentication?.refreshToken).toEqual("new-refresh");
  });

  it("should return an error when the request fails", async () => {
    const user = await buildUser();
    await buildGiteaIntegration({
      teamId: user.teamId,
      userId: user.id,
      url: "https://gitea.example.com",
    });
    vi.spyOn(Gitea, "getIssue").mockRejectedValue(new Error("Not found"));

    const result = await Gitea.unfurl(
      "https://gitea.example.com/owner/repo/issues/1",
      user
    );

    expect(result).toEqual({ error: "Not found" });
  });
});

describe("Gitea link cards", () => {
  const baseUrl = "https://gitea.example.com";
  const api = `${baseUrl}/api/v1/repos/acme/app`;
  const sha = "0123456789abcdef0123456789abcdef01234567";

  const repository = {
    id: 5,
    name: "app",
    full_name: "acme/app",
    description: "The app",
    html_url: `${baseUrl}/acme/app`,
    avatar_url: "",
    private: true,
    owner: { ...author, avatar_url: "https://a.test/acme.png" },
    default_branch: "release/1",
    open_pr_counter: 4,
  };

  async function unfurl(url: string) {
    const user = await buildUser();
    await buildGiteaIntegration({
      teamId: user.teamId,
      userId: user.id,
      url: baseUrl,
    });
    return Gitea.unfurl(url, user);
  }

  const respondWith = (path: string, body: object, status = 200) =>
    http.get(`${api}${path}`, ({ request }) =>
      request.headers.get("authorization") === "Bearer token"
        ? HttpResponse.json(body, { status })
        : new HttpResponse(null, { status: 401 })
    );

  it("should unfurl a commit as a link", async () => {
    server.use(
      respondWith("/git/commits/0123456", {
        sha,
        html_url: `${baseUrl}/acme/app/commit/${sha}`,
        commit: {
          message: "Fix login\n\nLonger body\n",
          author: { name: "Octo Cat", date: "2026-01-02T03:04:05Z" },
        },
        author,
      })
    );

    expect(await unfurl(`${baseUrl}/acme/app/commit/0123456`)).toEqual({
      type: UnfurlResourceType.URL,
      url: `${baseUrl}/acme/app/commit/${sha}`,
      title: "Fix login",
      description: "0123456 · octo · 2026-01-02",
      thumbnailUrl: author.avatar_url,
      faviconUrl: `${baseUrl}/assets/img/favicon.svg`,
    });
  });

  it("should unfurl a commit by an author without an account", async () => {
    server.use(
      respondWith("/git/commits/0123456", {
        sha,
        html_url: `${baseUrl}/acme/app/commit/${sha}`,
        commit: {
          message: "Fix login",
          author: { name: "Octo Cat", date: "2026-01-02T03:04:05Z" },
        },
        author: null,
      })
    );

    expect(await unfurl(`${baseUrl}/acme/app/commit/0123456`)).toMatchObject({
      description: "0123456 · Octo Cat · 2026-01-02",
      thumbnailUrl: "",
    });
  });

  it("should unfurl a repository with its current status", async () => {
    server.use(
      respondWith("", repository),
      respondWith("/branches/release%2F1", {
        commit: {
          id: sha,
          message: "Fix login\n\nBody",
          timestamp: "2026-01-02T00:00:00Z",
        },
      }),
      respondWith("/commits/release%2F1/status", {
        state: "success",
        sha,
        total_count: 3,
      }),
      respondWith("/releases/latest", {
        tag_name: "v1.2.0",
        html_url: `${baseUrl}/acme/app/releases/tag/v1.2.0`,
        published_at: "2026-01-01T00:00:00Z",
      })
    );

    expect(await unfurl(`${baseUrl}/acme/app`)).toEqual({
      type: UnfurlResourceType.URL,
      url: `${baseUrl}/acme/app`,
      title: "acme/app",
      description: "The app",
      thumbnailUrl: "https://a.test/acme.png",
      faviconUrl: `${baseUrl}/assets/img/favicon.svg`,
      statuses: [
        {
          label: "Checks",
          value: "success",
          color: expect.any(String),
          url: `${baseUrl}/acme/app/commit/${sha}`,
        },
        {
          label: "Release",
          value: "v1.2.0",
          url: `${baseUrl}/acme/app/releases/tag/v1.2.0`,
          timestamp: "2026-01-01T00:00:00Z",
        },
        {
          label: "Open pull requests",
          value: "4",
          url: `${baseUrl}/acme/app/pulls`,
        },
        {
          label: "Last commit",
          value: "Fix login",
          url: `${baseUrl}/acme/app/commit/${sha}`,
          timestamp: "2026-01-02T00:00:00Z",
        },
      ],
    });
  });

  it("should keep the card when the details are unavailable", async () => {
    server.use(
      respondWith("", { ...repository, description: "" }),
      respondWith("/branches/release%2F1", {}, 404),
      respondWith("/commits/release%2F1/status", {}, 500),
      respondWith("/releases/latest", {}, 404)
    );

    const result = await unfurl(`${baseUrl}/acme/app`);

    expect(result).toMatchObject({
      title: "acme/app",
      statuses: [{ label: "Open pull requests", value: "4" }],
    });
  });

  it("should leave out checks for a commit without any", async () => {
    server.use(
      respondWith("", repository),
      respondWith("/branches/release%2F1", {}, 404),
      respondWith("/commits/release%2F1/status", {
        state: "",
        sha: "",
        total_count: 0,
      }),
      respondWith("/releases/latest", {}, 404)
    );

    expect(await unfurl(`${baseUrl}/acme/app`)).toMatchObject({
      statuses: [{ label: "Open pull requests" }],
    });
  });
});

describe("GiteaIssueProvider.fetchSources", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("should refresh an expired token before fetching repositories", async () => {
    const user = await buildUser();
    const integration = await buildGiteaIntegration({
      teamId: user.teamId,
      userId: user.id,
      url: "https://gitea.example.com",
    });
    await IntegrationAuthentication.update(
      { expiresAt: new Date(Date.now() - 1000) },
      { where: { id: integration.authenticationId } }
    );
    vi.spyOn(Gitea, "refreshToken").mockResolvedValue({
      access_token: "new-token",
      refresh_token: "new-refresh",
      token_type: "bearer",
      expires_in: 3600,
    });
    const getRepositories = vi
      .spyOn(Gitea, "getRepositories")
      .mockResolvedValue([]);

    await new GiteaIssueProvider().fetchSources(integration);

    expect(getRepositories).toHaveBeenCalledWith({
      baseUrl: "https://gitea.example.com",
      accessToken: "new-token",
    });
  });
});
