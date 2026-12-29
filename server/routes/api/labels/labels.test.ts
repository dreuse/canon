import { LabelGroup } from "@shared/types";
import { Collection, Document, Label } from "@server/models";
import {
  buildAdmin,
  buildCollection,
  buildDocument,
  buildGuestUser,
  buildLabel,
  buildShare,
  buildTeam,
  buildUser,
  buildViewer,
} from "@server/test/factories";
import { getTestServer } from "@server/test/support";

const server = getTestServer();

describe("label permissions", () => {
  it.each([
    ["admin", buildAdmin, 200, 200],
    ["member", buildUser, 200, 403],
    ["viewer", buildViewer, 200, 403],
    ["guest", buildGuestUser, 403, 403],
  ] as const)(
    "%s can list and manage only as allowed",
    async (_role, build, listStatus, manageStatus) => {
      const team = await buildTeam();
      const user = await build({ teamId: team.id });
      const label = await buildLabel({ teamId: team.id });

      const list = await server.post("/api/labels.list", user, { body: {} });
      const create = await server.post("/api/labels.create", user, {
        body: { name: "PRODAM-AM", group: LabelGroup.Client },
      });
      const update = await server.post("/api/labels.update", user, {
        body: { id: label.id, name: "SEAD-GO" },
      });
      const remove = await server.post("/api/labels.delete", user, {
        body: { id: label.id },
      });

      expect(list.status).toEqual(listStatus);
      expect(create.status).toEqual(manageStatus);
      expect(update.status).toEqual(manageStatus);
      expect(remove.status).toEqual(manageStatus);
    }
  );

  it("does not expose or change the labels of another team", async () => {
    const admin = await buildAdmin();
    const label = await buildLabel();

    const list = await server.post("/api/labels.list", admin, { body: {} });
    const remove = await server.post("/api/labels.delete", admin, {
      body: { id: label.id },
    });

    expect((await list.json()).data).toEqual([]);
    expect(remove.status).toEqual(403);
    expect(await Label.findByPk(label.id)).not.toBeNull();
  });
});

describe("label names", () => {
  it("are unique in a group, ignoring case, on create and on rename", async () => {
    const admin = await buildAdmin();
    await buildLabel({ teamId: admin.teamId, name: "Guia" });
    const other = await buildLabel({ teamId: admin.teamId, name: "Manual" });

    const create = await server.post("/api/labels.create", admin, {
      body: { name: "guia", group: LabelGroup.Client },
    });
    const rename = await server.post("/api/labels.update", admin, {
      body: { id: other.id, name: "GUIA" },
    });
    const otherGroup = await server.post("/api/labels.create", admin, {
      body: { name: "Guia", group: LabelGroup.Type },
    });

    expect(create.status).toEqual(400);
    expect(rename.status).toEqual(400);
    expect(otherGroup.status).toEqual(200);
  });
});

describe("assigning labels", () => {
  it("does not mark the document as edited", async () => {
    const user = await buildUser();
    const label = await buildLabel({ teamId: user.teamId });
    const document = await buildDocument({ teamId: user.teamId });
    const { updatedAt, lastModifiedById } = document;

    const res = await server.post("/api/documents.update", user, {
      headers: { "x-editor-version": "99.0.0" },
      body: { id: document.id, labelIds: [label.id] },
    });

    expect(res.status).toEqual(200);
    expect((await res.json()).data.labelIds).toEqual([label.id]);
    const reloaded = await Document.findByPk(document.id, {
      rejectOnEmpty: true,
    });
    expect(reloaded.labelIds).toEqual([label.id]);
    expect(reloaded.updatedAt).toEqual(updatedAt);
    expect(reloaded.lastModifiedById).toEqual(lastModifiedById);
  });

  it("rejects labels from another team", async () => {
    const user = await buildUser();
    const label = await buildLabel();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });

    for (const [method, id] of [
      ["documents.update", document.id],
      ["collections.update", collection.id],
    ]) {
      const res = await server.post(`/api/${method}`, user, {
        body: { id, labelIds: [label.id] },
      });
      expect(res.status).toEqual(400);
    }
  });

  it("clears a deleted label from documents and collections", async () => {
    const admin = await buildAdmin();
    const [removed, kept] = await Promise.all([
      buildLabel({ teamId: admin.teamId }),
      buildLabel({ teamId: admin.teamId }),
    ]);
    const collection = await buildCollection({
      teamId: admin.teamId,
      labelIds: [removed.id, kept.id],
    });
    const document = await buildDocument({
      teamId: admin.teamId,
      labelIds: [removed.id, kept.id],
    });

    const res = await server.post("/api/labels.delete", admin, {
      body: { id: removed.id },
    });

    expect(res.status).toEqual(200);
    const [reloadedCollection, reloadedDocument] = await Promise.all([
      Collection.findByPk(collection.id, { rejectOnEmpty: true }),
      Document.findByPk(document.id, { rejectOnEmpty: true }),
    ]);
    expect(reloadedCollection.labelIds).toEqual([kept.id]);
    expect(reloadedDocument.labelIds).toEqual([kept.id]);
  });
});

describe("searching by label", () => {
  it("finds own and inherited labels, never an unreadable document", async () => {
    const user = await buildUser();
    const { teamId } = user;
    const label = await buildLabel({ teamId });
    const word = "relatorio";
    const build = (
      title: string,
      overrides: Parameters<typeof buildDocument>[0]
    ) =>
      buildDocument({
        teamId,
        userId: user.id,
        title: `${word} ${title}`,
        ...overrides,
      });
    const plain = await buildCollection({ teamId, userId: user.id });
    const labelled = await buildCollection({
      teamId,
      userId: user.id,
      labelIds: [label.id],
    });
    const hidden = await buildCollection({
      teamId,
      permission: null,
      labelIds: [label.id],
    });

    const parent = await build("own", {
      collectionId: plain.id,
      labelIds: [label.id],
    });
    const child = await build("child", {
      collectionId: plain.id,
      parentDocumentId: parent.id,
    });
    await build("grandchild", {
      collectionId: plain.id,
      parentDocumentId: child.id,
    });
    await build("collection", { collectionId: labelled.id });
    await build("unlabelled", { collectionId: plain.id });
    const owner = await buildUser({ teamId });
    await build("hidden", { collectionId: hidden.id, userId: owner.id });

    for (const method of ["documents.search", "documents.search_titles"]) {
      const res = await server.post(`/api/${method}`, user, {
        body: {
          query: word,
          filters: [{ field: "labelId", operator: "eq", value: label.id }],
        },
      });
      const { data } = await res.json();
      const titles = data.map(
        (item: { title?: string; document?: { title: string } }) =>
          (item.document?.title ?? item.title)?.split(" ")[1]
      );

      expect(res.status).toEqual(200);
      expect(titles.sort()).toEqual([
        "child",
        "collection",
        "grandchild",
        "own",
      ]);
    }
  });
});

describe("public shares", () => {
  it("never expose labels or allow searching by them", async () => {
    const user = await buildUser();
    const label = await buildLabel({ teamId: user.teamId });
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
      labelIds: [label.id],
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
      labelIds: [label.id],
    });
    const share = await buildShare({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
      documentId: null,
      includeChildDocuments: true,
    });
    const structure = await Collection.findByPk(collection.id, {
      includeDocumentStructure: true,
      rejectOnEmpty: true,
    });
    expect(JSON.stringify(structure.documentStructure)).toContain(label.id);

    const responses = await Promise.all([
      server.post("/api/shares.info", { body: { id: share.id } }),
      server.post("/api/documents.info", {
        body: { id: document.id, shareId: share.id },
      }),
      server.post("/api/documents.search", {
        body: { shareId: share.id, query: document.title },
      }),
    ]);
    for (const res of responses) {
      const text = await res.text();
      expect(res.status).toEqual(200);
      expect(text).toContain(document.id);
      expect(text).not.toContain(label.id);
      expect(text).not.toContain("labelIds");
    }

    const filtered = await server.post("/api/documents.search", {
      body: {
        shareId: share.id,
        query: document.title,
        filters: [{ field: "labelId", operator: "eq", value: label.id }],
      },
    });
    expect(filtered.status).toEqual(400);
  });
});
