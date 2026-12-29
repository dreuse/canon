import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { EditIcon, SearchIcon } from "outline-icons";
import { ActionSeparator, createAction, createRootMenuAction } from "~/actions";
import {
  restoreDocument,
  unsubscribeDocument,
  subscribeDocument,
  restoreDocumentToCollection,
  starDocument,
  unstarDocument,
  editDocument,
  editDocumentLabels,
  shareDocument,
  createNewDocument,
  createNewDocumentInAlphabeticalCollection,
  importDocument,
  createTemplateFromDocument,
  duplicateDocument,
  publishDocument,
  unpublishDocument,
  archiveDocument,
  moveDocument,
  applyTemplateActionFactory,
  pinDocument,
  openDocumentComments,
  openDocumentHistory,
  openDocumentInsights,
  openDocumentInDesktop,
  openDocumentInSplit,
  exportDocument,
  copyDocument,
  presentDocument,
  searchInDocument,
  deleteDocument,
  leaveDocument,
  permanentlyDeleteDocument,
  toggleDocumentStats,
} from "~/actions/definitions/documents";
import { renameActionFactory } from "~/actions/definitions/common";
import { ActiveDocumentSection } from "~/actions/sections";
import useMobile from "./useMobile";
import type Template from "~/models/Template";
import { useTemplateMenuActions } from "./useTemplateMenuActions";

type Props = {
  /** Document ID for which the actions are generated */
  documentId: string;
  /** Whether the document is currently being viewed */
  isViewing?: boolean;
  /** Invoked when the "Find and replace" menu item is clicked */
  onFindAndReplace?: () => void;
  /** Invoked when the "Rename" menu item is clicked */
  onRename?: () => void;
  /** Invoked when the "Edit…" menu item is clicked, replacing document editing */
  onEdit?: () => void;
  /** Callback when a template is selected to apply its content to the document */
  onSelectTemplate?: (template: Template) => void;
};

export function useDocumentMenuAction({
  documentId,
  isViewing = false,
  onFindAndReplace,
  onRename,
  onEdit,
  onSelectTemplate,
}: Props) {
  const { t } = useTranslation();
  const isMobile = useMobile();

  const templateMenuActions = useTemplateMenuActions({
    documentId,
    onSelectTemplate,
  });

  return useCallback(
    () =>
      createRootMenuAction([
        restoreDocument,
        restoreDocumentToCollection,
        starDocument,
        unstarDocument,
        subscribeDocument,
        unsubscribeDocument,
        createAction({
          name: `${t("Find and replace")}…`,
          section: ActiveDocumentSection,
          icon: <SearchIcon />,
          visible: !!onFindAndReplace && isMobile,
          perform: () => onFindAndReplace?.(),
        }),
        ActionSeparator,
        onEdit
          ? createAction({
              name: `${t("Edit")}…`,
              analyticsName: "Edit document entry",
              section: ActiveDocumentSection,
              icon: <EditIcon />,
              visible: ({ stores }) =>
                !!stores.policies.abilities(documentId).update,
              perform: () => onEdit(),
            })
          : editDocument,
        renameActionFactory({
          section: ActiveDocumentSection,
          modelId: documentId,
          onRename,
        }),
        editDocumentLabels,
        shareDocument,
        createTemplateFromDocument,
        duplicateDocument,
        publishDocument,
        unpublishDocument,
        archiveDocument,
        moveDocument,
        applyTemplateActionFactory({ actions: templateMenuActions }),
        importDocument,
        createNewDocument,
        createNewDocumentInAlphabeticalCollection,
        pinDocument,
        ActionSeparator,
        openDocumentComments,
        openDocumentHistory,
        openDocumentInsights,
        ...(isViewing ? [toggleDocumentStats] : []),
        openDocumentInSplit,
        openDocumentInDesktop,
        presentDocument,
        exportDocument,
        copyDocument,
        searchInDocument,
        ActionSeparator,
        deleteDocument,
        permanentlyDeleteDocument,
        leaveDocument,
      ]),
    [
      t,
      isMobile,
      isViewing,
      templateMenuActions,
      documentId,
      onFindAndReplace,
      onRename,
      onEdit,
    ]
  );
}
