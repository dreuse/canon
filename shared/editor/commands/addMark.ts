import type { Attrs, MarkType } from "prosemirror-model";
import type { Command } from "prosemirror-state";

/**
 * A prosemirror command to create a mark at the current selection.
 *
 * @returns A prosemirror command.
 */
export const addMark =
  (type: MarkType, attrs?: Attrs | null): Command =>
  (state, dispatch) => {
    const mark = type.create(attrs);
    const { tr } = state;
    state.selection.ranges.forEach(({ $from, $to }) =>
      tr.addMark($from.pos, $to.pos, mark)
    );
    dispatch?.(tr);
    return true;
  };
