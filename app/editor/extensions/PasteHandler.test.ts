import { EditorState } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { doc, p, schema } from "@shared/test/editor";
import PasteHandler from "./PasteHandler";

const permalink = "https://git.example.com/acme/app/src/commit/abc/a.ts#L1";

const { fetch } = vi.hoisted(() => ({ fetch: vi.fn() }));

vi.mock("~/utils/codeSnippet", () => ({
  getCodeSnippetProvider: () => ({ fetch }),
}));

function pastePermalink() {
  const handler = new PasteHandler();
  const view = new EditorView(document.createElement("div"), {
    state: EditorState.create({ doc: doc([p("")]), schema }),
  });
  Object.assign(handler, { editor: { view, schema, props: {} } });
  view.updateState(view.state.reconfigure({ plugins: handler.plugins }));

  const event = Object.assign(new Event("paste", { cancelable: true }), {
    clipboardData: {
      types: ["text/plain"],
      getData: (type: string) => (type === "text/plain" ? permalink : ""),
    },
  });
  view.dom.dispatchEvent(event);
  return { commands: handler.commands(), view };
}

describe("PasteHandler", () => {
  it("adds the code above a pasted permalink", async () => {
    fetch.mockResolvedValue({ language: "typescript", code: "a()" });
    const { commands, view } = pastePermalink();

    commands.code()(view.state, view.dispatch, view);

    await vi.waitFor(() =>
      expect(view.state.doc.firstChild?.type.name).toBe("code_fence")
    );
    expect(view.state.doc.firstChild?.textContent).toBe("a()");
    expect(view.state.doc.firstChild?.attrs.language).toBe("typescript");
    expect(fetch).toHaveBeenCalledExactlyOnceWith(permalink);
    expect(view.state.doc.textContent).toContain(permalink);
  });
});
