// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import {
  keepOffline,
  getOfflineTrip,
  listOfflineTrips,
  dropOffline,
  MAX_OFFLINE_TRIPS,
} from '../../src/features/itinerary/offlineTrips';

const trip = (id: string, user_id = 'u1') => ({
  id,
  user_id,
  title: `Trip ${id}`,
  markdown_content: `## Day 1\n- ${id}`,
  arrival_location: 'Lisbon',
  start_date: '2027-05-01',
  end_date: '2027-05-02',
});

describe('offlineTrips', () => {
  beforeEach(() => localStorage.clear());

  it('keeps a copy that can be read back', () => {
    keepOffline([trip('a')], 1000);
    expect(getOfflineTrip('a')).toMatchObject({ id: 'a', title: 'Trip a', is_public: false, savedAt: 1000 });
    expect(getOfflineTrip('zzz')).toBeNull();
  });

  it('refreshes an existing copy and puts it first', () => {
    keepOffline([trip('a'), trip('b')]);
    keepOffline([{ ...trip('b'), title: 'Renamed' }]);
    expect(listOfflineTrips().map((t) => t.id)).toEqual(['b', 'a']);
    expect(getOfflineTrip('b')?.title).toBe('Renamed');
  });

  it('lists one traveler\'s trips and drops deleted ones', () => {
    keepOffline([trip('a', 'u1'), trip('b', 'u2')]);
    expect(listOfflineTrips('u1').map((t) => t.id)).toEqual(['a']);
    dropOffline('a');
    expect(getOfflineTrip('a')).toBeNull();
  });

  it(`keeps at most ${MAX_OFFLINE_TRIPS} trips, newest first`, () => {
    for (let i = 0; i < MAX_OFFLINE_TRIPS + 5; i++) keepOffline([trip(`t${i}`)]);
    const all = listOfflineTrips();
    expect(all).toHaveLength(MAX_OFFLINE_TRIPS);
    expect(all[0].id).toBe(`t${MAX_OFFLINE_TRIPS + 4}`);
  });

  it('survives junk in storage', () => {
    localStorage.setItem('nook_offline_trips_v1', '{not json');
    expect(listOfflineTrips()).toEqual([]);
    keepOffline([trip('a')]);
    expect(getOfflineTrip('a')).not.toBeNull();
  });
});
