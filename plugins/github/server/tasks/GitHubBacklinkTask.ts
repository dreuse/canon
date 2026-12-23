import { RequestError } from "octokit";
import { UnfurlResourceType } from "@shared/types";
import Logger from "@server/logging/Logger";
import { Document, IntegrationAuthentication } from "@server/models";
import { BaseTask } from "@server/queues/tasks/base/BaseTask";
import { backlinkComment, backlinkMarker } from "@server/utils/backlinkComment";
import { GitHub } from "../github";

type Props = {
  documentId: string;
  url: string;
};

const WRITE_SCOPES = {
  [UnfurlResourceType.Issue]: "issues:write",
  [UnfurlResourceType.PR]: "pull_requests:write",
};
const SKIPPED_STATUSES = [403, 404];

export default class GitHubBacklinkTask extends BaseTask<Props> {
  public async perform({ documentId, url }: Props): Promise<void> {
    const resource = GitHub.parseIssueOrPR(url);
    const document = await Document.findByPk(documentId);
    if (!resource || !document?.publishedAt) {
      return;
    }

    const integration = await GitHub.integrationForOwner(
      document.teamId,
      resource.owner
    );
    const installationId = integration?.settings.github?.installation.id;
    const authentication =
      integration &&
      (await IntegrationAuthentication.findByPk(integration.authenticationId));
    if (
      !installationId ||
      !authentication?.scopes.includes(WRITE_SCOPES[resource.type])
    ) {
      return;
    }

    try {
      const client = await GitHub.authenticateAsInstallation(installationId);
      const { data: repo } = await client.requestRepo(resource);
      if (!repo.private) {
        return;
      }

      const marker = backlinkMarker(document);
      for await (const { data: comments } of client.requestIssueComments(
        resource
      )) {
        if (
          comments.some((comment: { body?: string }) =>
            comment.body?.includes(marker)
          )
        ) {
          return;
        }
      }

      await client.createIssueComment(
        resource,
        await backlinkComment(document)
      );
    } catch (err) {
      if (
        err instanceof RequestError &&
        SKIPPED_STATUSES.includes(err.status)
      ) {
        Logger.info("task", "Skipped GitHub back-link", {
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
    const resource = GitHub.parseIssueOrPR(url);
    return resource
      ? `github-backlink:${documentId}:${resource.owner}/${resource.repo}#${resource.id}`
      : undefined;
  }
}
