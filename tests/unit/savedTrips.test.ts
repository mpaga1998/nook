import { beforeEach, describe, expect, it, vi } from 'vitest';

const { insert, row } = vi.hoisted(() => ({ insert: vi.fn(), row: vi.fn() }));
vi.mock('../../api/lib/supabaseServer.js', () => ({
  initSupabase: () => ({ from: () => ({ insert, select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: row }) }) }) }) }),
}));
vi.mock('../../api/lib/log.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { findSavedTrip, readTripId, saveTrip } from '../../api/lib/savedTrips.js';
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
