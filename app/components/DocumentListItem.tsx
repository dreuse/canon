import { observer } from "mobx-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { mergeRefs } from "react-merge-refs";
import { Link, useHistory } from "react-router-dom";
import { CheckmarkIcon, EditIcon } from "outline-icons";
import styled, { css, useTheme } from "styled-components";
import { breakpoint } from "@shared/styles/breakpoint";
import EventBoundary from "@shared/components/EventBoundary";
import Icon from "@shared/components/Icon";
import { s, hover } from "@shared/styles";
import { ProsemirrorDataHelper } from "@shared/utils/ProsemirrorDataHelper";
import { isTouchDevice } from "@shared/utils/browser";
import type Document from "~/models/Document";
import Badge from "~/components/Badge";
import { useModelSelection } from "~/components/ModelSelectionContext";
import DocumentMeta from "~/components/DocumentMeta";
import Flex from "~/components/Flex";
import Highlight from "~/components/Highlight";
import NudeButton from "~/components/NudeButton";
import StarButton, { AnimatedStar } from "~/components/Star";
import Time from "~/components/Time";
import Tooltip from "~/components/Tooltip";
import useBoolean from "~/hooks/useBoolean";
import useCurrentUser from "~/hooks/useCurrentUser";
import useMobile from "~/hooks/useMobile";
import usePolicy from "~/hooks/usePolicy";
import { useLocationSidebarContext } from "~/hooks/useLocationSidebarContext";
import DocumentMenu from "~/menus/DocumentMenu";
import { documentEditPath, documentPath } from "~/utils/routeHelpers";
import {
  queryIsInTitle,
  titleHighlight,
  trimSearchContext,
} from "~/utils/searchContext";
import { determineSidebarContext } from "./Sidebar/components/SidebarContext";
import { useDragDocument } from "./Sidebar/hooks/useDragAndDrop";
import { ActionContextProvider } from "~/hooks/useActionContext";
import { useDocumentMenuAction } from "~/hooks/useDocumentMenuAction";
import { ContextMenu } from "./Menu/ContextMenu";
import { useDocumentActiveModels } from "~/hooks/useDocumentActiveModels";
import { useRovingTabIndex } from "~/hooks/useRovingTabIndex";
import useClickIntent from "~/hooks/useClickIntent";
import { preloadEditor } from "~/routes/scenes";
import { DocumentIcon } from "~/components/Icons/DocumentIcon";
import { SearchResultContent } from "~/scenes/Search/components/SearchResultContent";

type Props = {
  document: Document;
  highlight?: string | undefined;
  context?: string | undefined;
  showParentDocuments?: boolean;
  showCollection?: boolean;
  showPublished?: boolean;
  showDraft?: boolean;
  showPath?: boolean;
  searchResult?: boolean;
  ref?: React.RefObject<HTMLAnchorElement | null>;
};

const SEARCH_RESULT_REGEX = /<b\b[^>]*>(.*?)<\/b>/gi;

const SUMMARY_BLOCKS = 3;

const SEARCH_RESULT_INSET = 12;

const SEARCH_RESULT_PADDING = `14px ${SEARCH_RESULT_INSET}px`;

const SEARCH_RESULT_SELECT_OFFSET = 30;

const SEARCH_RESULT_RADIUS = 10;

function replaceResultMarks(tag: string) {
  // don't use SEARCH_RESULT_REGEX directly here as it causes an infinite loop
  return tag.replace(new RegExp(SEARCH_RESULT_REGEX.source), "$1");
}

function DocumentListItem(props: Props) {
  const { t } = useTranslation();
  const user = useCurrentUser();
  const theme = useTheme();
  const history = useHistory();
  const locationSidebarContext = useLocationSidebarContext();
  const [menuOpen, handleMenuOpen, handleMenuClose] = useBoolean();
  const [isInteractive, setIsInteractive] = React.useState(isTouchDevice);
  const isMobile = useMobile();
  const selection = useModelSelection();
  const iconRef = React.useRef<HTMLDivElement>(null);
  const restoreFocus = React.useRef(false);

  let itemRef: React.RefObject<HTMLAnchorElement | null> =
    React.useRef<HTMLAnchorElement>(null);
  if (props.ref) {
    itemRef = props.ref;
  }

  const { focused, ...rovingTabIndex } = useRovingTabIndex(itemRef, false);
  const { handleMouseEnter, handleMouseLeave } = useClickIntent(preloadEditor);

  const {
    document,
    showParentDocuments,
    showCollection,
    showPublished,
    showDraft = true,
    showPath,
    searchResult,
    highlight,
    context,
    ref: _ref,
    ...rest
  } = props;
  const matchedInTitle = queryIsInTitle(document.title, highlight);
  const canStar = !document.isArchived;

  const excerpt =
    context === undefined
      ? ProsemirrorDataHelper.toPlainText(document.getSummary(SUMMARY_BLOCKS))
      : "";
  const trimmedContext = context ? trimSearchContext(context) : context;

  // Multi-select is only offered for documents the user can update.
  const can = usePolicy(document.id);
  const selectable = !!selection && !!can.update && !(searchResult && isMobile);
  const isSelected = selection?.isSelected(document.id) ?? false;
  const isSelecting =
    selectable && ((selection?.isActive ?? false) || isSelected);

  const inSelectArea = (event: React.MouseEvent) =>
    selectable && !!iconRef.current?.contains(event.target as Node);

  // Handled on the link so preventDefault reliably suppresses navigation.
  const handleLinkClick = (event: React.MouseEvent) => {
    if (selection && inSelectArea(event)) {
      event.preventDefault();
      if (event.shiftKey) {
        selection.selectRange(document.id);
      } else {
        selection.toggle(document.id);
      }
      return;
    }
    rovingTabIndex.onClick?.(event);
  };

  const handleEditClick = () => {
    history.push(documentEditPath(document));
  };

  // Suppress the browser's text selection when shift-clicking to select a range.
  const handleLinkMouseDown = (event: React.MouseEvent) => {
    if (event.shiftKey && inSelectArea(event)) {
      event.preventDefault();
    }
  };

  const activeModels = useDocumentActiveModels(document);

  const sidebarContext = determineSidebarContext({
    document,
    user,
    currentContext: locationSidebarContext,
  });

  const contextMenuAction = useDocumentMenuAction({ documentId: document.id });

  const [{ isDragging }, draggableRef] = useDragDocument(
    document.asNavigationNode,
    0,
    document,
    false
  );

  const mergedRef = React.useMemo(
    () =>
      mergeRefs<HTMLAnchorElement>([
        itemRef,
        draggableRef,
      ] as React.Ref<HTMLAnchorElement>[]),
    [itemRef, draggableRef]
  );

  React.useLayoutEffect(() => {
    if (isInteractive && restoreFocus.current) {
      itemRef.current?.focus();
      restoreFocus.current = false;
    }
  }, [isInteractive]);

  // Remounting the link during a tap makes iOS treat the tap as a hover.
  const handlePointerEnter = (event: React.PointerEvent<HTMLAnchorElement>) => {
    if (event.pointerType === "mouse") {
      setIsInteractive(true);
    }
  };

  const handleFocusCapture = (event: React.FocusEvent<HTMLAnchorElement>) => {
    if (!isInteractive && event.target === event.currentTarget) {
      restoreFocus.current = true;
      setIsInteractive(true);
    }
  };

  const titleBadges = (
    <>
      {document.isBadgedNew && document.createdBy?.id !== user.id && (
        <Badge yellow>{t("New")}</Badge>
      )}
      {document.isDraft &&
        showDraft &&
        (isInteractive ? (
          <Tooltip content={t("Only visible to you")}>
            <Badge>{t("Draft")}</Badge>
          </Tooltip>
        ) : (
          <Badge>{t("Draft")}</Badge>
        ))}
    </>
  );

  const searchSnippet =
    !matchedInTitle && trimmedContext ? (
      <Highlight
        text={trimmedContext}
        highlight={highlight ? SEARCH_RESULT_REGEX : undefined}
        processResult={replaceResultMarks}
      />
    ) : (
      excerpt
    );

  const link = (
    <DocumentLink
      ref={mergedRef}
      dir={document.dir}
      $isStarred={document.isStarred}
      $isDragging={isDragging}
      $menuOpen={menuOpen}
      $selectable={selectable}
      $compact={showPath}
      $searchResult={searchResult}
      to={{
        pathname: documentPath(document),
        search: highlight ? `?q=${encodeURIComponent(highlight)}` : undefined,
        state: {
          title: document.displayTitle,
          sidebarContext,
        },
      }}
      {...rest}
      {...rovingTabIndex}
      onClick={handleLinkClick}
      onMouseDown={handleLinkMouseDown}
      onPointerEnter={handlePointerEnter}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onFocusCapture={handleFocusCapture}
    >
      <Flex gap={4} auto>
        <IconWrapper ref={iconRef} $searchResult={searchResult}>
          {selectable && (
            <SelectButton
              role="checkbox"
              aria-checked={isSelected}
              aria-label={t("Select")}
              $checked={isSelected}
              $visible={isSelecting}
              tabIndex={-1}
            >
              {isSelected && <CheckmarkIcon size={16} />}
            </SelectButton>
          )}
          {!searchResult && (
            <DocumentIconWrapper $dimmed={isSelecting}>
              {document.icon ? (
                <Icon
                  value={document.icon}
                  color={document.color ?? undefined}
                  initial={document.initial}
                />
              ) : (
                <DocumentIcon
                  empty={document.isEmpty}
                  color={theme.textSecondary}
                />
              )}
            </DocumentIconWrapper>
          )}
        </IconWrapper>
        <Content>
          {searchResult ? (
            <SearchResultContent
              document={document}
              highlight={highlight}
              snippet={searchSnippet}
              titleBadges={titleBadges}
            />
          ) : (
            <>
              <Heading dir={document.dir}>
                <Title
                  text={document.displayTitle}
                  highlight={titleHighlight(highlight)}
                  dir={document.dir}
                />
                {titleBadges}
                {showPath && (
                  <ItemTime>
                    <Time
                      dateTime={
                        document.deletedAt ??
                        document.archivedAt ??
                        document.updatedAt
                      }
                      shorten
                    />
                  </ItemTime>
                )}
              </Heading>

              {!matchedInTitle && !!trimmedContext && (
                <ResultContext
                  text={trimmedContext}
                  highlight={highlight ? SEARCH_RESULT_REGEX : undefined}
                  processResult={replaceResultMarks}
                />
              )}
              {excerpt && <Excerpt>{excerpt}</Excerpt>}
              <DocumentMeta
                document={document}
                showCollection={showCollection}
                showPublished={showPublished}
                showParentDocuments={showParentDocuments}
                showPath={showPath}
                showLastViewed={!showPath}
              />
            </>
          )}
        </Content>
      </Flex>
      {!(searchResult && isMobile) && (
        <Actions>
          {canStar && !isMobile && (
            <StarButton document={document} tooltipDisabled={!isInteractive} />
          )}
          {isInteractive && can.update && (
            <NudeButton
              aria-label={t("Edit")}
              tooltip={{ content: t("Edit"), delayDuration: 500 }}
              onClick={handleEditClick}
            >
              <EditIcon size={18} />
            </NudeButton>
          )}
          {isInteractive && (
            <DocumentMenu
              document={document}
              onOpen={handleMenuOpen}
              onClose={handleMenuClose}
            />
          )}
        </Actions>
      )}
    </DocumentLink>
  );

  return (
    <ActionContextProvider value={{ activeModels }}>
      {isInteractive ? (
        <ContextMenu
          action={contextMenuAction}
          ariaLabel={t("Document options")}
          onOpen={handleMenuOpen}
          onClose={handleMenuClose}
        >
          {link}
        </ContextMenu>
      ) : (
        link
      )}
    </ActionContextProvider>
  );
}

const IconWrapper = styled.div<{ $searchResult?: boolean }>`
  position: relative;
  flex-shrink: 0;
  display: flex;
  align-items: flex-start;
  justify-content: flex-start;
  width: 24px;
  /* Hug the icon rather than stretching to the height of the item, so that only
  clicks landing on the icon itself begin a selection – the remainder of the
  item navigates. */
  align-self: flex-start;

  ${(props) =>
    props.$searchResult &&
    css`
      position: absolute;
      top: 14px;
      inset-inline-start: ${SEARCH_RESULT_INSET}px;
      width: auto;

      ${breakpoint("tablet")`
        inset-inline-start: -${SEARCH_RESULT_SELECT_OFFSET}px;
      `}
    `}
`;

const DocumentIconWrapper = styled.span<{ $dimmed: boolean }>`
  display: flex;
  transition: opacity 100ms ease;
  opacity: ${(props) => (props.$dimmed ? 0 : 1)};
`;

const SelectButton = styled(NudeButton)<{
  $checked: boolean;
  $visible: boolean;
}>`
  position: absolute;
  top: 3px;
  left: 3px;
  width: 18px;
  height: 18px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 4px;
  border: 2px solid ${s("inputBorder")};
  color: ${(props) => props.theme.accentText};
  opacity: ${(props) => (props.$visible ? 1 : 0)};
  transition:
    opacity 100ms ease,
    background 100ms ease,
    border-color 100ms ease;

  ${(props) =>
    props.$checked &&
    css`
      background: ${props.theme.accent};
      border-color: ${props.theme.accent};
    `}
`;

const Content = styled.div`
  flex-grow: 1;
  flex-shrink: 1;
  min-width: 0;
`;

const Excerpt = styled.p`
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  margin: 3px 0 0;
  font-size: 13.5px;
  line-height: 1.5;
  color: ${s("textTertiary")};

  ${breakpoint("tablet")`
    -webkit-line-clamp: 1;
  `}
`;

const Actions = styled(EventBoundary)`
  display: flex;
  align-items: center;
  align-self: flex-start;
  gap: 2px;
  margin: 8px;
  flex-shrink: 0;
  flex-grow: 0;
  color: ${s("textSecondary")};

  ${NudeButton} {
    width: 28px;
    height: 28px;
    border-radius: 6px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  ${NudeButton}:${hover},
  ${NudeButton}[aria-expanded= "true"] {
    background: ${s("sidebarControlHoverBackground")};
  }

  @media (hover: none) {
    ${NudeButton} {
      width: 44px;
      height: 44px;
    }
  }
`;

const DocumentLink = styled(Link)<{
  $isStarred?: boolean;
  $isDragging?: boolean;
  $menuOpen?: boolean;
  $selectable?: boolean;
  $compact?: boolean;
  $searchResult?: boolean;
}>`
  display: flex;
  align-items: flex-start;
  margin: 0;
  padding: ${(props) => (props.$compact ? "8px" : "15px 8px")};
  border-radius: 0;
  border-bottom: 1px solid ${s("divider")};
  max-height: 50vh;
  width: calc(100vw - 8px);
  cursor: var(--pointer);
  transition: opacity 250ms ease;
  opacity: ${(props) => (props.$isDragging ? 0.1 : 1)};

  &:last-child {
    border-bottom: 0;
  }

  &:focus-visible {
    outline: none;
  }

  ${breakpoint("tablet")`
    width: auto;
  `};

  ${(props) =>
    props.$compact &&
    css`
      ${Actions} {
        margin: 2px 8px;
      }
    `}

  ${(props) =>
    props.$searchResult &&
    css`
      position: relative;
      width: auto;
      max-height: none;
      margin-inline: -${SEARCH_RESULT_INSET}px;
      padding: ${SEARCH_RESULT_PADDING};
      border-bottom: 0;
      border-radius: ${SEARCH_RESULT_RADIUS}px;

      ${Actions} {
        position: absolute;
        top: 8px;
        inset-inline-end: 8px;
        margin: 0;
      }
    `}

  ${Actions} > * {
    opacity: 0;
    transition: opacity 100ms ease;
  }

  ${(props) =>
    props.$isStarred &&
    css`
      ${Actions} > *:has(${AnimatedStar}) {
        opacity: 1;
      }
    `}

  @media (hover: none) {
    ${Actions} > * {
      opacity: 1;
    }
  }

  &:${hover},
  &:active,
  &:focus,
  &:focus-within {
    background: ${s("listItemHoverBackground")};

    ${Actions} > * {
      opacity: 1;
    }
  }

  /* Revealing the checkbox is a hover affordance only – on touch devices the
  equivalent states (active, focus) are triggered by tapping the item to
  navigate, which makes an item appear selected when it is not. There, the
  checkbox appears once a selection is underway. */
  @media (hover: hover) {
    &:hover,
    &:focus,
    &:focus-within {
      ${(props) =>
        props.$selectable &&
        css`
          ${SelectButton} {
            opacity: 1;
          }

          ${DocumentIconWrapper} {
            opacity: 0;
          }
        `}
    }
  }

  ${(props) =>
    props.$menuOpen &&
    css`
      background: ${s("listItemHoverBackground")};

      ${Actions} > * {
        opacity: 1;
      }
    `}
`;

const Heading = styled.span<{ rtl?: boolean }>`
  display: flex;
  justify-content: ${(props) => (props.rtl ? "flex-end" : "flex-start")};
  align-items: center;
  margin-top: 0;
  margin-bottom: 0.1em;
  white-space: nowrap;
  color: ${s("text")};
  font-family: ${s("fontFamily")};
  font-weight: 500;
  font-size: 15px;
  line-height: 1.35;
  gap: 4px;
`;

const Title = styled(Highlight)`
  max-width: 90%;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
`;

const ItemTime = styled.span`
  margin-inline-start: auto;
  padding-inline-start: 12px;
  flex-shrink: 0;
  color: ${s("textTertiary")};
  font-size: 13px;
  font-weight: 400;
`;

const ResultContext = styled(Highlight)`
  display: block;
  color: ${s("textSecondary")};
  font-size: 14px;
  line-height: 1.45;
  margin: 0 0 2px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

export default observer(DocumentListItem);
