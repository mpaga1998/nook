import { describe, expect, it } from 'vitest';
import { checkDay, dateOfDay, DAY_SCHEMA, TRIP_SCHEMA, type TripDay } from '../../api/lib/tripPlan.js';
import { dayCost, dayMarkdown, formatPrice } from '../../api/lib/tripPlanText.js';
import { parseTripPlaces } from '../../src/features/itinerary/itineraryPlaces.js';
import { splitItinerary } from '../../src/features/itinerary/itinerarySections.js';
import { parseStops } from '../evals/factCheck.js';

const RAW = {
  day: 4, title: 'Berlin to Kraków', sleepIn: 'Kraków', warning: '',
  items: [
    { type: 'meal', time: '8:30', meal: 'breakfast', town: 'Berlin', pick: { name: 'Father Carpenter', why: 'quiet courtyard', price: 9 }, second: { name: 'The Barn', why: '', price: null } },
    { type: 'stop', time: '10:00', lead: '', name: 'Berlin Wall Memorial', town: 'Berlin', kind: 'sight', why: 'the wall as it stood', minutes: 60, price: 0, dontMiss: true },
    { type: 'hop', mode: 'tram', line: 'M10', minutes: 15 },
    { type: 'transport', time: '12:50', mode: 'train', from: { name: 'Berlin Hbf', town: 'Berlin' }, to: { name: 'Kraków Główny', town: 'Kraków' }, minutes: 440, price: 40, note: 'Book early' },
    { type: 'stop', time: '20:15', lead: '', name: 'Free evening', town: 'Kraków', kind: 'rest', why: '', minutes: null, price: null, dontMiss: false },
  ],
};
const good = (raw: unknown = RAW): TripDay => {
  const r = checkDay(raw, 4, '2027-04-19');
  if ('problems' in r) throw new Error(r.problems.join('; '));
  return r.day;
};
const problems = (item: object) => {
  const r = checkDay({ ...RAW, items: [item] }, 4, '2027-04-19');
  return 'problems' in r ? r.problems.join('; ') : '';
};

describe('checkDay', () => {
  it('cleans a good day and keeps our own number and date', () => {
    const day = good({ ...RAW, day: 9, date: '1999-01-01' });
    expect(day).toMatchObject({ day: 4, date: '2027-04-19', sleepIn: 'Kraków', warning: undefined });
    expect(day.items[0]).toMatchObject({ time: '08:30', second: { price: undefined } });
  });

  it('never lets the model call a time checked', () => {
    const items = [{ ...RAW.items[3], timing: 'checked' }];
    expect(good({ ...RAW, items }).items[0]).toMatchObject({ timing: 'estimated' });
  });

  it('names what is wrong', () => {
    const [meal, stop, hop, train] = RAW.items;
    expect(problems({ ...stop, town: ' ' })).toContain('Berlin Wall Memorial needs its town');
    expect(problems({ ...meal, town: undefined })).toContain('breakfast needs its town');
    expect(problems({ ...meal, pick: { name: '' } })).toContain('named place');
    expect(problems({ ...train, to: { name: 'Kraków Główny' } })).toContain('both ends');
    expect(problems({ ...stop, time: '25:00' })).toContain('HH:MM');
    expect(problems({ ...stop, time: 'morning' })).toContain('HH:MM');
    expect(problems({ ...train, mode: 'flight', to: { name: 'Mitte', town: 'Berlin' } })).toContain('no flight goes from Berlin Hbf to Mitte');
    expect(problems({ ...stop, kind: 'museum' })).toContain('kind');
    expect(problems({ type: 'snack', time: '10:00' })).toContain('unknown type');
    expect(problems(hop)).toContain('no stops');
    expect(checkDay({}, 1, '2027-04-16')).toEqual({ problems: ['the day has no stops'] });
    expect(checkDay(null, 1, '2027-04-16')).toHaveProperty('problems');
  });

  it('puts items in time order, with the hop before what it leads to', () => {
    const [, stop, hop, train] = RAW.items;
    const at = (time: string, name: string) => ({ ...stop, time, name });
    const items = [at('09:00', 'Village'), { ...train, time: '08:30' }, at('19:00', 'Show'), hop, at('23:00', 'Bar'), at('00:30', 'Club')];
    const order = good({ ...RAW, items }).items.map((i) => (i.type === 'hop' ? 'hop' : i.time));
    expect(order).toEqual(['08:30', '09:00', '19:00', 'hop', '23:00', '00:30']);
    expect(good({ ...RAW, items: [at('04:00', 'Early bus'), at('10:00', 'Beach')] }).items).toHaveLength(2);
  });

  it('reads a ride from a place to itself as being there', () => {
    const [, stop, , train] = RAW.items;
    const items = [{ ...train, to: train.from }, stop, { ...train, to: train.from, time: '18:00' }];
    const text = dayMarkdown(good({ ...RAW, items }), 'EUR');
    expect(text).toContain('**12:50** Arrive at [Berlin Hbf]');
    expect(text).toContain('**18:00** Depart from [Berlin Hbf]');
  });

  it("doesn't put a nameless hostel on the map", () => {
    const day = good({ ...RAW, items: [{ ...RAW.items[1], name: 'Your Berlin hostel', kind: 'stay', lead: 'Check in at' }] });
    expect(parseTripPlaces(dayMarkdown(day, 'EUR'))).toEqual([]);
  });

  it('treats odd prices as unknown', () => {
    for (const price of [-5, '12', Number.NaN, null]) {
      expect(good({ ...RAW, items: [{ ...RAW.items[1], price }] }).items[0]).toMatchObject({ price: undefined });
    }
  });
});

describe('dayMarkdown', () => {
  it('writes the text the app reads today', () => {
    expect(dayMarkdown(good(), 'EUR')).toBe(`## Day 4 — Monday, April 19 · Berlin to Kraków

- **08:30** Breakfast: [Father Carpenter](mapbox:Father%20Carpenter|Berlin) (~€9, quiet courtyard) or [The Barn](mapbox:The%20Barn|Berlin)
- **10:00** 🌟 Don't-miss: [Berlin Wall Memorial](mapbox:Berlin%20Wall%20Memorial|Berlin) — the wall as it stood (1 h, free)
- Tram M10, 15 min
- **12:50** Train from [Berlin Hbf](mapbox:Berlin%20Hbf|Berlin) to [Kraków Główny](mapbox:Krak%C3%B3w%20G%C5%82%C3%B3wny|Kraków), 7 h 20 min, ~€40, estimated time — Book early
- **20:15** Free evening

| Food | Transport | Activities | Day total |
|------|-----------|-----------|-----------|
| ~€9 | ~€40 | €0 | **~€49** |
`);
  });

  it('shows a closure, and splits as one day', () => {
    const text = dayMarkdown(good({ ...RAW, warning: 'Easter Monday: shops closed' }), 'EUR');
    expect(text).toContain('> ⚠️ Easter Monday: shops closed');
    expect(splitItinerary(text).sections.map((s) => s.day)).toEqual([4]);
  });

  it('keeps names with brackets and bars readable by the map and the tests', () => {
    const names = ['Hvar (old) [town]', 'A|B', "L'Osteria & Co", '100% Café', 'Mercado (San'];
    const day = good({ ...RAW, items: names.map((name) => ({ ...RAW.items[1], name, town: 'Hvar (Croatia)' })) });
    const text = dayMarkdown(day, 'EUR');
    expect(parseTripPlaces(text).map((p) => p.venue)).toEqual(names);
    expect(parseTripPlaces(text)[0].city).toBe('Hvar Croatia');
    expect(parseStops(text).flatMap((s) => s.venues.map((v) => v.name))).toEqual(names);
  });
});

describe('costs and dates', () => {
  it('adds up the first choices only', () => {
    expect(dayCost(good())).toEqual({ food: 9, transport: 40, activities: 0, total: 49, more: { food: false, transport: false, activities: false, total: false } });
  });

  it('never shows a sum as complete when a price is missing', () => {
    const noFood = good({ ...RAW, items: RAW.items.map((i) => (i.type === 'meal' ? { ...i, pick: { name: 'A', why: '', price: null } } : i)) });
    expect(dayMarkdown(noFood, 'EUR')).toContain('| unknown | ~€40 | €0 | **€40 or more** |');
  });

  it('writes prices the way each currency reads', () => {
    expect(formatPrice(12.4, 'EUR')).toBe('€12');
    expect(formatPrice(3.5, 'GBP')).toBe('£3.50');
    expect(formatPrice(180000, 'VND')).toBe('VND 180,000');
  });

  it('counts days over a clock change and a month end', () => {
    expect(dateOfDay('2027-03-27', 3)).toBe('2027-03-29');
    expect(dateOfDay('2027-04-30', 2)).toBe('2027-05-01');
  });
});

it('uses only schema keywords every provider takes', () => {
  const allowed = new Set(['type', 'enum', 'anyOf', 'properties', 'required', 'additionalProperties', 'description', 'items']);
  const walk = (s: Record<string, unknown>) => {
    for (const k of Object.keys(s)) expect(allowed).toContain(k);
    if (s.properties) {
      const props = s.properties as Record<string, Record<string, unknown>>;
      expect(s.required).toEqual(Object.keys(props));
      expect(s.additionalProperties).toBe(false);
      Object.values(props).forEach(walk);
    }
    if (s.items) walk(s.items as Record<string, unknown>);
    (s.anyOf as Record<string, unknown>[] | undefined)?.forEach(walk);
  };
  walk(TRIP_SCHEMA.schema);
  walk(DAY_SCHEMA.schema);
});
