import { observer } from "mobx-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import styled, { css } from "styled-components";
import { ellipsis, hover, s } from "@shared/styles";
import { breakpoint } from "@shared/styles/breakpoint";
import { LabelGroup } from "@shared/types";
import { useLabelGroups } from "~/hooks/useLabelGroups";
import { useLabels } from "~/hooks/useLabels";
import type Document from "~/models/Document";
import type Label from "~/models/Label";
import { titleRepeatsLabel } from "~/utils/labels";
import { labelSearchPath } from "~/utils/routeHelpers";

const ICON_SIZE = 14;

const MAX_ON_PAGE = 4;

const MAX_IN_RESULT = 3;

interface Props {
  /** The document to show the labels of, own and inherited. */
  document: Document;
}

/**
 * The labels of a document as links to a search for each label, shown under the
 * page title.
 *
 * @param props the component props.
 * @returns the list of labels, or null when there is nothing to show.
 */
export const DocumentLabels = observer(function DocumentLabels_({
  document,
}: Props) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const labels = useVisibleLabels(document);
  const shown = expanded ? labels : labels.slice(0, MAX_ON_PAGE);
  const hiddenCount = labels.length - shown.length;

  if (labels.length === 0) {
    return null;
  }

  return (
    <PageList aria-label={t("Labels")}>
      {shown.map((label) => (
        <li key={label.id}>
          <LabelChip label={label} large />
        </li>
      ))}
      {hiddenCount > 0 && (
        <li>
          <MoreButton
            type="button"
            aria-label={t("Show all labels")}
            onClick={() => setExpanded(true)}
          >
            +{hiddenCount}
          </MoreButton>
        </li>
      )}
    </PageList>
  );
});

/**
 * The labels of a document in a search result. They are not links, because the
 * whole result already is one. Audience is left out to keep the row short.
 *
 * @param props the component props.
 * @returns the labels, or null when there is nothing to show.
 */
export const SearchResultLabels = observer(function SearchResultLabels_({
  document,
}: Props) {
  const labels = useVisibleLabels(document)
    .filter((label) => label.group !== LabelGroup.Audience)
    .slice(0, MAX_IN_RESULT);

  if (labels.length === 0) {
    return null;
  }

  return (
    <ResultList data-testid="search-result-labels">
      {labels.map((label) => (
        <LabelChip key={label.id} label={label} />
      ))}
    </ResultList>
  );
});

interface LabelChipProps {
  /** The label to show. */
  label: Label;
  /** Whether to show the larger chip, which links to a search for the label. */
  large?: boolean;
}

/**
 * The name of a label with the icon of its group.
 *
 * @param props the chip props.
 * @returns the chip.
 */
export const LabelChip = observer(function LabelChip_({
  label,
  large,
}: LabelChipProps) {
  const groups = useLabelGroups();
  const definition = groups.find(({ group }) => group === label.group);
  const GroupIcon = definition?.icon;
  const content = (
    <>
      {GroupIcon && <GroupIcon size={ICON_SIZE} aria-hidden />}
      <Name>{label.name}</Name>
    </>
  );
  const description = `${definition?.name}: ${label.name}`;

  if (large) {
    return (
      <ChipLink
        to={labelSearchPath(label)}
        aria-label={description}
        title={definition?.name}
      >
        {content}
      </ChipLink>
    );
  }

  return (
    <Chip role="img" aria-label={description} title={definition?.name}>
      {content}
    </Chip>
  );
});

function useVisibleLabels(document: Document): Label[] {
  useLabels();
  return document.effectiveLabels.filter(
    (label) => !titleRepeatsLabel(document.title, label.name)
  );
}

const chipStyles = css`
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 100%;
  padding: 0 8px;
  border: 1px solid ${s("buttonNeutralBorder")};
  border-radius: 6px;
  color: ${s("textSecondary")};
  font-weight: 500;
  white-space: nowrap;

  svg {
    flex-shrink: 0;
    color: ${s("textTertiary")};
  }
`;

const largeStyles = css`
  height: 26px;
  font-size: 13px;

  &:${hover}, &:focus-visible {
    color: ${s("text")};
    background: ${s("buttonNeutralHoverBackground")};
  }

  ${breakpoint("mobile", "tablet")`
    height: 32px;
  `}
`;

const Name = styled.span`
  min-width: 0;
  ${ellipsis()}
`;

const Chip = styled.span`
  ${chipStyles}
  height: 22px;
  font-size: 12px;
`;

const ChipLink = styled(Link)`
  ${chipStyles}
  ${largeStyles}
`;

const MoreButton = styled.button`
  ${chipStyles}
  ${largeStyles}
  background: none;
  font-family: inherit;
  cursor: var(--pointer);
`;

const PageList = styled.ul`
  position: relative;
  z-index: 1;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: -6px 0 22px;
  padding: 0;
  list-style: none;
  user-select: none;

  li {
    display: flex;
    max-width: 100%;
  }

  @media print {
    display: none;
  }
`;

const ResultList = styled.span`
  display: inline-flex;
  flex-wrap: wrap;
  gap: 6px;
  max-width: 100%;
  margin-inline-start: 4px;

  ${breakpoint("mobile", "tablet")`
    flex-basis: 100%;
    margin-inline-start: 0;
  `}
`;
