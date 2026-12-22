import { beforeEach, describe, expect, it, vi } from 'vitest';

const { timetablesFor } = vi.hoisted(() => ({ timetablesFor: vi.fn() }));
vi.mock('../../api/lib/log.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('../../api/lib/timetables.js', async (original) => ({ ...(await original<object>()), timetablesFor }));

import { openTimetable } from '../../api/lib/timetables.js';
import { realDepartures, matchRides } from '../../api/lib/tripRides.js';
import { checkOrder, startState } from '../../api/lib/tripChecks.js';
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

  it('keeps the clock change of a ride across time zones', async () => {
    const [file] = table(...THREE);
    timetablesFor.mockResolvedValue([openTimetable({ ...file, stops: [file.stops[0], ['Kraków Główny', 50.067, 19.948, -60]] })]);
    const { day: found } = await matchRides(day(ride('08:50')), at);
    expect(found.items[0]).toMatchObject({ time: '08:50', minutes: 432, clockChange: -60 });
    const trip = { arrival: { date: '2027-05-06', location: 'Berlin' }, departure: { date: '2027-05-09', location: 'Krakow' } };
    const dinner = { type: 'stop', time: '15:10', name: 'Wawel', town: 'Krakow', kind: 'sight', why: '' } as TripItem;
    const order = (d: TripDay) => checkOrder(d, startState('Berlin'), trip, at, { lastDay: 4 }).problems;
    expect(order({ ...found, items: [...found.items, dinner], sleepIn: 'Krakow' })).toEqual([]);
  });

  it('moves the arrival at the station to when the ride gets there', async () => {
    const hub = (lead: string) => ({ type: 'stop', time: '15:02', lead, name: 'Kraków Główny', town: 'Krakow', kind: 'hub', why: '' }) as TripItem;
    const time = async (lead: string) => (await matchRides(day(ride('08:50'), hub(lead)), at)).day.items[1];
    expect(await time('Arrive at')).toMatchObject({ time: '16:02' });
    expect(await time('Depart from')).toMatchObject({ time: '15:02' });
  });

  it('checks a ride from the airport against rides that call there', async () => {
    const from = { name: 'Berlin Airport', town: 'Berlin' };
    const [file] = table(...THREE);
    timetablesFor.mockResolvedValue([openTimetable({ ...file, stops: [...file.stops, ['Berlin Airport T1', 52.5, 13.35]], paths: [...file.paths, { ...file.paths[0], calls: [2, 0, 0, 0, 1, 400, 400, 0], runs: [[560, DAILY, 'FEX']] }] })]);
    expect((await matchRides(day(ride('09:20', { from })), at)).day.items[0]).toMatchObject({ time: '09:20', line: 'FEX', from: { name: 'Berlin Airport T1' } });
    expect(await matchRides(day(ride('14:00', { from })), at)).toMatchObject({ day: { items: [{ timing: 'estimated' }] }, problems: [] });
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
