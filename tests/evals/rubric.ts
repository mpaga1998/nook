/**
 * Rubric — scoring functions for AI-generated itinerary output.
 *
 * Each check returns { pass: boolean; detail?: string }.
 * All checks are pure functions over (output: string, caseConfig: EvalCase).
 */

import type { EvalCase } from './cases.js';
import { BANNED_VOCAB } from '../../api/lib/itineraryStyle.js';
import { maxItineraryChars, MAX_CHARS_PER_DAY, tripDays } from '../../api/lib/itineraryBudget.js';
import { splitItinerary, venueNames } from '../../src/features/itinerary/itinerarySections.js';

export interface CheckResult {
  name: string;
  pass: boolean;
  detail?: string;
}

// ---------------------------------------------------------------------------
// Individual checks
// ---------------------------------------------------------------------------

/** At least MIN_LINKS named venue links in mapbox:// format */
const MIN_MAPBOX_LINKS = 5;
export function checkMapboxLinks(output: string): CheckResult {
  const matches = output.match(/\[.+?\]\(mapbox:[^)]+\)/g) ?? [];
  const pass = matches.length >= MIN_MAPBOX_LINKS;
  return {
    name: 'hasMapboxLinks',
    pass,
    detail: pass ? `${matches.length} links found` : `Only ${matches.length} found (need ≥${MIN_MAPBOX_LINKS})`,
  };
}

/** None of the banned "postcard" words appear in the output */
export function checkNoBannedVocab(output: string): CheckResult {
  const lower = output.toLowerCase();
  const found = BANNED_VOCAB.filter((w) => lower.includes(w));
  return {
    name: 'noBannedVocab',
    pass: found.length === 0,
    detail: found.length > 0 ? `Found: ${found.join(', ')}` : undefined,
  };
}

/** At least one expected currency appears in the output */
export function checkCurrency(output: string, expected: string[]): CheckResult {
  const found = expected.filter((c) => output.includes(c));
  return {
    name: 'hasCorrectCurrency',
    pass: found.length > 0,
    detail: found.length > 0
      ? `Found: ${found.join(', ')}`
      : `None of [${expected.join(', ')}] found`,
  };
}

/** Forbidden strings don't appear (cross-contamination: no Milan / € for non-EU) */
export function checkNoForbiddenStrings(output: string, forbidden: string[]): CheckResult {
  const found = forbidden.filter((s) => output.includes(s));
  return {
    name: 'noForbiddenStrings',
    pass: found.length === 0,
    detail: found.length > 0 ? `Found: ${found.join(', ')}` : undefined,
  };
}

/** Output is long enough to be a real itinerary */
const MIN_LENGTH = 800;
export function checkMinLength(output: string): CheckResult {
  const pass = output.length >= MIN_LENGTH;
  return {
    name: 'minLength',
    pass,
    detail: `${output.length} chars (need ≥${MIN_LENGTH})`,
  };
}

/** Arrival date appears somewhere in the output */
export function checkArrivalDate(output: string, date: string): CheckResult {
  // Accept YYYY-MM-DD or localised equivalents like "10 September" / "September 10"
  const [, month, day] = date.split('-');
  const monthNames = ['January','February','March','April','May','June',
                      'July','August','September','October','November','December'];
  const monthName = monthNames[parseInt(month, 10) - 1];
  const dayNum = parseInt(day, 10).toString();

  const hasIso  = output.includes(date);
  const hasLong = output.includes(monthName) && output.includes(dayNum);
  const pass    = hasIso || hasLong;

  return {
    name: 'hasArrivalDate',
    pass,
    detail: pass ? `Date found` : `"${date}" (or "${dayNum} ${monthName}") not found`,
  };
}

/** At least one expected city name appears in a mapbox link */
export function checkExpectedCities(output: string, cities: string[]): CheckResult {
  const linksBlock = output.match(/\(mapbox:[^)]+\)/g)?.join(' ') ?? '';
  const found = cities.filter(
    (c) => output.includes(c) || linksBlock.toLowerCase().includes(c.toLowerCase()),
  );
  return {
    name: 'hasExpectedCities',
    pass: found.length > 0,
    detail: found.length > 0
      ? `Found: ${found.join(', ')}`
      : `None of [${cities.join(', ')}] found in output`,
  };
}

/** Short enough to read on a phone: the prompt's LENGTH BUDGET. */
export function checkLengthBudget(output: string, days: number): CheckResult {
  const max = maxItineraryChars(days);
  const perDay = Math.round(output.length / days);
  return {
    name: 'withinLengthBudget',
    pass: output.length <= max,
    detail: `${output.length} chars, ~${perDay}/day (max ${max})`,
  };
}

/** One `## Day N` section per day, in order, then Smart tips — the preview folds on these. */
export function checkDaySections(output: string, days: number): CheckResult {
  const { sections } = splitItinerary(output);
  const dayNums = sections.map((s) => s.day).filter((d): d is number => d !== null);
  const expected = Array.from({ length: days }, (_, i) => i + 1);
  const inOrder = dayNums.length === days && dayNums.every((d, i) => d === expected[i]);
  const hasTips = sections.some((s) => /smart tips/i.test(s.heading));
  return {
    name: 'hasDaySections',
    pass: inOrder && hasTips,
    detail: `days [${dayNums.join(', ')}] of ${days}${hasTips ? ', Smart tips' : ', no Smart tips'}`,
  };
}

/** A rewritten day: one `## Day N` section, short, linked, new places, clean words. */
export function scoreRegeneratedDay(output: string, day: number, previous: string): CheckResult[] {
  const { intro, sections } = splitItinerary(output);
  const single = sections.length === 1 && sections[0].day === day && intro.trim() === '';
  const links = venueNames(output);
  const before = new Set(venueNames(previous));
  const fresh = links.filter((n) => !before.has(n)).length;
  const lower = output.toLowerCase();
  const banned = BANNED_VOCAB.filter((w) => lower.includes(w));
  return [
    {
      name: 'regen:singleDay',
      pass: single,
      detail: `${sections.length} section(s): ${sections.map((s) => s.heading).join(' | ')}${intro.trim() ? ' + text before the header' : ''}`,
    },
    {
      name: 'regen:length',
      pass: output.length <= MAX_CHARS_PER_DAY + 400,
      detail: `${output.length} chars`,
    },
    {
      name: 'regen:newPlaces',
      pass: links.length >= 3 && fresh >= Math.ceil(links.length / 2),
      detail: `${fresh} of ${links.length} places are new`,
    },
    {
      name: 'regen:noBannedVocab',
      pass: banned.length === 0,
      detail: banned.length ? `Found: ${banned.join(', ')}` : undefined,
    },
  ];
}

// ---------------------------------------------------------------------------
// Aggregate scorer
// ---------------------------------------------------------------------------

export function scoreOutput(output: string, evalCase: EvalCase): CheckResult[] {
  const results: CheckResult[] = [
    checkMapboxLinks(output),
    checkNoBannedVocab(output),
    checkCurrency(output, evalCase.expectedCurrencies),
    checkMinLength(output),
    checkArrivalDate(output, evalCase.input.arrival.date),
    checkExpectedCities(output, evalCase.expectedCities),
    checkLengthBudget(output, tripDays(evalCase.input)),
    checkDaySections(output, tripDays(evalCase.input)),
  ];

  if (evalCase.forbiddenStrings?.length) {
    results.push(checkNoForbiddenStrings(output, evalCase.forbiddenStrings));
  }

  return results;
}
