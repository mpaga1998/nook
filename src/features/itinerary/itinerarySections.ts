/**
 * Split planner markdown into its `##` sections so the preview can show each
 * day as a collapsible block and swap a single regenerated day back in.
 *
 * The prompt asks for: a `#` title and a short summary (the intro), one
 * `## Day N — …` section per day, then `## Smart tips`.
 */

export interface ItinerarySection {
  /** Heading text without the leading `## `. */
  heading: string;
  /** Markdown under the heading, up to the next `##` heading. */
  body: string;
  /** Day number from a `## Day N` heading; null for other sections. */
  day: number | null;
}

export interface SplitItinerary {
  intro: string;
  sections: ItinerarySection[];
}

const H2 = /^##(?!#)\s*(.*)$/;
const DAY = /^(?:[^\p{L}\p{N}]*\s*)?Day\s+(\d{1,2})\b/iu;

export function dayNumber(heading: string): number | null {
  const m = heading.match(DAY);
  return m ? Number(m[1]) : null;
}

export function splitItinerary(markdown: string): SplitItinerary {
  const lines = markdown.split('\n');
  const intro: string[] = [];
  const sections: ItinerarySection[] = [];
  let inFence = false;
  for (const line of lines) {
    if (/^\s*```/.test(line)) inFence = !inFence;
    const m = !inFence ? line.match(H2) : null;
    if (m) {
      const heading = m[1].trim();
      sections.push({ heading, body: '', day: dayNumber(heading) });
      continue;
    }
    const current = sections[sections.length - 1];
    if (current) current.body += (current.body ? '\n' : '') + line;
    else intro.push(line);
  }
  for (const s of sections) s.body = s.body.replace(/^\n+|\s+$/g, '');
  return { intro: intro.join('\n').trim(), sections };
}

function sectionMarkdown(s: ItinerarySection): string {
  return `## ${s.heading}\n\n${s.body}`.trimEnd();
}

export function joinItinerary({ intro, sections }: SplitItinerary): string {
  return [intro, ...sections.map(sectionMarkdown)].filter(Boolean).join('\n\n') + '\n';
}

/** The `## Day N` section as markdown, header included, or null. */
export function daySection(markdown: string, day: number): string | null {
  const s = splitItinerary(markdown).sections.find((x) => x.day === day);
  return s ? sectionMarkdown(s) : null;
}

/**
 * Keep only the `## Day N` section from a model reply. Anything before the
 * header (a stray preamble) or after the next `##` (a stray Smart tips) is
 * dropped. While the reply is still streaming and has no header yet, returns
 * an empty string.
 */
export function cleanDayReply(reply: string, day: number): string {
  const { sections } = splitItinerary(reply);
  const s = sections.find((x) => x.day === day) ?? sections.find((x) => x.day !== null);
  if (!s) return '';
  return sectionMarkdown({ ...s, day });
}

/** Swap the `## Day N` section for `replacement` (a full section with header). */
export function replaceDay(markdown: string, day: number, replacement: string): string {
  const split = splitItinerary(markdown);
  const idx = split.sections.findIndex((x) => x.day === day);
  if (idx === -1 || !replacement.trim()) return markdown;
  const next = splitItinerary(replacement).sections[0];
  if (!next) return markdown;
  split.sections[idx] = { ...next, day };
  return joinItinerary(split);
}

/** Display names of every venue link (`[Name](mapbox:…)`), optionally skipping one day. */
export function venueNames(markdown: string, exceptDay?: number): string[] {
  const split = splitItinerary(markdown);
  const parts = [split.intro, ...split.sections.filter((s) => s.day !== exceptDay).map((s) => s.body)];
  const names = new Set<string>();
  for (const part of parts) {
    for (const m of part.matchAll(/\[([^\]\n]+)\]\(mapbox:[^)\n]*\)/g)) names.add(m[1].trim());
  }
  return [...names];
}
