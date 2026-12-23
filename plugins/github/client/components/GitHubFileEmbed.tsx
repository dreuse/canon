import type { EmbedProps } from "@shared/editor/embeds";
import { RepositoryFileEmbed } from "~/components/RepositoryFileEmbed";

/**
 * Renders the current content of a GitHub repository file, or the README of
 * a repository.
 *
 * @param props the embed props.
 * @returns the rendered file.
 */
export function GitHubFileEmbed({ attrs, style }: EmbedProps) {
  return (
    <RepositoryFileEmbed
      href={attrs.href}
      endpoint="/github.content"
      style={style}
    />
  );
}
