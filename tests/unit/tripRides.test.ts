import { beforeEach, describe, expect, it, vi } from 'vitest';

const { timetablesFor } = vi.hoisted(() => ({ timetablesFor: vi.fn() }));
vi.mock('../../api/lib/log.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('../../api/lib/timetables.js', async (original) => ({ ...(await original<object>()), timetablesFor }));

import { openTimetable } from '../../api/lib/timetables.js';
import { realDepartures, matchRides } from '../../api/lib/tripRides.js';
import type { TripDay, TripItem } from '../../api/lib/tripPlan.js';

const BERLIN = { lat: 52.52, lng: 13.405 };
const KRAKOW = { lat: 50.06, lng: 19.945 };
const at = new Map([['Berlin', BERLIN], ['Krakow', KRAKOW]]);
const DAILY = 127;
const table = (...runs: [number, number, string][]) => [openTimetable({
  checked: '2026-12-22',
  stops: [['Berlin Hbf', 52.525, 13.369], ['Kraków Główny', 50.067, 19.948]],
  paths: [{ mode: 'train', by: 'PKP', calls: [0, 0, 0, 0, 1, 432, 432, 0], runs }],
})];
const THREE: [number, number, string][] = [[530, DAILY, 'EC 43'], [770, DAILY, 'EC 45'], [1010, DAILY, 'EC 47']];

const ride = (time: string, more: object = {}) => ({
  type: 'transport', time, mode: 'train', from: { name: 'Ostbahnhof', town: 'Berlin' }, to: { name: 'Krakow station', town: 'Krakow' },
  minutes: 400, timing: 'estimated', ...more,
}) as TripItem;
const day = (...items: TripItem[]): TripDay => ({ day: 2, date: '2027-05-07', title: '', items });

beforeEach(() => timetablesFor.mockResolvedValue(table(...THREE)));

describe('matchRides', () => {
  it('puts the real departure in place of one close to it', async () => {
    const { day: found, problems } = await matchRides(day(ride('09:15')), at);
    expect(problems).toEqual([]);
    expect(found.items[0]).toMatchObject({
      time: '08:50', minutes: 432, line: 'EC 43', timing: 'checked', checkedOn: '2026-12-22',
      from: { name: 'Berlin Hbf', town: 'Berlin' }, to: { name: 'Kraków Główny', town: 'Krakow' },
    });
  });

  it('says what leaves when nothing does at that time', async () => {
    const { day: found, problems } = await matchRides(day(ride('10:45')), at);
    expect(found.items[0]).toMatchObject({ time: '10:45', timing: 'estimated' });
    expect(problems[0].fix).toContain('no train leaves Berlin for Krakow at 10:45. Take one of these: 08:50–16:02 train EC 43, Berlin Hbf to Kraków Główny');
  });

  it('stays silent when it knows too little', async () => {
    timetablesFor.mockResolvedValue(table([530, DAILY, 'EC 43']));
    const items = [ride('13:00'), ride('08:30'), ride('08:50', { minutes: 200 }), ride('08:50', { mode: 'bus' }), ride('08:50', { mode: 'car' }), ride('08:50', { from: { name: 'Berlin Airport', town: 'Berlin' } }), ride('08:50', { to: { name: 'X', town: 'Nowhere' } })];
    expect(await matchRides(day(...items), at)).toEqual({ day: day(...items), problems: [] });
  });

  it('notices a meal that the real train cuts short', async () => {
    const lunch = { type: 'meal', time: '12:45', meal: 'lunch', town: 'Berlin', pick: { name: 'Café', why: '' } } as TripItem;
    const { problems } = await matchRides(day(lunch, ride('13:05')), at);
    expect(problems[0].fix).toContain('lunch at 12:45 leaves no time for the train at 12:50');
  });
});

describe('realDepartures', () => {
  const trip = { arrival: { date: '2027-05-06', location: 'Berlin, Germany' }, departure: { date: '2027-05-08', location: 'Krakow, Poland' } };
  const known = new Map([['Berlin, Germany', BERLIN], ['Krakow, Poland', KRAKOW]]);

  it('lists them with the days they run on', async () => {
    timetablesFor.mockResolvedValue(table(...THREE, [800, 16, 'EC 99'], [1100, 64, 'EC 11']));
    const text = await realDepartures(trip, known);
    expect(text).toContain('- Berlin to Krakow:\n  - 08:50–16:02 train EC 43, Berlin Hbf to Kraków Główny, 432 minutes\n  - 12:50–20:02 train EC 45, Berlin Hbf to Kraków Główny, 432 minutes\n  - 13:20–20:32 train EC 99, Berlin Hbf to Kraków Główny, 432 minutes (only Fri)');
    expect(text).not.toContain('EC 11');
  });

  it('says when it does not know every train', async () => {
    timetablesFor.mockResolvedValue(table([530, DAILY, 'NJ 1']));
    expect(await realDepartures(trip, known)).toContain("Berlin to Krakow (we don't know every train here");
  });

  it('is empty without timetables or without legs', async () => {
    expect(await realDepartures({ ...trip, departure: { ...trip.departure, location: 'Berlin, Germany' } }, known)).toBe('');
    timetablesFor.mockResolvedValue([]);
    expect(await realDepartures(trip, known)).toBe('');
  });
});
