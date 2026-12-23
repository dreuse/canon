import { IntegrationService } from "@shared/types";
import { Minute } from "@shared/utils/time";
import { PluginManager, Hook } from "@server/utils/PluginManager";
import config from "../plugin.json";
import { GiteaIssueProvider } from "./GiteaIssueProvider";
import router from "./api/gitea";
import { Gitea } from "./gitea";
import GiteaBacklinkProcessor from "./processors/GiteaBacklinkProcessor";
import GiteaBacklinkTask from "./tasks/GiteaBacklinkTask";

PluginManager.add([
  {
    type: Hook.IntegrationSettings,
    value: { service: IntegrationService.Gitea, keys: ["gitea"] },
  },
  {
    ...config,
    type: Hook.API,
    value: router,
  },
  {
    type: Hook.Task,
    value: GiteaBacklinkTask,
  },
  {
    type: Hook.Processor,
    value: GiteaBacklinkProcessor,
  },
  {
    type: Hook.IssueProvider,
    value: new GiteaIssueProvider(),
  },
  {
    type: Hook.UnfurlProvider,
    name: "Gitea",
    value: { unfurl: Gitea.unfurl, cacheExpiry: Minute.seconds },
  },
]);
