import * as React from "react";
import { useTranslation, Trans } from "react-i18next";
import { toast } from "sonner";
import { errToString } from "@shared/utils/error";
import Button from "~/components/Button";
import Flex from "~/components/Flex";
import Input from "~/components/Input";
import Text from "~/components/Text";
import { client } from "~/utils/ApiClient";
import { redirectTo } from "~/utils/urls";
import { GiteaUtils } from "../../shared/GiteaUtils";

interface Props {
  /** The URL of the instance. */
  url: string;
  /** Called to return to the previous step. */
  onBack: () => void;
}

/**
 * Collects the details of an OAuth application, then starts the OAuth flow.
 *
 * @param props - the instance and a handler to go back.
 * @returns the form.
 */
export function GiteaOAuthForm({ url, onBack }: Props) {
  const { t } = useTranslation();
  const [clientId, setClientId] = React.useState("");
  const [clientSecret, setClientSecret] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const redirectUri = GiteaUtils.callbackUrl();

  const handleSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setSaving(true);

    try {
      const res = await client.post("/gitea.connect", {
        url,
        clientId: clientId.trim(),
        clientSecret: clientSecret.trim(),
      });
      redirectTo(res.data.redirectUrl);
    } catch (err) {
      toast.error(errToString(err));
      setSaving(false);
    }
  };

  const handleFocusRedirectUri = (ev: React.FocusEvent<HTMLInputElement>) =>
    ev.currentTarget.select();

  return (
    <form onSubmit={handleSubmit}>
      <Flex column gap={12}>
        <Text as="p" type="secondary">
          <Trans>
            Sign in to the instance as the account to connect, and create an
            OAuth2 application in its settings with this redirect URI. The
            connection can do everything the account can.
          </Trans>
        </Text>
        <Input
          label={t("Redirect URI")}
          value={redirectUri}
          onFocus={handleFocusRedirectUri}
          readOnly
        />
        <Input
          label={t("Client ID")}
          placeholder={t("OAuth application ID")}
          value={clientId}
          onChange={(ev) => setClientId(ev.currentTarget.value)}
          required
          autoFocus
        />
        <Input
          label={t("Client secret")}
          placeholder={t("OAuth application secret")}
          value={clientSecret}
          onChange={(ev) => setClientSecret(ev.currentTarget.value)}
          type="password"
          autoComplete="off"
          required
        />
        <Flex justify="flex-end" gap={8}>
          <Button neutral onClick={onBack} disabled={saving}>
            {t("Back")}
          </Button>
          <Button
            type="submit"
            disabled={!clientId.trim() || !clientSecret.trim() || saving}
          >
            {saving ? `${t("Connecting")}…` : t("Connect")}
          </Button>
        </Flex>
      </Flex>
    </form>
  );
}
