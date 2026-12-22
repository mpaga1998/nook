import { describe, expect, it } from 'vitest';
import { createDayStream } from '../../api/lib/dayStream.js';

const DAYS = [
  { day: 1, title: 'Braces } and "quotes" [here]', items: [{ why: 'a \\ backslash' }, { pick: { name: 'x' } }] },
  { day: 2, title: 'Two', items: [] },
];
const TRIP = { title: 'A { trip', summary: 'S "days":[', days: DAYS, tips: ['tip } one'] };

function feed(text: string, size: number) {
  const stream = createDayStream();
  const days: unknown[] = [];
  for (let i = 0; i < text.length; i += size) days.push(...stream.push(text.slice(i, i + size)));
  return { stream, days };
}

describe('createDayStream', () => {
  it.each([1, 7, 10_000])('cuts out the days, %i characters at a time', (size) => {
    const { stream, days } = feed(JSON.stringify(TRIP, null, 1), size);
    expect(days).toEqual(DAYS);
    expect(stream.head()).toMatchObject({ title: TRIP.title, summary: TRIP.summary });
    expect(stream.whole()).toEqual(TRIP);
  });

  it('hands over a day before the rest has arrived', () => {
    const text = JSON.stringify(TRIP);
    const { stream, days } = feed(text.slice(0, text.indexOf('"Two"')), 5);
    expect(days).toEqual([DAYS[0]]);
    expect(stream.head()).toMatchObject({ title: TRIP.title });
    expect(stream.whole()).toEqual({});
  });

  it('reads an answer inside a code fence', () => {
    const { stream, days } = feed('Here it is:\n```json\n' + JSON.stringify(TRIP) + '\n```\n', 4);
    expect(days).toEqual(DAYS);
    expect(stream.whole()).toEqual(TRIP);
  });

  it('finds no days in plain text', () => {
    expect(feed('Sorry, I cannot help.', 3).days).toEqual([]);
  });
});
