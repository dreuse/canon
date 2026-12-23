import * as React from "react";
import { useTranslation, Trans } from "react-i18next";
import { toast } from "sonner";
import { IntegrationService } from "@shared/types";
import { errToString } from "@shared/utils/error";
import Button from "~/components/Button";
import Flex from "~/components/Flex";
import Input from "~/components/Input";
import Text from "~/components/Text";
import env from "~/env";
import useStores from "~/hooks/useStores";
import { client } from "~/utils/ApiClient";
import { GiteaUtils } from "../../shared/GiteaUtils";
import type { GiteaBotAccess } from "../../shared/types";
import { GiteaBotForm } from "./GiteaBotForm";
import { GiteaOAuthForm } from "./GiteaOAuthForm";
import { GiteaAccountType, GiteaTokenForm } from "./GiteaTokenForm";

enum Step {
  Instance = "instance",
  Token = "token",
  Bot = "bot",
  OAuth = "oauth",
  Done = "done",
}

/**
 * Dialog that connects a Forgejo or Gitea instance: its address, then a token,
 * then what the bot can read when there is a bot to create.
 *
 * @returns the current step.
 */
export function GiteaConnectDialog() {
  const { t } = useTranslation();
  const { dialogs, integrations } = useStores();
  const [step, setStep] = React.useState(Step.Instance);
  const [address, setAddress] = React.useState("");
  const [url, setUrl] = React.useState("");
  const [hasTokenLinks, setHasTokenLinks] = React.useState(false);
  const [accountType, setAccountType] = React.useState(GiteaAccountType.Bot);
  const [setupToken, setSetupToken] = React.useState("");
  const [access, setAccess] = React.useState<GiteaBotAccess>();
  const [account, setAccount] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string>();
  const appName = env.APP_NAME;

  const goTo = (next: Step) => {
    setError(undefined);
    setStep(next);
  };

  const run = async (request: () => Promise<void>) => {
    setLoading(true);
    setError(undefined);
    try {
      await request();
    } catch (err) {
      setError(errToString(err));
    } finally {
      setLoading(false);
    }
  };

  const handleConnected = async (name: string) => {
    await integrations.fetchAll({
      service: IntegrationService.Gitea,
      withRelations: true,
    });
    toast.success(t("{{ name }} is connected", { name }));
  };

  const handleSubmitInstance = (ev: React.FormEvent) => {
    ev.preventDefault();
    void run(async () => {
      const { data } = await client.post("/gitea.instance", {
        url: GiteaUtils.normalizeInstanceUrl(address),
      });
      setUrl(data.url);
      setHasTokenLinks(data.hasTokenLinks);
      goTo(Step.Token);
    });
  };

  const handleSubmitToken = (token: string) =>
    run(async () => {
      if (accountType === GiteaAccountType.Bot) {
        const { data } = await client.post("/gitea.botAccess", {
          url,
          setupToken: token,
        });
        setSetupToken(token);
        setAccess(data);
        goTo(Step.Bot);
        return;
      }

      const { data } = await client.post("/gitea.connectToken", {
        url,
        accessToken: token,
      });
      await handleConnected(data.account);
      dialogs.closeAllModals();
    });

  const handleSubmitBot = (username: string, chosen: GiteaBotAccess) =>
    run(async () => {
      const { data } = await client.post("/gitea.createBot", {
        url,
        setupToken,
        username,
        ...chosen,
      });
      setSetupToken("");
      await handleConnected(data.account);
      if (data.setupTokenRevoked) {
        dialogs.closeAllModals();
        return;
      }
      setAccount(data.account);
      goTo(Step.Done);
    });

  const handleAccountTypeChange = (value: GiteaAccountType) => {
    setError(undefined);
    setAccountType(value);
  };

  if (step === Step.OAuth) {
    return <GiteaOAuthForm url={url} onBack={() => goTo(Step.Token)} />;
  }

  if (step === Step.Token) {
    return (
      <GiteaTokenForm
        key={accountType}
        url={url}
        hasTokenLinks={hasTokenLinks}
        accountType={accountType}
        onAccountTypeChange={handleAccountTypeChange}
        onSubmit={handleSubmitToken}
        onBack={() => goTo(Step.Instance)}
        onUseOAuth={() => goTo(Step.OAuth)}
        loading={loading}
        error={error}
      />
    );
  }

  if (step === Step.Bot && access) {
    return (
      <GiteaBotForm
        access={access}
        onSubmit={handleSubmitBot}
        onBack={() => goTo(Step.Token)}
        loading={loading}
        error={error}
      />
    );
  }

  if (step === Step.Done) {
    const tokenPage = GiteaUtils.tokenPageUrl(url, {
      name: "",
      scopes: [],
      hasTokenLinks: false,
    });

    return (
      <Flex column gap={16}>
        <Text as="p" type="secondary">
          <Trans>
            {{ account }} is connected. One thing is left: this instance doesn’t
            let {{ appName }} delete the token you pasted. Delete it there,
            because it’s no longer needed.
          </Trans>
        </Text>
        <Flex justify="flex-end" gap={8}>
          <Button
            as="a"
            href={tokenPage}
            target="_blank"
            rel="noopener noreferrer"
            neutral
          >
            {t("Open your tokens")}
          </Button>
          <Button onClick={dialogs.closeAllModals}>{t("Done")}</Button>
        </Flex>
      </Flex>
    );
  }

  return (
    <form onSubmit={handleSubmitInstance}>
      <Flex column gap={12}>
        <Input
          label={t("Instance URL")}
          placeholder="forgejo.example.com"
          value={address}
          onChange={(ev) => setAddress(ev.currentTarget.value)}
          inputMode="url"
          autoCapitalize="none"
          spellCheck={false}
          error={error}
          aria-invalid={!!error}
          required
          autoFocus
        />
        <Flex justify="flex-end">
          <Button type="submit" disabled={!address.trim() || loading}>
            {loading ? `${t("Checking")}…` : t("Continue")}
          </Button>
        </Flex>
      </Flex>
    </form>
  );
}
