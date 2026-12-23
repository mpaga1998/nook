import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';

const m = vi.hoisted(() => ({ generate: vi.fn(), getCached: vi.fn(), setCached: vi.fn(), claim: vi.fn(), giveBack: vi.fn(), allowance: vi.fn(), forRewrite: vi.fn(), save: vi.fn(), find: vi.fn(), findRoute: vi.fn(), storeDays: vi.fn() }));
vi.mock('../../api/lib/openai.js', () => ({ generateItinerary: m.generate }));
vi.mock('../../api/lib/itineraryCache.js', () => ({ buildTripKey: () => 'key', getCachedItinerary: m.getCached, setCachedItinerary: m.setCached }));
vi.mock('../../api/lib/savedTrips.js', async (real) => ({ ...(await real<object>()), saveTrip: m.save, findSavedTrip: m.find, findSavedRoute: m.findRoute, storeDays: m.storeDays }));
vi.mock('../../api/lib/requireAuth.js', () => ({ requireAuth: async () => ({ id: 'u1' }) }));
vi.mock('../../api/lib/rateLimit.js', () => ({ enforceRateLimit: async () => true, ITINERARY_RATE_LIMIT: {} }));
vi.mock('../../api/lib/plannerAllowance.js', () => ({ claimTrip: m.claim, returnTrip: m.giveBack, getAllowance: m.allowance, plannerForRewrite: m.forRewrite, noTripsLeft: () => 'None left' }));
vi.mock('../../api/lib/supabaseServer.js', () => ({ initSupabase: () => { throw new Error('no database'); } }));
vi.mock('../../api/lib/placesContext.js', () => ({ fetchPlacesContext: async () => ({ byLocation: [], geocodedCoords: new Map() }) }));
vi.mock('../../api/lib/communityPins.js', () => ({ fetchCommunityPins: async () => ({ pins: [] }) }));
vi.mock('../../api/lib/moderation.js', () => ({ moderateText: vi.fn(), MODERATION_REJECTION_MESSAGE: '' }));

import handler from '../../api/itinerary.js';
import { ROUTE } from '../a11y/tripPlan.js';
import { planEvents, TRIP_EVENTS_TYPE, type TripEvent, type TripPlan } from '../../api/lib/tripPlan.js';

const plan: TripPlan = {
  version: 1, title: 'Lisbon', summary: '', currency: 'EUR', tips: [],
  days: [{ day: 1, date: '2027-05-01', title: 'A', items: [{ type: 'stop', time: '10:00', name: 'Graça', town: 'Lisbon', kind: 'sight', why: '' }] }],
};
const result = { plan, markdown: '# Lisbon', retriedDays: [], failedDays: [] as number[] };

async function ask(accept: string, more: object = {}, method = 'POST') {
  let body = '';
  const headers: Record<string, string> = {};
  const res = {
    code: 0, headersSent: false,
    setHeader(k: string, v: string) { headers[k] = v; return res; },
    status(c: number) { res.code = c; return res; },
    write(s: string) { body += s; res.headersSent = true; return true; },
    end: () => res,
    json(b: unknown) { body = JSON.stringify(b); return res; },
  };
  const trip = { arrival: { date: '2027-05-01', location: 'Lisbon' }, departure: { date: '2027-05-01', location: 'Lisbon' } };
  await handler({ method, headers: { accept }, body: { ...trip, ...more } } as unknown as VercelRequest, res as unknown as VercelResponse);
  return { body, code: res.code, type: headers['Content-Type'], events: () => body.trim().split('\n').map((l) => JSON.parse(l) as TripEvent) };
}

beforeEach(() => {
  vi.resetAllMocks();
  m.getCached.mockResolvedValue(null);
  m.allowance.mockResolvedValue({ member: false });
  m.claim.mockResolvedValue({ planner: 'standard', trip: 't1' });
  m.generate.mockImplementation(async (_: unknown, o: { onToken?: (t: string) => void; onEvent?: (e: TripEvent) => void }) => {
    o.onToken?.('# Lisbon');
    planEvents(plan).slice(0, -1).forEach((e) => o.onEvent?.(e));
    return result;
  });
});

describe('POST /api/itinerary', () => {
  it('sends the app the trip as data, and keeps it', async () => {
    const r = await ask(TRIP_EVENTS_TYPE);
    expect(r.type).toContain(TRIP_EVENTS_TYPE);
    expect(r.events()).toEqual(planEvents(plan));
    expect(m.setCached).toHaveBeenCalledWith('u1', 'key', result, undefined);
    expect(m.save).not.toHaveBeenCalled();
  });

  it('still sends text to an app opened before this', async () => {
    const r = await ask('text/plain');
    expect(r).toMatchObject({ body: '# Lisbon', type: 'text/plain; charset=utf-8' });
  });

  it('answers from the cache in the form asked for', async () => {
    m.getCached.mockResolvedValue({ plan, markdown: '# Lisbon' });
    expect((await ask(TRIP_EVENTS_TYPE)).events()).toEqual(planEvents(plan));
    expect((await ask('text/plain')).body).toBe('# Lisbon');
    expect(m.generate).not.toHaveBeenCalled();
  });

  it('plans again when the cached trip is only text', async () => {
    m.getCached.mockResolvedValue({ plan: null, markdown: '# Old' });
    expect((await ask(TRIP_EVENTS_TYPE)).events()).toEqual(planEvents(plan));
    expect(m.generate).toHaveBeenCalledOnce();
  });

  it('ends with the error when planning breaks halfway', async () => {
    m.generate.mockImplementation(async (_: unknown, o: { onEvent?: (e: TripEvent) => void }) => {
      o.onEvent?.(planEvents(plan)[0]);
      throw new Error('Out of credits');
    });
    expect((await ask(TRIP_EVENTS_TYPE)).events().at(-1)).toEqual({ type: 'error', message: 'Out of credits' });
    expect(m.setCached).not.toHaveBeenCalled();
  });
});

describe('saving', () => {
  const tripId = '00000000-0000-4000-8000-000000000abc';
  const saved = { type: 'saved', id: tripId, title: 'Lisbon' };
  beforeEach(() => { m.save.mockImplementation(async (_u: string, id: string, _i: unknown, p: TripPlan) => ({ id, title: p.title })); });

  it('stores the trip before the answer ends', async () => {
    const r = await ask(TRIP_EVENTS_TYPE, { tripId });
    expect(m.save).toHaveBeenCalledWith('u1', tripId, expect.objectContaining({ arrival: expect.anything() }), plan);
    expect(m.setCached).toHaveBeenCalledWith('u1', 'key', result, tripId);
    expect(r.events().slice(-2)).toEqual([saved, { type: 'end' }]);
  });

  it('still delivers a trip that could not be saved', async () => {
    m.save.mockResolvedValue(null);
    expect((await ask(TRIP_EVENTS_TYPE, { tripId })).events()).toEqual(planEvents(plan));
  });

  it('opens the saved trip, changes included, when the same one is asked again', async () => {
    const changed = { ...plan, title: 'Changed' };
    m.getCached.mockResolvedValue({ plan, markdown: '', savedAs: 'old' });
    m.find.mockResolvedValue({ id: 'old', title: 'Mine', plan: changed });
    expect((await ask(TRIP_EVENTS_TYPE, { tripId })).events()).toEqual([{ type: 'saved', id: 'old', title: 'Mine' }, ...planEvents(changed)]);
    expect(m.save).not.toHaveBeenCalled();
  });

  it('saves a cached trip anew when it was deleted', async () => {
    m.getCached.mockResolvedValue({ plan, markdown: '# Lisbon', savedAs: 'old' });
    m.find.mockResolvedValue(null);
    expect((await ask(TRIP_EVENTS_TYPE, { tripId })).events()[0]).toEqual(saved);
    expect(m.setCached).toHaveBeenCalledWith('u1', 'key', { markdown: '# Lisbon', plan }, tripId);
  });

  it('does not save a rewritten day, or take an id that is not one', async () => {
    m.forRewrite.mockResolvedValue('standard');
    await ask(TRIP_EVENTS_TYPE, { tripId, regenerateDay: { day: 1, current: 'Graça', otherPlaces: [] } });
    await ask(TRIP_EVENTS_TYPE, { tripId: 'x' });
    expect(m.save).not.toHaveBeenCalled();
  });
});

describe('trips left', () => {
  const planner = () => m.generate.mock.calls[0][1].planner;

  it('writes the trip with the planner it was counted for', async () => {
    m.claim.mockResolvedValue({ planner: 'premium', trip: 't1' });
    await ask(TRIP_EVENTS_TYPE);
    expect(planner()).toBe('premium');
    expect(m.giveBack).not.toHaveBeenCalled();
  });

  it('stops before planning when none are left', async () => {
    m.claim.mockResolvedValue({ planner: null });
    const r = await ask(TRIP_EVENTS_TYPE);
    expect([r.code, JSON.parse(r.body).error]).toEqual([429, 'None left']);
    expect(m.generate).not.toHaveBeenCalled();
  });

  it('gives the trip back when planning fails', async () => {
    m.generate.mockRejectedValue(new Error('Out of credits'));
    await ask(TRIP_EVENTS_TYPE);
    expect(m.giveBack).toHaveBeenCalledWith({ planner: 'standard', trip: 't1' });
  });

  it('does not count a cached trip, or a rewritten day', async () => {
    m.getCached.mockResolvedValue({ plan, markdown: '# Lisbon' });
    await ask(TRIP_EVENTS_TYPE);
    m.forRewrite.mockResolvedValue('premium');
    await ask(TRIP_EVENTS_TYPE, { regenerateDay: { day: 1, current: 'Graça', otherPlaces: [], planner: 'premium' } });
    expect(m.forRewrite).toHaveBeenCalledWith('u1', 'premium');
    expect(planner()).toBe('premium');
    expect(m.claim).not.toHaveBeenCalled();
  });

  it('plans a cached standard trip again for a new member', async () => {
    m.getCached.mockResolvedValue({ plan: { ...plan, planner: 'standard' }, markdown: '# Lisbon' });
    m.allowance.mockResolvedValue({ member: true });
    m.claim.mockResolvedValue({ planner: 'premium', trip: 't1' });
    await ask(TRIP_EVENTS_TYPE);
    expect(planner()).toBe('premium');
  });

  it('tells the app what is left', async () => {
    m.allowance.mockResolvedValue({ member: false, premiumLeft: 2 });
    expect(JSON.parse((await ask('', {}, 'GET')).body)).toEqual({ member: false, premiumLeft: 2 });
    m.allowance.mockResolvedValue(null);
    expect((await ask('', {}, 'GET')).code).toBe(503);
  });
});

describe('routes', () => {
  const tripId = '00000000-0000-4000-8000-000000000abc';
  const input = { arrival: { date: '2027-10-20', location: 'Mexico City' }, departure: { date: '2027-10-28', location: 'Puerto Escondido' } };
  const days = [7, 8, 9].map((n) => ({ ...ROUTE.days[4], day: n }));
  beforeEach(() => {
    m.findRoute.mockResolvedValue({ title: 'Mexico', plan: ROUTE, input });
    m.forRewrite.mockResolvedValue('premium');
    m.generate.mockImplementation(async (_: unknown, o: { onEvent?: (e: TripEvent) => void }) => {
      days.forEach((day) => o.onEvent?.({ type: 'day', day }));
      return { ...result, plan: { ...plan, days } };
    });
  });

  it('are planned only for an app that can show them', async () => {
    await ask(TRIP_EVENTS_TYPE, { shape: 'route' });
    await ask('text/plain', { shape: 'route' });
    expect(m.generate.mock.calls.map(([i]) => i.shape)).toEqual(['route', undefined]);
  });

  it('have one stop planned day by day, stored, and not counted as a trip', async () => {
    const r = await ask(TRIP_EVENTS_TYPE, { planStop: { tripId, stop: 2 } });
    expect(r.events().map((e) => e.type)).toEqual(['day', 'day', 'day', 'end']);
    expect(m.generate).toHaveBeenCalledWith(input, expect.objectContaining({
      planner: 'premium', stretch: expect.objectContaining({ from: 7, to: 9, town: 'Puerto Escondido', startsIn: 'Oaxaca', picks: ['Playa Carrizalillo'] }),
    }));
    expect(m.storeDays).toHaveBeenCalledWith('u1', tripId, days);
    expect(m.claim).not.toHaveBeenCalled();
    expect(m.setCached).not.toHaveBeenCalled();
  });

  it('give the days back that are planned already', async () => {
    const r = await ask(TRIP_EVENTS_TYPE, { planStop: { tripId, stop: 1 } });
    expect(r.events().flatMap((e) => (e.type === 'day' ? [e.day.title] : []))).toEqual(['Oaxaca, part 1', 'Oaxaca, part 2', 'Oaxaca, part 3']);
    expect(m.generate).not.toHaveBeenCalled();
  });

  it.each([
    ['a stop that is not there', { tripId, stop: 3 }], ['a trip without an id', { tripId: 'x', stop: 0 }], ['nonsense', 'x'],
  ])('refuse %s', async (_, planStop) => {
    expect((await ask(TRIP_EVENTS_TYPE, { planStop })).code).toBe(404);
  });

  it("refuse somebody else's trip", async () => {
    m.findRoute.mockResolvedValue(null);
    expect((await ask(TRIP_EVENTS_TYPE, { planStop: { tripId, stop: 0 } })).code).toBe(404);
    expect(m.generate).not.toHaveBeenCalled();
  });
});
