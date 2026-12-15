import type { Command } from "prosemirror-state";
import { Selection } from "prosemirror-state";

/**
 * A prosemirror command to collapse the current selection to a cursor at the start of the selection.
 *
 * @returns A prosemirror command.
 */
export const collapseSelection = (): Command => (state, dispatch) => {
  dispatch?.(state.tr.setSelection(Selection.near(state.selection.$from)));
  return true;
};
