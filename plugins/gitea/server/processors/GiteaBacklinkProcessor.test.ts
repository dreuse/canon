import { randomUUID } from "node:crypto";
import type { ProsemirrorData } from "@shared/types";
import {
  IntegrationService,
  IntegrationType,
  MentionType,
} from "@shared/types";
import type { Document } from "@server/models";
import {
  buildCollection,
  buildDocument,
  buildIntegration,
  buildTeam,
} from "@server/test/factories";
import GiteaBacklinkTask from "../tasks/GiteaBacklinkTask";
import GiteaBacklinkProcessor from "./GiteaBacklinkProcessor";

const INSTANCE = "https://git.example.com";
const ISSUE_URL = `${INSTANCE}/acme/api/issues/1`;
const PR_URL = `${INSTANCE}/acme/api/pulls/2`;

const content = (hrefs: string[]): ProsemirrorData => ({
  type: "doc",
  content: hrefs.map((href) => ({
    type: "paragraph",
    content: [
      {
        type: "mention",
        attrs: {
          id: randomUUID(),
          type: MentionType.URL,
          modelId: randomUUID(),
          href,
          label: href,
        },
      },
    ],
  })),
});

async function buildConnectedTeam(connected = true) {
  const team = await buildTeam();
  await buildIntegration({
    teamId: team.id,
    service: IntegrationService.Gitea,
    type: IntegrationType.Embed,
    settings: {
      gitea: {
        url: INSTANCE,
        ...(connected
          ? {
              installation: {
                id: 1,
                account: { id: 1, name: "canon-bot", avatarUrl: "" },
              },
            }
          : {}),
      },
    },
  });
  return team;
}

const publish = (document: Document) =>
  new GiteaBacklinkProcessor().perform({
    name: "documents.publish",
    documentId: document.id,
    collectionId: document.collectionId!,
    teamId: document.teamId,
    actorId: document.createdById,
    ip: "127.0.0.1",
  });

describe("GiteaBacklinkProcessor", () => {
  let schedule: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    schedule = vi
      .spyOn(GiteaBacklinkTask.prototype, "schedule")
      .mockResolvedValue(
        {} as Awaited<ReturnType<GiteaBacklinkTask["schedule"]>>
      );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("should schedule a back-link for each issue and PR on the instance", async () => {
    const team = await buildConnectedTeam();
    const document = await buildDocument({
      teamId: team.id,
      content: content([
        ISSUE_URL,
        PR_URL,
        `${INSTANCE}/acme/api`,
        `${INSTANCE}/acme/api/commit/abc`,
        "https://other.example.com/acme/api/issues/1",
      ]),
    });

    await publish(document);

    expect(schedule.mock.calls).toEqual([
      [{ documentId: document.id, url: ISSUE_URL }],
      [{ documentId: document.id, url: PR_URL }],
    ]);
  });

  it("should skip private collections", async () => {
    const team = await buildConnectedTeam();
    const collection = await buildCollection({
      teamId: team.id,
      permission: null,
    });
    const document = await buildDocument({
      teamId: team.id,
      collectionId: collection.id,
      content: content([ISSUE_URL]),
    });

    await publish(document);

    expect(schedule).not.toHaveBeenCalled();
  });

  it("should skip an instance that is not connected yet", async () => {
    const team = await buildConnectedTeam(false);
    const document = await buildDocument({
      teamId: team.id,
      content: content([ISSUE_URL]),
    });

    await publish(document);

    expect(schedule).not.toHaveBeenCalled();
  });
});
