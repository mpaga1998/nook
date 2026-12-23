import { beforeEach, describe, expect, it, vi } from 'vitest';

const { insert, row, update } = vi.hoisted(() => ({ insert: vi.fn(), row: vi.fn(), update: vi.fn() }));
vi.mock('../../api/lib/supabaseServer.js', () => ({
  initSupabase: () => ({ from: () => ({ insert, update: (v: unknown) => ({ eq: (...a: unknown[]) => ({ eq: (...b: unknown[]) => update(v, a, b) }) }), select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: row }) }) }) }) }),
}));
vi.mock('../../api/lib/log.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { ROUTE } from '../a11y/tripPlan.js';
import { findSavedRoute, findSavedTrip, readTripId, saveTrip, storeDays } from '../../api/lib/savedTrips.js';
import type { TripPlan } from '../../api/lib/tripPlan.js';

const ID = '00000000-0000-4000-8000-000000000abc';
const plan: TripPlan = {
  version: 1, title: 'Lisbon slowly', summary: '', currency: 'EUR', tips: [],
  days: [{ day: 1, date: '2027-05-01', title: 'A', items: [{ type: 'stop', time: '10:00', name: 'Graça', town: 'Lisbon', kind: 'sight', why: '' }] }],
};
const input = { arrival: { date: '2027-05-01', location: 'Lisbon' }, departure: { date: '2027-05-01', location: 'Porto' } };
beforeEach(() => vi.resetAllMocks());

describe('saveTrip', () => {
  it('stores the trip under the id the app picked', async () => {
    insert.mockResolvedValue({ error: null });
    expect(await saveTrip('u1', ID, input, plan)).toEqual({ id: ID, title: 'Lisbon slowly' });
    expect(insert.mock.calls[0][0]).toMatchObject({ id: ID, user_id: 'u1', trip_plan: plan, departure_location: 'Porto', markdown_content: expect.stringContaining('Graça') });
  });
  it('tries again, and sees when the first try did arrive', async () => {
    insert.mockRejectedValueOnce(new TypeError('fetch failed')).mockResolvedValueOnce({ error: { code: '23505', message: 'duplicate' } });
    row.mockResolvedValue({ data: { id: ID, title: 'Lisbon slowly', trip_plan: plan }, error: null });
    expect(await saveTrip('u1', ID, input, plan)).toMatchObject({ id: ID });
  });
  it("never claims somebody else's id, and gives up after two tries", async () => {
    insert.mockResolvedValueOnce({ error: { code: '23505', message: 'duplicate' } }).mockResolvedValueOnce({ error: { code: '23505', message: 'duplicate' } });
    row.mockResolvedValue({ data: null, error: null });
    expect(await saveTrip('u1', ID, input, plan)).toBeNull();
    insert.mockRejectedValue(new TypeError('fetch failed'));
    expect(await saveTrip('u1', ID, input, plan)).toBeNull();
    expect(insert).toHaveBeenCalledTimes(4);
  });
});

it('reads back a saved trip, and takes only real ids', async () => {
  row.mockResolvedValue({ data: { id: ID, title: 'Mine', trip_plan: plan }, error: null });
  expect(await findSavedTrip('u1', ID)).toMatchObject({ id: ID, title: 'Mine', plan: { title: 'Lisbon slowly' } });
  row.mockResolvedValue({ data: null, error: null });
  expect(await findSavedTrip('u1', ID)).toBeNull();
  expect([readTripId(ID), readTripId("' or 1=1"), readTripId(7)]).toEqual([ID, undefined, undefined]);
});

describe('a saved route', () => {
  it('knows what it was planned from', async () => {
    row.mockResolvedValue({ data: { title: 'Mexico', trip_plan: ROUTE, arrival_location: 'Mexico City', departure_location: null, budget: 'budget' }, error: null });
    expect((await findSavedRoute('u1', ID))?.input).toMatchObject({
      arrival: { date: '2027-10-20', location: 'Mexico City' }, departure: { date: '2027-10-28', location: 'Puerto Escondido, Mexico' },
      stops: ['Mexico City, Mexico', 'Oaxaca, Mexico', 'Puerto Escondido, Mexico'], budget: 'budget',
    });
    row.mockResolvedValue({ data: { title: 'Day trip', trip_plan: plan }, error: null });
    expect(await findSavedRoute('u1', ID)).toBeNull();
  });
  it('gets new days next to what the traveler changed, only in their own trip', async () => {
    row.mockResolvedValue({ data: { id: ID, title: 'Mexico', trip_plan: ROUTE }, error: null });
    update.mockResolvedValue({ error: null });
    const days = [4, 7].map((day) => ({ ...ROUTE.days[4], day, title: 'New' }));
    expect(await storeDays('u1', ID, days)).toBe(true);
    const [stored, ...where] = update.mock.calls[0];
    expect(where).toEqual([['id', ID], ['user_id', 'u1']]);
    expect([stored.trip_plan.days[3].title, stored.trip_plan.days[6].title]).toEqual(['Oaxaca, part 1', 'New']);
    update.mockResolvedValue({ error: { message: 'down' } });
    expect(await storeDays('u1', ID, days)).toBe(false);
  });
});
