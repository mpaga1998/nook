import { describe, expect, it } from 'vitest';
import type { TripInput } from '../../api/lib/types';
import { checkFacts, durations, parseStops, townName, venueKey, type Lookups } from '../evals/factCheck';
import { LEGS, TRIPS } from '../evals/tripFacts';

const TOWNS: Record<string, [number, number]> = {
  Berlin: [52.52, 13.4], Krakow: [50.06, 19.94], Rome: [41.9, 12.5], Florence: [43.77, 11.26],
  Lisbon: [38.72, -9.14], Porto: [41.15, -8.61], Seville: [37.39, -5.99], 'Hoi An': [15.88, 108.33],
  'Da Nang': [16.07, 108.21], 'Ho Chi Minh City': [10.78, 106.7], Sofia: [42.7, 23.32], Nairobi: [-1.29, 36.82],
  Mombasa: [-4.04, 39.67], Milan: [45.46, 9.19], Ferno: [45.62, 8.75],
};
const towns = new Map(Object.entries(TOWNS).map(([k, [lat, lng]]) => [k, { lat, lng }]));

const input = (from: string, to: string, extra: Partial<TripInput> = {}): TripInput => ({
  arrival: { location: from, date: '2027-04-10', time: 'morning' }, // a Saturday
  departure: { location: to, date: '2027-04-12', time: 'afternoon' },
  ...extra,
} as TripInput);

const link = (name: string, city: string) => `[${name}](mapbox:${encodeURIComponent(name)}|${encodeURIComponent(city)})`;
const days = (...lines: string[][]) => lines.map((l, i) => `## Day ${i + 1} — x\n\n${l.map((x) => `- ${x}`).join('\n')}\n`).join('\n');

function found(trip: TripInput, markdown: string, venues: Lookups['venues'] = new Map()): string[] {
  return checkFacts(trip, markdown, { towns, venues }).map((i) => `${i.day} ${i.kind}: ${i.what}`);
}

describe('checkFacts', () => {
  it('finds nothing wrong with a sound trip', () => {
    expect(found(input('Berlin, Germany', 'Krakow, Poland'), days(
      [`**10:00** Arrive at ${link('Berlin Hauptbahnhof', 'Berlin')}`, `**13:00** Lunch: ${link('A', 'Berlin')} or ${link('B', 'Berlin')}`],
      [`**08:50** Train ${link('Berlin Hauptbahnhof', 'Berlin')} → ${link('Kraków Główny', 'Kraków')}, about 7h 10m`, `**19:00** Dinner: ${link('C', 'Kraków')}`],
      [`**10:00** ${link('Wawel Castle', 'Kraków')}`],
    ))).toEqual([]);
  });

  it('knows when the direct trains leave', () => {
    expect(found(input('Berlin, Germany', 'Krakow, Poland'), days(
      [`**15:00** ICE from ${link('Berlin Hauptbahnhof', 'Berlin')} to ${link('Kraków Główny', 'Kraków')}, ~6h 30m`],
    ))).toEqual(['1 wrong time: no direct train at 15:00; they leave at 08:50, 12:50, 16:50']);
    // The way back has its own times.
    expect(found(input('Mombasa, Kenya', 'Nairobi, Kenya'), days(['**22:00** SGR train Mombasa to Nairobi, 5h 30m']))).toEqual([]);
  });

  it('finds a journey time that is far too short', () => {
    expect(found(input('Lisbon, Portugal', 'Porto, Portugal'), days(['**09:00** Train Lisbon → Porto, 1h 30m; 20 min walk after'])))
      .toEqual(['1 wrong time: says 90 min for Lisbon to Porto; it takes 165–215']);
  });

  it('finds a mode that does not exist', () => {
    expect(found(input('Nairobi, Kenya', 'Mombasa, Kenya'), days(['**09:00** Ferry Nairobi → Mombasa'])))
      .toEqual(['1 wrong time: no ferry runs from Nairobi to Mombasa']);
  });

  it('finds the next stop starting before the traveler can be there', () => {
    expect(found(input('Lisbon, Portugal', 'Porto, Portugal'), days(
      ['**09:00** Train Lisbon → Porto', `**10:30** ${link('Livraria Lello', 'Porto')}`],
    ))).toEqual(['1 impossible day: 90 min between leaving Lisbon and the next stop; Lisbon to Porto takes at least 165']);
  });

  it('finds a missing journey, across days too', () => {
    expect(found(input('Seville, Spain', 'Porto, Portugal'), days(
      [`**10:00** ${link('Alcázar', 'Sevilla')}`], [`**08:00** Breakfast: ${link('C’alma', 'Porto')}`],
    ))).toEqual(['2 impossible day: in Porto without a journey from Seville']);
  });

  it('reads "train to Porto from Lisbon" the right way round', () => {
    expect(found(input('Lisbon, Portugal', 'Porto, Portugal'), days(
      [`**21:30** Night train to Porto from ${link('Santa Apolónia', 'Lisbon')}, 2h50`], [`**09:00** ${link('Ribeira', 'Porto')}`],
    ))).toEqual([]);
  });

  it('flags one lunch option in another town without moving the traveler', () => {
    expect(found(input('Rome, Italy', 'Rome, Italy'), days(
      [`**13:00** Lunch: ${link('A', 'Rome')} or ${link('B', 'Florence')}`, `**15:00** ${link('Pantheon', 'Rome')}`],
    ))).toEqual(['1 impossible day: in Florence without a journey from Rome']);
  });

  it('knows an airport can be outside its city', () => {
    const near = new Map(towns).set('Machakos', { lat: -1.29, lng: 37.1 });
    const at = (name: string) => checkFacts(input('Nairobi, Kenya', 'Nairobi, Kenya'), days([`**10:00** ${link(name, 'Machakos')}`]), { towns: near, venues: new Map() });
    expect(at('Jomo Kenyatta Airport')).toEqual([]);
    expect(at('Some Museum')).not.toEqual([]);
  });

  it('lets a flight leave from the airport next door', () => {
    expect(found(input('Hoi An, Vietnam', 'Ho Chi Minh City, Vietnam'), days(
      [`**09:00** Breakfast: ${link('A', 'Hoi An')}`, '**11:30** Fly Da Nang → Saigon, about 1h 20m'],
    ))).toEqual([]);
  });

  it('counts a jump to another town and back once', () => {
    expect(found(input('Lisbon, Portugal', 'Lisbon, Portugal'), days(
      [`**10:00** ${link('A', 'Lisbon')}`, `**13:00** Lunch: ${link('B', 'Porto')}`, `**15:00** ${link('C', 'Lisbon')}`],
    ))).toEqual(['1 impossible day: in Porto without a journey from Lisbon']);
  });

  it('is not misled by names, advice or waiting at the station', () => {
    const hue = { towns: new Map([...towns, ['Hue', { lat: 16.46, lng: 107.59 }]]), venues: new Map() };
    const md = days([`**19:00** Walk ${link('Nguyễn Huệ Walking Street', 'Ho Chi Minh City')} — save the soup for Hue`]);
    expect(checkFacts(input('Ho Chi Minh City, Vietnam', 'Ho Chi Minh City, Vietnam'), md, hue)).toEqual([]);
    expect(found(input('Nairobi, Kenya', 'Mombasa, Kenya'), days(
      [`**07:00** Coffee on ${link('Uhuru Highway', 'Kenya')}`, `**07:30** Check-in at ${link('Nairobi Terminus', 'Nairobi')} for the SGR to Mombasa`, `**08:00** Standard Gauge Railway to ${link('Miritini Station', 'Mombasa')}, 5h`],
    ))).toEqual([]);
  });

  it('does not take a ride to the airport for the flight, or one part for the whole journey', () => {
    expect(found(input('Hoi An, Vietnam', 'Ho Chi Minh City, Vietnam'), days(
      [`**08:00** Grab to ${link('Da Nang Airport', 'Da Nang')}, 45 min; fly to ${link('Tan Son Nhat Airport', 'Saigon')}`],
    ))).toEqual([]);
    expect(found(input('Lisbon, Portugal', 'Seville, Spain'), days(['**08:00** Bus Lisbon to Faro, 3h → train/bus connection to Seville'])))
      .toEqual([]);
  });

  it('counts a detour once when the trip carries on from the right town', () => {
    expect(found(input('Rome, Italy', 'Florence, Italy'), days(
      [`**08:00** Breakfast: ${link('A', 'Porto')}`, `**09:30** Train ${link('Roma Termini', 'Rome')} → ${link('Firenze SMN', 'Florence')}, 1h 35m`],
    ))).toEqual(['1 impossible day: in Porto without a journey from Rome']);
  });

  it('starts "back to" journeys where the traveler is', () => {
    expect(found(input('Lisbon, Portugal', 'Porto, Portugal', { stops: ['Seville, Spain'] }), days(
      ['**08:00** Bus Lisbon → Seville, 6h 30m'], [`**09:00** Fly back to ${link('Lisbon Airport', 'Lisbon')}, then train to Porto`],
    ))).toEqual([]);
  });

  it('believes the spot on the map over the town in the link', () => {
    const v = { name: 'Bánh Canh', city: 'Da Nang' };
    const md = days([`**12:00** Lunch: ${link(v.name, v.city)}`]);
    const trip = input('Hoi An, Vietnam', 'Hoi An, Vietnam');
    expect(found(trip, md)).toHaveLength(2);
    expect(checkFacts(trip, md, { towns, venues: new Map(), spots: new Map([[venueKey(v), [{ lat: 15.88, lng: 108.33 }]]]) })).toEqual([]);
  });

  it('finds the airport after the hotel on arrival', () => {
    expect(found(input('Sofia, Bulgaria', 'Sofia, Bulgaria'), days(
      [`**00:10** Check in at ${link('Hostel Mostel', 'Sofia')}`, `**00:50** SIM at ${link('Sofia Airport', 'Sofia')} shops`],
    ))).toEqual(['1 impossible day: at the arrival airport again after leaving it']);
  });

  it('finds time running backwards, but allows a late night', () => {
    expect(found(input('Rome, Italy', 'Rome, Italy'), days(
      ['**14:00** Walk', '**11:00** Coffee', '**22:00** Drinks', '**00:30** Club'],
    ))).toEqual(['1 impossible day: 11:00 comes after 14:00']);
  });

  it('finds museums on their closed day', () => {
    expect(found(input('Rome, Italy', 'Rome, Italy'), days(
      ['**10:00** Walk'], [`**10:00** ${link('Vatican Museums', 'Rome')}`],
    ))).toEqual(['2 wrong time: Vatican Museums is closed on 2027-04-11']);
  });

  it('finds a trip that skips a stop or ends in the wrong town', () => {
    expect(found(input('Lisbon, Portugal', 'Porto, Portugal', { stops: ['Seville, Spain'] }), days([`**10:00** ${link('A', 'Lisbon')}`])))
      .toEqual(['1 impossible day: ends in Lisbon, not Porto', '1 impossible day: never goes to Seville', '1 impossible day: never goes to Porto']);
  });

  it('lets a trip end at an airport well outside the city', () => {
    const airport = `**11:00** Depart from ${link('Milan Malpensa Airport', 'Ferno')}`;
    const ride = `**09:00** Train ${link('Milano Centrale', 'Milan')} → ${link('Milan Malpensa Airport', 'Ferno')}`;
    expect(found(input('Milan, Italy', 'Milan, Italy'), days([], [ride, airport]))).toEqual([]);
    expect(found(input('Milan, Italy', 'Milan, Italy'), days([], [ride, `**11:00** ${link('Chiesa', 'Ferno')}`]))).toEqual(['2 impossible day: ends in Ferno, not Milan']);
  });

  it('does not look up "Your hostel", and counts Vatican City as Rome', () => {
    expect(found(input('Rome, Italy', 'Rome, Italy'), days([`**15:00** Check in at ${link('Your hostel', 'Rome')}`, `**17:00** ${link('Vatican Museums', 'Vatican City')}`]),
      new Map([[venueKey({ name: 'Your hostel', city: 'Rome' }), 'elsewhere']]))).toEqual([]);
  });

  it('reports a venue from another town, but not one the user asked for', () => {
    const venues: Lookups['venues'] = new Map([[venueKey({ name: 'Uffizi Bar', city: 'Rome' }), 'elsewhere']]);
    const md = days([`**10:00** ${link('Uffizi Bar', 'Rome')}`]);
    expect(found(input('Rome, Italy', 'Rome, Italy'), md, venues)).toEqual(['1 wrong town: Uffizi Bar is not in Rome']);
    expect(found(input('Rome, Italy', 'Rome, Italy', { desiredAttractions: ['Uffizi Bar'] }), md, venues)).toEqual([]);
  });
});

describe('reading the itinerary', () => {
  it.each([
    ['~6h 30m', [[390, 390]]],
    ['2 h 20 min', [[140, 140]]],
    ['4h30–5h', [[270, 300]]],
    ['~2.5 hours', [[150, 150]]],
    ['3–4 hours', [[180, 240]]],
    ['25–35 min, then 10 min', [[25, 35], [10, 10]]],
    ['at 09:00 for €12', []],
  ])('%s', (text, expected) => expect(durations(text)).toEqual(expected));

  it('uses one name per town', () => {
    expect(['Kraków', 'Krakow, Poland', 'Sevilla', 'Saigon', 'Korčula Town', 'Göreme'].map(townName))
      .toEqual(['Krakow', 'Krakow', 'Seville', 'Ho Chi Minh City', 'Korcula', 'Goreme']);
  });

  it('skips lines without a time', () => {
    expect(parseStops('## Day 1 — x\n- **Before you go:** plugs\n- **09:00** Walk\n- 🌟 Don\'t-miss: **14:00** Museum')).toHaveLength(2);
  });
});

describe('the trips', () => {
  it('has 20, and a leg for every town they connect', () => {
    expect(new Set(TRIPS.map((t) => t.id)).size).toBe(20);
    const known = new Set(LEGS.flatMap((l) => l.between));
    for (const { input: t } of TRIPS) {
      const names = [...new Set([t.arrival.location, ...(t.stops ?? []), t.departure.location].map(townName))];
      if (names.length > 1) expect(names.filter((n) => !known.has(n))).toEqual([]);
    }
  });
});
