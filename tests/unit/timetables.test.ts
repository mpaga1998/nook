import { describe, expect, it } from 'vitest';
import { directRides, journeys, openTimetable, type TimetableFile } from '../../api/lib/timetables.js';

const BERLIN = { lat: 52.52, lng: 13.405 };
const POZNAN = { lat: 52.41, lng: 16.93 };
const KRAKOW = { lat: 50.06, lng: 19.945 };
const FRIDAY = '2027-05-07';
const [FRI, SAT, DAILY] = [16, 32, 127];
const at = (h: number, m = 0) => h * 60 + m;

/** 0 Berlin, 1 a suburb of Berlin, 2 Poznań, 3 Kraków */
const file = (paths: TimetableFile['paths'], shift = 0): TimetableFile => ({
  checked: '2026-12-22',
  stops: [['Berlin Hbf', 52.525, 13.369], ['BERLIN SUD', 52.45, 13.3], ['Poznań Główny', 52.402, 16.912], ['Kraków Główny', 50.067, 19.948, shift]],
  paths,
});
const train = (calls: number[], runs: [number, number, string][]) => ({ mode: 'train' as const, by: 'PKP', calls, runs });
const DIRECT = [1, 0, 0, 0, 0, 10, 12, 0, 2, 180, 185, 0, 3, 420, 420, 0];
const open = (...paths: TimetableFile['paths']) => [openTimetable(file(paths))];

describe('directRides', () => {
  it('finds the ride on its days, from the station closest to the centre', () => {
    const tables = open(train(DIRECT, [[at(8, 40), DAILY, 'EC 43'], [at(12), SAT, 'EC 45']]));
    expect(directRides(tables, BERLIN, KRAKOW, FRIDAY)).toEqual([{
      mode: 'train', line: 'EC 43', from: 'Berlin Hbf', to: 'Kraków Główny',
      leaves: at(8, 52), arrives: at(15, 40), minutes: 408, checked: '2026-12-22',
    }]);
    expect(directRides(tables, KRAKOW, BERLIN, FRIDAY)).toEqual([]);
  });

  it('finds a night train under the day it is boarded', () => {
    const tables = open(train(DIRECT, [[at(23, 55), FRI, 'NJ 1']]));
    expect(directRides(tables, BERLIN, KRAKOW, FRIDAY)).toEqual([]);
    expect(directRides(tables, BERLIN, KRAKOW, '2027-05-08')).toMatchObject([{ leaves: 7, arrives: at(6, 55) }]);
  });

  it('respects stops where nobody gets on or off', () => {
    const calls = [0, 0, 0, 2, 2, 180, 185, 1, 3, 420, 420, 0];
    const tables = open(train(calls, [[at(9), DAILY, 'X']]));
    expect(directRides(tables, BERLIN, KRAKOW, FRIDAY)).toHaveLength(1);
    expect(directRides(tables, POZNAN, KRAKOW, FRIDAY)).toEqual([]);
  });

  it('uses local time at both ends', () => {
    const tables = [openTimetable(file([train(DIRECT, [[at(8), DAILY, 'X']])], 60))];
    expect(directRides(tables, BERLIN, KRAKOW, FRIDAY)).toMatchObject([{ leaves: at(8, 12), arrives: at(16), minutes: 408 }]);
  });

  it('lists a train once when two files have it', () => {
    const path = train(DIRECT, [[at(8), DAILY, 'EC 43']]);
    expect(directRides([...open(path), ...open(path)], BERLIN, KRAKOW, FRIDAY)).toHaveLength(1);
  });

  it('names the company of a bus, and writes names in capitals normally', () => {
    const tables = open({ ...train([1, 0, 0, 0, 3, 420, 420, 0], [[at(8), DAILY, '815']]), mode: 'bus', by: 'FlixBus-eu' });
    expect(directRides(tables, BERLIN, KRAKOW, FRIDAY)).toMatchObject([{ line: 'FlixBus 815', from: 'Berlin Sud' }]);
  });
});

it('drops the codes only the company knows', () => {
  const lines = (name: string) => directRides(open(train(DIRECT, [[at(8), DAILY, name]])), BERLIN, KRAKOW, FRIDAY)[0].line;
  expect(['FRPNO -> NLAMA 9351', '651A', 'R R (HL 9661)', 'IC 59 Galicja (Px51)', ''].map(lines)).toEqual(['PKP 9351', 'PKP', 'R', 'IC 59 Galicja', 'PKP']);
});

describe('journeys', () => {
  const first = train([0, 0, 0, 0, 2, 180, 180, 0], [[at(8), DAILY, 'A']]);
  const second = (hour: number, minute: number) => train([2, 0, 0, 0, 3, 200, 200, 0], [[at(hour, minute), DAILY, 'B']]);

  it('changes trains when there is time to', () => {
    const [j, ...more] = journeys(open(first, second(11, 5), second(11, 15), second(12, 30)), BERLIN, KRAKOW, FRIDAY);
    expect(more).toEqual([]);
    expect(j.rides.map((r) => [r.line, r.leaves])).toEqual([['A', at(8)], ['B', at(11, 15)]]);
    expect(j.arrives).toBe(at(14, 35));
    expect(journeys(open(first, second(14, 0)), BERLIN, KRAKOW, FRIDAY)).toEqual([]);
  });

  it('leaves out what a better one beats, but keeps the bus', () => {
    const slow = train([0, 0, 0, 0, 3, 600, 600, 0], [[at(7), DAILY, 'slow']]);
    const bus = { ...slow, mode: 'bus' as const, by: 'FlixBus' };
    const fast = train([0, 0, 0, 0, 3, 420, 420, 0], [[at(8), DAILY, 'fast']]);
    expect(journeys(open(slow, fast, bus), BERLIN, KRAKOW, FRIDAY).map((j) => j.rides[0].line)).toEqual(['FlixBus slow', 'fast']);
  });
});
