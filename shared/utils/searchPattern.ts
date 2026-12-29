import { escapeRegExp } from "es-toolkit/compat";

const COMBINING_MARKS = /\p{M}/gu;

const ACCENTED_FORMS: Record<string, string> = {
  a: "[aáàâãä]",
  e: "[eéèêë]",
  i: "[iíìîï]",
  o: "[oóòôõö]",
  u: "[uúùûü]",
  c: "[cç]",
  n: "[nñ]",
};

const WORD_ENDINGS: [ending: RegExp, forms: string[]][] = [
  [/(?:ao|oes|aes)$/, ["oes", "aes", "ao"]],
  [/(?:al|ais)$/, ["ais", "al"]],
  [/(?:el|eis)$/, ["eis", "el"]],
  [/(?:ol|ois)$/, ["ois", "ol"]],
  [/(?:ul|uis)$/, ["uis", "ul"]],
  [/(?:em|ens)$/, ["ens", "em"]],
];

const MIN_STEM_LENGTH = 2;

const MIN_PLURAL_LENGTH = 5;

/**
 * Builds the source of a regular expression that finds a search query in text
 * the way the search index does, ignoring accents and Portuguese plurals.
 *
 * @param query the text the user searched for.
 * @return the expression source, without capture groups.
 */
export function searchPattern(query: string): string {
  return query
    .toLowerCase()
    .normalize("NFD")
    .replace(COMBINING_MARKS, "")
    .trim()
    .split(/\s+/)
    .map(wordPattern)
    .join("\\s+");
}

function wordPattern(word: string): string {
  for (const [ending, forms] of WORD_ENDINGS) {
    const stem = word.replace(ending, "");
    if (stem !== word && stem.length >= MIN_STEM_LENGTH) {
      return `${accentPattern(stem)}(?:${forms.map(accentPattern).join("|")})`;
    }
  }

  if (word.length >= MIN_PLURAL_LENGTH && /[^s]s$/.test(word)) {
    return `${accentPattern(word.replace(/e?s$/, ""))}e?s?`;
  }

  return accentPattern(word);
}

function accentPattern(text: string): string {
  return escapeRegExp(text).replace(
    /[aeioucn]/g,
    (letter) => ACCENTED_FORMS[letter]
  );
}
