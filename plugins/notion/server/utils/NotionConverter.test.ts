import { randomUUID } from "node:crypto";
import { Node } from "prosemirror-model";
import { schema } from "@server/editor";
import { ProsemirrorHelper } from "@server/models/helpers/ProsemirrorHelper";
import nodesWithEmptyTextNode from "@server/test/fixtures/notion-page-with-empty-text-nodes.json";
import allNodes from "@server/test/fixtures/notion-page.json";
import type { ProsemirrorData, ProsemirrorDoc } from "@shared/types";
import type { NotionPage } from "./NotionConverter";
import { NotionConverter } from "./NotionConverter";

const generatedId = "550e8400-e29b-41d4-a716-446655440000";

function normalizeGeneratedIds(node: ProsemirrorDoc | ProsemirrorData) {
  if (node.type === "container_toggle" && node.attrs) {
    node.attrs.id = generatedId;
  }

  node.content?.forEach(normalizeGeneratedIds);
}

const richText = (content: string, annotations = {}) => ({
  type: "text",
  text: { content, link: null },
  plain_text: content,
  annotations: {
    bold: false,
    italic: false,
    strikethrough: false,
    underline: false,
    code: false,
    color: "default",
    ...annotations,
  },
});

const block = (type: string, children: unknown[] = [], extra = {}) => ({
  object: "block",
  id: randomUUID(),
  type,
  has_children: children.length > 0,
  children,
  [type]: { rich_text: [richText(type)], color: "default", ...extra },
});

/** Converts blocks and checks the result is valid for the schema. */
function convertAndCheck(children: unknown[]) {
  const response = NotionConverter.page({ children } as NotionPage);
  Node.fromJSON(schema, response).check();
  return response;
}

describe("NotionConverter", () => {
  it("converts a page", () => {
    const response = NotionConverter.page({
      children: allNodes,
    } as NotionPage);

    normalizeGeneratedIds(response);
    expect(response).toMatchSnapshot();
    ProsemirrorHelper.toProsemirror(response).check();
  });

  it("converts a page with empty text nodes", () => {
    const response = NotionConverter.page({
      children: nodesWithEmptyTextNode,
    } as NotionPage);

    normalizeGeneratedIds(response);
    expect(response).toMatchSnapshot();
    ProsemirrorHelper.toProsemirror(response).check();
  });

  it("drops an empty table", () => {
    const response = NotionConverter.page({
      children: [
        {
          object: "block",
          id: "1b32c2bb-bca8-8022-b490-e42a8f6b00f5",
          type: "table",
          has_children: false,
          table: {
            table_width: 0,
            has_column_header: false,
            has_row_header: false,
          },
        },
      ],
    } as unknown as NotionPage);

    expect(response.content).toEqual([]);
    expect(ProsemirrorHelper.toProsemirror(response)).toBeInstanceOf(Node);
  });

  it("starts a new list when the list type changes", () => {
    const response = convertAndCheck([
      block("to_do", [], { checked: false }),
      block("bulleted_list_item", [
        block("numbered_list_item"),
        block("bulleted_list_item"),
      ]),
      block("numbered_list_item"),
      block("numbered_list_item"),
    ]);

    expect(response.content.map((node) => node.type)).toEqual([
      "checkbox_list",
      "bullet_list",
      "ordered_list",
    ]);
    expect(
      response.content[1].content?.[0].content?.map((node) => node.type)
    ).toEqual(["paragraph", "ordered_list", "bullet_list"]);
    expect(response.content[2].content).toHaveLength(2);
  });

  it("moves callout children that notices do not allow out of the notice", () => {
    const response = convertAndCheck([
      block("callout", [
        block("paragraph"),
        block("equation", [], { expression: "x^2" }),
        block("toggle", [block("paragraph")]),
        block("heading_2", [block("paragraph")], { is_toggleable: true }),
        block("callout", [block("paragraph")], { color: "red_background" }),
        block("paragraph"),
        block("column_list", [
          block("column", [block("equation", [], { expression: "y" })]),
        ]),
      ]),
    ]);

    expect(
      response.content.map((node) => [node.type, node.content?.length])
    ).toEqual([
      ["container_notice", 2],
      ["math_block", 1],
      ["container_toggle", 2],
      ["container_toggle", 2],
      ["container_notice", 2],
      ["container_notice", 1],
      ["math_block", 1],
    ]);
    expect(response.content[4].attrs?.style).toEqual("warning");
  });
});
