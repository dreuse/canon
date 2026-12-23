import { NodeViewRenderer } from "./NodeViewRenderer";

describe("NodeViewRenderer", () => {
  const build = () =>
    new NodeViewRenderer(document.createElement("div"), () => null, {
      name: "embed",
    });

  it("renders again after a refresh with unchanged props", () => {
    const renderer = build();
    const props = renderer.props;

    renderer.refresh();

    expect(renderer.props).not.toBe(props);
    expect(renderer.props).toEqual(props);
  });
});
