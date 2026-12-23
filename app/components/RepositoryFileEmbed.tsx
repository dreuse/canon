import { Suspense, useCallback, useMemo } from "react";
import type { CSSProperties } from "react";
import styled from "styled-components";
import { fileMarkdown, parseLineRange } from "@shared/editor/lib/code";
import { richExtensions } from "@shared/editor/nodes";
import { s } from "@shared/styles";
import { toError } from "@shared/utils/error";
import Editor from "~/components/Editor";
import useRequest from "~/hooks/useRequest";
import { client } from "~/utils/ApiClient";

interface RepositoryFile {
  path: string;
  language: string;
  content: string;
  url: string;
}

interface Props {
  /** The link to the file or repository. */
  href: string;
  /** The API path that returns the file for the link. */
  endpoint: string;
  /** The size of the embed. */
  style?: CSSProperties;
}

/**
 * Renders the current content of a file in a code repository, or the README of
 * the repository.
 *
 * @param props the link and the endpoint that resolves it.
 * @returns the rendered file.
 */
export function RepositoryFileEmbed({ href, endpoint, style }: Props) {
  const fetchFile = useCallback(
    async () =>
      (
        await client.post<{ data: RepositoryFile }>(endpoint, {
          url: href,
        })
      ).data,
    [endpoint, href]
  );
  const { data: file, error } = useRequest(fetchFile, true);
  const markdown = useMemo(
    () => file && fileMarkdown(file, parseLineRange(new URL(href).hash)),
    [file, href]
  );

  return (
    <Container style={style}>
      <Header>
        <a href={file?.url ?? href} target="_blank" rel="noopener noreferrer">
          {file?.path ?? href}
        </a>
        {error ? <ErrorText>{toError(error).message}</ErrorText> : null}
      </Header>
      {markdown ? (
        <Body>
          <Suspense fallback={null}>
            <Editor
              extensions={richExtensions}
              defaultValue={markdown}
              embedsDisabled
              readOnly
            />
          </Suspense>
        </Body>
      ) : null}
    </Container>
  );
}

const Container = styled.div`
  border: 1px solid ${s("divider")};
  border-radius: 8px;
  line-height: normal;
  white-space: normal;
  user-select: text;
  overflow: hidden;
  display: flex;
  flex-direction: column;
`;

const Header = styled.div`
  flex-shrink: 0;
  display: flex;
  gap: 8px;
  padding: 8px 12px;
  font-size: 13px;
  border-bottom: 1px solid ${s("divider")};
  color: ${s("textSecondary")};
`;

const ErrorText = styled.span`
  color: ${s("danger")};
`;

const SCROLLBAR_SIZE = 6;

const Body = styled.div`
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 0 12px;
  scrollbar-width: thin;
  scrollbar-color: ${s("scrollbarThumb")} transparent;

  &::-webkit-scrollbar {
    width: ${SCROLLBAR_SIZE}px;
    height: ${SCROLLBAR_SIZE}px;
  }

  &::-webkit-scrollbar-thumb {
    background: ${s("scrollbarThumb")};
    border-radius: ${SCROLLBAR_SIZE}px;
  }

  &::-webkit-scrollbar-track {
    background: transparent;
  }
`;
