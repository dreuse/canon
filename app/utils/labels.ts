import { deburr } from "es-toolkit/compat";
import type { LabelGroup } from "@shared/types";
import type Label from "~/models/Label";

const MIN_QUERY_LENGTH = 2;

/**
 * Get the id of the search filter for a kind of label, also its URL key.
 *
 * @param group the kind of label.
 * @returns the filter id.
 */
export function labelFilterId(group: LabelGroup): string {
  return `${group}Label`;
}

/**
 * Whether a page title already says what a label says, word for word. Case,
 * accents and punctuation are ignored.
 *
 * @param title the title of the page.
 * @param name the name of the label.
 * @returns true if the title contains the label name.
 */
export function titleRepeatsLabel(title: string, name: string): boolean {
  const words = toWords(name);
  return !!words && ` ${toWords(title)} `.includes(` ${words} `);
}

/**
 * Find the labels that have a word starting with the search query.
 *
 * @param labels the labels to look through.
 * @param query the search query.
 * @returns the matching labels.
 */
export function matchLabels(labels: Label[], query?: string): Label[] {
  const words = toWords(query ?? "");
  if (words.length < MIN_QUERY_LENGTH) {
    return [];
  }
  return labels.filter((label) =>
    ` ${toWords(label.name)}`.includes(` ${words}`)
  );
}

function toWords(text: string): string {
  return deburr(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
