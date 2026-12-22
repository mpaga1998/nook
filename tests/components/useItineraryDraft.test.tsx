// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

const planTrip = vi.fn();
vi.mock('../../src/features/itinerary/itineraryApi', () => ({
  planTrip: (...a: unknown[]) => planTrip(...a),
}));
const track = vi.fn();
vi.mock('../../src/lib/analytics', () => ({ track: (...a: unknown[]) => track(...a) }));

import { useItineraryDraft } from '../../src/features/itinerary/hooks/useItineraryDraft';
import type { ItineraryInput } from '../../src/features/itinerary/types';
import { planEvents, type StopItem, type TripDay, type TripEvent, type TripPlan } from '../../api/lib/tripPlan';

const INPUT: ItineraryInput = {
  arrival: { date: '2027-05-01', location: 'Lisbon' },
  departure: { date: '2027-05-02', location: 'Lisbon' },
};
const stop = (name: string, dontMiss?: boolean): StopItem => ({ type: 'stop', time: '10:00', name, town: 'Lisbon', kind: 'sight', why: 'quiet', dontMiss });
const day = (n: number, ...items: StopItem[]): TripDay => ({ day: n, date: `2027-05-0${n}`, title: '', items });
const PLAN: TripPlan = { version: 1, title: 'Trip', summary: '', currency: 'EUR', days: [day(1, stop('A', true)), day(2, stop('B'))], tips: ['tip'] };
const sends = (events: TripEvent[]) => async (_input: unknown, onEvent: (e: TripEvent) => void) => events.filter((e) => e.type !== 'end').forEach(onEvent);

async function generated() {
  planTrip.mockImplementationOnce(sends(planEvents(PLAN)));
  const hook = renderHook(() => useItineraryDraft());
  await act(() => hook.result.current.generate(INPUT));
  return hook;
}

beforeEach(() => {
  planTrip.mockReset();
  track.mockReset();
});

describe('useItineraryDraft.generate', () => {
  it('builds the trip from its pieces, as data and as text', async () => {
    const { result } = await generated();
    expect(result.current.step).toBe('result');
    expect(result.current.plan).toEqual(PLAN);
    expect(result.current.markdown).toContain('## Day 2 — Sunday, May 2');
    expect(result.current.markdown).toContain('## Smart tips');
  });

  it('goes back to the form when the planner fails', async () => {
    planTrip.mockRejectedValueOnce(new Error('No credits'));
    const { result } = renderHook(() => useItineraryDraft());
    await act(() => result.current.generate(INPUT));
    expect(result.current).toMatchObject({ step: 'form', error: 'No credits' });
  });
});

describe('useItineraryDraft.regenerateDay', () => {
  it('swaps in the new day and sends the current day and other places', async () => {
    const { result } = await generated();
    planTrip.mockImplementationOnce(sends([{ type: 'day', day: day(2, stop('C', true)) }]));
    let ok = false;
    await act(async () => { ok = await result.current.regenerateDay(2, 'more food'); });

    expect(ok).toBe(true);
    expect(planTrip).toHaveBeenLastCalledWith(INPUT, expect.any(Function), {
      day: 2, current: expect.stringContaining('[B](mapbox:B|Lisbon)'), otherPlaces: ['A'], request: 'more food',
    });
    expect(result.current.markdown).toContain('[C](mapbox:C|Lisbon)');
    expect(result.current.markdown).not.toContain('[B]');
    expect(result.current.markdown.match(/Don't-miss/g)).toHaveLength(1);
    expect(result.current.regeneratingDay).toBeNull();
    expect(track).toHaveBeenCalledWith('itinerary_day_regenerated', { day: 2, withRequest: true });
  });

  it.each([
    ['fails', () => planTrip.mockRejectedValueOnce(new Error('Rate limit reached')), /Rate limit/],
    ['sends no day', () => planTrip.mockImplementationOnce(sends([])), /did not send a new day/],
  ])('keeps the old day when the rewrite %s', async (_, reply, message) => {
    const { result } = await generated();
    reply();
    let ok = true;
    await act(async () => { ok = await result.current.regenerateDay(1); });
    expect(ok).toBe(false);
    expect(result.current.plan).toEqual(PLAN);
    expect(result.current.dayError).toMatch(message);
  });
});
