import Logger from "@server/logging/Logger";
import { Document } from "@server/models";
import { BaseTask } from "@server/queues/tasks/base/BaseTask";
import { backlinkComment, backlinkMarker } from "@server/utils/backlinkComment";
import { COMMENT_SCOPE, GiteaUtils } from "../../shared/GiteaUtils";
import { Gitea, GiteaRequestError } from "../gitea";

type Props = {
  documentId: string;
  url: string;
};

const SKIPPED_STATUSES = [403, 404];
const ISSUE_OR_PR_PATH_REGEX = /^.*?\/(?:issues|pulls)\/\d+/;

export default class GiteaBacklinkTask extends BaseTask<Props> {
  public async perform({ documentId, url }: Props): Promise<void> {
    const document = await Document.findByPk(documentId);
    if (!document?.publishedAt) {
      return;
    }

    const connection = await Gitea.findConnection(document.teamId, (baseUrl) =>
      GiteaUtils.parseIssueOrPR(url, baseUrl)
    );
    if (!connection?.authentication.scopes?.includes(COMMENT_SCOPE)) {
      return;
    }

    const { baseUrl, authentication, resource } = connection;
    const params = {
      baseUrl,
      accessToken: await Gitea.getAccessToken(baseUrl, authentication),
      owner: resource.owner,
      repo: resource.repo,
      id: resource.id,
    };

    try {
      const repository = await Gitea.getRepository(params);
      if (!repository.private) {
        return;
      }

      const marker = backlinkMarker(document);
      const comments = await Gitea.getComments(params);
      if (comments.some((comment) => comment.body?.includes(marker))) {
        return;
      }

      await Gitea.createComment(params, await backlinkComment(document));
    } catch (err) {
      if (
        err instanceof GiteaRequestError &&
        SKIPPED_STATUSES.includes(err.status)
      ) {
        Logger.info("task", "Skipped Gitea back-link", {
          documentId,
          url,
          status: err.status,
        });
        return;
      }
      throw err;
    }
  }

  protected jobId({ documentId, url }: Props) {
    const { host, pathname } = new URL(url);
    const path = ISSUE_OR_PR_PATH_REGEX.exec(pathname)?.[0] ?? pathname;
    return `gitea-backlink:${documentId}:${host}${path}`;
  }
}
