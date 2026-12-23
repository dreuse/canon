import type { IntegrationType } from "@shared/types";
import { IntegrationService } from "@shared/types";
import { Integration } from "@server/models";
import { BaseBacklinkProcessor } from "@server/utils/BaseBacklinkProcessor";
import { GiteaUtils } from "../../shared/GiteaUtils";
import GiteaBacklinkTask from "../tasks/GiteaBacklinkTask";

export default class GiteaBacklinkProcessor extends BaseBacklinkProcessor {
  protected async linkFilter(teamId: string) {
    const integrations = (await Integration.findAll({
      where: { teamId, service: IntegrationService.Gitea },
    })) as Integration<IntegrationType.Embed>[];
    const instances = integrations.flatMap(({ settings }) =>
      settings?.gitea?.installation ? [settings.gitea.url] : []
    );

    return instances.length
      ? (href: string) =>
          instances.some((url) => !!GiteaUtils.parseIssueOrPR(href, url))
      : undefined;
  }

  protected scheduleBacklink(props: { documentId: string; url: string }) {
    return new GiteaBacklinkTask().schedule(props);
  }
}
