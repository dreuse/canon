import { http, HttpResponse } from "msw";
import { IntegrationService, IntegrationType } from "@shared/types";
import { IntegrationAuthentication, Team } from "@server/models";
import {
  buildDocument,
  buildIntegration,
  buildTeam,
} from "@server/test/factories";
import { server } from "@server/test/msw";
import GiteaBacklinkTask from "./GiteaBacklinkTask";

const INSTANCE = "https://git.example.com";
const API = `${INSTANCE}/api/v1/repos/acme/api`;
const ISSUE_URL = `${INSTANCE}/acme/api/issues/1`;

async function buildConnectedDocument(scopes = ["write:issue"]) {
  const team = await buildTeam();
  const integration = await buildIntegration({
    teamId: team.id,
    service: IntegrationService.Gitea,
    type: IntegrationType.Embed,
    settings: {
      gitea: {
        url: INSTANCE,
        installation: {
          id: 1,
          account: { id: 1, name: "canon-bot", avatarUrl: "" },
        },
      },
    },
  });
  await IntegrationAuthentication.update(
    { scopes, token: "token" },
    { where: { id: integration.authenticationId } }
  );
  return buildDocument({ teamId: team.id, title: "Release [plan]" });
}

function stubApi({
  isPrivate = true,
  comments = [] as { body: string }[],
  status = 200,
} = {}) {
  const posted: unknown[] = [];
  server.use(
    http.get(API, () =>
      HttpResponse.json(
        {
          id: 1,
          name: "api",
          full_name: "acme/api",
          html_url: `${INSTANCE}/acme/api`,
          private: isPrivate,
          default_branch: "main",
          owner: { id: 1, login: "acme", avatar_url: "" },
        },
        { status }
      )
    ),
    http.get(`${API}/issues/1/comments`, () => HttpResponse.json(comments)),
    http.post(`${API}/issues/1/comments`, async ({ request }) => {
      posted.push(await request.json());
      return HttpResponse.json({ id: 1 }, { status: 201 });
    })
  );
  return posted;
}

const marker = (documentId: string) => `<!-- canon-document:${documentId} -->`;

const perform = (documentId: string) =>
  new GiteaBacklinkTask().perform({ documentId, url: ISSUE_URL });

class ProbeTask extends GiteaBacklinkTask {
  key(url: string) {
    return this.jobId({ documentId: "doc", url });
  }
}

describe("GiteaBacklinkTask", () => {
  it("should share a job between links to the same issue or PR", () => {
    const key = (url: string) => new ProbeTask().key(url);

    expect(key(`${INSTANCE}/acme/api/pulls/1/files?w=1#diff`)).toEqual(
      key(`${INSTANCE}/acme/api/pulls/1`)
    );
    expect(key(`${INSTANCE}/acme/api/pulls/1`)).not.toEqual(
      key(`${INSTANCE}/acme/api/pulls/12`)
    );
    expect(key(ISSUE_URL)).not.toEqual(
      key("https://other.example.com/acme/api/issues/1")
    );
  });

  it("should comment with the escaped title and document link", async () => {
    const document = await buildConnectedDocument();
    const team = await Team.findByPk(document.teamId, { rejectOnEmpty: true });
    const posted = stubApi({ comments: [{ body: "unrelated" }] });

    await perform(document.id);

    expect(posted).toEqual([
      {
        body: `Mentioned in [Release \\[plan\\]](${team.url}${document.url})\n\n${marker(document.id)}`,
      },
    ]);
  });

  it("should skip public repositories", async () => {
    const document = await buildConnectedDocument();
    const posted = stubApi({ isPrivate: false });

    await perform(document.id);

    expect(posted).toEqual([]);
  });

  it("should skip connections made before comments were requested", async () => {
    const document = await buildConnectedDocument(["read:issue"]);
    const posted = stubApi();

    await perform(document.id);

    expect(posted).toEqual([]);
  });

  it("should skip when a back-link already exists", async () => {
    const document = await buildConnectedDocument();
    const posted = stubApi({
      comments: [{ body: `Mentioned\n\n${marker(document.id)}` }],
    });

    await perform(document.id);

    expect(posted).toEqual([]);
  });

  it.each([403, 404])("should resolve on a %s", async (status) => {
    const document = await buildConnectedDocument();
    const posted = stubApi({ status });

    await expect(perform(document.id)).resolves.toBeUndefined();
    expect(posted).toEqual([]);
  });

  it("should throw on other errors so the task is retried", async () => {
    const document = await buildConnectedDocument();
    stubApi({ status: 500 });

    await expect(perform(document.id)).rejects.toThrow("status: 500");
  });
});
