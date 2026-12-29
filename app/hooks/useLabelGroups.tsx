import { useMemo } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { LabelGroup } from "@shared/types";
import {
  VoBuildingIcon,
  VoDocumentIcon,
  VoLabelIcon,
  VoMembersIcon,
} from "~/components/Icons/VobysIcons";

/** How a kind of label is presented. */
export interface LabelGroupDefinition {
  /** The kind of label. */
  group: LabelGroup;
  /** The name of the group. */
  name: string;
  /** What the labels in the group say about a page. */
  description: string;
  /** Text of the button that adds a label to the group. */
  addText: string;
  /** Icon that stands for the group. */
  icon: typeof VoLabelIcon;
}

/**
 * Hook that returns the label groups in display order.
 *
 * @returns the label groups.
 */
export function useLabelGroups(): LabelGroupDefinition[] {
  const { t } = useTranslation();
  return useMemo(() => labelGroups(t), [t]);
}

/**
 * Get the label groups in display order.
 *
 * @param t the translation function.
 * @returns the label groups.
 */
export function labelGroups(t: TFunction): LabelGroupDefinition[] {
  return [
    {
      group: LabelGroup.Client,
      name: t("Client"),
      description: t("Who the page is about"),
      addText: t("Add client"),
      icon: VoBuildingIcon,
    },
    {
      group: LabelGroup.Type,
      name: t("Document type"),
      description: t("What kind of page it is"),
      addText: t("Add document type"),
      icon: VoDocumentIcon,
    },
    {
      group: LabelGroup.Topic,
      name: t("Topic"),
      description: t("Technology or subject"),
      addText: t("Add topic"),
      icon: VoLabelIcon,
    },
    {
      group: LabelGroup.Audience,
      name: t("Audience"),
      description: t("Who should read it"),
      addText: t("Add audience"),
      icon: VoMembersIcon,
    },
  ];
}
