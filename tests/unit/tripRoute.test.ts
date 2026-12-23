import { describe, expect, it } from 'vitest';
import { addToPlan, fillDays, planEvents, readPlan, type TripPlan } from '../../api/lib/tripPlan.js';
import { planMarkdown } from '../../api/lib/tripPlanText.js';
import { fitNights, stopDays, townOn } from '../../api/lib/tripRoute.js';
import { parseTripPlaces } from '../../src/features/itinerary/itineraryPlaces.js';
import { tripCalendar } from '../../src/features/itinerary/tripCalendar.js';
import { readSpot, ROUTE_START, spotParams } from '../../src/features/itinerary/routeSpot.js';
import { tripInput, type Trip } from '../../src/features/itinerary/tripApi.js';
import { ROUTE } from '../a11y/tripPlan.js';

const stops = ROUTE.route!.stops;
const json = (v: unknown) => JSON.parse(JSON.stringify(v));

describe('a stored route', () => {
  it('comes back as it was stored', () => {
    expect(json(readPlan(json(ROUTE)))).toEqual(json(ROUTE));
  });
  it('is refused when its nights do not fit the days', () => {
    const broken = json(ROUTE);
    broken.route.stops[0].nights = 5;
    expect(readPlan(broken)).toBeNull();
  });
  it('is the same again after it was sent in pieces', () => {
    const sent = planEvents(ROUTE);
    expect(sent[0]).toMatchObject({ type: 'start', stops: 3 });
    const built = sent.reduce<TripPlan | null>((plan, e) => addToPlan(plan, e), null);
    expect(json(built)).toEqual(json(ROUTE));
  });
});

describe('the days of a stop', () => {
  it('run from arriving until the day before moving on, and the last stop has the way home', () => {
    expect(stops.map((_, i) => stopDays(stops, i))).toEqual([{ from: 1, to: 3 }, { from: 4, to: 6 }, { from: 7, to: 9 }]);
    expect([1, 3, 4, 9].map((d) => townOn(stops, d))).toEqual(['Mexico City', 'Mexico City', 'Oaxaca', 'Puerto Escondido']);
    expect(townOn(stops, 10)).toBeUndefined();
  });
  it('fill only days that are still empty', () => {
    const fresh = [1, 4].map((day) => ({ day, date: 'x', title: 'New', items: ROUTE.days[4].items }));
    const plan = fillDays(ROUTE, fresh);
    expect([plan.days[0].title, plan.days[3].title]).toEqual(['New', 'Oaxaca, part 1']);
  });
});

it.each([
  [[2, 2], 6, [4, 2]],
  [[5, 3], 4, [1, 3]],
  [[1, 0, 1], 4, [2, 1, 1]],
  [[1, 1, 1], 2, [1, 1]],
])('makes %j add up to %i nights', (nights, total, fitted) => {
  expect(fitNights(nights.map((n) => ({ town: 'x', nights: n })), total).map((o) => o.nights)).toEqual(fitted);
});

describe('a route elsewhere in the app', () => {
  it('as text, with every place under its stop', () => {
    const text = planMarkdown(ROUTE);
    expect(text).toContain('## Stop 2 — Oaxaca · October 23, 3 nights');
    expect(text).toContain('Getting there: Bus to Oaxaca, 6 h 30 min. The night bus saves a day.');
    expect(text).toContain('### Saturday, October 23 · Oaxaca, part 1');
    expect(text).not.toContain("didn't come through");
    const places = parseTripPlaces(text);
    expect(places.find((p) => p.venue === 'Teotihuacán')).toMatchObject({ day: 1, city: 'San Juan Teotihuacán' });
    expect(places.find((p) => p.venue === 'Mercado 1')?.day).toBe(2);
    expect(places.find((p) => p.venue === 'Playa Carrizalillo')?.day).toBe(3);
  });
  it('in a calendar, one whole-day event per stop next to the planned days', () => {
    const ics = tripCalendar(ROUTE, 't1');
    expect(ics).toContain('DTSTART;VALUE=DATE:20271023\r\nDTEND;VALUE=DATE:20271026\r\nSUMMARY:Oaxaca');
    expect(ics.match(/VALUE=DATE:/g)).toHaveLength(6);
    expect(ics).toContain('Mercado 1');
  });
  it('as what it was planned from', () => {
    const trip = { title: 'x', arrival_location: 'Mexico City, Mexico', departure_location: 'Puerto Escondido', interests: null } as Trip;
    expect(tripInput(trip, ROUTE).stops).toEqual(['Oaxaca, Mexico']);
  });
  it('in the address of the trip page', () => {
    const read = (q: string) => readSpot(new URLSearchParams(q), 3);
    expect(read('stop=2&days=1')).toEqual({ stop: 1, days: true });
    expect([read(''), read('stop=4'), read('stop=0'), read('stop=x')]).toEqual(Array(4).fill(ROUTE_START));
    expect(spotParams({ stop: 1, days: true })).toEqual({ stop: '2', days: '1' });
    expect(spotParams(ROUTE_START)).toEqual({});
  });
});
