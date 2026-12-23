import { OpenIcon } from "outline-icons";
import * as React from "react";
import { useTranslation, Trans } from "react-i18next";
import styled from "styled-components";
import { s, hover } from "@shared/styles";
import Button from "~/components/Button";
import ButtonLink from "~/components/ButtonLink";
import Flex from "~/components/Flex";
import Input from "~/components/Input";
import Text from "~/components/Text";
import env from "~/env";
import { GiteaUtils } from "../../shared/GiteaUtils";

/** The account to connect. */
export enum GiteaAccountType {
  Bot = "bot",
  Existing = "existing",
}

interface Props {
  /** The URL of the instance. */
  url: string;
  /** Whether a link can fill in the page that creates a token. */
  hasTokenLinks: boolean;
  /** The account that is chosen. */
  accountType: GiteaAccountType;
  /** Called with the account that the user chooses. */
  onAccountTypeChange: (accountType: GiteaAccountType) => void;
  /** Called with the token that the user pastes. */
  onSubmit: (token: string) => void;
  /** Called to return to the previous step. */
  onBack: () => void;
  /** Called to use an OAuth application instead of a token. */
  onUseOAuth: () => void;
  /** Whether the token is being checked. */
  loading: boolean;
  /** Why the token was refused, if it was. */
  error?: string;
}

/**
 * Lets the user choose the account to connect, and guides them through creating
 * the token that it takes.
 *
 * @param props - the instance, the chosen account and the handlers.
 * @returns the form.
 */
export function GiteaTokenForm({
  url,
  hasTokenLinks,
  accountType,
  onAccountTypeChange,
  onSubmit,
  onBack,
  onUseOAuth,
  loading,
  error,
}: Props) {
  const { t } = useTranslation();
  const [token, setToken] = React.useState("");
  const appName = env.APP_NAME;
  const isBot = accountType === GiteaAccountType.Bot;
  const scopes = isBot ? GiteaUtils.setupScopes : GiteaUtils.tokenScopes;
  const tokenPageUrl = GiteaUtils.tokenPageUrl(url, {
    name: isBot ? `${appName} setup` : appName,
    scopes,
    hasTokenLinks,
  });

  const handleSubmit = (ev: React.FormEvent) => {
    ev.preventDefault();
    onSubmit(token.trim());
  };

  const options = [
    {
      value: GiteaAccountType.Bot,
      title: t("Create a bot account"),
      description: t(
        "Recommended. {{ appName }} does it for you. You need to be an administrator of the instance.",
        { appName }
      ),
    },
    {
      value: GiteaAccountType.Existing,
      title: t("Use an existing account"),
      description: t(
        "Sign in to the instance as that account first. Members can embed any file it can read."
      ),
    },
  ];

  return (
    <form onSubmit={handleSubmit}>
      <Flex column gap={16}>
        <Flex
          column
          gap={8}
          role="radiogroup"
          aria-label={t("Account to connect")}
        >
          {options.map((option) => (
            <Option key={option.value}>
              <input
                type="radio"
                name="accountType"
                value={option.value}
                checked={accountType === option.value}
                onChange={() => onAccountTypeChange(option.value)}
                disabled={loading}
              />
              <span>
                <Text as="span" size="small" weight="bold">
                  {option.title}
                </Text>
                <br />
                <Text as="span" size="small" type="secondary">
                  {option.description}
                </Text>
              </span>
            </Option>
          ))}
        </Flex>

        <Steps>
          <li>
            <Button
              as="a"
              href={tokenPageUrl}
              target="_blank"
              rel="noopener noreferrer"
              icon={<OpenIcon />}
              neutral
            >
              {t("Create a token")}
            </Button>
            <Text as="p" size="small" type="secondary">
              {hasTokenLinks ? (
                <Trans>
                  The page opens with everything filled in. Select “Generate
                  token” and copy the result.
                </Trans>
              ) : (
                <>
                  <Trans>
                    Generate a token with these permissions and copy the result:
                  </Trans>{" "}
                  {scopes.map((scope, index) => (
                    <React.Fragment key={scope}>
                      {index > 0 && ", "}
                      <code>{scope}</code>
                    </React.Fragment>
                  ))}
                </>
              )}
            </Text>
          </li>
          <li>
            <Input
              label={t("Paste the token")}
              value={token}
              onChange={(ev) => setToken(ev.currentTarget.value)}
              type="password"
              autoComplete="off"
              error={error}
              aria-invalid={!!error}
              required
            />
            {isBot && (
              <Text as="p" size="small" type="secondary">
                <Trans>
                  {{ appName }} uses this token once to set up the bot, and
                  never stores it.
                </Trans>
              </Text>
            )}
          </li>
        </Steps>

        <Flex justify="space-between" align="center" gap={8} wrap>
          <Text size="small" type="secondary">
            <LinkButton type="button" onClick={onUseOAuth}>
              {t("Use an OAuth application")}
            </LinkButton>
          </Text>
          <Flex gap={8}>
            <Button neutral onClick={onBack} disabled={loading}>
              {t("Back")}
            </Button>
            <Button type="submit" disabled={!token.trim() || loading}>
              {loading
                ? `${t("Checking")}…`
                : isBot
                  ? t("Continue")
                  : t("Connect")}
            </Button>
          </Flex>
        </Flex>
      </Flex>
    </form>
  );
}

const Option = styled.label`
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 12px;
  border-radius: 8px;
  cursor: var(--pointer);
  background: ${s("backgroundSecondary")};
  box-shadow: inset 0 0 0 2px transparent;

  &: ${hover} {
    background: ${s("backgroundTertiary")};
  }

  &:has(input:checked) {
    box-shadow: inset 0 0 0 2px ${s("link")};
  }

  input {
    flex-shrink: 0;
    margin: 4px 0 0;
  }
`;

const Steps = styled.ol`
  display: flex;
  flex-direction: column;
  gap: 16px;
  margin: 0;
  padding-inline-start: 20px;

  p {
    margin: 8px 0 0;
  }

  code {
    white-space: nowrap;
  }
`;

const LinkButton = styled(ButtonLink)`
  text-decoration: underline;
`;
