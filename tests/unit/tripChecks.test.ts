import { describe, expect, it } from 'vitest';
import type { TripInput } from '../../api/lib/types';
import type { HopItem, MealItem, StopItem, TransportItem, TripDay, TripItem } from '../../api/lib/tripPlan';
import { checkOrder, isSerious, leaveInTime, missedStops, startState, trimStays, type TripState, wishesLeftOut } from '../../api/lib/tripChecks';

const at = new Map(Object.entries({
  Rome: [41.9, 12.5], Florence: [43.77, 11.26], Venice: [45.44, 12.33], Tivoli: [41.96, 12.8], Mestre: [45.49, 12.24],
  Fiumicino: [41.77, 12.24],
}).map(([k, [lat, lng]]) => [k, { lat, lng }]));
const TRIP = {
  arrival: { location: 'Rome, Italy', date: '2027-04-10', time: 'morning' },
  departure: { location: 'Venice, Italy', date: '2027-04-14', time: 'afternoon' },
  stops: ['Florence, Italy'],
} as TripInput;

const stop = (time: string, name: string, town: string, more: Partial<StopItem> = {}): StopItem => ({ type: 'stop', time, name, town, kind: 'sight', why: '', ...more });
const hub = (time: string, name: string, town: string) => stop(time, name, town, { kind: 'hub' });
const meal = (time: string, kind: MealItem['meal'], name: string, town: string): MealItem => ({ type: 'meal', time, meal: kind, town, pick: { name, why: '' } });
const ride = (time: string, mode: TransportItem['mode'], [from, a]: [string, string], [to, b]: [string, string], minutes?: number): TransportItem => ({
  type: 'transport', time, mode, from: { name: from, town: a }, to: { name: to, town: b }, minutes, timing: 'estimated',
});
const hop = (minutes: number): HopItem => ({ type: 'hop', mode: 'metro', minutes });
const toFlorence = (time: string, minutes = 95) => ride(time, 'train', ['Roma Termini', 'Rome'], ['Firenze SMN', 'Florence'], minutes);

function check(day: number, items: TripItem[], { from = 'Rome', sleepIn = undefined as string | undefined, trip = TRIP, state = startState(from) as TripState } = {}) {
  const d: TripDay = { day, date: '2027-04-11', title: '', sleepIn, items };
  const r = checkOrder(d, state, trip, at, { lastDay: 5 });
  return { fixes: r.problems.map((p) => p.fix), says: r.problems.map((p) => p.say), after: r.after };
}

describe('checkOrder', () => {
  it('finds nothing wrong with sound days', () => {
    expect(check(1, [
      hub('09:00', 'Fiumicino Airport', 'Fiumicino'), ride('09:30', 'train', ['Fiumicino Airport', 'Fiumicino'], ['Roma Termini', 'Rome'], 32),
      meal('13:00', 'lunch', 'A', 'Rome'), stop('15:00', 'Pantheon', 'Rome', { minutes: 60 }), hop(10), meal('20:00', 'dinner', 'B', 'Rome'),
    ], { sleepIn: 'Rome' }).fixes).toEqual([]);
    expect(check(2, [toFlorence('09:00'), meal('13:00', 'lunch', 'C', 'Florence')], { sleepIn: 'Florence' })).toMatchObject({ fixes: [], after: { here: 'Florence' } });
    expect(check(5, [
      stop('09:00', 'Rialto', 'Venice'), ride('11:30', 'bus', ['Piazzale Roma', 'Venice'], ['Marco Polo Airport', 'Venice'], 25), hub('14:00', 'Marco Polo Airport', 'Venice'),
    ], { from: 'Venice' }).fixes).toEqual([]);
  });

  it('finds a missing journey once, and tells the traveler', () => {
    const r = check(2, [stop('10:00', 'Pantheon', 'Rome'), meal('13:00', 'lunch', 'C', 'Florence'), stop('15:00', 'Forum', 'Rome')]);
    expect(r.fixes).toEqual([expect.stringMatching(/lunch at C at 13:00 is in Florence, but the traveler is in Rome/)]);
    expect(r.says).toEqual(["This plan doesn't show how to get from Rome to Florence. Look that journey up before you go."]);
  });

  it('finds a ride from a town they are not in, and a night in the wrong town', () => {
    expect(check(2, [ride('10:00', 'train', ['S. M. Novella', 'Florence'], ['Santa Lucia', 'Venice'], 130)]).fixes[0]).toMatch(/leaves from Florence, but the traveler is in Rome/);
    expect(check(2, [stop('10:00', 'Pantheon', 'Rome')], { sleepIn: 'Florence' }).fixes[0]).toMatch(/ends in Rome, but the traveler sleeps in Florence/);
  });

  it('lets a hop reach the next town, but not a far one', () => {
    expect(check(2, [hop(50), stop('10:00', "Villa d'Este", 'Tivoli')]).fixes).toEqual([]);
    expect(check(2, [hop(50), stop('10:00', 'Uffizi', 'Florence')]).fixes).toHaveLength(1);
  });

  it('finds a place that comes before the ride to it, even in an unknown town', () => {
    const bus = ride('10:30', 'bus', ['Termini', 'Rome'], ['Sangri', 'Sangri'], 30);
    expect(check(2, [stop('09:00', 'Temple', 'Sangri'), bus]).fixes[0]).toMatch(/Temple at 09:00 is in Sangri, but the traveler is in Rome/);
    expect(check(2, [bus, stop('11:30', 'Temple', 'Sangri')]).fixes).toEqual([]);
  });

  it('stays silent about towns nobody can place', () => {
    expect(check(2, [stop('10:00', 'X', 'Nowhere')]).fixes).toEqual([]);
  });

  it('finds an item during a ride, also after a night on the train', () => {
    expect(check(2, [toFlorence('11:00'), meal('12:00', 'lunch', 'C', 'Florence')]).fixes).toEqual([
      expect.stringMatching(/lunch at C is at 12:00, but the train to Florence only arrives at 12:35/),
    ]);
    const night = check(2, [meal('19:00', 'dinner', 'B', 'Rome'), toFlorence('23:00', 540)], { sleepIn: 'Overnight train' });
    expect(night).toMatchObject({ fixes: [], after: { here: 'Florence', freeAt: 480 } });
    expect(check(3, [stop('07:00', 'Duomo', 'Florence')], { state: night.after }).fixes[0]).toMatch(/journey of the night before only arrives at 08:00/);
  });

  it('allows a late night, and finds journeys faster than any train', () => {
    expect(check(2, [meal('20:00', 'dinner', 'B', 'Rome'), stop('00:30', 'Club', 'Rome', { kind: 'nightlife' })]).fixes).toEqual([]);
    expect(check(2, [toFlorence('09:00', 30)]).fixes[0]).toMatch(/30 minutes is too short for the train from Rome to Florence/);
  });

  it('wants 2 hours at the airport, 90 minutes at the least', () => {
    const flight = ride('12:00', 'flight', ['Fiumicino Airport', 'Fiumicino'], ['Marco Polo Airport', 'Venice'], 65);
    const toAirport = (time: string) => ride(time, 'train', ['Roma Termini', 'Rome'], ['Fiumicino Airport', 'Fiumicino'], 30);
    const intoTown = ride('13:30', 'bus', ['Marco Polo Airport', 'Venice'], ['Piazzale Roma', 'Venice'], 25);
    expect(check(3, [toAirport('09:30'), flight, intoTown, stop('15:00', 'Rialto', 'Venice')]).fixes).toEqual([]);
    expect(check(3, [toAirport('11:00'), flight, intoTown]).fixes).toEqual([expect.stringMatching(/reaches Fiumicino Airport at 11:30, but leaves at 12:00/)]);
    expect(check(3, [toAirport('09:00'), meal('11:00', 'lunch', 'Airport Bar', 'Fiumicino'), flight, intoTown]).fixes).toEqual([]);
    expect(check(3, [stop('09:00', 'Pantheon', 'Rome'), flight]).fixes).toEqual([expect.stringMatching(/no ride to Fiumicino Airport/)]);
    expect(check(3, [toAirport('09:00'), flight, stop('15:00', 'Rialto', 'Venice')]).fixes).toEqual([expect.stringMatching(/no ride from Marco Polo Airport into town/)]);
  });

  it('checks both ends of the trip', () => {
    const end = (...items: TripItem[]) => check(5, items, { from: 'Venice' }).fixes;
    expect(end(stop('09:00', 'Rialto', 'Venice'))).toEqual([expect.stringMatching(/must end with the "Depart from" stop/)]);
    expect(end(hub('09:00', 'Santa Lucia', 'Venice'))).toEqual([expect.stringMatching(/departs in the afternoon, not at 09:00/)]);
    expect(end(ride('12:00', 'bus', ['Lido', 'Venice'], ['Mestre station', 'Mestre'], 58), hub('13:00', 'Mestre station', 'Mestre'))).toEqual([expect.stringMatching(/must be there 30 minutes before/)]);
    expect(check(5, [hub('15:00', 'Firenze SMN', 'Florence')], { from: 'Florence' }).fixes[0]).toMatch(/ends in Florence, but the traveler departs from Venice/);
    expect(check(1, [hub('09:00', 'Termini', 'Rome')], { trip: { ...TRIP, arrival: { ...TRIP.arrival, time: 'night' } } }).fixes).toEqual([expect.stringMatching(/arrives in the night/)]);
  });

  it('finds meals at the wrong time, and repeats, but not a place the traveler asked for', () => {
    expect(check(2, [meal('10:30', 'lunch', 'A', 'Rome'), meal('13:00', 'lunch', 'B', 'Rome')]).fixes).toEqual([
      expect.stringMatching(/lunch at 10:30/), 'lunch is there twice: keep one',
    ]);
    const state = check(2, [stop('10:00', 'The Panthéon', 'Rome'), stop('12:00', 'Your hostel', 'Rome', { kind: 'rest' })]).after;
    const again = [stop('10:00', 'Pantheon', 'Rome'), stop('12:00', 'Your hostel', 'Rome', { kind: 'rest' })];
    expect(check(3, again, { state })).toMatchObject({ fixes: ['Pantheon is already in the plan on day 2: pick a different place'], says: [undefined] });
    expect(check(3, again, { state, trip: { ...TRIP, desiredAttractions: ['Pantheon'] } }).fixes).toEqual([]);
  });

  it('only minds the same place for two meals in a day, or a sight seen twice', () => {
    const market = [stop('10:00', 'Testaccio', 'Rome'), meal('13:00', 'lunch', 'Testaccio', 'Rome')];
    expect(check(2, market).fixes).toEqual([]);
    expect(check(2, [...market, meal('20:00', 'dinner', 'Testaccio', 'Rome')]).fixes).toEqual([expect.stringMatching(/already in the plan on day 2/)]);
    const state = check(2, [meal('08:00', 'breakfast', 'Bar', 'Rome'), stop('10:00', 'Piazza Navona', 'Rome'), meal('20:00', 'dinner', 'Da Lino', 'Rome')]).after;
    const next = checkOrder({ day: 3, date: '', title: '', items: [
      meal('08:00', 'breakfast', 'Bar', 'Rome'), stop('10:00', 'Piazza Navona', 'Rome'), meal('20:00', 'dinner', 'Da Lino', 'Rome'),
    ] }, state, TRIP, at, { lastDay: 5 }).problems;
    expect(next.map((p) => p.fix)).toEqual([expect.stringMatching(/Piazza Navona/), expect.stringMatching(/Da Lino/)]);
    expect(next.some(isSerious)).toBe(false);
  });

  it("doesn't take a station in town for the airport", () => {
    const end = (station: string) => check(5, [hub('11:00', station, 'Venice'), hub('14:00', 'Venice Marco Polo Airport', 'Venice')], { from: 'Venice' }).fixes;
    expect(end('Venezia Santa Lucia')).toEqual([expect.stringMatching(/no ride to Venice Marco Polo Airport/)]);
    expect(end('Venice Mestre station')).toHaveLength(1);
    expect(end('Marco Polo station')).toEqual([]);
  });

  it('starts anywhere when a day is rewritten on its own', () => {
    expect(check(3, [stop('10:00', 'Uffizi', 'Florence')], { state: startState(undefined, ['Pantheon']) }).fixes).toEqual([]);
  });
});

describe('leaveInTime', () => {
  const toAirport = (time: string, minutes = 20) => ride(time, 'train', ['Santa Lucia', 'Venice'], ['Marco Polo Airport', 'Venice'], minutes);
  const run = (items: TripItem[], trip = TRIP) => leaveInTime({ day: 5, date: '', title: '', items }, trip).items
    .map((i) => (i.type === 'hop' ? 'hop' : `${i.time} ${i.type === 'transport' ? 'ride' : i.type === 'meal' ? i.meal : `${i.name} ${i.minutes ?? ''}`.trim()}`));
  const day = (...middle: TripItem[]) => [meal('08:30', 'breakfast', 'A', 'Venice'), stop('09:30', 'Rialto', 'Venice', { minutes: 90 }), ...middle];

  it('moves a late ride, shortens or drops what is in the way, and passes the check', () => {
    const items = day(hop(10), stop('11:15', 'Market', 'Venice', { minutes: 30 }), meal('12:00', 'lunch', 'B', 'Venice'), toAirport('12:30'), hub('13:00', 'Marco Polo Airport', 'Venice'));
    expect(run(items)).toEqual(['08:30 breakfast', '09:30 Rialto 70', '10:40 ride', '13:00 Marco Polo Airport']);
    const fixed = leaveInTime({ day: 5, date: '', title: '', items }, TRIP).items;
    expect(check(5, fixed, { from: 'Venice' }).fixes).toEqual([]);
  });

  it('still picks up the bags', () => {
    const bags = stop('12:00', 'Your hostel', 'Venice', { kind: 'rest', lead: 'Collect your bag at', minutes: 30 });
    expect(run(day(meal('11:15', 'lunch', 'B', 'Venice'), bags, toAirport('12:40'), hub('13:00', 'Marco Polo Airport', 'Venice'))))
      .toEqual(['08:30 breakfast', '09:30 Rialto 55', '10:25 Your hostel 15', '10:40 ride', '13:00 Marco Polo Airport']);
  });

  it('moves the station with the ride', () => {
    expect(run(day(hub('12:00', 'Santa Lucia', 'Venice'), toAirport('12:30'), hub('14:00', 'Marco Polo Airport', 'Venice'))))
      .toEqual(['08:30 breakfast', '09:30 Rialto 90', '11:10 Santa Lucia', '11:40 ride', '14:00 Marco Polo Airport']);
  });

  it('leaves the day alone when there is time, no ride, or something the traveler asked for in the way', () => {
    const same = (items: TripItem[], trip = TRIP) => expect(leaveInTime({ day: 5, date: '', title: '', items }, trip).items).toEqual(items);
    same(day(toAirport('11:30'), hub('13:30', 'Marco Polo Airport', 'Venice')));
    same(day(hub('13:00', 'Marco Polo Airport', 'Venice')));
    same([stop('11:00', 'Rialto', 'Venice', { minutes: 60 }), toAirport('12:30'), hub('13:00', 'Marco Polo Airport', 'Venice')], { ...TRIP, desiredAttractions: ['Rialto'] });
  });
});

describe('trimStays', () => {
  const minutes = (stay: number, next: string) => (trimStays({ day: 2, date: '', title: '', items: [
    stop('10:00', 'Pantheon', 'Rome', { minutes: stay }), hop(10), stop(next, 'Forum', 'Rome'),
  ] }).items[0] as StopItem).minutes;

  it('ends a stay when the next item starts, unless most of it would go', () => {
    expect(minutes(60, '11:00')).toBe(50);
    expect(minutes(40, '11:00')).toBe(40);
    expect(minutes(120, '10:40')).toBe(120);
    expect(check(2, [stop('10:00', 'Pantheon', 'Rome', { minutes: 120 }), stop('10:40', 'Forum', 'Rome')]).fixes[0]).toMatch(/Pantheon lasts until 12:00/);
  });
});

describe('missedStops', () => {
  it('names the stops the plan never goes to', () => {
    expect(missedStops(TRIP, startState('Rome'), at)).toEqual(['Florence']);
    expect(missedStops(TRIP, { ...startState('Rome'), towns: ['Rome', 'Florence'] }, at)).toEqual([]);
  });
});

describe('wishesLeftOut', () => {
  it('names what the traveler asked for and the plan never mentions', () => {
    expect(wishesLeftOut(['Lake Como', 'Bergamo'], ['Train to Como San Giovanni', 'Duomo'])).toEqual(['Bergamo']);
    expect(wishesLeftOut(['Rila Monastery'], ['Boyana, a small monastery'])).toEqual(['Rila Monastery']);
    expect(wishesLeftOut(['Cenotes', 'Beach'], ['Cenote Ik Kil, then the beaches'])).toEqual([]);
    expect(wishesLeftOut(['a museum'], ['Duomo'])).toEqual([]);
    expect(wishesLeftOut(undefined, [])).toEqual([]);
  });
});
