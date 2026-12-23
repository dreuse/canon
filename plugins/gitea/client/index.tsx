import { t } from "i18next";
import type { IntegrationSettings, IntegrationType } from "@shared/types";
import { IntegrationService } from "@shared/types";
import { createLazyComponent } from "~/components/LazyLoad";
import type Integration from "~/models/Integration";
import { client } from "~/utils/ApiClient";
import { Hook, PluginManager } from "~/utils/PluginManager";
import config from "../plugin.json";
import { GiteaUtils } from "../shared/GiteaUtils";
import { GiteaFileEmbed } from "./components/GiteaFileEmbed";
import Icon from "./components/Icon";

const GITEA_FILE_EMBED_ID = "gitea-file";

const instanceUrl = (integration: Integration) => {
  const { gitea } =
    integration.settings as IntegrationSettings<IntegrationType.Embed>;
  return gitea?.installation ? gitea.url : undefined;
};

PluginManager.add([
  {
    ...config,
    type: Hook.Settings,
    value: {
      group: "Integrations",
      icon: Icon,
      description: () =>
        t(
          "Connect your Forgejo or Gitea instance to preview issues, pull requests, commits and repositories, and to embed code inside documents."
        ),
      component: createLazyComponent(() => import("./Settings")),
    },
  },
  {
    ...config,
    type: Hook.MentionProvider,
    value: {
      service: IntegrationService.Gitea,
      isMentionable: (url, integration) => {
        const baseUrl = instanceUrl(integration);
        return !!baseUrl && !!GiteaUtils.pathParts(url, baseUrl);
      },
      mentionType: (url, integration) => {
        const baseUrl = instanceUrl(integration);
        return baseUrl ? GiteaUtils.mentionType(url, baseUrl) : undefined;
      },
    },
  },
  {
    ...config,
    type: Hook.CodeSnippetProvider,
    value: {
      service: IntegrationService.Gitea,
      matches: (url, integration) => {
        const baseUrl = instanceUrl(integration);
        return !!baseUrl && !!GiteaUtils.parseCodePermalink(url, baseUrl);
      },
      fetch: async (url) => {
        const res = await client.post<{
          data: { language: string; code: string };
        }>("/gitea.snippet", { url });
        return res.data;
      },
    },
  },
  {
    ...config,
    type: Hook.EmbedComponent,
    value: {
      id: GITEA_FILE_EMBED_ID,
      component: GiteaFileEmbed,
      matches: (url, integration) => {
        const baseUrl = instanceUrl(integration);
        return !!baseUrl && !!GiteaUtils.parseFileUrl(url, baseUrl);
      },
    },
  },
]);
