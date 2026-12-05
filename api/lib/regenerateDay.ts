/**
 * "Regenerate this day" for the itinerary planner.
 *
 * The client sends the trip input again plus a `regenerateDay` block: which
 * day to rewrite, the current text of that day, the places used on the other
 * days (so the new day doesn't repeat them) and an optional short request
 * ("more food", "rainy day"). The server streams back only the new
 * `## Day N` section, which the client swaps into the itinerary.
 */

export interface RegenerateDayRequest {
  /** 1-based day number, matching the `## Day N` header. */
  day: number;
  /** Current markdown of that day, header included. */
  current: string;
  /** Names of places used on the other days. */
  otherPlaces: string[];
  /** Optional traveler wish for the new version of the day. */
  request?: string;
}

export const REGENERATE_LIMITS = {
  maxDay: 60,
  currentChars: 6000,
  otherPlaces: 120,
  placeChars: 120,
  requestChars: 200,
} as const;

/** Output budget for one day; a day is about 1,800 characters. */
export const REGENERATE_MAX_TOKENS = 1800;

/**
 * Validate the untrusted `regenerateDay` body field. Returns the cleaned
 * request, `null` when the field is absent, or an error message.
 */
export function parseRegenerateDay(
  raw: unknown,
  tripDays: number,
): RegenerateDayRequest | null | { error: string } {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'object') return { error: 'regenerateDay must be an object' };
  const r = raw as Record<string, unknown>;

  const day = r.day;
  if (typeof day !== 'number' || !Number.isInteger(day) || day < 1 || day > REGENERATE_LIMITS.maxDay) {
    return { error: 'regenerateDay.day must be a whole number from 1' };
  }
  if (day > tripDays) return { error: `This trip has only ${tripDays} days` };

  if (typeof r.current !== 'string' || !r.current.trim()) {
    return { error: 'regenerateDay.current is required' };
  }
  const current = r.current.slice(0, REGENERATE_LIMITS.currentChars);

  const otherPlaces = Array.isArray(r.otherPlaces)
    ? r.otherPlaces
        .filter((p): p is string => typeof p === 'string')
        .map((p) => p.trim().slice(0, REGENERATE_LIMITS.placeChars))
        .filter(Boolean)
        .slice(0, REGENERATE_LIMITS.otherPlaces)
    : [];

  let request: string | undefined;
  if (r.request !== undefined) {
    if (typeof r.request !== 'string') return { error: 'regenerateDay.request must be text' };
    request = r.request.trim().slice(0, REGENERATE_LIMITS.requestChars) || undefined;
  }

  return { day, current, otherPlaces, request };
}

/** Block appended to the normal user prompt when only one day is rewritten. */
export function renderRegenerateDayBlock(req: RegenerateDayRequest): string {
  const lines = [
    '',
    `**🔁 REWRITE DAY ${req.day} ONLY — THIS OVERRIDES THE MISSION ABOVE:**`,
    `- Output ONLY the new Day ${req.day}: start with its \`## Day ${req.day} — …\` header (same date as the current version) and end with that day's cost table.`,
    '- No title, no summary, no other days, no Smart tips, nothing after the table.',
    '- Follow every other rule: LENGTH BUDGET, venue links, 2 meal options per line, budget tier, banned words.',
    '- Make it clearly different from the current version: swap most of the places, keep the same arrival or departure logistics if this is a travel day.',
  ];
  if (req.otherPlaces.length > 0) {
    lines.push(`- These places are already on other days. Do not use them again: ${req.otherPlaces.join('; ')}`);
  }
  if (req.request) {
    lines.push(`- The traveler asked for this day: "${req.request}"`);
  }
  lines.push('', 'Current version of the day (replace it):', '"""', req.current, '"""');
  return lines.join('\n');
}
