import { Collection, Document, Revision } from "@server/models";
import { DocumentHelper } from "@server/models/helpers/DocumentHelper";
import BaseProcessor from "@server/queues/processors/BaseProcessor";
import type { DocumentEvent, Event, RevisionEvent } from "@server/types";

/** Decides whether a mentioned link should get a back-link. */
export type BacklinkFilter = (href: string) => boolean;

/**
 * Finds external links that a document newly mentions, so that a comment
 * pointing back at the document can be left on them. Documents that part of
 * the workspace cannot see are skipped, as the comment includes their title.
 */
export abstract class BaseBacklinkProcessor extends BaseProcessor {
  static applicableEvents: Event["name"][] = [
    "documents.publish",
    "revisions.create",
  ];

  async perform(event: DocumentEvent | RevisionEvent) {
    if (event.name === "documents.publish" && event.data?.source === "import") {
      return;
    }

    const filter = await this.linkFilter(event.teamId);
    if (!filter) {
      return;
    }

    const document = await Document.findByPk(event.documentId, {
      include: [{ model: Collection, as: "collection" }],
    });
    const collection = document?.collection;
    if (
      !document?.publishedAt ||
      document.archivedAt ||
      !collection ||
      collection.isPrivate ||
      collection.isPersonal
    ) {
      return;
    }

    const urls =
      event.name === "revisions.create"
        ? await this.addedUrls(event.modelId, filter)
        : this.mentionedUrls(document, filter);

    await Promise.all(
      [...urls].map((url) =>
        this.scheduleBacklink({ documentId: document.id, url })
      )
    );
  }

  /**
   * Resolves which links the team can leave a back-link on.
   *
   * @param teamId the team that owns the document.
   * @returns the filter, or undefined when the team has no integration.
   */
  protected abstract linkFilter(
    teamId: string
  ): Promise<BacklinkFilter | undefined>;

  /**
   * Schedules the task that leaves the back-link.
   *
   * @param props the document, and the link it mentions.
   * @returns a promise that resolves once the task is scheduled.
   */
  protected abstract scheduleBacklink(props: {
    documentId: string;
    url: string;
  }): Promise<unknown>;

  private mentionedUrls(model: Document | Revision, filter: BacklinkFilter) {
    return new Set(
      DocumentHelper.parseMentions(model).flatMap(({ href }) =>
        href && filter(href) ? [href] : []
      )
    );
  }

  private async addedUrls(revisionId: string, filter: BacklinkFilter) {
    const revision = await Revision.findByPk(revisionId);
    if (!revision) {
      return [];
    }

    const previous = await revision.before();
    const before = previous
      ? this.mentionedUrls(previous, filter)
      : new Set<string>();
    return [...this.mentionedUrls(revision, filter)].filter(
      (url) => !before.has(url)
    );
  }
}
