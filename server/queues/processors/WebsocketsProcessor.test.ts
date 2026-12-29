import type { Server } from "socket.io";
import { CollectionPermission, TeamPreference } from "@shared/types";
import type { Template } from "@server/models";
import { GroupMembership } from "@server/models";
import {
  buildAdmin,
  buildCollection,
  buildDocument,
  buildGroup,
  buildGroupUser,
  buildPersonalCollection,
  buildShare,
  buildTeam,
  buildTemplate,
  buildUser,
} from "@server/test/factories";
import WebsocketsProcessor from "./WebsocketsProcessor";

const ip = "127.0.0.1";

type TemplateEventName =
  | "templates.create"
  | "templates.update"
  | "templates.delete"
  | "templates.restore";

async function channelsFor(
  name: TemplateEventName,
  template: Template,
  actorId: string
) {
  const channels: string[] = [];
  const socketio = {
    to(room: string | string[]) {
      channels.push(...[room].flat());
      return { emit: () => true };
    },
  } as unknown as Server;

  await new WebsocketsProcessor().perform(
    {
      name,
      modelId: template.id,
      teamId: template.teamId,
      actorId,
      ip,
    },
    socketio
  );
  return channels;
}

async function setup() {
  const team = await buildTeam();
  team.setPreference(TeamPreference.PersonalDocs, true);
  await team.save();
  const owner = await buildUser({ teamId: team.id });
  const personal = await buildPersonalCollection(owner);
  return { team, owner, personal };
}

describe("WebsocketsProcessor template events", () => {
  it("R32 sends personal template updates only to the actor and the personal collection", async () => {
    const { team, owner, personal } = await setup();
    const personalTemplate = await buildTemplate({
      userId: owner.id,
      teamId: team.id,
      collectionId: personal.id,
    });
    const workspaceTemplate = await buildTemplate({
      userId: owner.id,
      teamId: team.id,
      collectionId: null,
    });

    const personalChannels = await channelsFor(
      "templates.update",
      personalTemplate,
      owner.id
    );
    const workspaceChannels = await channelsFor(
      "templates.update",
      workspaceTemplate,
      owner.id
    );

    expect(personalChannels.sort()).toEqual(
      [`user-${owner.id}`, `collection-${personal.id}`].sort()
    );
    expect(workspaceChannels).toContain(`team-${team.id}`);
  });

  it("R29 sends personal template deletes only to the actor and the personal collection", async () => {
    const { team, owner, personal } = await setup();
    const personalTemplate = await buildTemplate({
      userId: owner.id,
      teamId: team.id,
      collectionId: personal.id,
    });
    const workspaceTemplate = await buildTemplate({
      userId: owner.id,
      teamId: team.id,
      collectionId: null,
    });
    await personalTemplate.destroy();
    await workspaceTemplate.destroy();

    const personalChannels = await channelsFor(
      "templates.delete",
      personalTemplate,
      owner.id
    );
    const workspaceChannels = await channelsFor(
      "templates.delete",
      workspaceTemplate,
      owner.id
    );

    expect(personalChannels.sort()).toEqual(
      [`user-${owner.id}`, `collection-${personal.id}`].sort()
    );
    expect(workspaceChannels).toContain(`team-${team.id}`);
  });

  it("R29 sends personal template restores only to the actor and the personal collection", async () => {
    const { team, owner, personal } = await setup();
    const template = await buildTemplate({
      userId: owner.id,
      teamId: team.id,
      collectionId: personal.id,
    });

    const channels = await channelsFor("templates.restore", template, owner.id);

    expect(channels.sort()).toEqual(
      [`user-${owner.id}`, `collection-${personal.id}`].sort()
    );
  });
});

describe("WebsocketsProcessor", () => {
  const processor = new WebsocketsProcessor();

  describe("collections.remove_group", () => {
    const setup = async () => {
      const admin = await buildAdmin();
      const teamId = admin.teamId;
      const collection = await buildCollection({
        teamId,
        userId: admin.id,
        permission: null,
      });
      const removedGroup = await buildGroup({ teamId, userId: admin.id });
      const otherGroup = await buildGroup({ teamId, userId: admin.id });
      await GroupMembership.create({
        groupId: otherGroup.id,
        collectionId: collection.id,
        createdById: admin.id,
        permission: CollectionPermission.Read,
      });
      const user = await buildUser({ teamId });
      await buildGroupUser({
        groupId: removedGroup.id,
        userId: user.id,
        teamId,
      });
      await buildGroupUser({ groupId: otherGroup.id, userId: user.id, teamId });

      const socketio = {
        to: () => ({ emit: vi.fn() }),
        in: vi.fn(() => ({ socketsLeave: vi.fn() })),
      };
      const perform = () =>
        processor.perform(
          {
            name: "collections.remove_group",
            teamId,
            actorId: admin.id,
            ip: null,
            collectionId: collection.id,
            modelId: removedGroup.id,
            data: { membershipId: "membership-id" },
          },
          socketio as unknown as Server
        );

      return { otherGroup, user, socketio, perform };
    };

    it("should keep users with access through another group", async () => {
      const { socketio, perform } = await setup();

      await perform();

      expect(socketio.in).not.toHaveBeenCalled();
    });

    it("should remove users whose other group was deleted", async () => {
      const { otherGroup, user, socketio, perform } = await setup();
      await otherGroup.destroy();

      await perform();

      expect(socketio.in).toHaveBeenCalledWith(`user-${user.id}`);
    });
  });

  describe("shares.create", () => {
    const setup = async (publishedAt: Date | null) => {
      const user = await buildUser();
      const collection = await buildCollection({
        teamId: user.teamId,
        userId: user.id,
      });
      const document = await buildDocument({
        teamId: user.teamId,
        userId: user.id,
        collectionId: collection.id,
        publishedAt,
      });
      const share = await buildShare({
        teamId: user.teamId,
        userId: user.id,
        documentId: document.id,
      });
      const emit = vi.fn();
      const except = vi.fn(() => ({ emit }));
      const socketio = { to: vi.fn(() => ({ except })) };

      await processor.perform(
        {
          name: "shares.create",
          teamId: user.teamId,
          actorId: user.id,
          ip: null,
          documentId: document.id,
          modelId: share.id,
        },
        socketio as unknown as Server
      );

      return { user, collection, socketio, emit };
    };

    it("should send published document shares to the collection", async () => {
      const { collection, socketio, emit } = await setup(new Date());

      expect(socketio.to).toHaveBeenCalledWith([`collection-${collection.id}`]);
      expect(emit).toHaveBeenCalled();
    });

    it("should not send draft shares to the collection", async () => {
      const { user, socketio } = await setup(null);

      expect(socketio.to).toHaveBeenCalledWith([`user-${user.id}`]);
    });
  });
});
