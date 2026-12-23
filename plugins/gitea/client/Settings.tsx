import { observer } from "mobx-react";
import { PlusIcon } from "outline-icons";
import * as React from "react";
import { useTranslation, Trans } from "react-i18next";
import { IntegrationService } from "@shared/types";
import { ConnectedButton } from "~/scenes/Settings/components/ConnectedButton";
import { IntegrationScene } from "~/scenes/Settings/components/IntegrationScene";
import { AvatarSize } from "~/components/Avatar";
import Flex from "~/components/Flex";
import Heading from "~/components/Heading";
import List from "~/components/List";
import ListItem from "~/components/List/Item";
import Notice from "~/components/Notice";
import PlaceholderText from "~/components/PlaceholderText";
import TeamLogo from "~/components/TeamLogo";
import { SettingsTitle } from "~/scenes/Settings/components/SettingsTitle";
import Text from "~/components/Text";
import Time from "~/components/Time";
import env from "~/env";
import useQuery from "~/hooks/useQuery";
import useStores from "~/hooks/useStores";
import config from "../plugin.json";
import GiteaIcon from "./components/Icon";
import { GiteaConnectButton } from "./components/GiteaButton";

function Gitea() {
  const { integrations } = useStores();
  const { t } = useTranslation();
  const query = useQuery();
  const error = query.get("error");
  const appName = env.APP_NAME;

  React.useEffect(() => {
    void integrations.fetchAllIfNeeded({
      service: IntegrationService.Gitea,
      withRelations: true,
    });
  }, [integrations]);

  const connected = integrations
    .filterByService(IntegrationService.Gitea)
    .filter((integration) => integration.settings.gitea?.installation);

  return (
    <IntegrationScene title={config.name} icon={<GiteaIcon />}>
      <SettingsTitle title={config.name} />

      {error && (
        <Notice>
          {error === "access_denied" ? (
            <Trans>
              You need to accept the permissions on your instance to connect{" "}
              {{ appName }} to your workspace. Try again?
            </Trans>
          ) : error === "administrator" ? (
            <Trans>
              This account is an administrator, so members could embed any file
              on the instance. Connect an account with less access.
            </Trans>
          ) : (
            <Trans>
              Something went wrong while authenticating your request. Please try
              again.
            </Trans>
          )}
        </Notice>
      )}
      <Text as="p">
        <Trans>
          Connect a Forgejo or Gitea instance to {{ appName }} to preview its
          issues, pull requests, commits and repositories in documents, and to
          embed its files. Issues and pull requests in private repositories get
          a comment when a document mentions them.
        </Trans>
      </Text>

      {connected.length ? (
        <>
          <Heading as="h2">
            <Flex justify="space-between" auto>
              {t("Connected")}
              <GiteaConnectButton icon={<PlusIcon />} />
            </Flex>
          </Heading>
          <List>
            {connected.map((integration) => {
              const settings = integration.settings.gitea;
              const account = settings?.installation?.account;
              const integrationCreatedBy = integration.user
                ? integration.user.name
                : undefined;

              return (
                account && (
                  <ListItem
                    key={integration.id}
                    small
                    title={account.name}
                    subtitle={
                      integrationCreatedBy ? (
                        <>
                          {settings.url} &middot;{" "}
                          <Trans>Enabled by {{ integrationCreatedBy }}</Trans>{" "}
                          &middot;{" "}
                          <Time
                            dateTime={integration.createdAt}
                            relative={false}
                            format={{ en_US: "MMMM d, y" }}
                          />
                        </>
                      ) : (
                        <PlaceholderText />
                      )
                    }
                    image={
                      <TeamLogo
                        src={account.avatarUrl}
                        size={AvatarSize.Large}
                      />
                    }
                    actions={
                      <ConnectedButton
                        onClick={integration.delete}
                        confirmationMessage={t(
                          "Disconnecting will prevent previewing links from this instance in documents. Are you sure?"
                        )}
                      />
                    }
                  />
                )
              );
            })}
          </List>
        </>
      ) : (
        <p>
          <GiteaConnectButton icon={<GiteaIcon />} />
        </p>
      )}
    </IntegrationScene>
  );
}

export default observer(Gitea);
