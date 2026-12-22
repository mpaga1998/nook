import { describe, expect, it, vi } from 'vitest';

vi.mock('../../api/lib/log.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { isOpenPlace, openCity, openPlacesAt } from '../../api/lib/openPlaces.js';
import { placeChecker } from '../../api/lib/placeCheck.js';
import type { TripDay, TripItem } from '../../api/lib/tripPlan.js';

const LISBON = { lat: 38.7223, lng: -9.1393 };
const TRIP = {
  arrival: { date: '2027-05-01', location: 'Lisbon, Portugal' },
  departure: { date: '2027-05-03', location: 'Lisbon, Portugal' },
};

describe('isOpenPlace', () => {
  const city = openCity(['Kula Nebojša|Nebojša Tower', 'Pijaca Kalenića', 'Tours to the Avala Tower and Oplenac Royal Mausoleum'].join('\n'));
  it('knows a place by any of its names, with or without accents', () => {
    expect(isOpenPlace(city, 'Nebojsa Tower')).toBe(true);
    expect(isOpenPlace(city, 'The fortress tower (Kula Nebojša)')).toBe(true);
  });
  it('does not take part of a name for the place', () => {
    expect(isOpenPlace(city, 'Avala Tower')).toBe(false);
    expect(isOpenPlace(city, 'Kafana Nebojša Petrović')).toBe(false);
    expect(isOpenPlace(city, '???')).toBe(false);
  });
});

describe('openPlacesAt', () => {
  it('has a file for every launch city, and none for other towns', async () => {
    const at = async (lat: number, lng: number, name: string) => isOpenPlace((await openPlacesAt({ lat, lng }))!, name);
    expect(await Promise.all([
      at(38.72, -9.14, 'Castelo de São Jorge'), at(45.46, 9.19, 'Teatro alla Scala'), at(47.27, 11.4, 'Goldenes Dachl'),
      at(52.52, 13.4, 'Brandenburger Tor'), at(44.81, 20.46, 'Skadarlija'), at(51.92, 4.48, 'Markthal'),
      at(60.17, 24.94, 'Ateneum'), at(-1.29, 36.82, 'Giraffe Centre'),
    ])).toEqual(Array(8).fill(true));
    expect(await openPlacesAt({ lat: 41.15, lng: -8.61 })).toBeNull();
  });
});

describe('placeChecker', () => {
  const stop = (name: string, more = {}) => ({ type: 'stop', time: '10:00', name, town: 'Lisbon', kind: 'sight', why: '', ...more }) as TripItem;
  const meal = (pick: string, second?: string) => ({
    type: 'meal', time: '13:00', meal: 'lunch', town: 'Lisbon', pick: { name: pick, why: '' }, second: second && { name: second, why: '' },
  }) as TripItem;
  const day = (...items: TripItem[]): TripDay => ({ day: 1, date: '2027-05-01', title: '', items });
  const at = new Map([['Lisbon', LISBON], ['Porto', { lat: 41.15, lng: -8.61 }]]);
  const nowhere = async () => false;

  it('reports a place neither source knows, and keeps real ones', async () => {
    const inTown = vi.fn(async (name: string) => name === 'Only On Mapbox');
    const { problems } = await placeChecker(TRIP, {}, inTown)(day(stop('Castelo de São Jorge'), stop('Only On Mapbox'), stop('Zyxwv Palace')), at);
    expect(problems).toEqual([{ fix: expect.stringContaining('"Zyxwv Palace" can\'t be found in Lisbon'), say: expect.stringContaining('Zyxwv Palace') }]);
    expect(inTown).not.toHaveBeenCalledWith('Castelo de São Jorge', LISBON);
  });

  it('stays silent about what it cannot know', async () => {
    const check = placeChecker(
      { ...TRIP, notes: 'We must see the Zyxwv Palace!' },
      { pins: { pins: [{ id: '1', name: 'Qwrtp Corner', category: 'food', location: 'Lisbon', ...LISBON }] } },
      nowhere,
    );
    const { problems } = await check(day(
      stop('Zyxwv Palace'), stop('Qwrtp Corner'), stop('Sunset by the xyzzy', { kind: 'activity' }), stop('Xyzzy', { town: 'Porto' }),
      stop('Xyzzy', { town: 'Nowhere' }), stop('Castelo de São Jorge and Xyzzy'),
    ), at);
    expect(problems).toEqual([]);
  });

  it('trusts a listed place only in its own town', async () => {
    const places = {
      byLocation: [{ location: 'Seville, Spain', restaurants: [{ name: 'Xyzzy Bar', category: '', address: '' }], cafes: [] }],
      geocodedCoords: new Map([['Seville, Spain', { lat: 37.39, lng: -5.99 }]]),
    };
    expect((await placeChecker(TRIP, { places }, nowhere)(day(meal('Xyzzy Bar')), at)).problems).toHaveLength(1);
  });

  it('knows a real place with a word added, and a branch of a chain', async () => {
    const nairobi = new Map([['Nairobi', { lat: -1.286, lng: 36.82 }], ['Helsinki', { lat: 60.17, lng: 24.94 }]]);
    const { problems } = await placeChecker(TRIP, {}, nowhere)(day(
      stop('Karen Blixen Museum gardens', { town: 'Nairobi' }), stop('Java House Yaya Centre', { town: 'Nairobi' }), stop('Töölönlahti Bay', { town: 'Helsinki' }),
    ), nairobi);
    expect(problems).toEqual([]);
  });

  it('keeps the one of two restaurants that is real, and only asks again when neither is', async () => {
    const check = placeChecker(TRIP, {}, nowhere);
    const real = 'Cervejaria Ramiro';
    expect(await check(day(meal('Xyzzy Tasca', real), meal(real, 'Xyzzy Tasca')), at)).toMatchObject({
      problems: [], day: { items: [{ pick: { name: real }, second: undefined }, { pick: { name: real }, second: undefined }] },
    });
    expect((await check(day(meal('Xyzzy Tasca', 'Qwrtp Tasca')), at)).problems).toHaveLength(1);
  });
});
