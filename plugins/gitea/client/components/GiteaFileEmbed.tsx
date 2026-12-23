import type { EmbedProps } from "@shared/editor/embeds";
import { RepositoryFileEmbed } from "~/components/RepositoryFileEmbed";

/**
 * Renders the current content of a file on a Forgejo or Gitea instance, or the
 * README of a repository.
 *
 * @param props the embed props.
 * @returns the rendered file.
 */
export function GiteaFileEmbed({ attrs, style }: EmbedProps) {
  return (
    <RepositoryFileEmbed
      href={attrs.href}
      endpoint="/gitea.content"
      style={style}
    />
  );
}
