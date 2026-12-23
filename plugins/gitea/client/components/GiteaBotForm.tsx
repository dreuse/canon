import * as React from "react";
import { useTranslation, Trans } from "react-i18next";
import styled from "styled-components";
import { s } from "@shared/styles";
import Button from "~/components/Button";
import Flex from "~/components/Flex";
import Input from "~/components/Input";
import InputSearch from "~/components/InputSearch";
import Text from "~/components/Text";
import env from "~/env";
import { MAX_BOT_CHOICES } from "../../shared/GiteaUtils";
import type { GiteaBotAccess } from "../../shared/types";

const FILTER_THRESHOLD = 10;

interface Props {
  /** What the bot can be given access to. */
  access: GiteaBotAccess;
  /** Called with the name of the bot and what it can read. */
  onSubmit: (username: string, access: GiteaBotAccess) => void;
  /** Called to return to the previous step. */
  onBack: () => void;
  /** Whether the bot is being created. */
  loading: boolean;
  /** Why the bot could not be created, if it failed. */
  error?: string;
}

/**
 * Lets the user choose what the bot can read, and its name.
 *
 * @param props - the choices and the handlers.
 * @returns the form.
 */
export function GiteaBotForm({
  access,
  onSubmit,
  onBack,
  loading,
  error,
}: Props) {
  const { t } = useTranslation();
  const [username, setUsername] = React.useState(defaultUsername);
  const [filter, setFilter] = React.useState("");
  const [selected, setSelected] = React.useState<ReadonlySet<string>>(
    new Set<string>()
  );

  const total = access.organizations.length + access.repositories.length;
  const isTruncated = [access.organizations, access.repositories].some(
    (names) => names.length >= MAX_BOT_CHOICES
  );
  const matches = (name: string) =>
    name.toLowerCase().includes(filter.trim().toLowerCase());

  const handleToggle = (names: string[], isSelected: boolean) => {
    const next = new Set(selected);
    names.forEach((name) => (isSelected ? next.add(name) : next.delete(name)));
    setSelected(next);
  };

  const handleSubmit = (ev: React.FormEvent) => {
    ev.preventDefault();
    onSubmit(username.trim(), {
      organizations: access.organizations.filter((name) => selected.has(name)),
      repositories: access.repositories.filter((name) => selected.has(name)),
    });
  };

  return (
    <form onSubmit={handleSubmit}>
      <Flex column gap={16}>
        <Text as="p" type="secondary">
          <Trans>
            Choose the private repositories that the bot can read. Members can
            embed any of their files. Public repositories always work.
          </Trans>
        </Text>

        {total > FILTER_THRESHOLD && (
          <InputSearch
            value={filter}
            onChange={(ev) => setFilter(ev.currentTarget.value)}
            placeholder={`${t("Filter")}…`}
          />
        )}
        {total > 0 && (
          <List>
            <Choices
              title={t("Organizations")}
              note={t("Includes repositories added later")}
              names={access.organizations.filter(matches)}
              selected={selected}
              onToggle={handleToggle}
              disabled={loading}
            />
            <Choices
              title={t("Your private repositories")}
              names={access.repositories.filter(matches)}
              selected={selected}
              onToggle={handleToggle}
              disabled={loading}
            />
          </List>
        )}
        {isTruncated && (
          <Text as="p" size="small" type="secondary">
            <Trans>
              Only the first ones are listed. You can add the bot to others on
              the instance.
            </Trans>
          </Text>
        )}

        <Input
          label={t("Bot name")}
          value={username}
          onChange={(ev) => setUsername(ev.currentTarget.value)}
          pattern="[A-Za-z0-9][A-Za-z0-9_.\-]*"
          title={t("Use letters, numbers, dashes, dots and underscores")}
          maxLength={40}
          autoComplete="off"
          error={error}
          aria-invalid={!!error}
          disabled={loading}
          required
        />

        <Flex justify="flex-end" gap={8}>
          <Button neutral onClick={onBack} disabled={loading}>
            {t("Back")}
          </Button>
          <Button type="submit" disabled={!username.trim() || loading}>
            {loading ? `${t("Creating")}…` : t("Create bot and connect")}
          </Button>
        </Flex>
      </Flex>
    </form>
  );
}

interface ChoicesProps {
  title: string;
  note?: string;
  names: string[];
  selected: ReadonlySet<string>;
  onToggle: (names: string[], isSelected: boolean) => void;
  disabled: boolean;
}

function Choices({
  title,
  note,
  names,
  selected,
  onToggle,
  disabled,
}: ChoicesProps) {
  const count = names.filter((name) => selected.has(name)).length;
  const isAll = count === names.length;

  const handleAllRef = React.useCallback(
    (el: HTMLInputElement | null) => {
      if (el) {
        el.indeterminate = count > 0 && !isAll;
      }
    },
    [count, isAll]
  );

  if (!names.length) {
    return null;
  }

  return (
    <Group disabled={disabled}>
      <VisibleLegend>
        <Choice>
          <input
            ref={handleAllRef}
            type="checkbox"
            checked={isAll}
            onChange={(ev) => onToggle(names, ev.currentTarget.checked)}
          />
          <Text size="small" weight="bold">
            {title}
          </Text>
          {note && (
            <Text size="small" type="tertiary">
              {note}
            </Text>
          )}
        </Choice>
      </VisibleLegend>
      {names.map((name) => (
        <Choice key={name} $nested>
          <input
            type="checkbox"
            checked={selected.has(name)}
            onChange={(ev) => onToggle([name], ev.currentTarget.checked)}
          />
          <Text size="small" ellipsis>
            {name}
          </Text>
        </Choice>
      ))}
    </Group>
  );
}

function defaultUsername() {
  const name = env.APP_NAME.toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return [name, "bot"].filter(Boolean).join("-");
}

const List = styled.div`
  max-height: 40vh;
  overflow-y: auto;
  padding: 8px 12px;
  border: 1px solid ${s("inputBorder")};
  border-radius: 8px;
`;

const Group = styled.fieldset`
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;

  & + & {
    margin-top: 12px;
  }
`;

const VisibleLegend = styled.legend`
  width: 100%;
  padding: 0;
`;

const Choice = styled.label<{ $nested?: boolean }>`
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 32px;
  padding-inline-start: ${(props) => (props.$nested ? "24px" : 0)};
  cursor: var(--pointer);

  input {
    flex-shrink: 0;
    margin: 0;
  }
`;
