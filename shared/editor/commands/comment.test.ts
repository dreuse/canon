import { Schema } from "prosemirror-model";
import type { Command } from "prosemirror-state";
import { EditorState } from "prosemirror-state";
import { CellSelection } from "prosemirror-tables";
import ExtensionManager from "../lib/ExtensionManager";
import { richExtensions, withComments } from "../nodes";
import { addComment, addDraftCommentAnchor } from "./comment";

const USER_ID = "user-1";
const FIRST_CELL_POS = 2;
const SECOND_CELL_POS = 7;

const extensions = new ExtensionManager(withComments(richExtensions));
const schema = new Schema({
  nodes: extensions.nodes,
  marks: extensions.marks,
});

function cell(text: string) {
  return schema.nodes.td.create(
    null,
    schema.nodes.paragraph.create(null, schema.text(text))
  );
}

function selectCells(anchorCell: number, headCell?: number): EditorState {
  const state = EditorState.create({
    schema,
    doc: schema.nodes.doc.create(
      null,
      schema.nodes.table.create(
        null,
        schema.nodes.tr.create(null, [cell("a"), cell("b")])
      )
    ),
  });
  return state.apply(
    state.tr.setSelection(CellSelection.create(state.doc, anchorCell, headCell))
  );
}

function run(state: EditorState, command: Command) {
  let next = state;
  const handled = command(state, (tx) => {
    next = next.apply(tx);
  });
  return { handled, next };
}

function commentedCells(state: EditorState): string[] {
  const cells: string[] = [];
  state.doc.descendants((node) => {
    if (node.isText && node.marks.some((m) => m.type.name === "comment")) {
      cells.push(node.text ?? "");
    }
  });
  return cells;
}

describe("addComment", () => {
  it("comments on a selected table cell", () => {
    const { handled, next } = run(
      selectCells(FIRST_CELL_POS),
      addComment({ userId: USER_ID })
    );

    expect(handled).toBe(true);
    expect(commentedCells(next)).toEqual(["a"]);
  });

  it("comments on every selected table cell", () => {
    const { next } = run(
      selectCells(FIRST_CELL_POS, SECOND_CELL_POS),
      addComment({ userId: USER_ID })
    );

    expect(commentedCells(next)).toEqual(["a", "b"]);
  });
});

describe("addDraftCommentAnchor", () => {
  it("anchors a comment to a selected table cell", () => {
    const onCreate = vi.fn();
    const { handled } = run(
      selectCells(SECOND_CELL_POS),
      addDraftCommentAnchor({ userId: USER_ID, onCreate })
    );

    expect(handled).toBe(true);
    expect(onCreate).toHaveBeenCalledWith(
      expect.any(String),
      USER_ID,
      expect.objectContaining({
        anchor: expect.objectContaining({ anchorText: "b" }),
      })
    );
  });
});
