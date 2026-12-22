import { beforeEach, describe, expect, it, vi } from 'vitest';

const townsNamed = vi.hoisted(() => vi.fn());
vi.mock('../../api/lib/geocodeCity.js', () => ({ townsNamed }));

import { townFinder } from '../../api/lib/tripTowns';
import type { TripInput } from '../../api/lib/types';

const NAXOS = { lat: 37.1, lng: 25.38 };
const SANTORINI = { lat: 36.41, lng: 25.43 };
const FAR = { lat: 38.86, lng: 23.4 };
const NEAR = { lat: 37.07, lng: 25.36 };
const trip = { arrival: { location: 'Naxos, Greece' }, departure: { location: 'Santorini, Greece' } } as TripInput;
const find = () => townFinder(trip, new Map([['Naxos, Greece', NAXOS], ['Santorini, Greece', SANTORINI]]));

describe('townFinder', () => {
  beforeEach(() => townsNamed.mockReset());

  it('takes the namesake near the trip, and looks from the town of that day', async () => {
    townsNamed.mockResolvedValue([FAR, NEAR]);
    expect((await find()(['Santorini', 'Agia Anna'])).get('Agia Anna')).toEqual(NEAR);
    expect(townsNamed).toHaveBeenCalledWith('Agia Anna, Greece', SANTORINI);
  });

  it('takes a far town only when no other has its name', async () => {
    townsNamed.mockResolvedValue([FAR]);
    expect((await find()(['Agia Anna'])).get('Agia Anna')).toEqual(FAR);
    townsNamed.mockResolvedValue([FAR, { lat: 39.57, lng: 22.54 }]);
    expect((await find()(['Chalki'])).has('Chalki')).toBe(false);
  });

  it('asks once per town, and never for a night train', async () => {
    townsNamed.mockResolvedValue([]);
    const towns = find();
    await towns(['Fira', 'Overnight ferry']);
    await towns(['Fira', 'Naxos']);
    expect(townsNamed).toHaveBeenCalledTimes(1);
  });
});
