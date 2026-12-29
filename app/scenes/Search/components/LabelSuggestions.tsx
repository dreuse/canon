import { observer } from "mobx-react";
import { DisclosureIcon } from "outline-icons";
import { useTranslation } from "react-i18next";
import styled from "styled-components";
import { hover, s } from "@shared/styles";
import { LabelChip } from "~/components/LabelChips";
import { useLabelGroups } from "~/hooks/useLabelGroups";
import type Label from "~/models/Label";

interface Props {
  /** The labels that match the search query. */
  labels: Label[];
  /** Callback when the user picks a label to filter by. */
  onSelect: (label: Label) => void;
}

/**
 * Offers to filter by labels whose name matches the search query, because label
 * names are not part of the text that search looks through.
 *
 * @param props the component props.
 * @returns one button for each label.
 */
export const LabelSuggestions = observer(function LabelSuggestions_({
  labels,
  onSelect,
}: Props) {
  const { t } = useTranslation();
  const groups = useLabelGroups();

  return (
    <>
      {labels.map((label) => (
        <Suggestion
          key={label.id}
          type="button"
          onClick={() => onSelect(label)}
        >
          {t("Filter by {{ group }}", {
            group: groups
              .find(({ group }) => group === label.group)
              ?.name.toLowerCase(),
          })}
          <LabelChip label={label} />
          <Arrow size={20} aria-hidden />
        </Suggestion>
      ))}
    </>
  );
});

const Suggestion = styled.button`
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 44px;
  margin-top: 14px;
  padding: 0 12px;
  border: 1px solid ${s("buttonNeutralBorder")};
  border-radius: 8px;
  background: ${s("listItemHoverBackground")};
  color: ${s("text")};
  font: inherit;
  font-size: 14px;
  text-align: start;
  cursor: var(--pointer);

  & + & {
    margin-top: 6px;
  }

  &:${hover}, &:focus-visible {
    background: ${s("buttonNeutralHoverBackground")};
  }
`;

const Arrow = styled(DisclosureIcon)`
  margin-inline-start: auto;
  color: ${s("textTertiary")};
  transform: rotate(-90deg);

  [dir="rtl"] & {
    transform: rotate(90deg);
  }
`;
