import { MARKDOWN_LABEL_UNSAFE_REGEX } from "@shared/editor/nodes/Mention";
import type { Document } from "@server/models";
import { Team } from "@server/models";

const MARKER_PREFIX = "canon-document";

/**
 * Returns the hidden text that identifies the back-link to a document, so that
 * only one is left on each issue or pull request.
 *
 * @param document the document that is linked back to.
 * @returns the marker.
 */
export const backlinkMarker = (document: Document) =>
  `<!-- ${MARKER_PREFIX}:${document.id} -->`;

/**
 * Builds the comment left on an issue or pull request that a document mentions.
 *
 * @param document the document to link back to.
 * @returns the Markdown of the comment.
 */
export const backlinkComment = async (document: Document) => {
  const team = await Team.findByPk(document.teamId, { rejectOnEmpty: true });
  const title = document.displayTitle.replace(
    MARKDOWN_LABEL_UNSAFE_REGEX,
    "\\$&"
  );
  return `Mentioned in [${title}](${team.url}${document.url})\n\n${backlinkMarker(document)}`;
};
