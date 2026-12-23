// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

const planTrip = vi.fn();
vi.mock('../../src/features/itinerary/itineraryApi', () => ({
  planTrip: (...a: unknown[]) => planTrip(...a),
  ConnectionLost,
}));
const { ConnectionLost, loadTrip, saveTripPlan } = vi.hoisted(() => ({ ConnectionLost: class extends Error {}, loadTrip: vi.fn(), saveTripPlan: vi.fn() }));
vi.mock('../../src/features/itinerary/tripApi', () => ({ loadTrip, saveTripPlan }));
const track = vi.fn();
vi.mock('../../src/lib/analytics', () => ({ track: (...a: unknown[]) => track(...a) }));

import { TRIP_SAVED_EVENT, useItineraryDraft } from '../../src/features/itinerary/hooks/useItineraryDraft';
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
  loadTrip.mockReset().mockResolvedValue({ status: 'missing' });
  saveTripPlan.mockReset().mockResolvedValue(undefined);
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

describe('a trip that saves itself', () => {
  const SAVED: TripEvent[] = [...planEvents(PLAN).slice(0, -1), { type: 'saved', id: 't1', title: 'Trip' }];

  it('knows where it was saved, and saves changes', async () => {
    planTrip.mockImplementationOnce(sends(SAVED));
    const { result } = renderHook(() => useItineraryDraft());
    await act(() => result.current.generate(INPUT));
    expect(result.current.saved).toEqual({ id: 't1', title: 'Trip' });
    const changed = { ...PLAN, tips: [] };
    await act(async () => result.current.changePlan(changed));
    expect(saveTripPlan).toHaveBeenCalledWith('t1', changed);
    saveTripPlan.mockRejectedValueOnce(new Error('offline'));
    await act(async () => result.current.changePlan(PLAN));
    expect(result.current.plan).toEqual(changed);
  });

  it('finds the trip after the connection drops', async () => {
    vi.useFakeTimers();
    try {
      planTrip.mockImplementationOnce(async (_i: unknown, onEvent: (e: TripEvent) => void) => {
        planEvents(PLAN).slice(0, 2).forEach(onEvent);
        throw new ConnectionLost();
      });
      const { result } = renderHook(() => useItineraryDraft());
      let done: Promise<void>;
      await act(async () => { done = result.current.generate(INPUT); await vi.advanceTimersByTimeAsync(5000); });
      expect(result.current).toMatchObject({ waiting: true, step: 'streaming' });
      loadTrip.mockResolvedValue({ status: 'ready', trip: { title: 'Trip', trip_plan: PLAN } });
      await act(async () => { await vi.advanceTimersByTimeAsync(5000); await done; });
      const id = planTrip.mock.calls[0][3];
      expect(loadTrip).toHaveBeenCalledWith(id);
      expect(result.current).toMatchObject({ waiting: false, step: 'result', plan: PLAN, saved: { id, title: 'Trip' } });
    } finally { vi.useRealTimers(); }
  });

  it('gives up when the trip never comes', async () => {
    vi.useFakeTimers();
    try {
      planTrip.mockRejectedValueOnce(new ConnectionLost());
      const { result } = renderHook(() => useItineraryDraft());
      await act(async () => { const done = result.current.generate(INPUT); await vi.advanceTimersByTimeAsync(6 * 60_000); await done; });
      expect(result.current).toMatchObject({ waiting: false, step: 'form', error: expect.stringContaining('could not be finished') });
    } finally { vi.useRealTimers(); }
  });

  it('leaves a trip that finishes after the planner was closed off the screen', async () => {
    let finish = () => {};
    planTrip.mockImplementationOnce(async (i: unknown, onEvent: (e: TripEvent) => void) => {
      await new Promise<void>((r) => { finish = r; });
      await sends(SAVED)(i, onEvent);
    });
    const heard = vi.fn();
    window.addEventListener(TRIP_SAVED_EVENT, heard);
    const { result } = renderHook(() => useItineraryDraft());
    let done: Promise<void>;
    await act(async () => { done = result.current.generate(INPUT); });
    await act(async () => { result.current.reset(); finish(); await done; });
    expect(result.current).toMatchObject({ step: 'form', plan: null, saved: null });
    expect(heard).toHaveBeenCalledOnce();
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
