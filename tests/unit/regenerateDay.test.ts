import { describe, it, expect } from 'vitest';
import { parseRegenerateDay, renderRegenerateDayBlock, REGENERATE_LIMITS } from '../../api/lib/regenerateDay';
import { computeMaxTokens, maxItineraryChars, tripDays } from '../../api/lib/itineraryBudget';

describe('parseRegenerateDay', () => {
  const ok = { day: 2, current: '## Day 2\n- x', otherPlaces: ['LX Factory'] };

  it('is null when the field is absent', () => {
    expect(parseRegenerateDay(undefined, 3)).toBeNull();
  });

  it('accepts a valid request and trims the wish', () => {
    expect(parseRegenerateDay({ ...ok, request: '  more food  ' }, 3)).toEqual({ ...ok, request: 'more food' });
  });

  it('keeps the towns on either side', () => {
    expect(parseRegenerateDay({ ...ok, startsIn: ' Rome ', endsIn: 5 }, 3)).toEqual({ ...ok, startsIn: 'Rome' });
    expect(renderRegenerateDayBlock({ ...ok, startsIn: 'Rome', endsIn: 'Florence' })).toMatch(/wakes up in Rome[^]*sleep in Florence/);
  });

  it('rejects bad day numbers and days past the trip', () => {
    for (const day of [0, 1.5, '2', -1]) {
      expect(parseRegenerateDay({ ...ok, day }, 3)).toHaveProperty('error');
    }
    expect(parseRegenerateDay({ ...ok, day: 4 }, 3)).toEqual({ error: 'This trip has only 3 days' });
  });

  it('requires the current day text', () => {
    expect(parseRegenerateDay({ ...ok, current: '  ' }, 3)).toHaveProperty('error');
  });

  it('caps sizes so the prompt cannot be stuffed', () => {
    const r = parseRegenerateDay(
      {
        day: 1,
        current: 'x'.repeat(10_000),
        otherPlaces: Array.from({ length: 500 }, (_, i) => `Place ${i} ${'y'.repeat(300)}`).concat([42 as unknown as string]),
        request: 'z'.repeat(1000),
      },
      3,
    );
    if (!r || 'error' in r) throw new Error('expected a request');
    expect(r.current).toHaveLength(REGENERATE_LIMITS.currentChars);
    expect(r.otherPlaces).toHaveLength(REGENERATE_LIMITS.otherPlaces);
    expect(r.otherPlaces[0]).toHaveLength(REGENERATE_LIMITS.placeChars);
    expect(r.request).toHaveLength(REGENERATE_LIMITS.requestChars);
  });
});

describe('renderRegenerateDayBlock', () => {
  it('asks for only that day and lists places to avoid', () => {
    const block = renderRegenerateDayBlock({ day: 2, current: '## Day 2\n- old', otherPlaces: ['A', 'B'], request: 'rainy day' });
    expect(block).toContain('REWRITE DAY 2 ONLY');
    expect(block).toContain('`day`: 2');
    expect(block).toContain('Do not use them again: A; B');
    expect(block).toContain('"rainy day"');
    expect(block).toContain('## Day 2\n- old');
  });
});

describe('itinerary budget', () => {
  const trip = (from: string, to: string) => ({ arrival: { date: from, location: 'X' }, departure: { date: to, location: 'X' } });

  it('counts calendar days', () => {
    expect(tripDays(trip('2027-05-01', '2027-05-03'))).toBe(3);
  });

  it('sizes tokens to the trip with a floor and a cap', () => {
    expect(computeMaxTokens(trip('2027-05-01', '2027-05-02'))).toBe(4000);
    expect(computeMaxTokens(trip('2027-05-01', '2027-05-03'))).toBe(5500);
    expect(computeMaxTokens(trip('2027-05-01', '2027-06-30'))).toBe(32000);
  });

  it('allows about 6,000-8,000 characters for 3 days', () => {
    expect(maxItineraryChars(3)).toBe(8000);
  });
});
