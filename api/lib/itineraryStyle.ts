/**
 * Cheap post-check on generated itinerary markdown.
 *
 * The system prompt already bans postcard vocabulary and asks for full month
 * names, but the model still slips occasionally (eval misses: "iconic" twice,
 * "Sep 10" instead of "September 10"). This pass fixes those slips on the way
 * out, so the user, the cache and the evals all see the corrected text.
 *
 * It runs on a token stream: `createItineraryStyleFilter()` holds back a short
 * tail so a word split across chunks is still caught, and never cuts inside a
 * markdown link, whose venue name and mapbox target are left untouched.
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

/**
 * Rewrite every match that starts before `limit`. Lookarounds see the whole
 * text, and a match that runs past `limit` is finished, so `consumed` can be
 * a little larger than `limit`.
 */
function rewrite(text: string, limit: number, fixes: string[]): { out: string; consumed: number } {
  const re = new RegExp(PATTERN.source, PATTERN.flags);
  let out = '';
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null && m.index < limit) {
    const rep = replacement(m[1], m[2], m[3], fixes);
    out += text.slice(last, m.index);
    if (rep && m[2]) out = fixArticle(out, rep);
    out += rep ?? m[0];
    last = m.index + m[0].length;
  }
  const consumed = Math.max(limit, last);
  return { out: out + text.slice(last, consumed), consumed };
}

/** Rewrite banned words and abbreviated month names in a complete text. */
export function fixItineraryStyle(text: string): StyleFixResult {
  const fixes: string[] = [];
  return { text: rewrite(text, text.length, fixes).out, fixes };
}

/** Longest thing that has to be fully present before it can be rewritten. */
const HOLD_BACK = 24;

/**
 * Stream-safe wrapper around fixItineraryStyle. Feed each delta to `push`
 * and forward what it returns; call `flush` once at the end for the rest.
 */
export function createItineraryStyleFilter() {
  let pending = '';
  const fixes: string[] = [];

  function safeCut(text: string): number {
    const limit = text.length - HOLD_BACK;
    if (limit <= 0) return 0;
    // Cut on whitespace so no word or phrase straddles the cut.
    let cut = -1;
    for (let i = limit; i > 0; i--) {
      if (/\s/.test(text[i])) {
        cut = i;
        break;
      }
    }
    if (cut <= 0) return 0;
    // Keep "a"/"an" and a day number with the next word, so the article
    // ("an amazing") and the day-before-month form ("10 Sep") still match.
    const sticky = text.slice(0, cut).match(/(?:^|\s)(an?|\d{1,2}(?:st|nd|rd|th)?)$/i);
    if (sticky) cut -= sticky[1].length;
    // Never cut inside a markdown link that is still open on this line.
    const lineStart = text.lastIndexOf('\n', cut - 1) + 1;
    const line = text.slice(lineStart, cut);
    let open = line.lastIndexOf('[');
    while (open >= 0) {
      const rest = text.slice(lineStart + open);
      const link = rest.match(new RegExp(`^${LINK}`));
      if (!link || lineStart + open + link[0].length > cut) return lineStart + open;
      open = open === 0 ? -1 : line.lastIndexOf('[', open - 1);
    }
    return cut;
  }

  return {
    push(delta: string): string {
      pending += delta;
      const cut = safeCut(pending);
      if (cut === 0) return '';
      const { out, consumed } = rewrite(pending, cut, fixes);
      pending = pending.slice(consumed);
      return out;
    },
    flush(): string {
      const { out } = rewrite(pending, pending.length, fixes);
      pending = '';
      return out;
    },
    get fixes(): readonly string[] {
      return fixes;
    },
  };
}
