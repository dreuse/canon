import { observer } from "mobx-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { errToString } from "@shared/utils/error";
import Button from "~/components/Button";
import { LabelsField } from "~/components/LabelsField";
import Text from "~/components/Text";
import { HStack } from "~/components/primitives/HStack";
import { useLabels } from "~/hooks/useLabels";
import type Document from "~/models/Document";

interface Props {
  /** The document to set labels on. */
  document: Document;
  /** Callback when the dialog should close. */
  onRequestClose: () => void;
}

/**
 * A form that sets the labels of a document. Labels that the document inherits
 * are shown, but cannot be changed here.
 *
 * @param props the dialog props.
 * @returns the form.
 */
export const DocumentLabelsDialog = observer(function DocumentLabelsDialog_({
  document,
  onRequestClose,
}: Props) {
  const { t } = useTranslation();
  const labels = useLabels();
  const [value, setValue] = React.useState(() => document.labelIds);
  const [isSaving, setIsSaving] = React.useState(false);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setIsSaving(true);
    try {
      await document.save({
        labelIds: labels.resolve(value).map((label) => label.id),
      });
      onRequestClose();
    } catch (err) {
      toast.error(errToString(err));
    } finally {
      setIsSaving(false);
    }
  };

  if (labels.orderedData.length === 0) {
    return (
      <Text as="p" type="secondary">
        {labels.isLoaded
          ? t("An admin has not created any labels yet.")
          : `${t("Loading")}…`}
      </Text>
    );
  }

  return (
    <form onSubmit={handleSubmit}>
      <LabelsField
        value={value}
        onChange={setValue}
        inherited={document.inheritedLabels}
      />
      <HStack justify="flex-end">
        <Button type="button" onClick={onRequestClose} neutral>
          {t("Cancel")}
        </Button>
        <Button type="submit" disabled={isSaving}>
          {isSaving ? `${t("Saving")}…` : t("Save")}
        </Button>
      </HStack>
    </form>
  );
});
