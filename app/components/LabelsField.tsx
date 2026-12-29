import { observer } from "mobx-react";
import { CloseIcon, DisclosureIcon, PadlockIcon } from "outline-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import styled, { css } from "styled-components";
import { ellipsis, hover, s } from "@shared/styles";
import { breakpoint } from "@shared/styles/breakpoint";
import { LabelValidation } from "@shared/validations";
import Input from "~/components/Input";
import Text from "~/components/Text";
import {
  useLabelGroups,
  type LabelGroupDefinition,
} from "~/hooks/useLabelGroups";
import useStores from "~/hooks/useStores";
import type Label from "~/models/Label";
import { matchLabels } from "~/utils/labels";

const FILTER_THRESHOLD = 10;

const NO_SOURCES = new Map<string, string>();

interface Props {
  /** Ids of the labels that are set. */
  value: string[];
  /** Callback when the user changes the labels. */
  onChange: (value: string[]) => void;
  /** Ids of labels that cannot be removed here, with where each comes from. */
  inherited?: Map<string, string>;
  /** Whether to lay the groups out in two columns where there is room. */
  columns?: boolean;
}

/**
 * A field to choose labels, with one list for each group that has labels. The
 * lists open in place, so they never cover the rest of the form.
 *
 * @param props the field props.
 * @returns the field.
 */
export const LabelsField = observer(function LabelsField_({
  value,
  onChange,
  inherited = NO_SOURCES,
  columns,
}: Props) {
  const { t } = useTranslation();
  const { labels } = useStores();
  const groups = useLabelGroups();
  const selected = labels.resolve(value);
  const isFull = selected.length >= LabelValidation.maxPerModel;

  const handleToggle = (label: Label) => {
    const ids = selected.map((item) => item.id);
    onChange(
      ids.includes(label.id)
        ? ids.filter((id) => id !== label.id)
        : [...ids, label.id]
    );
  };

  return (
    <>
      <Grid $columns={columns}>
        {groups.map((definition) => {
          const options = labels.byGroup.get(definition.group) ?? [];
          return options.length > 0 ? (
            <GroupField
              key={definition.group}
              definition={definition}
              options={options}
              selected={selected}
              inherited={inherited}
              isFull={isFull}
              onToggle={handleToggle}
            />
          ) : null;
        })}
      </Grid>
      <Text type="tertiary" size="small" as="p" role="status">
        {isFull &&
          t("You can set up to {{ max }} labels.", {
            max: LabelValidation.maxPerModel,
          })}
      </Text>
    </>
  );
});

interface GroupFieldProps {
  definition: LabelGroupDefinition;
  options: Label[];
  selected: Label[];
  inherited: Map<string, string>;
  isFull: boolean;
  onToggle: (label: Label) => void;
}

const GroupField = observer(function GroupField_({
  definition,
  options,
  selected,
  inherited,
  isFull,
  onToggle,
}: GroupFieldProps) {
  const { t } = useTranslation();
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const labelId = React.useId();
  const optionsId = React.useId();
  const GroupIcon = definition.icon;

  const locked = options.filter((label) => inherited.has(label.id));
  const own = options.filter(
    (label) => selected.includes(label) && !inherited.has(label.id)
  );
  const available = options.filter((label) => !inherited.has(label.id));
  const shown = query ? matchLabels(available, query) : available;

  return (
    <div role="group" aria-labelledby={labelId}>
      <GroupName id={labelId}>
        <GroupIcon size={16} aria-hidden />
        {definition.name}
      </GroupName>
      <Box $open={open}>
        <Row>
          <Toggle
            type="button"
            aria-labelledby={labelId}
            aria-expanded={open}
            aria-controls={optionsId}
            onClick={() => setOpen(!open)}
          />
          {locked.map((label) => (
            <LockedToken key={label.id}>
              <PadlockIcon size={14} aria-hidden />
              <TokenName>{label.name}</TokenName>
              <Source>
                {t("from {{ source }}", { source: inherited.get(label.id) })}
              </Source>
            </LockedToken>
          ))}
          {own.map((label) => (
            <Token key={label.id}>
              <TokenName>{label.name}</TokenName>
              <RemoveButton
                type="button"
                aria-label={t("Remove {{ name }}", { name: label.name })}
                onClick={() => onToggle(label)}
              >
                <CloseIcon size={16} />
              </RemoveButton>
            </Token>
          ))}
          {locked.length + own.length === 0 && <Empty>{t("None")}</Empty>}
          <Disclosure size={20} aria-hidden $open={open} />
        </Row>
        {open && (
          <Options id={optionsId}>
            {available.length > FILTER_THRESHOLD && (
              <Input
                type="search"
                label={t("Filter")}
                labelHidden
                placeholder={`${t("Filter")}…`}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                margin="4px 0"
                autoFocus
              />
            )}
            {shown.map((label) => {
              const checked = selected.includes(label);
              return (
                <Choice key={label.id}>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={!checked && isFull}
                    onChange={() => onToggle(label)}
                  />
                  <TokenName>{label.name}</TokenName>
                </Choice>
              );
            })}
            {shown.length === 0 && <Empty>{t("No results")}</Empty>}
          </Options>
        )}
      </Box>
    </div>
  );
});

const Grid = styled.div<{ $columns?: boolean }>`
  display: grid;
  gap: 18px 14px;
  align-items: start;

  ${(props) =>
    props.$columns &&
    css`
      ${breakpoint("tablet")`
        grid-template-columns: repeat(2, minmax(0, 1fr));
      `}
    `}
`;

const GroupName = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 6px;
  font-weight: 500;

  svg {
    color: ${s("textTertiary")};
  }
`;

const Box = styled.div<{ $open: boolean }>`
  border: 1px solid
    ${(props) =>
      props.$open ? props.theme.inputBorderFocused : props.theme.inputBorder};
  border-radius: 6px;
  font-size: 14px;

  &:focus-within {
    border-color: ${s("inputBorderFocused")};
  }
`;

const Row = styled.div`
  position: relative;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-height: 40px;
  padding: 6px 36px 6px 10px;

  ${breakpoint("mobile", "tablet")`
    min-height: 44px;
  `}
`;

const Toggle = styled.button`
  position: absolute;
  inset: 0;
  border: 0;
  border-radius: 6px;
  background: none;
  cursor: var(--pointer);
`;

const Disclosure = styled(DisclosureIcon)<{ $open: boolean }>`
  position: absolute;
  inset-inline-end: 10px;
  color: ${s("textTertiary")};
  pointer-events: none;
  transform: ${(props) => (props.$open ? "rotate(180deg)" : "none")};
`;

const Token = styled.span`
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
  height: 26px;
  padding: 0 4px 0 8px;
  border-radius: 4px;
  background: ${s("buttonNeutralHoverBackground")};
  color: ${s("text")};
  font-size: 13px;
  font-weight: 500;
`;

const LockedToken = styled(Token)`
  padding: 0 8px;
  border: 1px dashed ${s("inputBorder")};
  background: none;
  color: ${s("textSecondary")};
  pointer-events: none;

  svg {
    flex-shrink: 0;
  }
`;

const TokenName = styled.span`
  min-width: 0;
  ${ellipsis()}
`;

const Source = styled(TokenName)`
  color: ${s("textTertiary")};
  font-weight: 400;
`;

const Empty = styled.span`
  color: ${s("textTertiary")};
  pointer-events: none;
`;

const RemoveButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 20px;
  height: 20px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: none;
  color: ${s("textTertiary")};
  cursor: var(--pointer);

  &:${hover}, &:focus-visible {
    color: ${s("text")};
  }
`;

const Options = styled.div`
  max-height: 260px;
  overflow-y: auto;
  padding: 4px 10px;
  border-top: 1px solid ${s("divider")};
`;

const Choice = styled.label`
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 32px;
  cursor: var(--pointer);

  input {
    flex-shrink: 0;
    width: 16px;
    height: 16px;
    margin: 0;
    accent-color: ${s("accent")};
  }

  &:has(:disabled) {
    color: ${s("textTertiary")};
    cursor: default;
  }

  ${breakpoint("mobile", "tablet")`
    min-height: 44px;
  `}
`;
