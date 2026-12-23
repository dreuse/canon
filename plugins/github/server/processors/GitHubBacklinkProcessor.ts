import { IntegrationService } from "@shared/types";
import { Integration } from "@server/models";
import { BaseBacklinkProcessor } from "@server/utils/BaseBacklinkProcessor";
import { GitHub } from "../github";
import GitHubBacklinkTask from "../tasks/GitHubBacklinkTask";

export default class GitHubBacklinkProcessor extends BaseBacklinkProcessor {
  protected async linkFilter(teamId: string) {
    const connected = await Integration.count({
      where: { teamId, service: IntegrationService.GitHub },
    });
    return connected
      ? (href: string) => !!GitHub.parseIssueOrPR(href)
      : undefined;
  }

  protected scheduleBacklink(props: { documentId: string; url: string }) {
    return new GitHubBacklinkTask().schedule(props);
  }
}
