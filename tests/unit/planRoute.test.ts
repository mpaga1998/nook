import { beforeEach, describe, expect, it, vi } from 'vitest';

const { streamCompletion } = vi.hoisted(() => ({ streamCompletion: vi.fn() }));
vi.mock('../../api/lib/llm.js', () => ({ streamCompletion }));
vi.mock('../../api/lib/log.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import type { CommunityPin } from '../../api/lib/communityPins.js';
import { generateItinerary } from '../../api/lib/openai.js';
import type { TripEvent } from '../../api/lib/tripPlan.js';

/** 5 days, 4 nights. */
const INPUT = {
  arrival: { date: '2027-05-01', location: 'Lisbon, Portugal' },
  departure: { date: '2027-05-05', location: 'Porto, Portugal' },
  shape: 'route' as const,
};
const pick = (name: string, town = 'Lisbon') => ({ name, town, kind: 'nature', why: 'an amazing view', when: '', minutes: null, price: 0 });
const stop = (town: string, ...picks: object[]) => ({
  town, country: 'Portugal', short: 'x', intro: 'Stay in the centre.', best: { title: '', why: '' }, picks,
  food: [{ name: `Tasca ${town}`, why: 'fish', price: 12 }], rides: town === 'Porto' ? [{ mode: 'train', from: 'Lisbon', to: 'Porto', minutes: 190 }] : [], rideNote: '',
});
const LISBON = stop('Lisbon', pick('Graça'), pick('Belém'));
const PORTO = stop('Porto', pick('Ribeira', 'Porto'));
const answer = (outline: [string, number][], stops: object[]) => JSON.stringify({
  title: 'Portugal by train', summary: 'Two cities.', outline: outline.map(([town, nights]) => ({ town, nights })), stops,
  book: [{ what: 'Train to Porto', why: 'Cheap seats go.', kind: 'ride' }], tips: ['Pack light.'],
});
const GOOD: [string, number][] = [['Lisbon', 2], ['Porto', 2]];
function replies(...texts: string[]) {
  for (const text of texts) {
    streamCompletion.mockImplementationOnce(async function* () {
      for (let i = 0; i < text.length; i += 20) yield text.slice(i, i + 20);
    });
  }
}
const promptOf = (call: number): string => streamCompletion.mock.calls[call][0][1].content;
const plan = async (more = {}, options = {}) => {
  const events: TripEvent[] = [];
  const result = await generateItinerary({ ...INPUT, ...more }, { onEvent: (e) => events.push(e), ...options });
  return { ...result, events, stops: result.plan.route!.stops };
};
beforeEach(() => { streamCompletion.mockReset(); });

describe('planning a route', () => {
  it('sends each stop as it is ready, with empty days to fill later', async () => {
    replies(answer(GOOD, [LISBON, PORTO]));
    const r = await plan();
    expect(r.events.map((e) => e.type)).toEqual(['start', 'day', 'day', 'day', 'day', 'day', 'stop', 'stop', 'book', 'tips']);
    expect(r.events[0]).toMatchObject({ title: 'Portugal by train', stops: 2 });
    expect(r.plan.days.map((d) => [d.date, d.items.length])).toEqual([1, 2, 3, 4, 5].map((n) => [`2027-05-0${n}`, 0]));
    expect(r.stops.map((s) => [s.town, s.nights])).toEqual(GOOD);
    expect(r.stops[0].picks[0].why).toBe('a great view');
    expect(r.plan.route!.book).toHaveLength(1);
    expect(r.failedDays).toEqual([]);
    expect(promptOf(0)).toContain('4 nights in all');
  });

  it('starts over when the nights do not add up', async () => {
    replies(answer([['Lisbon', 2], ['Porto', 5]], [LISBON, PORTO]), answer(GOOD, [LISBON, PORTO]));
    const r = await plan();
    expect(promptOf(1)).toContain('the nights add up to 7, but the trip has 4');
    expect(r.events.filter((e) => e.type === 'start')).toHaveLength(1);
    expect(r.stops.map((s) => s.nights)).toEqual([2, 2]);
  });

  it('makes them add up itself after three tries', async () => {
    const wrong = answer([['Lisbon', 2], ['Porto', 5]], [LISBON, PORTO]);
    replies(wrong, wrong, wrong);
    expect((await plan()).stops.map((s) => s.nights)).toEqual([2, 2]);
  });

  it('asks for a stop that is missing, and says no place twice', async () => {
    replies(answer(GOOD, [LISBON]), JSON.stringify({ stops: [stop('Porto', pick('Graça'), pick('Ribeira', 'Porto'))] }));
    const r = await plan();
    expect(promptOf(1)).toContain('exactly 1, in this order: Porto');
    expect(r.stops[1].picks.map((p) => p.name)).toEqual(['Ribeira']);
  });

  it('fails instead of leaving a stop out', async () => {
    replies(answer(GOOD, [LISBON]), JSON.stringify({ stops: [] }));
    await expect(plan()).rejects.toThrow('could not write this route');
  });

  it('puts nook pins first, and says what it left out', async () => {
    replies(answer(GOOD, [LISBON, PORTO]));
    const pins = [{ id: 'p1', name: 'belém ', approxLat: 38.7, approxLng: -9.2 }] as unknown as CommunityPin[];
    const r = await plan({ stops: ['Coimbra'], desiredAttractions: ['Graça', 'Sintra'] }, { communityPinsContext: { pins } });
    expect(r.stops[0].picks.map((p) => [p.name, p.pinId])).toEqual([['Belém', 'p1'], ['Graça', undefined]]);
    expect(r.plan.tips).toEqual(['This route leaves out Coimbra, which you asked for.', 'This route leaves out Sintra, which you asked for.', 'Pack light.']);
  });
});

it('plans only the days of one stop', async () => {
  const day = (n: number) => ({
    day: n, title: `Porto ${n}`, sleepIn: 'Porto', warning: '',
    items: [
      { type: 'stop', time: '10:00', lead: '', name: `Place ${n}`, town: 'Porto', kind: 'rest', why: '', minutes: 60, price: 0, dontMiss: true },
      ...(n === 5 ? [{ type: 'stop', time: '15:00', lead: 'Depart from', name: 'Campanhã', town: 'Porto', kind: 'hub', why: '', minutes: null, price: null, dontMiss: false }] : []),
    ],
  });
  replies(JSON.stringify({ days: [day(3), day(4), day(5)] }));
  const events: TripEvent[] = [];
  const { shape: _, ...input } = INPUT;
  const r = await generateItinerary(input, {
    onEvent: (e) => events.push(e),
    stretch: { from: 3, to: 5, town: 'Porto', startsIn: 'Porto', picks: ['Ribeira'], otherPlaces: ['Graça'] },
  });
  expect(events.map((e) => (e.type === 'day' ? e.day.day : e.type))).toEqual([3, 4, 5]);
  expect(r.plan.days.map((d) => d.date)).toEqual(['2027-05-03', '2027-05-04', '2027-05-05']);
  expect(JSON.stringify(r.plan)).not.toContain('dontMiss');
  expect(promptOf(0)).toContain('WRITE DAYS 3 TO 5 ONLY');
  expect(promptOf(0)).toContain('Do not use them: Graça');
});
