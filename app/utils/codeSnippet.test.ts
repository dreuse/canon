import { IntegrationService } from "@shared/types";
import type Integration from "~/models/Integration";
import { getCodeSnippetProvider } from "./codeSnippet";
import { Hook, PluginManager } from "./PluginManager";

const buildIntegration = (service: IntegrationService, settings = {}) =>
  ({ service, settings }) as unknown as Integration;

describe("getCodeSnippetProvider", () => {
  const url = new URL("https://example.com/file#L1");

  beforeAll(() => {
    PluginManager.add({
      id: "test-code-snippet-provider",
      name: "Test code snippet provider",
      type: Hook.CodeSnippetProvider,
      value: {
        service: IntegrationService.GitHub,
        matches: (candidate) => candidate.hostname === "example.com",
        fetch: async () => ({ language: "none", code: "" }),
      },
    });
  });

  it("returns the provider when the team has its integration", () => {
    expect(
      getCodeSnippetProvider(url, [buildIntegration(IntegrationService.GitHub)])
        ?.service
    ).toBe(IntegrationService.GitHub);
  });

  it("ignores providers without a connected integration", () => {
    expect(
      getCodeSnippetProvider(url, [buildIntegration(IntegrationService.Slack)])
    ).toBeUndefined();
  });

  it("matches the URL against each integration of the service", () => {
    PluginManager.add({
      id: "test-self-hosted-snippet-provider",
      name: "Test self-hosted snippet provider",
      type: Hook.CodeSnippetProvider,
      value: {
        service: IntegrationService.Gitea,
        matches: (candidate, integration) =>
          candidate.origin ===
          (integration.settings as { gitea?: { url: string } }).gitea?.url,
        fetch: async () => ({ language: "none", code: "" }),
      },
    });
    const integrations = ["https://one.test", "https://two.test"].map(
      (instance) =>
        buildIntegration(IntegrationService.Gitea, { gitea: { url: instance } })
    );

    expect(
      getCodeSnippetProvider(new URL("https://two.test/a#L1"), integrations)
        ?.service
    ).toBe(IntegrationService.Gitea);
    expect(
      getCodeSnippetProvider(new URL("https://three.test/a#L1"), integrations)
    ).toBeUndefined();
  });

  it("ignores URLs the provider does not match", () => {
    expect(
      getCodeSnippetProvider(new URL("https://other.com/"), [
        buildIntegration(IntegrationService.GitHub),
      ])
    ).toBeUndefined();
  });
});
