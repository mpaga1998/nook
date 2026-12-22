/**
 * Cheap post-check on generated itinerary markdown.
 *
 * The system prompt already bans postcard vocabulary and asks for full month
 * names, but the model still slips occasionally (eval misses: "iconic" twice,
 * "Sep 10" instead of "September 10"). This pass fixes those slips on the way
 * out, so the user, the cache and the evals all see the corrected text. Venue
 * names are never passed through it.
 */

/** Words the prompt bans. Kept in sync with tests/evals/rubric.ts. */
export const BANNED_VOCAB = [
  'iconic',
  'must-see',
  'must see',
  'world-famous',
  'world famous',
  'amazing',
  'unforgettable',
  'breathtaking',
] as const;

const REPLACEMENTS: Record<string, string> = {
  iconic: 'classic',
  iconically: 'classically',
  'must-see': 'worthwhile',
  'must see': 'worthwhile',
  'must-sees': 'highlights',
  'must sees': 'highlights',
  'world-famous': 'well-known',
  'world famous': 'well-known',
  amazing: 'great',
  amazingly: 'remarkably',
  unforgettable: 'memorable',
  unforgettably: 'memorably',
  breathtaking: 'striking',
  breathtakingly: 'strikingly',
};

const MONTHS: Record<string, string> = {
  jan: 'January',
  feb: 'February',
  mar: 'March',
  apr: 'April',
  jun: 'June',
  jul: 'July',
  aug: 'August',
  sep: 'September',
  sept: 'September',
  oct: 'October',
  nov: 'November',
  dec: 'December',
};

// A markdown link is matched first and kept verbatim, so venue names and
// mapbox targets are never rewritten.
const LINK = String.raw`\[[^\]\n]*\]\([^)\n]*\)`;
const VOCAB = String.raw`\b(?:iconic(?:ally)?|must[- ]sees?|world[- ]famous|amazing(?:ly)?|unforgettabl(?:e|y)|breathtaking(?:ly)?)\b`;
const MONTH = String.raw`\b(?:Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\b`;
// "Sep 10", "Sep. 10th" -> month before day; "10 Sep" -> day before month.
// Only the first form eats the abbreviation dot: in "13 Oct." it ends a sentence.
const MONTH_BEFORE_DAY = String.raw`${MONTH}\.?(?=\s+\d{1,2}(?:st|nd|rd|th)?\b)`;
const DAY_BEFORE_MONTH = String.raw`(?<=\b\d{1,2}(?:st|nd|rd|th)?\s+)${MONTH}`;

const PATTERN = new RegExp(
  `(${LINK})|(${VOCAB})|(${MONTH_BEFORE_DAY}|${DAY_BEFORE_MONTH})`,
  'gi',
);

function matchCase(source: string, replacement: string): string {
  if (source === source.toUpperCase() && source.length > 1) return replacement.toUpperCase();
  if (source[0] === source[0].toUpperCase()) {
    return replacement[0].toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

export interface StyleFixResult {
  text: string;
  /** What was rewritten, e.g. ["iconic", "Sep"], for logging. */
  fixes: string[];
}

function replacement(
  link: string | undefined,
  vocab: string | undefined,
  month: string | undefined,
  fixes: string[],
): string | null {
  if (link) return null;
  if (vocab) {
    const replacement = REPLACEMENTS[vocab.toLowerCase()];
    if (!replacement) return null;
    fixes.push(vocab);
    return matchCase(vocab, replacement);
  }
  if (month) {
    // Capitalised abbreviations only: "mar" or "dec" in prose are words.
    if (month[0] !== month[0].toUpperCase()) return null;
    const full = MONTHS[month.replace('.', '').toLowerCase()];
    if (!full) return null;
    fixes.push(month);
    return full;
  }
  return null;
}

/** "an amazing" -> "a great": fix a/an right before a rewritten word. */
function fixArticle(before: string, next: string): string {
  const m = before.match(/\b(an?)(\s+)$/i);
  if (!m) return before;
  const wantAn = /^[aeiou]/i.test(next);
  const article = wantAn ? 'an' : 'a';
  const cased = m[1][0] === m[1][0].toUpperCase() ? article[0].toUpperCase() + article.slice(1) : article;
  return before.slice(0, before.length - m[0].length) + cased + m[2];
}

/** Rewrite banned words and abbreviated month names. */
export function fixItineraryStyle(text: string): StyleFixResult {
  const fixes: string[] = [];
  let out = '';
  let last = 0;
  for (const m of text.matchAll(PATTERN)) {
    const rep = replacement(m[1], m[2], m[3], fixes);
    out += text.slice(last, m.index);
    if (rep && m[2]) out = fixArticle(out, rep);
    out += rep ?? m[0];
    last = m.index + m[0].length;
  }
  return { text: out + text.slice(last), fixes };
}
