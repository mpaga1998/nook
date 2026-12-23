import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';

const m = vi.hoisted(() => ({ generate: vi.fn(), getCached: vi.fn(), setCached: vi.fn(), claim: vi.fn(), giveBack: vi.fn(), allowance: vi.fn(), forRewrite: vi.fn() }));
vi.mock('../../api/lib/openai.js', () => ({ generateItinerary: m.generate }));
vi.mock('../../api/lib/itineraryCache.js', () => ({ buildTripKey: () => 'key', getCachedItinerary: m.getCached, setCachedItinerary: m.setCached }));
vi.mock('../../api/lib/requireAuth.js', () => ({ requireAuth: async () => ({ id: 'u1' }) }));
vi.mock('../../api/lib/rateLimit.js', () => ({ enforceRateLimit: async () => true, ITINERARY_RATE_LIMIT: {} }));
vi.mock('../../api/lib/plannerAllowance.js', () => ({ claimTrip: m.claim, returnTrip: m.giveBack, getAllowance: m.allowance, plannerForRewrite: m.forRewrite, noTripsLeft: () => 'None left' }));
vi.mock('../../api/lib/supabaseServer.js', () => ({ initSupabase: () => { throw new Error('no database'); } }));
vi.mock('../../api/lib/placesContext.js', () => ({ fetchPlacesContext: async () => ({ byLocation: [], geocodedCoords: new Map() }) }));
vi.mock('../../api/lib/communityPins.js', () => ({ fetchCommunityPins: async () => ({ pins: [] }) }));
vi.mock('../../api/lib/moderation.js', () => ({ moderateText: vi.fn(), MODERATION_REJECTION_MESSAGE: '' }));

import handler from '../../api/itinerary.js';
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
    expect(m.setCached).toHaveBeenCalledWith('u1', 'key', result);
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
