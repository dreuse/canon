import { observer } from "mobx-react";
import { EditIcon, PlusIcon, TrashIcon } from "outline-icons";
import * as React from "react";
import { Trans, useTranslation } from "react-i18next";
import { toast } from "sonner";
import styled from "styled-components";
import { hover, s } from "@shared/styles";
import { breakpoint } from "@shared/styles/breakpoint";
import { errToString } from "@shared/utils/error";
import { LabelValidation } from "@shared/validations";
import Button from "~/components/Button";
import ConfirmationDialog from "~/components/ConfirmationDialog";
import { VoLabelIcon } from "~/components/Icons/VobysIcons";
import Input from "~/components/Input";
import NudeButton from "~/components/NudeButton";
import Scene from "~/components/Scene";
import Text from "~/components/Text";
import {
  useLabelGroups,
  type LabelGroupDefinition,
} from "~/hooks/useLabelGroups";
import { useLabels } from "~/hooks/useLabels";
import useStores from "~/hooks/useStores";
import type Label from "~/models/Label";
import { SettingsTitle } from "./components/SettingsTitle";

function Labels() {
  const { t } = useTranslation();
  const labels = useLabels();
  const groups = useLabelGroups();

  return (
    <Scene title={t("Labels")} icon={<VoLabelIcon size={24} />}>
      <SettingsTitle title={t("Labels")}>
        {t(
          "Labels appear under page titles and as search filters. Only admins can change this list."
        )}
      </SettingsTitle>
      <Grid>
        {groups.map((definition) => (
          <GroupCard
            key={definition.group}
            definition={definition}
            labels={labels.byGroup.get(definition.group) ?? []}
          />
        ))}
      </Grid>
    </Scene>
  );
}

interface GroupCardProps {
  definition: LabelGroupDefinition;
  labels: Label[];
}

const GroupCard = observer(function GroupCard_({
  definition,
  labels: items,
}: GroupCardProps) {
  const { labels } = useStores();
  const titleId = React.useId();
  const [isAdding, setIsAdding] = React.useState(false);
  const GroupIcon = definition.icon;

  const handleCreate = async (name: string) => {
    await labels.create({ name, group: definition.group });
    setIsAdding(false);
  };

  return (
    <Card aria-labelledby={titleId}>
      <CardHeader>
        <GroupIcon size={18} aria-hidden />
        <div>
          <CardTitle id={titleId}>{definition.name}</CardTitle>
          <Text type="tertiary" size="small">
            {definition.description}
          </Text>
        </div>
      </CardHeader>
      <List>
        {items.map((label) => (
          <LabelRow key={label.id} label={label} />
        ))}
      </List>
      {isAdding ? (
        <Row as="div">
          <NameForm
            accessibleName={definition.addText}
            onSubmit={handleCreate}
            onCancel={() => setIsAdding(false)}
          />
        </Row>
      ) : (
        <AddButton type="button" onClick={() => setIsAdding(true)}>
          <PlusIcon size={18} aria-hidden />
          {definition.addText}
        </AddButton>
      )}
    </Card>
  );
});

const LabelRow = observer(function LabelRow_({ label }: { label: Label }) {
  const { t } = useTranslation();
  const { dialogs } = useStores();
  const [isEditing, setIsEditing] = React.useState(false);

  const handleRename = async (name: string) => {
    await label.save({ name });
    setIsEditing(false);
  };

  const handleDelete = () => {
    dialogs.openModal({
      title: t("Delete label"),
      content: (
        <ConfirmationDialog
          onSubmit={() => label.delete()}
          submitText={t("I’m sure – Delete")}
          savingText={`${t("Deleting")}…`}
          danger
        >
          <Trans
            defaults="Are you sure you want to delete the <em>{{labelName}}</em> label? It will be removed from every page and collection that uses it."
            values={{ labelName: label.name }}
            components={{ em: <strong /> }}
          />
        </ConfirmationDialog>
      ),
    });
  };

  if (isEditing) {
    return (
      <Row>
        <NameForm
          accessibleName={t("Rename {{ name }}", { name: label.name })}
          defaultValue={label.name}
          onSubmit={handleRename}
          onCancel={() => setIsEditing(false)}
        />
      </Row>
    );
  }

  return (
    <Row>
      <Name>{label.name}</Name>
      <RowButton
        aria-label={t("Rename {{ name }}", { name: label.name })}
        onClick={() => setIsEditing(true)}
      >
        <EditIcon size={18} />
      </RowButton>
      <RowButton
        aria-label={t("Delete {{ name }}", { name: label.name })}
        onClick={handleDelete}
      >
        <TrashIcon size={18} />
      </RowButton>
    </Row>
  );
});

interface NameFormProps {
  accessibleName: string;
  defaultValue?: string;
  onSubmit: (name: string) => Promise<void>;
  onCancel: () => void;
}

function NameForm({
  accessibleName,
  defaultValue = "",
  onSubmit,
  onCancel,
}: NameFormProps) {
  const { t } = useTranslation();
  const [name, setName] = React.useState(defaultValue);
  const [isSaving, setIsSaving] = React.useState(false);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setIsSaving(true);
    try {
      await onSubmit(name.trim());
    } catch (err) {
      toast.error(errToString(err));
      setIsSaving(false);
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      onCancel();
    }
  };

  return (
    <Form onSubmit={handleSubmit} onKeyDown={handleKeyDown}>
      <Input
        type="text"
        label={accessibleName}
        labelHidden
        value={name}
        onChange={(event) => setName(event.target.value)}
        maxLength={LabelValidation.maxNameLength}
        margin={0}
        autoFocus
        flex
      />
      <Button type="button" onClick={onCancel} neutral>
        {t("Cancel")}
      </Button>
      <Button type="submit" disabled={isSaving || !name.trim()}>
        {t("Save")}
      </Button>
    </Form>
  );
}

const Grid = styled.div`
  display: grid;
  gap: 20px;
  align-items: start;
  margin-top: 24px;

  ${breakpoint("desktop")`
    grid-template-columns: repeat(2, minmax(0, 1fr));
  `}
`;

const Card = styled.section`
  overflow: hidden;
  border: 1px solid ${s("inputBorder")};
  border-radius: 8px;
`;

const CardHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  border-bottom: 1px solid ${s("divider")};
  background: ${s("sidebarBackground")};

  svg {
    flex-shrink: 0;
    color: ${s("textTertiary")};
  }
`;

const CardTitle = styled.h2`
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  line-height: 20px;
`;

const List = styled.ul`
  margin: 0;
  padding: 0;
  list-style: none;
`;

const Row = styled.li`
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 44px;
  padding: 6px 10px 6px 14px;
  border-bottom: 1px solid ${s("divider")};
`;

const Name = styled.span`
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
`;

const RowButton = styled(NudeButton)`
  width: 28px;
  height: 28px;
  color: ${s("textTertiary")};

  &:${hover}, &:focus-visible {
    color: ${s("text")};
  }

  ${breakpoint("mobile", "tablet")`
    width: 44px;
    height: 44px;
  `}
`;

const Form = styled.form`
  display: flex;
  flex: 1;
  align-items: center;
  gap: 8px;
  min-width: 0;
  margin-inline: -6px;
`;

const AddButton = styled.button`
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-height: 44px;
  padding: 0 12px;
  border: 0;
  background: none;
  color: ${s("textSecondary")};
  font: inherit;
  font-weight: 500;
  cursor: var(--pointer);

  &:${hover}, &:focus-visible {
    color: ${s("text")};
    background: ${s("listItemHoverBackground")};
  }
`;

export default observer(Labels);
