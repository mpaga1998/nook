import { describe, expect, it } from 'vitest';
import { fixItineraryStyle } from '../../api/lib/itineraryStyle.js';
import { checkArrivalDate, checkNoBannedVocab } from '../evals/rubric.js';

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
