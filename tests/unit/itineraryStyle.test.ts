import { describe, expect, it } from 'vitest';
import { createItineraryStyleFilter, fixItineraryStyle } from '../../api/lib/itineraryStyle.js';
import { checkArrivalDate, checkNoBannedVocab } from '../evals/rubric.js';

function streamThrough(text: string, chunkSize: number): string {
  const filter = createItineraryStyleFilter();
  let out = '';
  for (let i = 0; i < text.length; i += chunkSize) out += filter.push(text.slice(i, i + chunkSize));
  return out + filter.flush();
}

const SAMPLE = [
  '## Day 1 — Thursday, Sep 10',
  'Start at the iconic Colosseum, a must-see, then an AMAZING gelato.',
  'Amazingly quiet: [Bar Iconic](mapbox:Bar%20Iconic|Rome) stays as named.',
  '- 🌟 Don\'t-miss: a breathtaking sunset — truly unforgettable, and world famous.',
  'Depart Sept. 13th from Roma Termini. Arrive 10 Sep, leave 13 Oct.',
  'We mar nothing in dec prose. Must see it.',
].join('\n');

describe('fixItineraryStyle', () => {
  it('rewrites banned words and keeps case', () => {
    const { text, fixes } = fixItineraryStyle(SAMPLE);
    expect(text).toContain('the classic Colosseum, a worthwhile, then a GREAT gelato');
    expect(text).toContain('Remarkably quiet');
    expect(text).toContain('a striking sunset — truly memorable, and well-known.');
    expect(text).toContain('Worthwhile it.');
    expect(fixes.length).toBeGreaterThanOrEqual(8);
  });

  it('leaves markdown links untouched', () => {
    expect(fixItineraryStyle(SAMPLE).text).toContain('[Bar Iconic](mapbox:Bar%20Iconic|Rome)');
  });

  it('expands abbreviated months next to a day number only', () => {
    const { text } = fixItineraryStyle(SAMPLE);
    expect(text).toContain('## Day 1 — Thursday, September 10');
    expect(text).toContain('Depart September 13th');
    expect(text).toContain('Arrive 10 September, leave 13 October.');
    expect(text).toContain('We mar nothing in dec prose.');
  });

  it('makes the eval checks that missed pass', () => {
    const { text } = fixItineraryStyle(SAMPLE.replace('[Bar Iconic](mapbox:Bar%20Iconic|Rome)', 'a bar'));
    expect(checkNoBannedVocab(text).pass).toBe(true);
    expect(checkArrivalDate(text, '2026-09-10').pass).toBe(true);
  });

  it('is a no-op on clean text', () => {
    const clean = '## Day 2 — Friday, September 11\n- 09:00 [Mercato](mapbox:Mercato|Rome)';
    expect(fixItineraryStyle(clean)).toEqual({ text: clean, fixes: [] });
  });
});

describe('createItineraryStyleFilter', () => {
  it.each([1, 2, 3, 5, 7, 13, 50])('gives the same result as the batch fix with %i-char chunks', (size) => {
    expect(streamThrough(SAMPLE, size)).toBe(fixItineraryStyle(SAMPLE).text);
  });

  it('records the fixes it made', () => {
    const filter = createItineraryStyleFilter();
    filter.push('An iconic ');
    filter.push('spot on Sep 10.');
    filter.flush();
    expect(filter.fixes).toEqual(['iconic', 'Sep']);
  });

  it('streams text out before the end once enough has arrived', () => {
    const filter = createItineraryStyleFilter();
    const first = filter.push('A long opening line that is plenty of characters to release early. ');
    expect(first.length).toBeGreaterThan(0);
  });
});
