import { act, renderHook } from "@testing-library/react";
import { Provider } from "mobx-react";
import { createElement } from "react";
import type { ComponentProps, ReactNode } from "react";
import { getMatchingEmbed } from "@shared/editor/lib/embeds";
import type { EmbedDescriptor } from "@shared/editor/embeds";
import { IntegrationService, IntegrationType } from "@shared/types";
import stores from "~/stores";
import { Hook, PluginManager } from "~/utils/PluginManager";
import useEmbeds from "./useEmbeds";

const INTEGRATION_ID = "integration-1";
const FILE_URL = "https://git.example.com/acme/app";

const wrapper = ({ children }: { children: ReactNode }) => {
  const props: ComponentProps<typeof Provider> = {
    rootStore: stores,
    children,
  };
  return createElement(Provider, props);
};

const matchedId = (embeds: EmbedDescriptor[], url: string) =>
  getMatchingEmbed(embeds, url)?.embed.id;

describe("useEmbeds", () => {
  beforeAll(() => {
    PluginManager.add({
      id: "test-embed-component",
      name: "Test embed component",
      type: Hook.EmbedComponent,
      value: {
        id: "gitea-file",
        component: () => null,
        matches: (url, integration) =>
          url.origin ===
          (integration.settings as { gitea?: { url: string } }).gitea?.url,
      },
    });
  });

  it("matches links to an instance only while it is connected", () => {
    const { result, rerender } = renderHook(() => useEmbeds(), { wrapper });
    expect(matchedId(result.current, FILE_URL)).toBe("embed");

    act(() => {
      stores.integrations.add({
        id: INTEGRATION_ID,
        type: IntegrationType.Embed,
        service: IntegrationService.Gitea,
        settings: { gitea: { url: "https://git.example.com" } },
      });
    });
    rerender();
    expect(matchedId(result.current, FILE_URL)).toBe("gitea-file");
    expect(matchedId(result.current, "https://other.example.com/a/b")).toBe(
      "embed"
    );

    act(() => {
      stores.integrations.remove(INTEGRATION_ID);
    });
    rerender();
    expect(matchedId(result.current, FILE_URL)).toBe("embed");
  });
});
