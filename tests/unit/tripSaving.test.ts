import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';

const { insert, getSession } = vi.hoisted(() => ({ insert: vi.fn(), getSession: vi.fn() }));
vi.mock('../../api/lib/supabaseServer.js', () => ({
  initSupabase: () => ({
    from: () => ({ insert: (row: unknown) => { insert(row); return { select: () => ({ single: async () => ({ data: { id: 't1' }, error: null }) }) }; } }),
  }),
}));
vi.mock('../../api/lib/requireAuth.js', () => ({ requireAuth: async () => ({ id: 'u1' }) }));
vi.mock('../../src/lib/supabaseClient', () => ({ supabase: { auth: { getSession } } }));

import save from '../../api/itinerary/save.js';
import { ConnectionLost, planTrip } from '../../src/features/itinerary/itineraryApi';
import { planEvents, readPlan, type TripEvent, type TripPlan } from '../../api/lib/tripPlan.js';
import { planMarkdown } from '../../api/lib/tripPlanText.js';

const PIN = '00000000-0000-4000-8000-0000000017a1';
const PLAN: TripPlan = {
  version: 1, title: 'Lisbon', summary: 'Slowly.', currency: 'EUR', tips: ['Go early'],
  days: [
    { day: 1, date: '2027-05-31', title: 'Alfama', sleepIn: 'Lisbon', items: [
      { type: 'stop', time: '10:00', name: 'Graça', town: 'Lisbon', kind: 'sight', why: 'quiet', price: 0, pinId: PIN },
      { type: 'hop', mode: 'walk', minutes: 10 },
      { type: 'meal', time: '12:00', meal: 'lunch', town: 'Lisbon', pick: { name: 'Tasca', why: 'cheap', price: 9, pinId: PIN } },
      { type: 'transport', time: '14:00', mode: 'train', from: { name: 'Rossio', town: 'Lisbon' }, to: { name: 'Sintra', town: 'Sintra' }, minutes: 40, timing: 'estimated' },
    ] },
    { day: 2, date: '2027-06-01', title: '', items: [] },
  ],
};
const stored = (plan: unknown) => JSON.parse(JSON.stringify(plan));

describe('readPlan', () => {
  it('keeps what the timetable said', () => {
    const ride = {
      type: 'transport', time: '08:50', mode: 'train', from: { name: 'Berlin Hbf', town: 'Berlin' }, to: { name: 'Kraków Główny', town: 'Kraków' },
      minutes: 432, timing: 'checked', line: 'EC 43', checkedOn: '2026-12-22',
    };
    const plan = { ...PLAN, days: [{ ...PLAN.days[0], items: [ride] }] };
    const read = readPlan(stored(plan))!;
    expect(read.days[0].items[0]).toEqual(ride);
    expect(planMarkdown(read)).toContain('Train EC 43 from [Berlin Hbf]');
    expect(planMarkdown(read)).toContain('7 h 12 min, arrives 16:02, timetable of December 22');
  });

  it('reads back what was stored, pins and a missing day included', () => {
    expect(readPlan(stored(PLAN))).toEqual(PLAN);
    expect(planMarkdown(readPlan(stored(PLAN))!)).toBe(planMarkdown(PLAN));
    expect(planMarkdown(PLAN)).toContain("This day didn't come through");
  });

  it('refuses what is not a trip', () => {
    for (const bad of [null, 'x', {}, { ...PLAN, version: 2 }, { ...PLAN, days: [] }, { ...PLAN, currency: 'euro' },
      { ...PLAN, days: [PLAN.days[1]] }, { ...PLAN, days: [{ ...PLAN.days[0], date: '2027-99-99' }] },
      { ...PLAN, days: [{ ...PLAN.days[0], items: [{ type: 'script' }] }] }]) expect(readPlan(bad)).toBeNull();
  });

  it('drops a pin link that is not an id, and fields it does not know', () => {
    const raw = stored(PLAN);
    raw.days[0].items[0].pinId = 'javascript:alert(1)';
    raw.days[0].items[0].evil = 1;
    expect(readPlan(raw)!.days[0].items[0]).not.toHaveProperty('evil');
    expect(readPlan(raw)!.days[0].items[0]).not.toHaveProperty('pinId');
  });
});

describe('POST /api/itinerary/save', () => {
  const post = async (body: object) => {
    const res = { code: 0, body: {} as Record<string, unknown>, setHeader: () => res, status(c: number) { res.code = c; return res; }, json(b: Record<string, unknown>) { res.body = b; return res; }, end: () => res };
    await save({ method: 'POST', headers: {}, body } as unknown as VercelRequest, res as unknown as VercelResponse);
    return res;
  };
  beforeEach(() => insert.mockReset());

  it('stores the plan and writes the text itself', async () => {
    expect((await post({ title: 'Mine', plan: stored(PLAN), markdown: 'something else' })).code).toBe(200);
    expect(insert.mock.calls[0][0]).toMatchObject({ user_id: 'u1', markdown_content: planMarkdown(PLAN), trip_plan: PLAN });
  });
  it('still takes text from an app opened before this', async () => {
    expect((await post({ title: 'Mine', markdown: '# Old' })).code).toBe(200);
    expect(insert.mock.calls[0][0]).toMatchObject({ markdown_content: '# Old', trip_plan: null });
  });
  it('refuses an unreadable plan', async () => {
    expect((await post({ title: 'Mine', plan: { version: 1 }, markdown: 'x' })).code).toBe(400);
    expect(insert).not.toHaveBeenCalled();
  });
});

describe('planTrip', () => {
  const INPUT = { arrival: { date: '2027-05-31', location: 'Lisbon' }, departure: { date: '2027-06-01', location: 'Lisbon' } };
  const reply = (text: string) => {
    const bytes = new TextEncoder().encode(text);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new ReadableStream({
      start(c) { for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7)); c.close(); },
    }))));
  };
  const lines = (events: TripEvent[]) => events.map((e) => `${JSON.stringify(e)}\n`).join('');
  beforeEach(() => getSession.mockResolvedValue({ data: { session: { access_token: 't' } }, error: null }));

  it('hands over each piece, however the network cuts it', async () => {
    reply(lines(planEvents(PLAN)));
    const got: TripEvent[] = [];
    await planTrip(INPUT, (e) => got.push(e));
    expect(got).toEqual(stored(planEvents(PLAN).slice(0, -1)));
  });
  it('tells a connection that breaks midway from an error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new ReadableStream({ pull(c) { c.error(new TypeError('network error')); } }))));
    await expect(planTrip(INPUT, () => {})).rejects.toBeInstanceOf(ConnectionLost);
  });
  it('fails on an error piece, and on a connection that drops', async () => {
    reply(lines([{ type: 'error', message: 'Out of credits' }]));
    await expect(planTrip(INPUT, () => {})).rejects.toThrow('Out of credits');
    reply(lines(planEvents(PLAN).slice(0, 2)));
    await expect(planTrip(INPUT, () => {})).rejects.toThrow('connection dropped');
  });
});
